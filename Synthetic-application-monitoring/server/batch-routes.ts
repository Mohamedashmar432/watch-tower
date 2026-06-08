import type { Express } from "express";
import { randomUUID, timingSafeEqual } from "crypto";
import cronParserPkg from "cron-parser";

import { BatchMonitor } from "./models/BatchMonitor.js";
import { BatchExecution } from "./models/BatchExecution.js";
import { dispatchBatchAlert } from "./batch-alerter.js";

const CronExpressionParser = (cronParserPkg as any).CronExpressionParser ?? cronParserPkg;

// ─── Auth helper ─────────────────────────────────────────────────────────────

async function getMonitorBySlug(
  slug: string,
  secret: string | undefined,
  res: any
) {
  const monitor = await BatchMonitor.findOne({ slug });
  if (!monitor) {
    res.status(404).json({ error: "Monitor not found" });
    return null;
  }
  // Constant-time comparison prevents timing-based secret enumeration
  const secretMatch =
    secret &&
    monitor.heartbeatSecret.length === secret.length &&
    timingSafeEqual(Buffer.from(monitor.heartbeatSecret), Buffer.from(secret));
  if (!secretMatch) {
    res.status(401).json({ error: "Invalid heartbeat secret" });
    return null;
  }
  return monitor;
}

/** Validate a cron expression — returns error message or null if valid */
function validateCron(expr: string, timezone?: string): string | null {
  try {
    CronExpressionParser.parse(expr, { tz: timezone || "UTC" });
    return null;
  } catch (e: any) {
    return e?.message || "Invalid cron expression";
  }
}

// ─── Helper: resolve monitor by _id or slug ──────────────────────────────────

async function resolveMonitor(id: string) {
  const byId = await BatchMonitor.findById(id).catch(() => null);
  return byId ?? BatchMonitor.findOne({ slug: id });
}

// ─── Route registration ───────────────────────────────────────────────────────

export function registerBatchRoutes(app: Express) {
  // ── CRUD ────────────────────────────────────────────────────────────────────

  app.get("/api/batch-monitors", async (_req, res) => {
    try {
      const monitors = await BatchMonitor.find().sort({ createdAt: -1 });
      res.json(monitors);
    } catch {
      res.status(500).json({ error: "Failed to fetch monitors" });
    }
  });

  app.get("/api/batch-monitors/:id", async (req, res) => {
    try {
      // Support lookup by both _id and slug (watcher links use slug as the FK)
      const monitor =
        (await BatchMonitor.findById(req.params.id)) ??
        (await BatchMonitor.findOne({ slug: req.params.id }));
      if (!monitor) return res.status(404).json({ error: "Not found" });
      res.json(monitor);
    } catch {
      res.status(500).json({ error: "Failed to fetch monitor" });
    }
  });

  app.post("/api/batch-monitors", async (req, res) => {
    try {
      const { name, slug, cronExpression, timezone, expectedDurationSec, gracePeriodSec, alertChannels, projectName, tags, clientName } =
        req.body;
      if (!name || !slug || !cronExpression)
        return res.status(400).json({ error: "name, slug, cronExpression required" });

      // Validate cron expression before saving
      const cronError = validateCron(cronExpression, timezone);
      if (cronError) return res.status(400).json({ error: `Invalid cron expression: ${cronError}` });

      // Validate slug format (alphanumeric + hyphens, max 100 chars)
      if (!/^[a-z0-9-]{1,100}$/.test(slug))
        return res.status(400).json({ error: "Slug must be lowercase alphanumeric and hyphens only (max 100 chars)" });

      const existing = await BatchMonitor.findOne({ slug });
      if (existing) return res.status(409).json({ error: "Slug already in use" });

      const monitor = await BatchMonitor.create({
        name,
        slug,
        cronExpression,
        timezone: timezone || "UTC",
        expectedDurationSec: expectedDurationSec ?? 3600,
        gracePeriodSec: gracePeriodSec ?? 300,
        alertChannels: alertChannels ?? [],
        projectName: projectName || "Default",
        tags: Array.isArray(tags) ? tags : [],
        clientName: clientName || "Default Client",
      });
      res.status(201).json(monitor);
    } catch (err: any) {
      if (err.code === 11000) return res.status(409).json({ error: "Slug already in use" });
      res.status(500).json({ error: "Failed to create monitor" });
    }
  });

  app.patch("/api/batch-monitors/:id", async (req, res) => {
    try {
      const allowed = [
        "name", "cronExpression", "timezone", "expectedDurationSec",
        "gracePeriodSec", "alertChannels", "enabled", "projectName", "tags", "clientName",
      ];
      const patch: Record<string, any> = {};
      for (const k of allowed) if (req.body[k] !== undefined) patch[k] = req.body[k];

      // Validate updated cron expression if provided
      if (patch.cronExpression) {
        const cronError = validateCron(patch.cronExpression, patch.timezone);
        if (cronError) return res.status(400).json({ error: `Invalid cron expression: ${cronError}` });
      }

      // Support both _id and slug (edit links from watcher device detail use slug as id)
      let monitor = await BatchMonitor.findByIdAndUpdate(req.params.id, { $set: patch }, { new: true });
      if (!monitor) {
        monitor = await BatchMonitor.findOneAndUpdate({ slug: req.params.id }, { $set: patch }, { new: true });
      }
      if (!monitor) return res.status(404).json({ error: "Not found" });
      res.json(monitor);
    } catch {
      res.status(500).json({ error: "Failed to update monitor" });
    }
  });

  app.delete("/api/batch-monitors/:id", async (req, res) => {
    try {
      const monitor = await resolveMonitor(req.params.id);
      if (!monitor) return res.status(404).json({ error: "Not found" });
      await BatchMonitor.findByIdAndDelete(monitor.id);
      await BatchExecution.deleteMany({ monitorId: monitor.id });
      res.json({ deleted: true });
    } catch {
      res.status(500).json({ error: "Failed to delete monitor" });
    }
  });

  // ── Secret rotation ──────────────────────────────────────────────────────────

  app.post("/api/batch-monitors/:id/regenerate-secret", async (req, res) => {
    try {
      const monitor = await resolveMonitor(req.params.id);
      if (!monitor) return res.status(404).json({ error: "Not found" });
      const secret = randomUUID();
      const updated = await BatchMonitor.findByIdAndUpdate(
        monitor.id,
        { $set: { heartbeatSecret: secret } },
        { new: true }
      );
      res.json(updated);
    } catch {
      res.status(500).json({ error: "Failed to regenerate secret" });
    }
  });

  // ── Stats & executions ───────────────────────────────────────────────────────

  app.get("/api/batch-monitors/:id/stats", async (req, res) => {
    try {
      const monitor = await resolveMonitor(req.params.id);
      if (!monitor) return res.status(404).json({ error: "Not found" });

      const recent = await BatchExecution.find({ monitorId: monitor.id })
        .sort({ startedAt: -1 })
        .limit(100);

      const total     = recent.length;
      const succeeded = recent.filter((e) => e.status === "success").length;
      const delayed   = recent.filter((e) => e.status === "delayed").length;
      const missed    = recent.filter((e) => e.status === "missed").length;
      const durations = recent.filter((e) => e.durationMs != null).map((e) => e.durationMs!);
      const avgDuration = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null;
      // delayed jobs completed — count them toward uptime but flag separately
      const uptimePct = total > 0 ? Math.round(((succeeded + delayed) / total) * 1000) / 10 : null;

      let nextRun: string | null = null;
      try {
        const interval = CronExpressionParser.parse(monitor.cronExpression, {
          tz: monitor.timezone,
        });
        nextRun = interval.next().toDate().toISOString();
      } catch {
        nextRun = null;
      }

      res.json({ total, succeeded, delayed, missed, avgDuration, uptimePct, nextRun, recent });
    } catch {
      res.status(500).json({ error: "Failed to fetch stats" });
    }
  });

  app.get("/api/batch-monitors/:id/executions", async (req, res) => {
    try {
      const monitor = await resolveMonitor(req.params.id);
      if (!monitor) return res.status(404).json({ error: "Not found" });
      const limit = Math.min(parseInt(String(req.query.limit || "50")), 200);
      const executions = await BatchExecution.find({ monitorId: monitor.id })
        .sort({ startedAt: -1 })
        .limit(limit);
      res.json(executions);
    } catch {
      res.status(500).json({ error: "Failed to fetch executions" });
    }
  });

  // ── Heartbeat endpoints ──────────────────────────────────────────────────────

  app.post("/api/cron/:slug/start", async (req, res) => {
    try {
      const secret = (req.headers["x-heartbeat-secret"] as string) || req.body?.secret;
      const monitor = await getMonitorBySlug(req.params.slug, secret, res);
      if (!monitor) return;

      // Close any stale running executions and compute their durationMs
      const staleNow = new Date();
      const staleRunning = await BatchExecution.find({ monitorId: monitor.id, status: "running" });
      for (const stale of staleRunning) {
        const staleDuration = stale.startedAt
          ? staleNow.getTime() - new Date(stale.startedAt).getTime()
          : null;
        await BatchExecution.findByIdAndUpdate(stale.id, {
          $set: { status: "timeout", completedAt: staleNow, alertSentAt: staleNow, durationMs: staleDuration },
        });
      }

      const execution = await BatchExecution.create({
        monitorId: monitor.id,
        status: "running",
        startedAt: new Date(),
      });

      res.json({ ok: true, executionId: execution.id });
    } catch (err) {
      console.error("[Batch] /start error:", err);
      res.status(500).json({ error: "Internal error" });
    }
  });

  app.post("/api/cron/:slug/success", async (req, res) => {
    try {
      const secret = (req.headers["x-heartbeat-secret"] as string) || req.body?.secret;
      const monitor = await getMonitorBySlug(req.params.slug, secret, res);
      if (!monitor) return;

      const running = await BatchExecution.findOne({
        monitorId: monitor.id,
        status: "running",
      }).sort({ startedAt: -1 });

      const now = new Date();

      if (running) {
        const durationMs = running.startedAt ? now.getTime() - new Date(running.startedAt).getTime() : null;
        const isDelayed  = durationMs != null && durationMs > monitor.expectedDurationSec * 1_000;
        const finalStatus = isDelayed ? "delayed" : "success";
        const delayDetail = isDelayed
          ? `Job completed in ${Math.round(durationMs! / 1000)}s — expected ≤ ${monitor.expectedDurationSec}s (${Math.round((durationMs! - monitor.expectedDurationSec * 1_000) / 1000)}s over limit)`
          : null;

        await BatchExecution.findByIdAndUpdate(running.id, {
          $set: {
            status: finalStatus,
            completedAt: now,
            durationMs,
            ...(isDelayed ? { errorMessage: delayDetail, alertSentAt: now } : {}),
          },
        });

        if (isDelayed) {
          dispatchBatchAlert(monitor, "delayed", delayDetail!).catch(() => {});
        }

        return res.json({ ok: true, executionId: running.id, durationMs, delayed: isDelayed });
      }

      // No running execution — create combined success record (100ms dedup window)
      const recent = await BatchExecution.findOne({
        monitorId: monitor.id,
        status: "success",
        completedAt: { $gte: new Date(now.getTime() - 100) },
      });
      if (recent) return res.json({ ok: true, executionId: recent.id, durationMs: recent.durationMs });

      const execution = await BatchExecution.create({
        monitorId: monitor.id,
        status: "success",
        startedAt: now,
        completedAt: now,
        durationMs: 0,
      });
      res.json({ ok: true, executionId: execution.id, durationMs: 0 });
    } catch (err) {
      console.error("[Batch] /success error:", err);
      res.status(500).json({ error: "Internal error" });
    }
  });

  app.post("/api/cron/:slug/fail", async (req, res) => {
    try {
      const secret = (req.headers["x-heartbeat-secret"] as string) || req.body?.secret;
      const monitor = await getMonitorBySlug(req.params.slug, secret, res);
      if (!monitor) return;

      const errorMessage: string =
        req.body?.error || req.body?.message || "Job reported failure";

      const running = await BatchExecution.findOne({
        monitorId: monitor.id,
        status: "running",
      }).sort({ startedAt: -1 });

      const now = new Date();
      let executionId: string;

      if (running) {
        const durationMs = running.startedAt ? now.getTime() - new Date(running.startedAt).getTime() : null;
        await BatchExecution.findByIdAndUpdate(running.id, {
          $set: { status: "failed", completedAt: now, durationMs, errorMessage, alertSentAt: now },
        });
        executionId = running.id;
      } else {
        const execution = await BatchExecution.create({
          monitorId: monitor.id,
          status: "failed",
          startedAt: now,
          completedAt: now,
          durationMs: 0,
          errorMessage,
          alertSentAt: now,
        });
        executionId = execution.id;
      }

      // Fire alert
      dispatchBatchAlert(monitor, "failed", errorMessage).catch(() => {});

      res.json({ ok: true, executionId });
    } catch (err) {
      console.error("[Batch] /fail error:", err);
      res.status(500).json({ error: "Internal error" });
    }
  });
}
