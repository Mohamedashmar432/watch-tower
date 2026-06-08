import * as readline from "node:readline";
import { readConfig, readJobsCache, writeJobsCache } from "../config.js";
import { patch } from "../http.js";
import { discoverJobs } from "../discovery/index.js";
import { ansi } from "../ansi.js";

export async function cmdApply(): Promise<void> {
  const cfg = readConfig();
  const jobs = readJobsCache();

  if (jobs.length === 0) {
    console.log(ansi.warn("No jobs cached. Run: watcher sync"));
    return;
  }

  // On Windows, re-discover to get taskName / taskPath / command for patching.
  // On other platforms, discovered array stays empty (patching is not applicable).
  const discovered = process.platform === "win32"
    ? await discoverJobs(cfg.deviceId)
    : [];

  // ── Show job list ───────────────────────────────────────────────────────────

  console.log(ansi.bold(`Jobs on ${cfg.hostname} (${jobs.length} total):`));
  console.log();

  for (let i = 0; i < jobs.length; i++) {
    const j = jobs[i]!;
    const badge = j.monitoringEnabled
      ? ansi.green("✓ monitored")
      : ansi.dim("○ not monitored");
    console.log(`  [${i + 1}] ${ansi.cyan(j.name)}  ${badge}`);

    const d = discovered.find(d => d.jobId === j.jobId);
    if (d?.command) {
      const cmd = d.command.length > 80 ? d.command.slice(0, 79) + "…" : d.command;
      console.log(`       ${ansi.dim(cmd)}`);
    }
  }

  console.log();

  // ── Interactive selection ───────────────────────────────────────────────────

  const raw = await prompt(
    `Select jobs to monitor (e.g. 1,3  or  all)  [Enter to cancel]: `
  );

  if (!raw.trim()) {
    console.log(ansi.dim("Cancelled."));
    return;
  }

  let indices: number[];
  if (raw.trim().toLowerCase() === "all") {
    indices = jobs.map((_, i) => i);
  } else {
    indices = raw
      .split(",")
      .map(s => parseInt(s.trim(), 10) - 1)
      .filter(i => !isNaN(i) && i >= 0 && i < jobs.length);
  }

  if (indices.length === 0) {
    console.log(ansi.warn("No valid selection. Nothing changed."));
    return;
  }

  console.log();

  // Node binary + watcher script path — used when patching task actions.
  const nodeExe   = process.execPath;
  const scriptPath = process.argv[1] ?? "";

  let patched = 0;
  let failed  = 0;

  for (const idx of indices) {
    const job = jobs[idx]!;
    const d   = discovered.find(d => d.jobId === job.jobId);

    process.stdout.write(`  ${ansi.cyan(job.name)}\n`);

    // ── 1. Enable monitoring on server ───────────────────────────────────────
    process.stdout.write(`    → Enabling monitoring… `);
    try {
      const result = await patch<{ slug: string; secret: string }>(
        `${cfg.serverUrl}/api/watcher/jobs/${job.jobId}/monitoring`,
        { enabled: true },
        {
          "X-Device-Id":     cfg.deviceId,
          "X-Device-Secret": cfg.deviceSecret,
        }
      );

      job.slug              = result.slug;
      job.secret            = result.secret;
      job.monitoringEnabled = true;
      console.log(ansi.ok("done"));
    } catch (err: any) {
      console.log(ansi.err(`failed — ${err.message}`));
      failed++;
      continue;
    }

    // ── 2. Patch task scheduler / crontab in-place ───────────────────────────
    if (process.platform === "win32") {
      // Windows: patch via Task Scheduler PowerShell
      if (d?.sourceFile) {
        const taskPath = d.sourceFile;                        // e.g. "\"
        const taskName = d.name.split("/").pop() ?? d.name;  // last path segment

        process.stdout.write(`    → Patching Task Scheduler… `);
        try {
          const { patchWindowsTask } = await import("../discovery/windows.js");
          const outcome = patchWindowsTask(taskName, taskPath, job.jobId, nodeExe, scriptPath);
          if (outcome === "ALREADY_WRAPPED") {
            console.log(ansi.dim("already wrapped, skipped"));
          } else {
            console.log(ansi.ok("done  (task will auto-report heartbeats on next run)"));
            patched++;
          }
        } catch (err: any) {
          const isAccessDenied = /access.?denied|access is denied/i.test(err.message);
          // Access denied = no elevation. Fall back to wrapping the task's executable file
          // in-place: original.bat → original-watcher-inner.bat + write wrapper to original.bat.
          // No Task Scheduler modification needed — the task keeps calling the same filename.
          console.log(ansi.warn(isAccessDenied
            ? "access denied — falling back to file wrap…"
            : `failed — ${err.message}`));

          if (isAccessDenied) {
            process.stdout.write(`    → Wrapping task file… `);
            try {
              const { autoWrapTaskFile } = await import("../discovery/windows.js");
              const outcome = autoWrapTaskFile(taskName, taskPath, job.jobId, nodeExe, scriptPath);
              if (outcome === "ALREADY_WRAPPED") {
                console.log(ansi.dim("already wrapped, skipped"));
              } else if (outcome === "PATCHED") {
                console.log(ansi.ok("done  (heartbeats will fire on next run)"));
                patched++;
              } else {
                // UNSUPPORTED: .exe, inaccessible, or file shared with another monitored job
                console.log(ansi.warn("skipped — .exe task or file already wrapped by another job"));
                console.log(`       ${ansi.dim("If two tasks share the same script, point one to a separate copy.")}`);
                console.log(`       ${ansi.dim(`Or wrap manually: watcher wrap --job-id ${job.jobId} -- <your-command>`)}`);
                failed++;
              }
            } catch (wrapErr: any) {
              console.log(ansi.err(`failed — ${wrapErr.message}`));
              console.log(`       ${ansi.dim(`watcher wrap --job-id ${job.jobId} -- <your-command>`)}`);
              failed++;
            }
          } else {
            failed++;
          }
        }
      } else {
        // Task not found in live discovery — cache may be stale
        console.log(ansi.warn(`    → Task not found in discovery. Run watcher sync, then retry.`));
        console.log(`       ${ansi.dim(`watcher wrap --job-id ${job.jobId} -- <your-command>`)}`);
        failed++;
      }
    } else {
      // Linux / macOS: patch user crontab in-place
      process.stdout.write(`    → Patching crontab… `);
      try {
        const { patchUserCrontabJob } = await import("../discovery/linux.js");
        const result = patchUserCrontabJob(job.jobId, cfg.deviceId, nodeExe, scriptPath);

        if (result === "ALREADY_WRAPPED") {
          console.log(ansi.dim("already wrapped, skipped"));
        } else if (result === "PATCHED") {
          console.log(ansi.ok("done  (crontab updated — heartbeats will fire on next run)"));
          patched++;
        } else {
          // NOT_FOUND — system job (/etc/cron.d or cron.daily etc.) or not in user crontab
          console.log(ansi.warn("skipped — job not found in user crontab"));
          console.log(`       ${ansi.dim("This job may be in a system file (/etc/cron.d or similar).")}`);
          console.log(`       ${ansi.dim("Add the wrapper manually to your crontab (crontab -e):")}`);
          console.log(`       ${ansi.dim(`${nodeExe} ${scriptPath} wrap --job-id ${job.jobId} -- <your-command>`)}`);
          failed++;
        }
      } catch (err: any) {
        console.log(ansi.warn(`skipped — ${err.message}`));
        console.log(`       ${ansi.dim("Add the wrapper manually to your crontab (crontab -e):")}`);
        console.log(`       ${ansi.dim(`${nodeExe} ${scriptPath} wrap --job-id ${job.jobId} -- <your-command>`)}`);
        failed++;
      }
    }
  }

  // ── Persist updated cache ─────────────────────────────────────────────────
  writeJobsCache(jobs);

  console.log();
  console.log(
    `${ansi.ok(`Monitoring enabled for ${indices.length - failed} job(s).`)}` +
    (patched > 0 ? `  ${patched} task(s) auto-patched.` : "") +
    (failed  > 0 ? `  ${ansi.warn(`${failed} had errors (see above).`)}` : "")
  );
  console.log(`Run ${ansi.bold("watcher list")} to confirm.`);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function prompt(question: string): Promise<string> {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, answer => { rl.close(); resolve(answer); });
  });
}
