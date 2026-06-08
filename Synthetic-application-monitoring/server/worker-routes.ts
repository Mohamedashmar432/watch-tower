/**
 * worker-routes.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * REST API consumed by regional workers (execution nodes).
 *
 * Endpoints
 * ──────────
 *  POST   /worker/register              Worker startup — returns workerId + pollInterval
 *  POST   /worker/heartbeat             Periodic keep-alive
 *  GET    /worker/job                   Pull next pending job (atomic claim)
 *  POST   /worker/result                Submit execution result + metrics
 *  POST   /worker/upload                Upload base64 screenshot
 *  GET    /api/workers                  Dashboard — list all workers + region summary
 *  GET    /api/workers/regions          Active region list (for UI map)
 *  DELETE /api/workers/offline          Bulk-delete all offline workers
 *  DELETE /api/workers/:workerId        Delete a single worker (offline-only by default)
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { Express, Request, Response } from "express";
import { randomUUID } from "crypto";
import { RegionalWorker } from "./models/RegionalWorker.js";
import { WorkerJob } from "./models/WorkerJob.js";
import { FlowModel } from "./models/Flow.js";
import { ExecutionModel } from "./models/Execution.js";
import { StepResultModel } from "./models/StepResult.js";
import { getMinIOClient, isMinIOConfigured } from "./storage/minio-client.js";

// ── Constants ────────────────────────────────────────────────────────────────

/** Seconds with no heartbeat before a worker is considered offline */
const OFFLINE_THRESHOLD_SECONDS = 90;

/** Default poll interval (seconds) sent to workers on registration */
const DEFAULT_POLL_INTERVAL = 5;

/** Max retry attempts before a job is permanently failed */
const MAX_JOB_RETRIES = 3;

// ── Helpers ──────────────────────────────────────────────────────────────────

function isWorkerOnline(lastSeen: Date): boolean {
  const age = (Date.now() - new Date(lastSeen).getTime()) / 1000;
  return age < OFFLINE_THRESHOLD_SECONDS;
}

/** Mark workers that have missed heartbeats as offline (background sweep) */
async function sweepOfflineWorkers(): Promise<void> {
  const threshold = new Date(Date.now() - OFFLINE_THRESHOLD_SECONDS * 1000);
  await RegionalWorker.updateMany(
    { lastSeen: { $lt: threshold }, status: { $ne: "offline" } },
    { $set: { status: "offline" } }
  );
}

/**
 * Reset in_progress jobs whose worker has gone offline or which have been
 * stuck for longer than JOB_STUCK_THRESHOLD_MS.  Stuck jobs are either
 * re-queued (retryCount < MAX_JOB_RETRIES) or permanently failed.
 */
const JOB_STUCK_THRESHOLD_MS = 15 * 60 * 1000; // 15 minutes

async function sweepStuckJobs(): Promise<void> {
  const stuckThreshold = new Date(Date.now() - JOB_STUCK_THRESHOLD_MS);

  // Find jobs that have been in_progress for too long
  const stuckJobs = await WorkerJob.find({
    status: "in_progress",
    claimedAt: { $lt: stuckThreshold },
  }).lean();

  if (stuckJobs.length === 0) return;

  const toRetry: string[] = [];
  const toFail: string[] = [];

  for (const job of stuckJobs) {
    if ((job.retryCount ?? 0) < MAX_JOB_RETRIES - 1) {
      toRetry.push(job._id as unknown as string);
    } else {
      toFail.push(job._id as unknown as string);
    }
  }

  if (toRetry.length > 0) {
    await WorkerJob.updateMany(
      { _id: { $in: toRetry } },
      {
        $set: { status: "pending", workerId: null, claimedAt: null },
        $inc: { retryCount: 1 },
      }
    );
    console.log(`[Workers] Re-queued ${toRetry.length} stuck job(s) for retry`);
  }

  if (toFail.length > 0) {
    await WorkerJob.updateMany(
      { _id: { $in: toFail } },
      {
        $set: {
          status: "failed",
          completedAt: new Date(),
          error: "Job timed out — worker did not report a result within the deadline",
        },
      }
    );
    console.log(`[Workers] Permanently failed ${toFail.length} stuck job(s) (max retries exceeded)`);
  }
}

// Run sweeps every 30 seconds
setInterval(async () => {
  await sweepOfflineWorkers();
  await sweepStuckJobs();
}, 30_000);

/**
 * After a worker is deleted, check if any workers remain for that region.
 * If the region is now empty (no registered workers at all), remove it from
 * every Flow's `regions` array so it no longer appears in location filters
 * or the "Run in Region" dropdown.
 *
 * NOTE: Execution records, StepResults, and screenshot metadata are intentionally
 * NOT touched — historical data is preserved until the normal retention policy
 * expires it.
 */
async function pruneRegionFromFlows(region: string): Promise<void> {
  const remaining = await RegionalWorker.countDocuments({ region });
  if (remaining > 0) return; // other workers still serve this region — nothing to do

  const result = await FlowModel.updateMany(
    { regions: region },
    { $pull: { regions: region } }
  );

  if (result.modifiedCount > 0) {
    // If any flow now has an empty regions array, disable multiRegionEnabled
    await FlowModel.updateMany(
      { regions: { $size: 0 }, multiRegionEnabled: true },
      { $set: { multiRegionEnabled: false } }
    );
    console.log(
      `[Workers] Region "${region}" removed — pruned from ${result.modifiedCount} flow(s). ` +
      `Execution history and screenshots are preserved.`
    );
  }
}

// ── Route registration ────────────────────────────────────────────────────────

export function registerWorkerRoutes(app: Express): void {

  // ── POST /worker/register ─────────────────────────────────────────────────
  /**
   * Called by a worker on startup.
   * Creates or updates the worker record and returns its assigned workerId.
   */
  app.post("/worker/register", async (req: Request, res: Response) => {
    try {
      const { workerName, region, capabilities, timezone } = req.body as {
        workerName?: string;
        region?: string;
        capabilities?: { browser?: boolean; api?: boolean; maxConcurrency?: number };
        /** IANA timezone string from the worker host, e.g. "Asia/Kolkata" */
        timezone?: string;
      };

      if (!workerName || !region) {
        return res
          .status(400)
          .json({ error: "workerName and region are required" });
      }

      // Validate timezone if provided — reject obviously invalid values
      const resolvedTimezone = (() => {
        if (!timezone) return null;
        try {
          // Intl.DateTimeFormat throws RangeError for invalid timezones
          Intl.DateTimeFormat(undefined, { timeZone: timezone });
          return timezone;
        } catch {
          return null;
        }
      })();

      // Look up the most recently active record for this worker identity.
      // Sorting by lastSeen desc handles the edge case where legacy duplicate
      // records exist — we pick the "freshest" one and reuse its stable ID.
      const existing = await RegionalWorker.findOne(
        { workerName, region },
        null,
        { sort: { lastSeen: -1 } }
      );

      const workerId = existing?.workerId ?? randomUUID();

      if (existing) {
        // Worker is reconnecting after a restart / cold sleep — reuse the same ID
        existing.status = "online";
        existing.currentLoad = 0;
        existing.lastSeen = new Date();
        existing.capabilities = {
          browser: capabilities?.browser ?? true,
          api: capabilities?.api ?? true,
          maxConcurrency: capabilities?.maxConcurrency ?? 5,
        };
        if (resolvedTimezone !== undefined) existing.timezone = resolvedTimezone;
        await existing.save();

        // Clean up any other stale records for this identity (legacy duplicates)
        await RegionalWorker.updateMany(
          { workerName, region, workerId: { $ne: workerId }, status: { $ne: "offline" } },
          { $set: { status: "offline" } }
        );

        console.log(
          `[Workers] Re-registered worker "${workerName}" (${workerId}) in region "${region}" — stable ID reused` +
          (resolvedTimezone ? ` timezone="${resolvedTimezone}"` : "")
        );
      } else {
        // First-time registration — create a new record
        await RegionalWorker.create({
          workerId,
          workerName,
          region,
          status: "online",
          currentLoad: 0,
          capabilities: {
            browser: capabilities?.browser ?? true,
            api: capabilities?.api ?? true,
            maxConcurrency: capabilities?.maxConcurrency ?? 5,
          },
          lastSeen: new Date(),
          registeredAt: new Date(),
          pollInterval: DEFAULT_POLL_INTERVAL,
          timezone: resolvedTimezone,
        });

        console.log(
          `[Workers] Registered new worker "${workerName}" (${workerId}) in region "${region}"` +
          (resolvedTimezone ? ` timezone="${resolvedTimezone}"` : "")
        );
      }

      // Honour any dashboard-set pollInterval override; fall back to default
      const effectivePollInterval =
        existing?.desiredConfig?.pollInterval ?? DEFAULT_POLL_INTERVAL;

      return res.status(201).json({
        workerId,
        pollInterval: effectivePollInterval,
        message: "registered",
      });
    } catch (err: any) {
      console.error("[Workers] Register error:", err);
      return res.status(500).json({ error: "Failed to register worker" });
    }
  });

  // ── POST /worker/heartbeat ────────────────────────────────────────────────
  /**
   * Periodic heartbeat.
   * Updates lastSeen and status.  Returns valid: false if workerId unknown
   * so the worker knows to re-register.
   */
  app.post("/worker/heartbeat", async (req: Request, res: Response) => {
    try {
      const { workerId, status, current_load, lastSeen } = req.body as {
        workerId?: string;
        status?: string;
        current_load?: number;
        lastSeen?: string;
      };

      if (!workerId) {
        return res.status(400).json({ valid: false, message: "workerId required" });
      }

      const worker = await RegionalWorker.findOne({ workerId });
      if (!worker) {
        return res.json({ valid: false, message: "worker_id not found — please re-register" });
      }

      // Worker sends: 'online' | 'idle' | 'busy' | 'starting'
      // DB model allows: 'online' | 'offline' | 'busy'
      // Map 'idle' / 'starting' → 'online' so the worker is not shown as offline
      const mappedStatus: "online" | "offline" | "busy" =
        status === "busy" ? "busy" :
        status === "offline" ? "offline" :
        "online"; // covers 'online', 'idle', 'starting', undefined

      worker.lastSeen = new Date();
      worker.status = mappedStatus as "online" | "offline" | "busy";
      worker.currentLoad = current_load ?? worker.currentLoad;
      await worker.save();

      return res.json({ valid: true, workerId });
    } catch (err) {
      console.error("[Workers] Heartbeat error:", err);
      return res.status(500).json({ valid: false, message: "Internal error" });
    }
  });

  // ── GET /worker/job ───────────────────────────────────────────────────────
  /**
   * Pull-model job dispatch.
   * The worker sends its workerId + region + current_concurrency.
   * We atomically claim the oldest pending job for that region.
   *
   * Returns: { job_id, flow } or { job_id: null } when queue is empty.
   */
  app.get("/worker/job", async (req: Request, res: Response) => {
    try {
      const { worker_id, region, current_concurrency } = req.query as {
        worker_id?: string;
        region?: string;
        current_concurrency?: string;
      };

      if (!worker_id) {
        return res.status(400).json({ error: "worker_id is required" });
      }

      // Verify worker exists and is valid
      const worker = await RegionalWorker.findOne({ workerId: worker_id });
      if (!worker) {
        return res.status(401).json({ error: "Unknown worker — please re-register" });
      }

      // Respect concurrency limit reported by worker
      const concurrency = parseInt(current_concurrency ?? "0", 10);
      const maxConcurrency = worker.capabilities.maxConcurrency ?? 5;
      if (concurrency >= maxConcurrency) {
        return res.json({ job_id: null, reason: "at_capacity" });
      }

      const workerRegion = region ?? worker.region;

      // Atomically claim the oldest pending job for this region
      // findOneAndUpdate with { new: true } is the atomic "claim" operation
      const job = await WorkerJob.findOneAndUpdate(
        {
          region: workerRegion,
          status: "pending",
          retryCount: { $lt: MAX_JOB_RETRIES },
        },
        {
          $set: {
            status: "in_progress",
            workerId: worker_id,
            claimedAt: new Date(),
          },
        },
        { sort: { createdAt: 1 }, new: true }
      );

      if (!job) {
        return res.json({ job_id: null });
      }

      // Fetch the flow definition to send to the worker
      const flow = await FlowModel.findById(job.flowId);
      if (!flow) {
        // Flow deleted — mark job failed and try next
        await WorkerJob.updateOne(
          { _id: job._id },
          { $set: { status: "failed", error: "Flow not found", completedAt: new Date() } }
        );
        return res.json({ job_id: null });
      }

      // Update worker status to busy
      await RegionalWorker.updateOne(
        { workerId: worker_id },
        { $set: { status: "busy", lastSeen: new Date() } }
      );

      console.log(
        `[Workers] Job ${job.id} dispatched to worker "${worker_id}" (region: ${workerRegion})`
      );

      // Build config delta — only include fields the worker should update
      const dc = worker.desiredConfig ?? {};
      const configDelta: Record<string, number> = {};
      if (dc.maxConcurrency != null) configDelta.maxConcurrency = dc.maxConcurrency;
      if (dc.pollInterval    != null) configDelta.pollInterval   = dc.pollInterval;
      if (dc.jobTimeoutMs    != null) configDelta.jobTimeoutMs   = dc.jobTimeoutMs;
      if (dc.heartbeatInterval != null) configDelta.heartbeatInterval = dc.heartbeatInterval;

      return res.json({
        job_id: job.id,
        timeout_ms: dc.jobTimeoutMs ?? 120_000,
        flow: {
          id: flow.id,
          name: flow.name,
          type: flow.type,
          steps: flow.steps,
          apiConfig: flow.apiConfig,
          browsers: flow.browsers,
        },
        ...(Object.keys(configDelta).length > 0 ? { config: configDelta } : {}),
      });
    } catch (err) {
      console.error("[Workers] Job poll error:", err);
      return res.status(500).json({ error: "Failed to poll for jobs" });
    }
  });

  // ── POST /worker/result ───────────────────────────────────────────────────
  /**
   * Worker submits the execution result after running a flow.
   */
  app.post("/worker/result", async (req: Request, res: Response) => {
    try {
      const {
        job_id,
        worker_id,
        region,
        status,
        // Worker sends duration_ms; tolerate legacy "duration" field too
        duration_ms,
        duration,
        step_results,
        metrics,
        // Worker sends error_message; tolerate legacy "error" field too
        error_message,
        error,
      } = req.body as {
        job_id?: string;
        worker_id?: string;
        region?: string;
        status?: string;
        duration_ms?: number;
        duration?: number;
        step_results?: any[];
        metrics?: { responseTime?: number; loadTime?: number };
        error_message?: string;
        error?: string;
      };

      // Normalise fields — prefer the canonical names
      const effectiveDuration = duration_ms ?? duration ?? null;
      const effectiveError = error_message ?? error ?? null;

      if (!job_id || !worker_id) {
        return res.status(400).json({ error: "job_id and worker_id are required" });
      }

      const mappedStatus =
        status === "success"
          ? "success"
          : status === "timeout"
          ? "timeout"
          : "failed";

      const updated = await WorkerJob.findOneAndUpdate(
        { _id: job_id, workerId: worker_id },
        {
          $set: {
            status: mappedStatus,
            completedAt: new Date(),
            durationMs: effectiveDuration,
            stepResults: step_results ?? [],
            error: effectiveError,
            metrics: {
              responseTime: metrics?.responseTime ?? null,
              loadTime: metrics?.loadTime ?? null,
            },
          },
        },
        { new: true }
      );

      if (!updated) {
        return res
          .status(404)
          .json({ error: "Job not found or not owned by this worker" });
      }

      // Mark worker back to online/idle
      await RegionalWorker.updateOne(
        { workerId: worker_id },
        { $set: { status: "online", lastSeen: new Date() } }
      );

      // ── Write-back: create a region-tagged Execution + StepResult records ──
      // so the result appears in the main dashboard execution timeline with
      // full step drill-down and screenshots.
      try {
        const job = updated;
        const executionStatus = mappedStatus === "success" ? "success" : "failed";
        const startedAt = job.claimedAt ?? new Date(Date.now() - (effectiveDuration ?? 0));
        const executionId = `exec_worker_${job_id}_${Date.now()}`;

        await ExecutionModel.create({
          _id: executionId,
          flowId: job.flowId,
          flowVersion: 1,
          status: executionStatus,
          startedAt,
          completedAt: new Date(),
          totalDuration: effectiveDuration,
          error: effectiveError,
          region: job.region,
          source: "worker",
        });

        // Create StepResult records so the timeline drill-down shows steps
        if (Array.isArray(step_results) && step_results.length > 0) {
          const stepDocs = step_results.map((sr: any, idx: number) => {
            // screenshot_metadata contains the Azure Blob key uploaded directly
            // by the worker. The server's signed-URL endpoint and ScreenshotImage
            // component use it identically to screenshots from the main runner.
            // null when Azure Blob is not configured on the worker.
            const screenshotMetadata = sr.screenshot_metadata ?? null;

            return {
              _id: `step_worker_${executionId}_${idx}_${Date.now()}`,
              executionId,
              stepId: `step_${sr.step_index ?? idx}`,
              stepIndex: sr.step_index ?? idx,
              action: sr.action ?? "unknown",
              status: sr.status === "success" ? "success" : "failed",
              startedAt: sr.start_time ? new Date(sr.start_time) : startedAt,
              completedAt: sr.end_time ? new Date(sr.end_time) : new Date(),
              responseTime: sr.duration_ms ?? null,
              error: sr.error_message ?? sr.error ?? null,
              pageUrl: sr.page_url ?? null,
              httpStatus: sr.http_status ?? null,
              screenshotPath: null,       // worker has no local file path on the server
              screenshotMetadata,         // Azure Blob key — used by signed-URL viewer
              selector: sr.selector ?? null,
              value: sr.value ?? null,
              url: sr.url ?? null,
              assetTimings: Array.isArray(sr.assets)
                ? sr.assets.map((a: any) => ({ url: a.url, durationMs: a.durationMs ?? a.duration ?? 0 }))
                : null,
              failedRequests: Array.isArray(sr.failed_assets)
                ? sr.failed_assets.map((a: any) => ({ url: a.url, status: a.status ?? null }))
                : null,
              consoleLogs: Array.isArray(sr.console_logs)
                ? sr.console_logs.map((l: any) => ({ type: l.type, message: l.text ?? l.message ?? "" }))
                : null,
            };
          });
          await StepResultModel.insertMany(stepDocs);
        }
      } catch (writeBackErr) {
        // Non-critical — don't fail the result submission
        console.warn("[Workers] Execution write-back failed:", writeBackErr);
      }

      console.log(
        `[Workers] Result received for job ${job_id} → ${mappedStatus} (${duration}ms)`
      );

      return res.json({ success: true, jobId: job_id, status: mappedStatus });
    } catch (err) {
      console.error("[Workers] Result upload error:", err);
      return res.status(500).json({ error: "Failed to save result" });
    }
  });

  // ── POST /worker/upload ───────────────────────────────────────────────────
  /**
   * Worker uploads a base64-encoded screenshot.
   * Stores in Azure Blob Storage if configured, otherwise acknowledges without storing.
   */
  app.post("/worker/upload", async (req: Request, res: Response) => {
    try {
      const { job_id, worker_id, screenshot_name, image_data } = req.body as {
        job_id?: string;
        worker_id?: string;
        screenshot_name?: string;
        image_data?: string; // base64
      };

      if (!job_id || !screenshot_name || !image_data) {
        return res
          .status(400)
          .json({ error: "job_id, screenshot_name, and image_data are required" });
      }

      if (!isMinIOConfigured()) {
        // Acknowledge without storing — screenshots are optional
        return res.json({
          success: true,
          stored: false,
          message: "Azure Blob Storage not configured — screenshot discarded",
        });
      }

      const minioClient = getMinIOClient();
      const buffer = Buffer.from(image_data, "base64");
      const key = `worker-screenshots/${job_id}/${screenshot_name}.png`;

      await minioClient.uploadScreenshotBuffer(buffer, key, "image/png");
      const url = await minioClient.getSignedUrl(key, 3600);

      console.log(`[Workers] Screenshot uploaded: ${key}`);

      return res.json({ success: true, stored: true, url, key });
    } catch (err) {
      console.error("[Workers] Screenshot upload error:", err);
      return res.status(500).json({ error: "Failed to upload screenshot" });
    }
  });

  // ── GET /api/workers ──────────────────────────────────────────────────────
  /**
   * Dashboard endpoint — list all registered workers with live status.
   */
  app.get("/api/workers", async (_req: Request, res: Response) => {
    try {
      await sweepOfflineWorkers();

      const workers = await RegionalWorker.find().sort({ region: 1, workerName: 1 });

      // Group by region for the UI map
      const regionMap: Record<
        string,
        { region: string; workerCount: number; onlineCount: number; status: string }
      > = {};

      for (const w of workers) {
        if (!regionMap[w.region]) {
          regionMap[w.region] = {
            region: w.region,
            workerCount: 0,
            onlineCount: 0,
            status: "offline",
          };
        }
        regionMap[w.region].workerCount++;
        if (w.status !== "offline") {
          regionMap[w.region].onlineCount++;
        }
      }

      // A region is "online" if at least 1 worker is active
      for (const r of Object.values(regionMap)) {
        r.status = r.onlineCount > 0 ? "online" : "offline";
      }

      const onlineWorkers = workers.filter((w) => w.status === "online").length;
      const busyWorkers   = workers.filter((w) => w.status === "busy").length;

      return res.json({
        workers: workers.map((w) => w.toJSON()),
        regions: Object.values(regionMap),
        totalWorkers: workers.length,
        onlineWorkers: onlineWorkers + busyWorkers,  // "online" means not-offline in UI
        busyWorkers,
      });
    } catch (err) {
      console.error("[Workers] List error:", err);
      return res.status(500).json({ error: "Failed to list workers" });
    }
  });

  // ── GET /api/workers/regions ──────────────────────────────────────────────
  /**
   * Returns all known regions with their live status.
   * Online regions (workers with recent heartbeats) are selectable.
   * Offline regions are shown as disabled so existing flow configs
   * remain visible even when no workers are currently running.
   */
  app.get("/api/workers/regions", async (_req: Request, res: Response) => {
    try {
      await sweepOfflineWorkers();

      // Fetch ALL workers (online + offline) so we show the full region list
      const allWorkers = await RegionalWorker.find();

      // Group by region
      const regionMap = new Map<string, { workerCount: number; onlineCount: number }>();
      for (const w of allWorkers) {
        if (!regionMap.has(w.region)) {
          regionMap.set(w.region, { workerCount: 0, onlineCount: 0 });
        }
        const entry = regionMap.get(w.region)!;
        entry.workerCount++;
        if (w.status !== "offline") entry.onlineCount++;
      }

      const regions = Array.from(regionMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([region, { workerCount, onlineCount }]) => ({
          region,
          workerCount,
          onlineWorkerCount: onlineCount,
          status: onlineCount > 0 ? "online" : "offline",
        }));

      return res.json({ regions });
    } catch (err) {
      console.error("[Workers] Regions error:", err);
      return res.status(500).json({ error: "Failed to fetch regions" });
    }
  });

  // ── GET /api/workers/:workerId/jobs ───────────────────────────────────────
  /**
   * Returns recent jobs assigned to a specific worker.
   */
  app.get("/api/workers/:workerId/jobs", async (req: Request, res: Response) => {
    try {
      const jobs = await WorkerJob.find({ workerId: req.params.workerId })
        .sort({ createdAt: -1 })
        .limit(50);
      return res.json(jobs);
    } catch (err) {
      return res.status(500).json({ error: "Failed to fetch worker jobs" });
    }
  });

  // ── POST /api/flows/:flowId/run-region ──────────────────────────────────
  /**
   * Manually dispatch a flow to a specific region (or all regions).
   * Body: { region: "ap-south-1" | "all" }
   */
  app.post("/api/flows/:flowId/run-region", async (req: Request, res: Response) => {
    try {
      const { flowId } = req.params;
      const { region } = req.body as { region?: string };

      if (!region) {
        return res.status(400).json({ error: "region is required (use \"all\" for all regions)" });
      }

      const flow = await FlowModel.findById(flowId);
      if (!flow) {
        return res.status(404).json({ error: "Flow not found" });
      }

      let targetRegions: string[] = [];

      if (region === "all") {
        // Use configured regions, or fall back to all online workers
        if (flow.regions && flow.regions.length > 0) {
          targetRegions = flow.regions;
        } else {
          const onlineWorkers = await RegionalWorker.find({ status: { $ne: "offline" } }).distinct("region");
          targetRegions = onlineWorkers;
        }
      } else {
        targetRegions = [region];
      }

      if (targetRegions.length === 0) {
        return res.status(422).json({ error: "No online workers available for the selected region(s)" });
      }

      const jobs = await WorkerJob.insertMany(
        targetRegions.map((r) => ({
          flowId,
          region: r,
          status: "pending",
          workerId: null,
          claimedAt: null,
          completedAt: null,
          durationMs: null,
          stepResults: [],
          error: null,
          metrics: { responseTime: null, loadTime: null },
          retryCount: 0,
          createdAt: new Date(),
        }))
      );

      console.log(
        `[Workers] Manual dispatch: ${jobs.length} job(s) for flow "${flow.name}" → [${targetRegions.join(", ")}]`
      );

      return res.status(201).json({
        dispatched: jobs.length,
        regions: targetRegions,
        jobIds: jobs.map((j: any) => j._id),
      });
    } catch (err) {
      console.error("[Workers] Manual run-region error:", err);
      return res.status(500).json({ error: "Failed to dispatch regional jobs" });
    }
  });

  // ── PATCH /api/workers/:workerId/config ──────────────────────────────────────
  /**
   * Update desired config for a worker.
   * The new values are stored in desiredConfig and sent to the worker on its next
   * job poll, so it can apply them live without a restart.
   * Body: { maxConcurrency?, pollInterval?, jobTimeoutMs?, heartbeatInterval? }
   */
  app.patch("/api/workers/:workerId/config", async (req: Request, res: Response) => {
    try {
      const { workerId } = req.params;
      const { maxConcurrency, pollInterval, jobTimeoutMs, heartbeatInterval } = req.body as {
        maxConcurrency?: number;
        pollInterval?: number;
        jobTimeoutMs?: number;
        heartbeatInterval?: number;
      };

      const worker = await RegionalWorker.findOne({ workerId });
      if (!worker) {
        return res.status(404).json({ error: "Worker not found" });
      }

      const update: Record<string, any> = {};
      if (maxConcurrency    != null) update["desiredConfig.maxConcurrency"]    = Math.max(1, Math.min(50, maxConcurrency));
      if (pollInterval      != null) update["desiredConfig.pollInterval"]      = Math.max(1, Math.min(60, pollInterval));
      if (jobTimeoutMs      != null) update["desiredConfig.jobTimeoutMs"]      = Math.max(10_000, Math.min(600_000, jobTimeoutMs));
      if (heartbeatInterval != null) update["desiredConfig.heartbeatInterval"] = Math.max(5, Math.min(120, heartbeatInterval));

      if (Object.keys(update).length === 0) {
        return res.status(400).json({ error: "No valid config fields provided" });
      }

      // Also update capabilities.maxConcurrency so the poll capacity check is correct
      if (maxConcurrency != null) {
        update["capabilities.maxConcurrency"] = update["desiredConfig.maxConcurrency"];
      }
      if (pollInterval != null) {
        update["pollInterval"] = update["desiredConfig.pollInterval"];
      }

      await RegionalWorker.updateOne({ workerId }, { $set: update });

      console.log(`[Workers] Config updated for worker "${worker.workerName}" (${workerId}):`, update);

      const updated = await RegionalWorker.findOne({ workerId });
      return res.json({ success: true, worker: updated?.toJSON() });
    } catch (err) {
      console.error("[Workers] Config update error:", err);
      return res.status(500).json({ error: "Failed to update worker config" });
    }
  });

  // ── DELETE /api/workers/offline ──────────────────────────────────────────────────────
  /**
   * Bulk-delete all workers currently marked offline.
   * Clears up stale registration records from previous runs.
   * MUST be registered before /:workerId to avoid route shadowing.
   */
  app.delete("/api/workers/offline", async (_req: Request, res: Response) => {
    try {
      const offlineWorkers = await RegionalWorker.find(
        { status: "offline" },
        { workerId: 1, workerName: 1, region: 1 }
      );

      if (offlineWorkers.length === 0) {
        return res.json({ deleted: 0, workers: [] });
      }

      const snapshot = offlineWorkers.map((w) => ({
        workerId: w.workerId,
        workerName: w.workerName,
        region: w.region,
      }));

      await RegionalWorker.deleteMany({ status: "offline" });

      // For each distinct region that had offline workers, prune it from flows
      // if no remaining workers serve that region. History & screenshots are preserved.
      const deletedRegions = [...new Set(snapshot.map((w) => w.region))];
      await Promise.all(deletedRegions.map((r) => pruneRegionFromFlows(r)));

      console.log(`[Workers] Bulk-deleted ${snapshot.length} offline worker(s)`);
      return res.json({ deleted: snapshot.length, workers: snapshot });
    } catch (err) {
      console.error("[Workers] Bulk-delete offline error:", err);
      return res.status(500).json({ error: "Failed to delete offline workers" });
    }
  });

  // ── DELETE /api/workers/:workerId ──────────────────────────────────────────────────
  /**
   * Delete a single worker record by workerId.
   *
   * Safety rules:
   *  - Online / busy workers are blocked by default.
   *  - Pass ?force=true to override (for orphaned records where the process is dead).
   *  - Pending jobs for the worker's region are NOT deleted — they will be
   *    picked up by another worker in the same region.
   */
  app.delete("/api/workers/:workerId", async (req: Request, res: Response) => {
    try {
      const { workerId } = req.params;
      const force = req.query.force === "true";

      const worker = await RegionalWorker.findOne({ workerId });
      if (!worker) {
        return res.status(404).json({ error: "Worker not found" });
      }

      if (!force && worker.status !== "offline") {
        return res.status(409).json({
          error:
            `Worker "${worker.workerName}" is currently ${worker.status}. ` +
            `Stop the worker process first, or use force-delete to remove it anyway.`,
          status: worker.status,
          workerName: worker.workerName,
        });
      }

      const { workerName, region, status } = worker;
      await RegionalWorker.deleteOne({ workerId });

      // If this was the last worker for the region, remove that region from
      // all flow location filters. Execution history & screenshots are preserved.
      await pruneRegionFromFlows(region);

      console.log(
        `[Workers] Deleted "${workerName}" (${workerId}) ` +
          `[region: ${region}, was: ${status}${
            force && status !== "offline" ? " — force" : ""
          }]`
      );

      return res.json({ deleted: true, workerId, workerName, region });
    } catch (err) {
      console.error("[Workers] Delete error:", err);
      return res.status(500).json({ error: "Failed to delete worker" });
    }
  });

  // ── GET /api/executions/by-region ─────────────────────────────────────────
  /**
   * Returns executions filtered by region (for location filter UI).
   */
  app.get("/api/executions/by-region", async (req: Request, res: Response) => {
    try {
      const { flowId, region, limit = "50" } = req.query as {
        flowId?: string;
        region?: string;
        limit?: string;
      };

      const query: Record<string, any> = {};
      if (flowId) query.flowId = flowId;
      if (region && region !== "all") query.region = region;

      const executions = await ExecutionModel.find(query)
        .sort({ startedAt: -1 })
        .limit(parseInt(limit, 10))
        .lean();

      return res.json(executions);
    } catch (err) {
      console.error("[Workers] Executions by-region error:", err);
      return res.status(500).json({ error: "Failed to fetch regional executions" });
    }
  });

  // ── GET /api/flows/:flowId/executions-by-region ───────────────────────────
  /**
   * Per-flow regional execution history used by the RegionView tab.
   * Query params: region (required), limit (default 10)
   */
  app.get("/api/flows/:flowId/executions-by-region", async (req: Request, res: Response) => {
    try {
      const { flowId } = req.params;
      const region = req.query.region as string | undefined;
      const limit = Math.min(50, parseInt((req.query.limit as string) ?? "10", 10));

      if (!region) {
        return res.status(400).json({ error: "region query param is required" });
      }

      const query: Record<string, any> = { flowId };
      if (region !== "all") query.region = region;

      // Try Execution records first (written back by workers), fall back to
      // WorkerJob records for jobs that completed but write-back failed.
      const executions = await ExecutionModel.find(query)
        .sort({ startedAt: -1 })
        .limit(limit)
        .lean();

      if (executions.length > 0) {
        return res.json(
          executions.map((e) => ({
            _id: e._id,
            flowId: e.flowId,
            region: (e as any).region ?? region,
            status: e.status,
            startedAt: e.startedAt,
            completedAt: e.completedAt,
            durationMs: e.totalDuration,
            error: e.error,
          }))
        );
      }

      // Fallback: query WorkerJob table directly
      const jobs = await WorkerJob.find({ flowId, region, status: { $in: ["success", "failed", "timeout"] } })
        .sort({ completedAt: -1 })
        .limit(limit)
        .lean();

      return res.json(
        jobs.map((j) => ({
          _id: j._id,
          flowId: j.flowId,
          region: j.region,
          status: j.status,
          startedAt: j.claimedAt ?? j.createdAt,
          completedAt: j.completedAt,
          durationMs: j.durationMs,
          error: j.error,
        }))
      );
    } catch (err) {
      console.error("[Workers] Flow executions-by-region error:", err);
      return res.status(500).json({ error: "Failed to fetch regional executions" });
    }
  });

  // ── GET /api/flows/:flowId/region-results ─────────────────────────────────
  /**
   * Returns per-region execution results for a flow (used by dashboard cards).
   */
  app.get("/api/flows/:flowId/region-results", async (req: Request, res: Response) => {
    try {
      const { flowId } = req.params;
      const limit = parseInt((req.query.limit as string) ?? "10", 10);

      // Aggregate latest result per region for this flow
      const results = await WorkerJob.aggregate([
        { $match: { flowId, status: { $in: ["success", "failed", "timeout"] } } },
        { $sort: { completedAt: -1 } },
        {
          $group: {
            _id: "$region",
            latestJobId: { $first: "$_id" },
            latestStatus: { $first: "$status" },
            latestDurationMs: { $first: "$durationMs" },
            latestResponseTime: { $first: "$metrics.responseTime" },
            latestLoadTime: { $first: "$metrics.loadTime" },
            latestCompletedAt: { $first: "$completedAt" },
            successCount: {
              $sum: { $cond: [{ $eq: ["$status", "success"] }, 1, 0] },
            },
            totalCount: { $sum: 1 },
          },
        },
        {
          $project: {
            region: "$_id",
            _id: 0,
            latestJobId: 1,
            latestStatus: 1,
            latestDurationMs: 1,
            latestResponseTime: 1,
            latestLoadTime: 1,
            latestCompletedAt: 1,
            successRate: {
              $multiply: [
                { $divide: ["$successCount", "$totalCount"] },
                100,
              ],
            },
            totalRuns: "$totalCount",
          },
        },
        { $sort: { region: 1 } },
        { $limit: limit },
      ]);

      return res.json({ flowId, regionResults: results });
    } catch (err) {
      console.error("[Workers] Region results error:", err);
      return res.status(500).json({ error: "Failed to fetch region results" });
    }
  });

  // ── GET /api/flows/:flowId/region-trends ──────────────────────────────────
  /**
   * Returns per-region daily average duration for the last 14 days.
   * Shape: { flowId, regions: string[], trends: Array<{ date: string, [region]: number }> }
   */
  app.get("/api/flows/:flowId/region-trends", async (req: Request, res: Response) => {
    try {
      const { flowId } = req.params;
      const days = Math.min(30, parseInt((req.query.days as string) ?? "14", 10));
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

      const raw = await WorkerJob.aggregate([
        {
          $match: {
            flowId,
            status: { $in: ["success", "failed", "timeout"] },
            completedAt: { $gte: since },
          },
        },
        {
          $group: {
            _id: {
              region: "$region",
              date: {
                $dateToString: { format: "%Y-%m-%d", date: "$completedAt" },
              },
            },
            avgDuration: { $avg: "$durationMs" },
            count: { $sum: 1 },
          },
        },
        { $sort: { "_id.date": 1 } },
      ]);

      // Build date-keyed pivot: { [date]: { [region]: avgMs } }
      const pivot: Record<string, Record<string, number>> = {};
      const regionSet = new Set<string>();

      for (const row of raw) {
        const { date, region } = row._id as { date: string; region: string };
        if (!pivot[date]) pivot[date] = {};
        pivot[date][region] = Math.round(row.avgDuration ?? 0);
        regionSet.add(region);
      }

      const regions = Array.from(regionSet).sort();
      const trends = Object.entries(pivot)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, regionMap]) => ({ date, ...regionMap }));

      return res.json({ flowId, regions, trends });
    } catch (err) {
      console.error("[Workers] Region trends error:", err);
      return res.status(500).json({ error: "Failed to fetch region trends" });
    }
  });

  // ── GET /api/flows/:flowId/step-performance ──────────────────────────────────
  /**
   * Returns per-step average duration and fail rate for a flow (optionally
   * scoped to one region). Used by the Performance Bottlenecks panel.
   *
   * Query params:
   *   region  — filter to a specific region slug (optional)
   *   limit   — max steps returned, sorted by avg duration desc (default 8)
   *   days    — look-back window in days (default 14, max 60)
   *
   * Response shape:
   *   { flowId, region, steps: Array<{ stepIndex, action, avgDurationMs,
   *     maxDurationMs, totalRuns, failCount, failRate }> }
   */
  app.get("/api/flows/:flowId/step-performance", async (req: Request, res: Response) => {
    try {
      const { flowId } = req.params;
      const region = (req.query.region as string) || null;
      const limit = Math.min(20, parseInt((req.query.limit as string) ?? "8", 10));
      const days = Math.min(60, parseInt((req.query.days as string) ?? "14", 10));
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

      const match: Record<string, any> = {
        flowId,
        status: { $in: ["success", "failed", "timeout"] },
        completedAt: { $gte: since },
      };
      if (region) match.region = region;

      const raw = await WorkerJob.aggregate([
        { $match: match },
        // Only process jobs that actually have step results
        { $match: { "stepResults.0": { $exists: true } } },
        { $unwind: "$stepResults" },
        {
          $group: {
            _id: {
              step_index: "$stepResults.step_index",
              action: "$stepResults.action",
            },
            avgDurationMs: { $avg: "$stepResults.duration_ms" },
            maxDurationMs: { $max: "$stepResults.duration_ms" },
            totalRuns: { $sum: 1 },
            failCount: {
              $sum: {
                $cond: [{ $eq: ["$stepResults.status", "failed"] }, 1, 0],
              },
            },
          },
        },
        {
          $project: {
            _id: 0,
            stepIndex: "$_id.step_index",
            action: "$_id.action",
            avgDurationMs: { $round: ["$avgDurationMs", 0] },
            maxDurationMs: 1,
            totalRuns: 1,
            failCount: 1,
            failRate: {
              $round: [
                {
                  $multiply: [
                    { $divide: ["$failCount", "$totalRuns"] },
                    100,
                  ],
                },
                1,
              ],
            },
          },
        },
        { $sort: { avgDurationMs: -1 } },
        { $limit: limit },
      ]);

      return res.json({ flowId, region: region ?? "all", steps: raw });
    } catch (err) {
      console.error("[Workers] Step performance error:", err);
      return res.status(500).json({ error: "Failed to fetch step performance" });
    }
  });
}
