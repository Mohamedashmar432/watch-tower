import cron from "node-cron";
import { runFlow } from "./runner";
import { ExecutionModel } from "./models/Execution.js";
import { FlowModel } from "./models/Flow.js";
import { WorkerJob } from "./models/WorkerJob.js";

let scheduledTask: ReturnType<typeof cron.schedule> | null = null;
let schedulerPaused = false;

export function startScheduler() {
  // Tick every minute and run flows that are due based on their individual scheduleIntervalMinutes
  scheduledTask = cron.schedule("* * * * *", async () => {
    if (schedulerPaused) {
      console.log("[Scheduler] Tick - scheduler is paused, skipping");
      return;
    }

    console.log("[Scheduler] Tick - checking for due flows...");
    try {
      // Fetch only scheduled active flows in one query (no steps needed)
      const activeFlows = await FlowModel.find(
        { isActive: true, scheduleIntervalMinutes: { $gt: 0 } },
        {
          _id: 1, name: 1, type: 1, scheduleIntervalMinutes: 1,
          multiRegionEnabled: 1, regions: 1,
        }
      ).lean();

      if (activeFlows.length === 0) {
        console.log("[Scheduler] No scheduled flows");
        return;
      }

      const flowIds = activeFlows.map((f) => f._id as string);
      const now = Date.now();

      // ── Single aggregate to get last execution time per flow ──────────────
      // Uses the { flowId: 1, startedAt: -1 } index — far cheaper than N queries
      const lastExecs = await ExecutionModel.aggregate([
        { $match: { flowId: { $in: flowIds } } },
        { $sort: { startedAt: -1 } },
        { $group: { _id: "$flowId", lastStartedAt: { $first: "$startedAt" } } },
      ]);
      const lastExecMap = new Map<string, number>(
        lastExecs.map((e: any) => [e._id as string, new Date(e.lastStartedAt).getTime()])
      );

      // ── Single query to get pending/in-progress job counts per flow ───────
      // Prevents re-dispatching when workers are still executing the last batch
      const inFlightJobs = await WorkerJob.aggregate([
        {
          $match: {
            flowId: { $in: flowIds },
            status: { $in: ["pending", "in_progress"] },
          },
        },
        { $group: { _id: "$flowId", count: { $sum: 1 } } },
      ]);
      const inFlightMap = new Map<string, number>(
        inFlightJobs.map((j: any) => [j._id as string, j.count as number])
      );

      const dueFlows: typeof activeFlows = [];

      for (const flow of activeFlows) {
        const flowId = flow._id as string;
        const intervalMinutes = flow.scheduleIntervalMinutes as number;

        // Skip if there are pending or running jobs for this flow
        if ((inFlightMap.get(flowId) ?? 0) > 0) {
          console.log(`[Scheduler] Flow "${flow.name}" has in-flight jobs — skipping`);
          continue;
        }

        const lastRan = lastExecMap.get(flowId);
        if (!lastRan) {
          // Never executed — run immediately
          dueFlows.push(flow);
          continue;
        }

        const elapsedMinutes = (now - lastRan) / 60_000;
        if (elapsedMinutes >= intervalMinutes) {
          dueFlows.push(flow);
        }
      }

      if (dueFlows.length === 0) {
        console.log("[Scheduler] No flows due this tick");
        return;
      }

      console.log(`[Scheduler] Running ${dueFlows.length} due flow(s)...`);

      for (const flow of dueFlows) {
        const flowId = flow._id as string;
        try {
          const isMultiRegion =
            (flow as any).multiRegionEnabled === true &&
            Array.isArray((flow as any).regions) &&
            (flow as any).regions.length > 0;

          if (isMultiRegion) {
            // ── Multi-region: dispatch WorkerJobs, skip local run ──────────
            const regions: string[] = (flow as any).regions;
            const jobDocs = regions.map((region) => ({
              flowId,
              region,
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
            }));
            await WorkerJob.insertMany(jobDocs);
            console.log(
              `[Scheduler] Dispatched ${regions.length} regional job(s) for flow "${flow.name}" → [${regions.join(", ")}]`
            );
          } else {
            // ── Local execution (no multi-region configured) ────────────────
            await runFlow(flowId);
          }
        } catch (err) {
          console.error(`[Scheduler] Failed to run scheduled flow "${flow.name}":`, err);
        }
      }

      console.log("[Scheduler] Tick completed");
    } catch (err) {
      console.error("[Scheduler] Error checking/running flows:", err);
    }
  });

  console.log("[Scheduler] Started - flows will run when their configured interval is reached");
}

export function stopScheduler() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
    console.log("[Scheduler] Stopped");
  }
}

export function pauseScheduler() {
  schedulerPaused = true;
  console.log("[Scheduler] Paused");
}

export function resumeScheduler() {
  schedulerPaused = false;
  console.log("[Scheduler] Resumed");
}

export function isSchedulerPaused() {
  return schedulerPaused;
}
