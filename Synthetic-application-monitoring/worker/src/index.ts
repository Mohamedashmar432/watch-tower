/**
 * Synthetic Monitoring Worker — Main Entry Point
 * ─────────────────────────────────────────────────────────────────────────────
 * Startup sequence:
 *  1. Load config from environment variables
 *  2. Register with the control plane (retry with exponential back-off)
 *  3. Start Express health-check server on PORT (default 3000)
 *  4. Start heartbeat manager
 *  5. Start job poller
 *  6. Wire up graceful shutdown
 */

import express from "express";
import { execSync } from "child_process";
import { config } from "./config";
import { logger } from "./utils/logger";
import { registrationService } from "./services/registration";
import { heartbeatManager } from "./services/heartbeat";
import { jobPollerService } from "./services/jobPoller";
import { healthCheckHandler, getHealthStatus } from "./services/healthCheck";
import { jobQueueManager } from "./services/jobQueueManager";
import { buildStatusPage } from "./services/statusPage";
import { jobTracker } from "./services/jobTracker";

// ── Browser pre-flight check ─────────────────────────────────────────────────
// Runs once at startup. If Chromium binaries are missing (most commonly because
// `playwright` was updated via npm but `npx playwright install` was not re-run)
// this installs them automatically before any job execution is attempted.
async function ensurePlaywrightBrowsers(): Promise<void> {
  try {
    const { chromium } = await import("playwright");
    const b = await chromium.launch({ headless: true });
    const version = b.version();
    await b.close();
    logger.info({ version }, "Playwright Chromium browser ready");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isMissing =
      msg.includes("Executable doesn") ||
      msg.includes("executable does not exist") ||
      msg.includes("Please run the following command") ||
      msg.includes("playwright install") ||
      msg.includes("browserType.launch") ||
      msg.includes("ENOENT");

    if (isMissing) {
      logger.warn("Chromium browser not found — running 'npx playwright install chromium' automatically...");
      try {
        execSync("npx playwright install chromium", { stdio: "inherit" });
        logger.info("Playwright browser install completed");
      } catch (installErr) {
        const installMsg = installErr instanceof Error ? installErr.message : String(installErr);
        // Non-fatal: log clearly and continue — jobs will surface their own error
        logger.error(
          { error: installMsg },
          "Automated browser install failed. Run 'npx playwright install chromium' manually in the worker directory, then restart the worker."
        );
      }
    } else {
      logger.error({ error: msg }, "Unexpected browser launch error during pre-flight check");
    }
  }
}

// ── Express app (health check only) ─────────────────────────────────────────

const app = express();
app.use(express.json());

// GET /health — used by load balancers, Docker HEALTHCHECK, etc.
app.get("/health", healthCheckHandler);

// GET /  and  GET /status  — rich HTML status dashboard
const serveStatusPage = (_req: any, res: any) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.send(buildStatusPage());
};
app.get("/", serveStatusPage);
app.get("/status", serveStatusPage);

// GET /api/status — machine-readable JSON (backwards-compat + live data)
app.get("/api/status", (_req, res) => {
  const health   = getHealthStatus();
  const counters = jobTracker.getCounters();
  const running  = jobTracker.getRunning();
  const queued   = jobTracker.getQueued();
  res.json({
    ...health,
    workerName: config.workerName,
    region: config.workerRegion,
    counters,
    activeJobs: { running, queued },
    recentHistory: jobTracker.getHistory().slice(0, 10),
    config: {
      mainServerUrl: config.mainServerUrl,
      maxConcurrency: config.maxConcurrency,
      heartbeatInterval: config.heartbeatInterval,
      pollInterval: config.pollInterval,
      jobTimeoutMs: config.jobTimeoutMs,
    },
  });
});

// ── Bootstrap ────────────────────────────────────────────────────────────────

async function bootstrap(): Promise<void> {
  logger.info(
    {
      workerName: config.workerName,
      region: config.workerRegion,
      mainServerUrl: config.mainServerUrl,
      maxConcurrency: config.maxConcurrency,
    },
    "SynthMon Worker starting up"
  );

  // 0. Verify Playwright browser binaries are present — auto-install if missing
  await ensurePlaywrightBrowsers();

  // 1. Register with the control plane (retry indefinitely with back-off)
  logger.info("Registering with control plane...");
  let registered = false;
  let regAttempt = 0;
  while (!registered) {
    registered = await registrationService.register();
    if (!registered) {
      regAttempt++;
      const delay = Math.min(5000 * regAttempt, 60_000); // cap at 60 s
      logger.warn(
        { attempt: regAttempt, nextRetryMs: delay },
        "Registration failed — retrying after delay"
      );
      await new Promise((r) => setTimeout(r, delay));
    }
  }

  logger.info(
    { workerId: registrationService.getWorkerId() },
    "Successfully registered with control plane"
  );

  // 2. Start HTTP server for health checks
  const port = parseInt(process.env.PORT ?? "3000", 10);
  app.listen(port, "0.0.0.0", () => {
    logger.info({ port }, "Health check server listening");
  });

  // 3. Start heartbeat manager
  heartbeatManager.start();
  logger.info(
    { intervalSeconds: config.heartbeatInterval },
    "Heartbeat manager started"
  );

  // 4. Wire heartbeat ↔ job poller so current_load is always accurate.
  // The execution path goes through jobPollerService.incrementConcurrency /
  // decrementConcurrency (called inside acceptJob).  We patch those methods so
  // every concurrency change is immediately reflected in the next heartbeat.
  // jobQueueManager is kept in sync too so /health and /api/status stay correct.
  const originalPollerIncrement = jobPollerService.incrementConcurrency.bind(jobPollerService);
  const originalPollerDecrement = jobPollerService.decrementConcurrency.bind(jobPollerService);

  jobPollerService.incrementConcurrency = () => {
    originalPollerIncrement();
    jobQueueManager.incrementConcurrency();
    heartbeatManager.setCurrentLoad(
      jobPollerService.getCurrentConcurrency() / config.maxConcurrency
    );
    heartbeatManager.setStatus("busy");
  };

  jobPollerService.decrementConcurrency = () => {
    originalPollerDecrement();
    jobQueueManager.decrementConcurrency();
    heartbeatManager.setCurrentLoad(
      jobPollerService.getCurrentConcurrency() / config.maxConcurrency
    );
    if (jobPollerService.getCurrentConcurrency() === 0) {
      heartbeatManager.setStatus("idle");
    }
  };

  // 5. Start job poller
  jobPollerService.start();
  logger.info(
    { pollIntervalSeconds: config.pollInterval },
    "Job poller started"
  );

  logger.info(
    {
      workerId: registrationService.getWorkerId(),
      region: config.workerRegion,
      workerName: config.workerName,
    },
    "Worker fully operational — waiting for jobs"
  );
}

// ── Graceful shutdown ────────────────────────────────────────────────────────

let isShuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;

  logger.info({ signal }, "Shutdown signal received — stopping worker gracefully");

  // Stop accepting new jobs
  jobPollerService.stop();

  // Stop heartbeats
  heartbeatManager.stop();

  logger.info("Worker shutdown complete");
  process.exit(0);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT",  () => shutdown("SIGINT"));

// ── Self-healing safety net ──────────────────────────────────────────────────
// Unhandled rejections are logged but do NOT kill the worker process.
// Uncaught exceptions restart the bootstrap sequence after a short delay
// rather than letting the process die permanently.

process.on("unhandledRejection", (reason) => {
  logger.error({ reason }, "Unhandled promise rejection — worker continues");
});

process.on("uncaughtException", (err) => {
  logger.error({ error: err.message, stack: err.stack }, "Uncaught exception — scheduling self-heal");

  if (isShuttingDown) return;

  // Stop current services before restarting
  try { jobPollerService.stop(); } catch (_) {}
  try { heartbeatManager.stop(); } catch (_) {}

  // Wait 5 s then re-bootstrap (gives MongoDB / server time to recover)
  setTimeout(() => {
    logger.info("Self-healing: re-bootstrapping worker after uncaught exception");
    bootstrap().catch((e) => {
      logger.error({ error: e.message }, "Self-heal bootstrap failed — exiting");
      process.exit(1);
    });
  }, 5_000);
});

// ── Control-plane disconnection watchdog ─────────────────────────────────────
// If heartbeat fails ≥5 consecutive times the worker silently re-registers
// so it stays in the control plane's worker registry even after server restarts.

const RECONNECT_CHECK_INTERVAL_MS = 60_000; // every 60 s
const MAX_HEARTBEAT_FAILURES_BEFORE_REJOIN = 5;

setInterval(async () => {
  if (isShuttingDown) return;
  const failures = heartbeatManager.getConsecutiveFailures();
  if (failures >= MAX_HEARTBEAT_FAILURES_BEFORE_REJOIN) {
    logger.warn(
      { consecutiveFailures: failures },
      "Heartbeat failure threshold reached — attempting re-registration"
    );
    const ok = await registrationService.reRegister();
    if (ok) {
      logger.info("Re-registration successful — heartbeat will resume");
    } else {
      logger.error("Re-registration failed — will retry next cycle");
    }
  }
}, RECONNECT_CHECK_INTERVAL_MS);

// ── Start ────────────────────────────────────────────────────────────────────

bootstrap().catch((err) => {
  logger.error({ error: err.message, stack: err.stack }, "Bootstrap failed — exiting");
  process.exit(1);
});
