/**
 * worker-watchdog.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * System-reliability background process (Feature 7 / task-2.md #10).
 *
 * What it does every 60 seconds:
 *  1. Stale-job recovery   — finds WorkerJobs stuck in "in_progress" for >5 min
 *                            (worker crashed) and resets them to "pending" so
 *                            another worker can claim them, up to MAX_RETRIES.
 *  2. Offline-worker sweep — marks workers offline when lastSeen > 90 s ago.
 *  3. Failed-job cleanup   — marks jobs permanently failed once retryCount ≥ 3.
 */

import { WorkerJob } from "./models/WorkerJob.js";
import { RegionalWorker } from "./models/RegionalWorker.js";

const STALE_JOB_TIMEOUT_MS = 5 * 60 * 1000;   // 5 minutes
const OFFLINE_THRESHOLD_S  = 90;                // seconds without heartbeat
const MAX_JOB_RETRIES      = 3;
const WATCHDOG_INTERVAL_MS = 60 * 1000;         // run every 60 s

let watchdogTimer: NodeJS.Timeout | null = null;

export function startWorkerWatchdog(): void {
  if (watchdogTimer) return; // already running

  console.log("[Watchdog] Starting worker watchdog (interval: 60s)");

  // Run immediately on startup, then every 60 s
  runWatchdog().catch((e) =>
    console.error("[Watchdog] Startup run failed:", e)
  );

  watchdogTimer = setInterval(() => {
    runWatchdog().catch((e) =>
      console.error("[Watchdog] Periodic run failed:", e)
    );
  }, WATCHDOG_INTERVAL_MS);
}

export function stopWorkerWatchdog(): void {
  if (watchdogTimer) {
    clearInterval(watchdogTimer);
    watchdogTimer = null;
    console.log("[Watchdog] Stopped");
  }
}

async function runWatchdog(): Promise<void> {
  await Promise.all([
    recoverStaleJobs(),
    sweepOfflineWorkers(),
    failExhaustedJobs(),
  ]);
}

// ── 1. Stale-job recovery ─────────────────────────────────────────────────────

async function recoverStaleJobs(): Promise<void> {
  const staleThreshold = new Date(Date.now() - STALE_JOB_TIMEOUT_MS);

  const result = await WorkerJob.updateMany(
    {
      status: "in_progress",
      claimedAt: { $lt: staleThreshold },
      retryCount: { $lt: MAX_JOB_RETRIES },
    },
    {
      $set: { status: "pending", workerId: null, claimedAt: null },
      $inc: { retryCount: 1 },
    }
  );

  if (result.modifiedCount > 0) {
    console.log(
      `[Watchdog] Recovered ${result.modifiedCount} stale job(s) → reset to pending`
    );
  }
}

// ── 2. Offline-worker sweep ───────────────────────────────────────────────────

async function sweepOfflineWorkers(): Promise<void> {
  const threshold = new Date(Date.now() - OFFLINE_THRESHOLD_S * 1000);

  const result = await RegionalWorker.updateMany(
    { lastSeen: { $lt: threshold }, status: { $ne: "offline" } },
    { $set: { status: "offline" } }
  );

  if (result.modifiedCount > 0) {
    console.log(
      `[Watchdog] Marked ${result.modifiedCount} worker(s) offline (no heartbeat >${OFFLINE_THRESHOLD_S}s)`
    );
  }
}

// ── 3. Fail exhausted jobs ────────────────────────────────────────────────────

async function failExhaustedJobs(): Promise<void> {
  const result = await WorkerJob.updateMany(
    {
      status: { $in: ["pending", "in_progress"] },
      retryCount: { $gte: MAX_JOB_RETRIES },
    },
    {
      $set: {
        status: "failed",
        error: `Exceeded maximum retry attempts (${MAX_JOB_RETRIES})`,
        completedAt: new Date(),
      },
    }
  );

  if (result.modifiedCount > 0) {
    console.log(
      `[Watchdog] Permanently failed ${result.modifiedCount} exhausted job(s)`
    );
  }
}
