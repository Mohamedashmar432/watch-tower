import type { Express, Request, Response } from "express";
import { randomUUID, createHmac, timingSafeEqual } from "crypto";
import fs from "fs";
import path from "path";
import { WatcherDevice, type IWatcherDevice } from "./models/WatcherDevice.js";
import { WatcherJob } from "./models/WatcherJob.js";
import { BatchMonitor } from "./models/BatchMonitor.js";
import { BatchExecution } from "./models/BatchExecution.js";

// ─── Auth middleware ──────────────────────────────────────────────────────────

async function requireDevice(
  req: Request,
  res: Response
): Promise<IWatcherDevice | null> {
  const deviceId = req.headers["x-device-id"] as string;
  const deviceSecret = req.headers["x-device-secret"] as string;

  if (!deviceId || !deviceSecret) {
    res.status(401).json({ error: "Missing X-Device-Id or X-Device-Secret headers" });
    return null;
  }

  const device = await WatcherDevice.findOne({ deviceId, enabled: true });
  // Use constant-time comparison to prevent timing-based secret enumeration attacks
  const secretMatch =
    device &&
    timingSafeEqual(Buffer.from(device.deviceSecret), Buffer.from(deviceSecret));
  if (!device || !secretMatch) {
    res.status(401).json({ error: "Invalid device credentials" });
    return null;
  }

  // Touch lastSeenAt without blocking response
  WatcherDevice.updateOne({ deviceId }, { $set: { lastSeenAt: new Date() } }).catch(() => {});
  return device;
}

// Stable job ID: first 16 hex chars of HMAC(deviceId, name)
function makeJobId(deviceId: string, name: string): string {
  return createHmac("sha256", deviceId).update(name).digest("hex").slice(0, 16);
}

// ─── Snippet generator ────────────────────────────────────────────────────────

function buildSnippets(slug: string, secret: string, baseUrl: string) {
  const S = (path: string) => `${baseUrl}/api/cron/${slug}${path}`;
  return {
    curl: `# --- SynthMon Watcher Integration (${slug}) ---
SECRET="${secret}"
BASE="${baseUrl}/api/cron/${slug}"

curl -sf -X POST "$BASE/start" -H "X-Heartbeat-Secret: $SECRET"

# ... your job ...

curl -sf -X POST "$BASE/success" -H "X-Heartbeat-Secret: $SECRET"
# On failure:
# curl -sf -X POST "$BASE/fail" -H "X-Heartbeat-Secret: $SECRET" -H "Content-Type: application/json" -d '{"error":"reason"}'`,

    bash: `#!/usr/bin/env bash
set -euo pipefail

HEARTBEAT_SECRET="${secret}"
BASE="${baseUrl}/api/cron/${slug}"

_ping() { curl -sf -X POST "$BASE/$1" -H "X-Heartbeat-Secret: $HEARTBEAT_SECRET" \${2:+-H "Content-Type: application/json" -d "$2"}; }

_ping start
trap '_ping fail "{\"error\":\"unexpected exit\"}"' ERR

# --- your job here ---

_ping success`,

    python: `import requests, sys

SECRET = "${secret}"
BASE = "${S("")}"
HEADERS = {"X-Heartbeat-Secret": SECRET}

def ping(path, body=None):
    try:
        requests.post(BASE + path, headers=HEADERS, json=body, timeout=10)
    except Exception:
        pass  # never block the job

ping("/start")
try:
    # --- your job here ---
    ping("/success")
except Exception as e:
    ping("/fail", {"error": str(e)})
    sys.exit(1)`,

    node: `import fetch from "node-fetch"; // or built-in fetch (Node 18+)

const SECRET = "${secret}";
const BASE = "${S("")}";

async function ping(path, body) {
  try {
    await fetch(BASE + path, {
      method: "POST",
      headers: body
        ? { "X-Heartbeat-Secret": SECRET, "Content-Type": "application/json" }
        : { "X-Heartbeat-Secret": SECRET },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {}  // never block the job
}

await ping("/start");
try {
  // --- your job here ---
  await ping("/success");
} catch (err) {
  await ping("/fail", { error: err.message });
  process.exit(1);
}`,

    go: `package main

import (
  "bytes"
  "fmt"
  "net/http"
)

const (
  secret = "${secret}"
  base   = "${S("")}"
)

func ping(path string, body []byte) {
  req, _ := http.NewRequest("POST", base+path, bytes.NewBuffer(body))
  req.Header.Set("X-Heartbeat-Secret", secret)
  if body != nil {
    req.Header.Set("Content-Type", "application/json")
  }
  http.DefaultClient.Do(req) //nolint:errcheck — never block the job
}

func main() {
  ping("/start", nil)
  if err := yourJob(); err != nil {
    ping("/fail", []byte(fmt.Sprintf(\`{"error":%q}\`, err)))
    panic(err)
  }
  ping("/success", nil)
}`,

    php: `<?php
$secret = "${secret}";
$base   = "${S("")}";

function ping(string $path, ?array $body = null): void {
    global $secret, $base;
    $ch = curl_init($base . $path);
    $headers = ["X-Heartbeat-Secret: $secret"];
    if ($body) $headers[] = "Content-Type: application/json";
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_HTTPHEADER     => $headers,
        CURLOPT_POSTFIELDS     => $body ? json_encode($body) : "",
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 10,
    ]);
    curl_exec($ch);
    curl_close($ch);
}

ping("/start");
try {
    // --- your job here ---
    ping("/success");
} catch (Throwable $e) {
    ping("/fail", ["error" => $e->getMessage()]);
    throw $e;
}`,
  };
}

// ─── Route registration ───────────────────────────────────────────────────────

export function registerWatcherRoutes(app: Express) {
  // ── Install endpoints ──────────────────────────────────────────────────────

  // GET /install.sh — returns a shell script that downloads + installs the watcher binary
  app.get("/install.sh", (req, res) => {
    const proto = (req.headers["x-forwarded-proto"] as string) || req.protocol;
    const host = (req.headers["x-forwarded-host"] as string) || req.get("host") || "localhost:5000";
    const serverUrl = `${proto}://${host}`;

    const script = [
      "#!/usr/bin/env sh",
      "set -e",
      `SERVER="${serverUrl}"`,
      `INSTALL_DIR="$HOME/.local/bin"`,
      `BIN="$INSTALL_DIR/watcher"`,
      "",
      `echo "Downloading SynthMon Watcher from $SERVER..."`,
      `mkdir -p "$INSTALL_DIR"`,
      `curl -fsSL "$SERVER/install/watcher" -o "$BIN"`,
      `chmod +x "$BIN"`,
      "",
      `if ! echo "$PATH" | grep -q "$INSTALL_DIR"; then`,
      `  echo ""`,
      `  echo "NOTE: Add ~/.local/bin to your PATH:"`,
      `  echo "  echo 'export PATH=\\$HOME/.local/bin:\\$PATH' >> ~/.bashrc && source ~/.bashrc"`,
      `  echo ""`,
      `fi`,
      "",
      `echo ""`,
      `echo "Watcher installed to $BIN"`,
      `echo ""`,
      `echo "Next steps:"`,
      `echo "  watcher init --server $SERVER"`,
      `echo "  watcher sync"`,
      `echo "  watcher status"`,
    ].join("\n");

    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.send(script);
  });

  // GET /install.ps1 — Windows PowerShell installer
  app.get("/install.ps1", (req, res) => {
    const proto = (req.headers["x-forwarded-proto"] as string) || req.protocol;
    const host = (req.headers["x-forwarded-host"] as string) || req.get("host") || "localhost:5000";
    const serverUrl = `${proto}://${host}`;

    const script = [
      `$ErrorActionPreference = "Stop"`,
      `$SERVER = "${serverUrl}"`,
      `$InstallDir = "$env:LOCALAPPDATA\\watcher"`,
      `$WatcherJs  = "$InstallDir\\watcher.js"`,
      `$WatcherCmd = "$InstallDir\\watcher.cmd"`,
      ``,
      `Write-Host "Downloading SynthMon Watcher from $SERVER..."`,
      `New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null`,
      `Invoke-WebRequest -Uri "$SERVER/install/watcher" -OutFile $WatcherJs -UseBasicParsing`,
      ``,
      `# Create a .cmd launcher so 'watcher' works without the .js extension`,
      `Set-Content -Path $WatcherCmd -Value "@echo off\`r\`nnode \`"%LOCALAPPDATA%\\watcher\\watcher.js\`" %*" -Encoding ASCII`,
      ``,
      `# Add InstallDir to user PATH if not already present`,
      `$userPath = [Environment]::GetEnvironmentVariable("PATH", "User")`,
      `if ($userPath -notlike "*$InstallDir*") {`,
      `    [Environment]::SetEnvironmentVariable("PATH", "$userPath;$InstallDir", "User")`,
      `    Write-Host "Added $InstallDir to PATH (restart your terminal to apply)"`,
      `}`,
      ``,
      `Write-Host ""`,
      `Write-Host "Watcher installed to $WatcherJs"`,
      `Write-Host ""`,
      `Write-Host "Next steps:"`,
      `Write-Host "  watcher init --server $SERVER"`,
      `Write-Host "  watcher sync"`,
      `Write-Host "  watcher status"`,
    ].join("\n");

    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.send(script);
  });

  // GET /install/watcher — serves the pre-built watcher CLI bundle
  app.get("/install/watcher", (_req, res) => {
    const bundlePath = path.resolve(process.cwd(), "watcher-cli-tool/dist/watcher.cjs");
    if (!fs.existsSync(bundlePath)) {
      return res.status(404).json({
        error: "Watcher bundle not built. Run: cd watcher-cli-tool && npm run build",
      });
    }
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Disposition", 'attachment; filename="watcher"');
    res.sendFile(bundlePath);
  });

  // Health check (no auth)
  app.get("/api/watcher/ping", (_req, res) => {
    res.json({ ok: true, version: "0.1.0", timestamp: Date.now() });
  });

  // ── Device registration ────────────────────────────────────────────────────

  app.post("/api/watcher/devices/init", async (req, res) => {
    try {
      const { hostname, os, platform, arch, agentVersion } = req.body;
      if (!hostname || !os || !platform || !agentVersion) {
        return res.status(400).json({
          error: "Required: hostname, os, platform, agentVersion",
        });
      }

      const deviceId = randomUUID();
      const deviceSecret = randomUUID();

      await WatcherDevice.create({
        deviceId,
        deviceSecret,
        hostname,
        os,
        platform,
        arch: arch || "x64",
        agentVersion,
      });

      // Return secret ONCE — client must store it
      res.status(201).json({ deviceId, deviceSecret, registered: true });
    } catch (err: any) {
      console.error("[Watcher] Device init error:", err);
      res.status(500).json({ error: "Failed to register device" });
    }
  });

  // ── Verify device credentials (used by CLI init to detect deleted devices) ──

  app.get("/api/watcher/devices/verify", async (req, res) => {
    const device = await requireDevice(req, res);
    if (!device) return;
    res.json({ valid: true, deviceId: device.deviceId, hostname: device.hostname });
  });

  // ── List all devices (dashboard) ───────────────────────────────────────────

  app.get("/api/watcher/devices", async (_req, res) => {
    try {
      const devices = await WatcherDevice.find({ enabled: true }).sort({ createdAt: -1 });

      const jobCounts = await WatcherJob.aggregate([
        { $match: { deviceId: { $in: devices.map((d) => d.deviceId) }, removedAt: null } },
        {
          $group: {
            _id: "$deviceId",
            total: { $sum: 1 },
            monitored: { $sum: { $cond: [{ $ne: ["$batchMonitorId", null] }, 1, 0] } },
          },
        },
      ]);
      const countMap = Object.fromEntries(jobCounts.map((c) => [c._id, c]));

      res.json(
        devices.map((d) => ({
          ...d.toJSON(),
          jobCount: countMap[d.deviceId]?.total ?? 0,
          monitoredCount: countMap[d.deviceId]?.monitored ?? 0,
        }))
      );
    } catch {
      res.status(500).json({ error: "Failed to list devices" });
    }
  });

  // ── Get single device ──────────────────────────────────────────────────────

  app.get("/api/watcher/devices/:deviceId", async (req, res) => {
    try {
      const device = await requireDevice(req, res);
      if (!device) return;

      // Ensure the authenticated device matches the requested deviceId
      if (device.deviceId !== req.params.deviceId) {
        return res.status(403).json({ error: "Access denied: device mismatch" });
      }

      const jobs = await WatcherJob.find({
        deviceId: device.deviceId,
        removedAt: null,
      }).sort({ detectedAt: -1 });

      res.json({ ...device.toJSON(), jobs });
    } catch {
      res.status(500).json({ error: "Failed to get device" });
    }
  });

  // ── Delete device ──────────────────────────────────────────────────────────

  app.delete("/api/watcher/devices/:deviceId", async (req, res) => {
    try {
      const device = await WatcherDevice.findOne({ deviceId: req.params.deviceId });
      if (!device) return res.status(404).json({ error: "Device not found" });

      // Collect slugs of all linked batch monitors
      const jobs = await WatcherJob.find({ deviceId: req.params.deviceId });
      const bmSlugs = [
        ...new Set(jobs.map((j) => j.batchMonitorId).filter((s): s is string => !!s)),
      ];

      // Delete BatchMonitors and their full execution history
      if (bmSlugs.length > 0) {
        const bms = await BatchMonitor.find({ slug: { $in: bmSlugs } });
        const bmIds = bms.map((bm) => bm.id);
        if (bmIds.length > 0) {
          await BatchExecution.deleteMany({ monitorId: { $in: bmIds } });
          await BatchMonitor.deleteMany({ _id: { $in: bmIds } });
        }
      }

      // Hard-delete all jobs for this device
      await WatcherJob.deleteMany({ deviceId: req.params.deviceId });

      // Hard-delete the device so re-registration on the same machine works cleanly
      await WatcherDevice.deleteOne({ deviceId: req.params.deviceId });

      res.json({ deleted: true, monitorsDeleted: bmSlugs.length, jobsDeleted: jobs.length });
    } catch (err) {
      console.error("[Watcher] Delete device error:", err);
      res.status(500).json({ error: "Failed to delete device" });
    }
  });

  // ── Sync discovered jobs ───────────────────────────────────────────────────

  app.post("/api/watcher/devices/:deviceId/sync", async (req, res) => {
    try {
      const device = await requireDevice(req, res);
      if (!device) return;

      // Ensure the authenticated device matches the requested deviceId
      if (device.deviceId !== req.params.deviceId) {
        return res.status(403).json({ error: "Access denied: device mismatch" });
      }

      const {
        jobs,
        partial   = false,   // true = chunked batch — skip soft-delete on this call
        allJobIds,           // full ID list sent on final chunk for correct soft-delete
      } = req.body as {
        jobs: Array<{
          jobId: string;
          name: string;
          schedule: string;
          command: string;
          source: string;
          user?: string;
          sourceFile?: string;
          detectedAt: string;
        }>;
        partial?: boolean;
        allJobIds?: string[];
      };

      if (!Array.isArray(jobs)) {
        return res.status(400).json({ error: "jobs must be an array" });
      }

      // ── Resolve job IDs up front ───────────────────────────────────────────
      const jobsWithIds = jobs.map(raw => ({
        ...raw,
        jobId: raw.jobId || makeJobId(device.deviceId, raw.name),
      }));
      const incomingIds = jobsWithIds.map(j => j.jobId);

      // ── Bulk upsert (1 round-trip instead of N) ────────────────────────────
      if (jobsWithIds.length > 0) {
        const now = new Date();
        const bulkOps = jobsWithIds.map(raw => ({
          updateOne: {
            filter: { jobId: raw.jobId, deviceId: device.deviceId },
            update: {
              $set: {
                name: raw.name,
                schedule: raw.schedule,
                command: raw.command,
                source: raw.source,
                user: raw.user || null,
                sourceFile: raw.sourceFile || null,
                lastSyncAt: now,
              },
              $setOnInsert: {
                jobId: raw.jobId,
                deviceId: device.deviceId,
                detectedAt: raw.detectedAt ? new Date(raw.detectedAt) : now,
              },
            },
            upsert: true,
          },
        }));
        await WatcherJob.bulkWrite(bulkOps as any, { ordered: false });
      }

      // ── Batch-resolve monitoring status (2 queries regardless of count) ────
      const updatedJobs = incomingIds.length > 0
        ? await WatcherJob.find({ deviceId: device.deviceId, jobId: { $in: incomingIds } })
        : [];
      const jobMap = new Map(updatedJobs.map(j => [j.jobId, j]));

      const bmSlugs = [...new Set(
        updatedJobs.map(j => j.batchMonitorId).filter((s): s is string => !!s)
      )];
      const batchMonitors = bmSlugs.length > 0
        ? await BatchMonitor.find({ slug: { $in: bmSlugs } })
        : [];
      const bmMap = new Map(batchMonitors.map(bm => [bm.slug, bm]));

      // ── Propagate cron schedule to BatchMonitors ──────────────────────────
      // When a Windows (or Linux) job's schedule changes, keep the BatchMonitor
      // cronExpression in sync rather than only setting it at creation time.
      const bmCronUpdates = updatedJobs
        .filter(j => j.batchMonitorId && isCronLike(j.schedule))
        .map(j => ({
          updateOne: {
            filter: { slug: j.batchMonitorId, cronExpression: { $ne: j.schedule } },
            update: { $set: { cronExpression: j.schedule } },
          },
        }));
      if (bmCronUpdates.length > 0) {
        await BatchMonitor.bulkWrite(bmCronUpdates as any, { ordered: false });
      }

      const result = jobsWithIds.map(raw => {
        const job = jobMap.get(raw.jobId);
        let slug: string | null = null;
        let secret: string | null = null;
        if (job?.batchMonitorId) {
          const bm = bmMap.get(job.batchMonitorId);
          if (bm) { slug = bm.slug; secret = bm.heartbeatSecret; }
        }
        return { jobId: raw.jobId, name: raw.name, slug, secret, monitoringEnabled: !!slug };
      });

      // ── Soft-delete removed jobs (skipped on partial/chunked batches) ──────
      let removedCount = 0;
      if (!partial) {
        // Use allJobIds (full set from CLI) when provided — avoids wiping jobs
        // synced in previous chunks.
        const idsForDelete = Array.isArray(allJobIds) && allJobIds.length > 0
          ? allJobIds
          : incomingIds;
        const removed = await WatcherJob.updateMany(
          { deviceId: device.deviceId, jobId: { $nin: idsForDelete }, removedAt: null },
          { $set: { removedAt: new Date() } }
        );
        removedCount = removed.modifiedCount;
      }

      res.json({ synced: result.length, removed: removedCount, jobs: result });
    } catch (err) {
      console.error("[Watcher] Sync error:", err);
      res.status(500).json({ error: "Failed to sync" });
    }
  });

  // ── Enable/disable monitoring ──────────────────────────────────────────────

  app.patch("/api/watcher/jobs/:jobId/monitoring", async (req, res) => {
    try {
      const { enabled } = req.body;
      const job = await WatcherJob.findOne({ jobId: req.params.jobId });
      if (!job) return res.status(404).json({ error: "Job not found" });

      const device = await WatcherDevice.findOne({ deviceId: job.deviceId });
      if (!device) return res.status(404).json({ error: "Device not found" });

      if (enabled) {
        // Canonical slug for this watcher job
        const slug = `watcher-${device.deviceId.slice(0, 6)}-${job.jobId}`.toLowerCase();

        // Find the BatchMonitor — check both the canonical slug AND the stored
        // batchMonitorId (handles edge case where slug was changed externally).
        let bm = await BatchMonitor.findOne({
          slug: { $in: [slug, job.batchMonitorId].filter(Boolean) },
        });

        if (!bm) {
          // BatchMonitor missing (never created, or deleted) — create it now.
          let cronExpression = job.schedule;
          if (!isCronLike(cronExpression)) cronExpression = "0 * * * *"; // fallback hourly

          bm = await BatchMonitor.create({
            name: `[${device.hostname}] ${job.name}`,
            slug,
            cronExpression,
            timezone: "UTC",
            expectedDurationSec: 3600,
            gracePeriodSec: 300,
            alertChannels: [],
          });
        }

        // Always sync the stored reference and return slug + secret
        job.batchMonitorId = bm.slug;
        await job.save();
        return res.json({ job, slug: bm.slug, secret: bm.heartbeatSecret });
      }

      if (!enabled) {
        job.batchMonitorId = null;
        await job.save();
        return res.json({ job });
      }

      res.json({ job });
    } catch (err: any) {
      console.error("[Watcher] Enable monitoring error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  // ── List jobs for a device (public, no secret required) ──────────────────

  app.get("/api/watcher/devices/:deviceId/jobs", async (req, res) => {
    try {
      const jobs = await WatcherJob.find({
        deviceId: req.params.deviceId,
        removedAt: null,
      }).sort({ detectedAt: -1 });
      res.json(jobs);
    } catch {
      res.status(500).json({ error: "Failed to list jobs" });
    }
  });

  // ── Get snippets ───────────────────────────────────────────────────────────

  app.get("/api/watcher/jobs/:jobId/snippets", async (req, res) => {
    try {
      const job = await WatcherJob.findOne({ jobId: req.params.jobId });
      if (!job) return res.status(404).json({ error: "Job not found" });

      if (!job.batchMonitorId) {
        return res.status(400).json({ error: "Enable monitoring for this job first" });
      }

      const bm = await BatchMonitor.findOne({ slug: job.batchMonitorId });
      if (!bm) return res.status(404).json({ error: "Batch monitor not found" });

      const proto = (req.headers["x-forwarded-proto"] as string) || req.protocol;
      const host = (req.headers["x-forwarded-host"] as string) || req.get("host") || "localhost:5000";
      const baseUrl = `${proto}://${host}`;

      res.json({
        slug: bm.slug,
        secret: bm.heartbeatSecret,
        snippets: buildSnippets(bm.slug, bm.heartbeatSecret, baseUrl),
      });
    } catch {
      res.status(500).json({ error: "Failed to get snippets" });
    }
  });
}

function isCronLike(s: string): boolean {
  return /^[\d*/,\-]+\s+[\d*/,\-]+\s+[\d*/,\-]+\s+[\d*/,\-]+\s+[\d*/,\-]+$/.test(s.trim());
}
