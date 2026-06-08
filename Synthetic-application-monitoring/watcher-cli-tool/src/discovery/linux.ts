import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execSync } from "node:child_process";
import { createHmac } from "node:crypto";

export interface DiscoveredJob {
  jobId: string;
  name: string;
  schedule: string;
  command: string;
  source: string;
  user: string | null;
  sourceFile: string | null;
  detectedAt: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeJobId(deviceId: string, name: string): string {
  return createHmac("sha256", deviceId).update(name).digest("hex").slice(0, 16);
}

function parseCrontabLine(
  line: string,
  source: string,
  user: string | null,
  sourceFile: string | null,
  deviceId: string
): DiscoveredJob | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) return null;

  // Skip env variable lines
  if (/^\w+=/.test(trimmed)) return null;

  // Standard cron: min hr dom mon dow command
  const parts = trimmed.split(/\s+/);
  if (parts.length < 6) return null;

  const schedule   = parts.slice(0, 5).join(" ");
  const rawCommand = parts.slice(5).join(" ");

  // ── Detect watcher-wrapped lines ─────────────────────────────────────────
  // Pattern: [node /path/to/]watcher[.cjs] wrap --job-id <hex> -- <inner-cmd>
  // Extract the embedded jobId so subsequent syncs preserve the same stable ID
  // and don't mistake the re-wrapped line for a brand-new job.
  const wrapMatch = rawCommand.match(
    /\bwatcher(?:\.cjs)?\s+wrap\s+--job-id\s+([a-f0-9]+)\s+--\s+([\s\S]+)/
  );
  if (wrapMatch) {
    const embeddedJobId = wrapMatch[1]!;
    const innerCmd      = wrapMatch[2]!.trim();
    return {
      jobId:     embeddedJobId,            // stable across syncs — same id as before patching
      name:      commandToName(innerCmd),  // real script name shown in dashboard
      schedule,
      command:   innerCmd,                 // inner command shown in dashboard (not the wrap boilerplate)
      source,
      user,
      sourceFile,
      detectedAt: new Date().toISOString(),
    };
  }

  // ── Normal (unwrapped) line ───────────────────────────────────────────────
  const name = commandToName(rawCommand);
  return {
    jobId: makeJobId(deviceId, name),
    name,
    schedule,
    command: rawCommand,
    source,
    user,
    sourceFile,
    detectedAt: new Date().toISOString(),
  };
}

function commandToName(cmd: string): string {
  // Strip env var prefixes, leading bash flags, etc.
  const clean = cmd.replace(/^[A-Z_]+=\S+\s+/g, "").replace(/^(?:bash|sh|python3?|ruby|node)\s+/, "");
  // Take first meaningful token (script name or binary)
  const tok = clean.split(/\s+/)[0] ?? cmd;
  return path.basename(tok).slice(0, 64) || cmd.slice(0, 64);
}

// ─── crontab -l ───────────────────────────────────────────────────────────────

export function discoverUserCrontab(deviceId: string): DiscoveredJob[] {
  try {
    const out = execSync("crontab -l 2>/dev/null", { encoding: "utf8", timeout: 5000 });
    const user = process.env.USER ?? process.env.LOGNAME ?? null;
    return out
      .split("\n")
      .map((line) => parseCrontabLine(line, "crontab", user, null, deviceId))
      .filter((j): j is DiscoveredJob => j !== null);
  } catch {
    return [];
  }
}

// ─── /etc/cron.d ─────────────────────────────────────────────────────────────

export function discoverCronD(deviceId: string): DiscoveredJob[] {
  const dir = "/etc/cron.d";
  const jobs: DiscoveredJob[] = [];
  if (!fs.existsSync(dir)) return jobs;

  for (const file of fs.readdirSync(dir)) {
    const filePath = path.join(dir, file);
    try {
      const lines = fs.readFileSync(filePath, "utf8").split("\n");
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#") || /^\w+=/.test(trimmed)) continue;
        // /etc/cron.d format: min hr dom mon dow user command
        const parts = trimmed.split(/\s+/);
        if (parts.length < 7) continue;
        const schedule = parts.slice(0, 5).join(" ");
        const user = parts[5] ?? null;
        const command = parts.slice(6).join(" ");
        const name = commandToName(command);
        jobs.push({
          jobId: makeJobId(deviceId, name),
          name,
          schedule,
          command,
          source: "cron.d",
          user,
          sourceFile: filePath,
          detectedAt: new Date().toISOString(),
        });
      }
    } catch {
      // skip unreadable files
    }
  }
  return jobs;
}

// ─── /etc/cron.{hourly,daily,weekly,monthly} ─────────────────────────────────

function discoverCronDir(
  dir: string,
  source: "cron.hourly" | "cron.daily" | "cron.weekly" | "cron.monthly",
  schedule: string,
  deviceId: string
): DiscoveredJob[] {
  const jobs: DiscoveredJob[] = [];
  if (!fs.existsSync(dir)) return jobs;

  for (const file of fs.readdirSync(dir)) {
    const filePath = path.join(dir, file);
    if (!fs.statSync(filePath).isFile()) continue;
    jobs.push({
      jobId: makeJobId(deviceId, file),
      name: file,
      schedule,
      command: filePath,
      source,
      user: "root",
      sourceFile: filePath,
      detectedAt: new Date().toISOString(),
    });
  }
  return jobs;
}

export function discoverCronPeriodic(deviceId: string): DiscoveredJob[] {
  return [
    ...discoverCronDir("/etc/cron.hourly",  "cron.hourly",  "0 * * * *",   deviceId),
    ...discoverCronDir("/etc/cron.daily",   "cron.daily",   "0 0 * * *",   deviceId),
    ...discoverCronDir("/etc/cron.weekly",  "cron.weekly",  "0 0 * * 0",   deviceId),
    ...discoverCronDir("/etc/cron.monthly", "cron.monthly", "0 0 1 * *",   deviceId),
  ];
}

// ─── systemd timers ───────────────────────────────────────────────────────────

export function discoverSystemdTimers(deviceId: string): DiscoveredJob[] {
  const jobs: DiscoveredJob[] = [];
  try {
    const out = execSync(
      "systemctl list-timers --no-pager --no-legend 2>/dev/null | awk '{print $NF}'",
      { encoding: "utf8", timeout: 5000 }
    );
    for (const unit of out.split("\n").map((l) => l.trim()).filter(Boolean)) {
      if (!unit.endsWith(".timer")) continue;
      const name = unit.replace(/\.timer$/, "");
      jobs.push({
        jobId: makeJobId(deviceId, `systemd:${name}`),
        name: `systemd: ${name}`,
        schedule: unit,
        command: `systemctl start ${name}.service`,
        source: "systemd",
        user: "root",
        sourceFile: null,
        detectedAt: new Date().toISOString(),
      });
    }
  } catch {
    // systemd not available
  }
  return jobs;
}

// ─── Aggregate ────────────────────────────────────────────────────────────────

export function discoverAllLinux(deviceId: string): DiscoveredJob[] {
  const all = [
    ...discoverUserCrontab(deviceId),
    ...discoverCronD(deviceId),
    ...discoverCronPeriodic(deviceId),
    ...discoverSystemdTimers(deviceId),
  ];

  // Deduplicate by jobId
  const seen = new Set<string>();
  return all.filter((j) => {
    if (seen.has(j.jobId)) return false;
    seen.add(j.jobId);
    return true;
  });
}

// ─── Patch user crontab ───────────────────────────────────────────────────────

/**
 * Wraps a user crontab job with `watcher wrap --job-id <id>` in-place.
 * Uses absolute paths for node + watcher so cron's minimal PATH is irrelevant.
 * Returns:
 *   "PATCHED"          — crontab updated successfully
 *   "ALREADY_WRAPPED"  — line already contains watcher wrap for this job
 *   "NOT_FOUND"        — jobId not in user crontab (may be a system job)
 */
export function patchUserCrontabJob(
  jobId: string,
  deviceId: string,
  nodeExe: string,
  watcherScript: string
): "PATCHED" | "ALREADY_WRAPPED" | "NOT_FOUND" {
  // Read raw crontab first — needed for both already-wrapped check and patching
  let crontabContent = "";
  try {
    crontabContent = execSync("crontab -l 2>/dev/null", { encoding: "utf8", timeout: 5000 });
  } catch {
    crontabContent = "";
  }

  // Already wrapped? Search raw content for the job-id marker
  // (target.command is the inner command after parseCrontabLine fix, so we can't rely on it)
  if (crontabContent.includes(`--job-id ${jobId}`)) return "ALREADY_WRAPPED";

  // Re-discover to get the inner command string for line matching
  const userJobs = discoverUserCrontab(deviceId);
  const target   = userJobs.find((j) => j.jobId === jobId);
  if (!target) return "NOT_FOUND";

  // Patch the matching line
  let patched = false;
  const newLines = crontabContent.split("\n").map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || /^\w+=/.test(trimmed)) return line;

    const parts = trimmed.split(/\s+/);
    if (parts.length < 6) return line;

    const schedule = parts.slice(0, 5).join(" ");
    const command  = parts.slice(5).join(" ");

    // Match by normalised command
    if (command !== target.command) return line;

    patched = true;
    // Wrap with absolute node + watcher paths — no PATH dependency in cron
    return `${schedule} ${nodeExe} ${watcherScript} wrap --job-id ${jobId} -- ${command}`;
  });

  if (!patched) return "NOT_FOUND";

  // Prepend PATH line if one doesn't exist yet, so the inner command can find its own deps
  const hasPathLine = newLines.some((l) => /^PATH\s*=/.test(l.trim()));
  const finalLines  = hasPathLine
    ? newLines
    : [`PATH=${os.homedir()}/.local/bin:/usr/local/bin:/usr/bin:/bin`, ...newLines];

  // Write back via temp file (avoids quoting issues with echo | crontab -)
  const tmpFile = path.join(os.tmpdir(), `watcher-crontab-${Date.now()}.txt`);
  fs.writeFileSync(tmpFile, finalLines.join("\n"), "utf8");
  try {
    execSync(`crontab ${tmpFile}`, { timeout: 5000 });
  } finally {
    try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }
  }

  return "PATCHED";
}
