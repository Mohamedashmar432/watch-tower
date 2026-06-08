import { readConfig } from "../config.js";
import { discoverJobs, type JobFilter } from "../discovery/index.js";
import { ansi } from "../ansi.js";

export async function cmdDiscover(opts: { filter?: string } = {}): Promise<void> {
  const cfg = readConfig();

  const filter: JobFilter =
    opts.filter === "all" ? "all" :
    opts.filter === "user" ? "user" :
    process.platform === "win32" ? "user" : "all"; // safe default on Windows

  const label = filter === "user" ? "user-created" : "all";
  console.log(ansi.info(`Scanning for ${label} scheduled jobs on ${cfg.hostname}…`));
  if (filter === "user" && process.platform === "win32") {
    console.log(ansi.dim("  (use --filter all to include \\Microsoft\\* system tasks)"));
  }
  console.log();

  const jobs = await discoverJobs(cfg.deviceId, filter);

  if (jobs.length === 0) {
    console.log(ansi.warn("No scheduled jobs found."));
    return;
  }

  console.log(ansi.bold(`Found ${jobs.length} job(s):`));
  console.log();

  for (const job of jobs) {
    console.log(`  ${ansi.cyan(ansi.bold(job.name))}`);
    console.log(`    Schedule : ${job.schedule}`);
    console.log(`    Command  : ${ansi.dim(job.command.slice(0, 80) + (job.command.length > 80 ? "…" : ""))}`);
    console.log(`    Source   : ${job.source}${job.sourceFile ? ` (${job.sourceFile})` : ""}`);
    if (job.user) console.log(`    User     : ${job.user}`);
    console.log();
  }

  console.log(`Run ${ansi.bold("watcher sync")} to upload these jobs to the dashboard.`);
}
