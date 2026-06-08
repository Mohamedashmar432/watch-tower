#!/usr/bin/env node
import { Command } from "commander";
import { cmdInit }     from "./commands/init.js";
import { cmdStatus }   from "./commands/status.js";
import { cmdDiscover } from "./commands/discover.js";
import { cmdList }     from "./commands/list.js";
import { cmdSync }     from "./commands/sync.js";
import { cmdWrap }     from "./commands/wrap.js";
import { cmdApply }    from "./commands/apply.js";
import { cmdPing }     from "./commands/ping.js";
import { cmdSnippet }  from "./commands/snippet.js";
import { cmdDoctor }   from "./commands/doctor.js";

const program = new Command();

program
  .name("watcher")
  .description("SynthMon Watcher – auto-discover and monitor cron jobs from remote machines")
  .version("0.1.0");

// ── init ──────────────────────────────────────────────────────────────────────

program
  .command("init")
  .description("Register this machine with the SynthMon dashboard")
  .requiredOption("--server <url>", "Dashboard URL (e.g. https://synthmon.example.com)")
  .option("--force", "Re-register even if already registered")
  .action((opts) => cmdInit(opts).catch(fatal));

// ── status ────────────────────────────────────────────────────────────────────

program
  .command("status")
  .description("Show registration status and server health")
  .action(() => cmdStatus().catch(fatal));

// ── discover ──────────────────────────────────────────────────────────────────

program
  .command("discover")
  .description("Scan this machine for scheduled jobs (preview without uploading)")
  .option("--filter <mode>", "Which tasks to include: user (default on Windows) or all", "")
  .action((opts) => cmdDiscover(opts).catch(fatal));

// ── list ──────────────────────────────────────────────────────────────────────

program
  .command("list")
  .description("List jobs from the last sync (cached locally)")
  .action(() => cmdList());

// ── sync ──────────────────────────────────────────────────────────────────────

program
  .command("sync")
  .description("Discover jobs and upload them to the dashboard")
  .option("--filter <mode>", "Which tasks to include: user (default on Windows) or all", "")
  .addHelpText("after", `
Filter modes:
  --filter user   Only user-created tasks (skips \\Microsoft\\* system tasks) — default on Windows
  --filter all    All enabled tasks including system tasks (may be 300+)

Examples:
  watcher sync                  Interactive filter prompt
  watcher sync --filter user    Non-interactive, user tasks only
  watcher sync --filter all     All 300+ tasks, auto-chunked in batches of 50
`)
  .action((opts) => cmdSync(opts).catch(fatal));

// ── wrap ──────────────────────────────────────────────────────────────────────

program
  .command("wrap")
  .description("Run a command wrapped with heartbeat monitoring")
  .option("--job-id <id>",  "Job ID from watcher list")
  .option("--slug <slug>",  "Batch monitor slug (override)")
  .option("--secret <s>",   "Heartbeat secret (override)")
  .allowUnknownOption()
  .argument("[command...]",  "The command to run (after --)")
  .action((command: string[], opts: { jobId?: string; slug?: string; secret?: string }) => {
    // Commander collects everything before -- as command
    // Handle both `watcher wrap --job-id X -- cmd args` and `watcher wrap -- cmd args`
    cmdWrap(command, { jobId: opts.jobId, slug: opts.slug, secret: opts.secret }).catch(fatal);
  })
  .addHelpText("after", `
Examples:
  watcher wrap --job-id abc123def456 -- python3 /opt/jobs/export.py
  watcher wrap --slug my-job --secret <secret> -- bash /etc/cron.daily/backup
`);

// ── apply ─────────────────────────────────────────────────────────────────────

program
  .command("apply")
  .description("Enable monitoring and auto-patch task actions for selected jobs")
  .action(() => cmdApply().catch(fatal));

// ── ping ──────────────────────────────────────────────────────────────────────

program
  .command("ping")
  .description("Ping the dashboard server")
  .action(() => cmdPing().catch(fatal));

// ── snippet ───────────────────────────────────────────────────────────────────

program
  .command("snippet")
  .description("Print a heartbeat integration snippet for a specific job")
  .argument("<job-id>", "Job ID (from watcher list)")
  .option("--lang <lang>", "Language (curl|bash|python|node|go|php)", "bash")
  .action((jobId: string, opts) => cmdSnippet(jobId, opts).catch(fatal));

// ── doctor ────────────────────────────────────────────────────────────────────

program
  .command("doctor")
  .description("Run diagnostics and check the watcher setup")
  .action(() => cmdDoctor().catch(fatal));

// ─── Error handler ────────────────────────────────────────────────────────────

function fatal(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`\x1b[31m✗ Fatal: ${msg}\x1b[0m`);
  process.exit(1);
}

program.parseAsync(process.argv);
