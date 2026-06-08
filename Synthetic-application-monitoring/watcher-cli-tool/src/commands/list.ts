import { readJobsCache } from "../config.js";
import { ansi } from "../ansi.js";

export function cmdList(): void {
  const jobs = readJobsCache();

  if (jobs.length === 0) {
    console.log(ansi.warn("No jobs cached. Run: watcher sync"));
    return;
  }

  console.log(ansi.bold(`${jobs.length} job(s) (from last sync):`));
  console.log();

  const col = (s: string, w: number) => s.slice(0, w).padEnd(w);

  console.log(
    ansi.dim(
      `  ${"ID".padEnd(18)}  ${"NAME".padEnd(28)}  ${"MONITORED".padEnd(10)}  SLUG`
    )
  );
  console.log(ansi.dim("  " + "─".repeat(80)));

  for (const job of jobs) {
    const monitored = job.monitoringEnabled
      ? ansi.green("✓ yes")
      : ansi.dim("  no");
    console.log(
      `  ${col(job.jobId, 18)}  ${col(job.name, 28)}  ${monitored.padEnd(10)}  ${job.slug ?? ansi.dim("—")}`
    );
  }
}
