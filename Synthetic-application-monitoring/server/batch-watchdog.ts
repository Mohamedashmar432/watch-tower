import cron from "node-cron";
import cronParserPkg from "cron-parser";

import { BatchMonitor } from "./models/BatchMonitor.js";
import { BatchExecution } from "./models/BatchExecution.js";
import { dispatchBatchAlert } from "./batch-alerter.js";

const CronExpressionParser = (cronParserPkg as any).CronExpressionParser ?? cronParserPkg;

export function startBatchWatchdog() {
  // Run every minute
  cron.schedule("* * * * *", async () => {
    try {
      await tick();
    } catch (err) {
      console.error("[BATCH-WATCHDOG] Tick error:", err);
    }
  });
  console.log("[BATCH-WATCHDOG] Started");
}

async function tick() {
  const now = new Date();
  const monitors = await BatchMonitor.find({ enabled: true });

  for (const monitor of monitors) {
    await detectTimeouts(monitor, now);
    await detectMissed(monitor, now);
  }
}

async function detectTimeouts(monitor: any, now: Date) {
  const cutoff = new Date(now.getTime() - monitor.expectedDurationSec * 1000);

  const stale = await BatchExecution.find({
    monitorId: monitor.id,
    status: "running",
    startedAt: { $lt: cutoff },
    alertSentAt: null,
  });

  for (const exec of stale) {
    const durationMs = now.getTime() - new Date(exec.startedAt!).getTime();
    await BatchExecution.findByIdAndUpdate(exec.id, {
      $set: {
        status: "timeout",
        completedAt: now,
        durationMs,
        alertSentAt: now,
      },
    });

    const detail = `Timed out after ${Math.round(durationMs / 1000)}s (limit: ${monitor.expectedDurationSec}s)`;
    console.warn(`[BATCH-WATCHDOG] Timeout: ${monitor.name} — ${detail}`);
    dispatchBatchAlert(monitor, "timeout", detail).catch(() => {});
  }
}

async function detectMissed(monitor: any, now: Date) {
  let lastExpected: Date;
  try {
    const interval = CronExpressionParser.parse(monitor.cronExpression, {
      tz: monitor.timezone,
      currentDate: now,
    });
    lastExpected = interval.prev().toDate();
  } catch (err: any) {
    // Invalid cron expression — log and skip so other monitors still run
    console.error(
      `[BATCH-WATCHDOG] Skipping monitor "${monitor.name}" (${monitor.slug}) — invalid cron "${monitor.cronExpression}": ${err?.message || err}`
    );
    return;
  }

  const windowStart = new Date(lastExpected.getTime() - monitor.gracePeriodSec * 1000);
  const windowEnd = new Date(lastExpected.getTime() + monitor.gracePeriodSec * 1000);

  // Only check if window is in the past
  if (windowEnd > now) return;

  const existing = await BatchExecution.findOne({
    monitorId: monitor.id,
    startedAt: { $gte: windowStart, $lte: windowEnd },
  });

  if (!existing) {
    // Check we haven't already recorded this miss
    const alreadyMissed = await BatchExecution.findOne({
      monitorId: monitor.id,
      status: "missed",
      startedAt: { $gte: windowStart },
    });
    if (alreadyMissed) return;

    const exec = await BatchExecution.create({
      monitorId: monitor.id,
      status: "missed",
      startedAt: lastExpected,
      alertSentAt: now,
    });

    const detail = `Missed run at ${lastExpected.toISOString()}`;
    console.warn(`[BATCH-WATCHDOG] Missed: ${monitor.name} — ${detail}`);
    dispatchBatchAlert(monitor, "missed", detail).catch(() => {});
  }
}
