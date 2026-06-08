import { SqlJobMonitor } from "../../models/SqlJobMonitor.js";
import { SqlJobExecution } from "../../models/SqlJobExecution.js";
import type { ISqlJobExecution } from "../../models/SqlJobExecution.js";
import { querySqlJobHistory } from "./sqlConnectionService.js";
import { dispatchSqlJobAlert } from "../../sql-job-alerter.js";

let workerTimer: NodeJS.Timeout | null = null;

/**
 * Sanitize an error message to strip anything that looks like a password
 * or connection-string fragment.
 */
function sanitizeError(message: string): string {
  // Strip common password/connection patterns
  return message
    .replace(/password[=:\s]+\S+/gi, "password=[REDACTED]")
    .replace(/pwd[=:\s]+\S+/gi, "pwd=[REDACTED]")
    .replace(/user\s+id[=:\s]+\S+/gi, "user id=[REDACTED]")
    .replace(/uid[=:\s]+\S+/gi, "uid=[REDACTED]")
    .replace(/Server=[^;]+;/gi, "Server=[REDACTED];")
    .replace(/Data Source=[^;]+;/gi, "Data Source=[REDACTED];");
}

async function runCheck(): Promise<void> {
  let checkedCount = 0;

  try {
    const monitors = await SqlJobMonitor.find({ enabled: true }).lean();

    for (const monitor of monitors) {
      try {
        // Determine if check is due
        const isDue =
          !monitor.lastCheckedAt ||
          Date.now() - new Date(monitor.lastCheckedAt).getTime() >=
            monitor.checkIntervalSeconds * 1000;

        if (!isDue) continue;

        checkedCount++;

        // Update lastCheckedAt immediately before attempting the check
        await SqlJobMonitor.updateOne(
          { _id: monitor._id },
          { lastCheckedAt: new Date() }
        );

        let executionStatus: ISqlJobExecution["status"] = "missed";
        let errorMessage: string | null = null;
        let jobRunDate: Date | null = null;
        let durationMs: number | null = null;
        let rawStatus: number | null = null;

        try {
          let result;
          result = await querySqlJobHistory(monitor as any);

          if (result === null) {
            // Job hasn't run yet (no history found)
            executionStatus = "missed";
            errorMessage = "No recent job execution found in SQL Agent history";
          } else {
            jobRunDate = result.runDate;
            durationMs = result.durationMs;
            rawStatus  = result.rawStatus;

            if (result.status === "failed") {
              executionStatus = "failed";
              errorMessage = `SQL Agent job reported run_status=0 (failed)`;
            } else if (result.durationMs > monitor.timeoutSeconds * 1000) {
              executionStatus = "timeout";
              errorMessage = `Job duration ${Math.round(result.durationMs / 1000)}s exceeded timeout of ${monitor.timeoutSeconds}s`;
            } else if (result.status === "cancelled") {
              executionStatus = "cancelled";
              errorMessage = "SQL Agent job was cancelled";
            } else {
              // "success" or "retry" both count as success
              executionStatus = "success";
            }
          }
        } catch (checkErr: any) {
          executionStatus = "failed";
          errorMessage = sanitizeError(checkErr?.message ?? String(checkErr));
        }

        // Check the last execution to avoid duplicate alerts for the same status
        const lastExecution = await SqlJobExecution.findOne({
          monitorId: monitor._id,
        })
          .sort({ checkedAt: -1 })
          .lean();

        const shouldAlert =
          (executionStatus === "failed" ||
            executionStatus === "missed" ||
            executionStatus === "timeout") &&
          (!lastExecution || lastExecution.status !== executionStatus);

        // Create the execution record
        const execution = await SqlJobExecution.create({
          monitorId: monitor._id,
          status: executionStatus,
          jobRunDate,
          durationMs,
          errorMessage,
          rawStatus,
          checkedAt: new Date(),
          alertSentAt: shouldAlert ? new Date() : null,
        });

        // Fire alert if needed
        if (shouldAlert) {
          dispatchSqlJobAlert(monitor as any, execution).catch((err) =>
            console.error(
              `[SqlJobWorker] Alert dispatch failed for monitor ${monitor._id}:`,
              err
            )
          );
        }
      } catch (monitorErr: any) {
        console.error(
          `[SqlJobWorker] Error processing monitor ${monitor._id}:`,
          monitorErr?.message ?? monitorErr
        );
      }
    }

    if (checkedCount > 0) {
      console.log(`[SqlJobWorker] Checked ${checkedCount} monitors`);
    }
  } catch (err: any) {
    console.error("[SqlJobWorker] runCheck error:", err?.message ?? err);
  }
}

export function startSqlJobWorker(): void {
  console.log("[SqlJobWorker] Starting...");

  // Run an immediate check on startup
  runCheck().catch((err) =>
    console.error("[SqlJobWorker] Initial check error:", err)
  );

  // Then run every 60 seconds
  workerTimer = setInterval(() => {
    runCheck().catch((err) =>
      console.error("[SqlJobWorker] Interval check error:", err)
    );
  }, 60_000);
}

export function stopSqlJobWorker(): void {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
    console.log("[SqlJobWorker] Stopped.");
  }
}
