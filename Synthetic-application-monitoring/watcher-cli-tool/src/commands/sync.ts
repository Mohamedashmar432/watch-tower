import * as readline from "node:readline";
import { readConfig, writeJobsCache, type CachedJob } from "../config.js";
import { post } from "../http.js";
import { discoverJobs, type JobFilter } from "../discovery/index.js";
import { ansi } from "../ansi.js";

const CHUNK_SIZE = 50;
const SYNC_TIMEOUT_MS = 120_000; // 2 min per chunk

interface SyncBody {
  jobs: object[];
  partial: boolean;
  allJobIds?: string[];
}

interface SyncResult {
  synced: number;
  removed: number;
  jobs: CachedJob[];
}

export async function cmdSync(opts: { filter?: string } = {}): Promise<void> {
  const cfg = readConfig();

  // ── Resolve filter ─────────────────────────────────────────────────────────
  let filter: JobFilter;

  if (opts.filter === "all" || opts.filter === "user") {
    filter = opts.filter;
  } else if (process.platform !== "win32") {
    // Linux/macOS crontabs are already user-scoped — no system noise
    filter = "all";
  } else if (!process.stdin.isTTY) {
    // Non-interactive (CI / scheduled): safe default → user-created only
    filter = "user";
    console.log(ansi.dim("(non-interactive: defaulting to --filter user)"));
  } else {
    // Interactive prompt
    console.log();
    console.log(ansi.bold("Which tasks should be synced?"));
    console.log(`  ${ansi.cyan("[1]")} User-created tasks only  ${ansi.dim("(recommended — skips \\Microsoft\\* system tasks)")}`);
    console.log(`  ${ansi.cyan("[2]")} All tasks                ${ansi.dim("(includes all 300+ Windows system tasks)")}`);
    console.log();
    const answer = await prompt("Your choice [1]: ");
    filter = answer.trim() === "2" ? "all" : "user";
  }

  // ── Discover ───────────────────────────────────────────────────────────────
  const label = filter === "user" ? "user-created" : "all";
  console.log(ansi.info(`Discovering ${label} jobs on ${cfg.hostname}…`));

  const discovered = await discoverJobs(cfg.deviceId, filter);

  if (discovered.length === 0) {
    console.log(ansi.warn("No scheduled jobs found. Nothing to sync."));
    if (filter === "user" && process.platform === "win32") {
      console.log(ansi.dim("Tip: run  watcher sync --filter all  to include system tasks."));
    }
    return;
  }

  const chunks = chunkArray(discovered, CHUNK_SIZE);
  const allJobIds = discovered.map(j => j.jobId);
  const totalJobs = discovered.length;

  if (chunks.length === 1) {
    console.log(ansi.info(`Found ${totalJobs} job(s). Syncing with ${cfg.serverUrl}…`));
  } else {
    console.log(ansi.info(`Found ${totalJobs} job(s). Syncing in ${chunks.length} batches of ${CHUNK_SIZE}…`));
  }

  // ── Chunked sync ───────────────────────────────────────────────────────────
  const allResults: CachedJob[] = [];
  let totalRemoved = 0;

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i]!;
    const isLast = i === chunks.length - 1;
    const synced = Math.min((i + 1) * CHUNK_SIZE, totalJobs);

    if (chunks.length > 1) {
      process.stdout.write(`  [${String(synced).padStart(String(totalJobs).length)}/${totalJobs}] Batch ${i + 1}/${chunks.length}… `);
    }

    const body: SyncBody = { jobs: chunk, partial: !isLast };
    if (isLast) body.allJobIds = allJobIds; // server uses this for soft-delete

    let attempt = 0;
    const maxAttempts = 3;

    while (attempt < maxAttempts) {
      attempt++;
      try {
        const result = await post<SyncResult>(
          `${cfg.serverUrl}/api/watcher/devices/${cfg.deviceId}/sync`,
          body,
          { "X-Device-Id": cfg.deviceId, "X-Device-Secret": cfg.deviceSecret },
          SYNC_TIMEOUT_MS
        );

        allResults.push(...result.jobs);
        if (isLast) totalRemoved = result.removed;

        if (chunks.length > 1) process.stdout.write(ansi.ok("✓") + "\n");
        break; // success

      } catch (err: any) {
        const isTimeout = err.message?.toLowerCase().includes("timed out") ||
                          err.message?.toLowerCase().includes("timeout");
        const isRetryable = isTimeout || err.message?.toLowerCase().includes("econnreset");

        if (attempt < maxAttempts && isRetryable) {
          if (chunks.length > 1) process.stdout.write(ansi.warn(`retry ${attempt}… `));
          else console.log(ansi.warn(`Request timed out, retrying (${attempt}/${maxAttempts - 1})…`));
          await sleep(1_000 * attempt);
          continue;
        }

        // Fatal error for this batch
        if (chunks.length > 1) process.stdout.write("\n");
        if (isTimeout) {
          console.error(ansi.err(
            `Batch ${i + 1} timed out after ${maxAttempts} attempts.\n` +
            `  Try: watcher sync --filter user  to sync only user-created tasks.`
          ));
        } else {
          console.error(ansi.err(`Batch ${i + 1} failed: ${err.message}`));
        }
        process.exit(1);
      }
    }
  }

  // ── Persist + summary ─────────────────────────────────────────────────────
  writeJobsCache(allResults);

  console.log(ansi.ok("Sync complete:"));
  console.log(`  ${ansi.green(String(allResults.length))} jobs synced`);
  if (totalRemoved > 0) {
    console.log(`  ${ansi.yellow(String(totalRemoved))} jobs removed (no longer present on device)`);
  }
  const monitored = allResults.filter(j => j.monitoringEnabled);
  if (monitored.length > 0) {
    console.log(`  ${ansi.cyan(String(monitored.length))} job(s) with monitoring enabled`);
  }
  console.log();
  console.log(`Run ${ansi.bold("watcher list")} to see all jobs.`);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function chunkArray<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function prompt(question: string): Promise<string> {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, answer => { rl.close(); resolve(answer); });
  });
}

function sleep(ms: number) {
  return new Promise(r => setTimeout(r, ms));
}
