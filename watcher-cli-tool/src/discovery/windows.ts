import { execSync } from "node:child_process";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// Escape single-quotes for PowerShell string literals
function psq(s: string): string { return s.replace(/'/g, "''"); }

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

function makeJobId(deviceId: string, name: string): string {
  return createHmac("sha256", deviceId).update(name).digest("hex").slice(0, 16);
}

interface PSTask {
  TaskName: string;
  TaskPath: string;
  State: string;
  Triggers?: { TriggerType: string; RepetitionInterval?: string; StartBoundary?: string; DaysOfWeek?: string }[];
  Actions?: { Execute?: string; Arguments?: string }[];
  Author?: string;
}

function buildCronFromTrigger(triggers: PSTask["Triggers"]): string {
  if (!triggers || triggers.length === 0) return "0 * * * *";
  const t = triggers[0];
  if (!t) return "0 * * * *";

  // Parse HH:MM from ISO StartBoundary like "2024-01-01T09:30:00"
  function parseTime(s: string | undefined): { h: number; m: number } {
    if (!s) return { h: 0, m: 0 };
    const [hStr, mStr] = s.slice(11, 16).split(":");
    return { h: parseInt(hStr ?? "0", 10), m: parseInt(mStr ?? "0", 10) };
  }

  // Parse ISO 8601 duration → total minutes  (PT5M→5, PT1H→60, PT2H30M→150)
  function parseDurationMins(iv: string): number | null {
    const m = iv.match(/^PT?(?:(\d+)H)?(?:(\d+)M)?$/i);
    if (!m) return null;
    const total = parseInt(m[1] ?? "0", 10) * 60 + parseInt(m[2] ?? "0", 10);
    return total > 0 ? total : null;
  }

  // Repetition interval takes precedence (e.g. DailyTrigger with every-5-min repetition)
  if (t.RepetitionInterval) {
    const mins = parseDurationMins(t.RepetitionInterval);
    if (mins !== null) {
      if (mins < 60) return `*/${mins} * * * *`;          // PT5M  → */5 * * * *
      const hrs = mins / 60;
      if (Number.isInteger(hrs)) return `0 */${hrs} * * *`; // PT2H  → 0 */2 * * *
      return `*/${mins} * * * *`;                           // non-integer hours
    }
  }

  switch (t.TriggerType) {
    case "Daily": {
      const { h, m } = parseTime(t.StartBoundary);
      return `${m} ${h} * * *`;
    }
    case "Weekly": {
      const { h, m } = parseTime(t.StartBoundary);
      const DOW: Record<string, number> = {
        Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3,
        Thursday: 4, Friday: 5, Saturday: 6,
      };
      const dow = t.DaysOfWeek != null ? (DOW[t.DaysOfWeek] ?? "*") : "*";
      return `${m} ${h} * * ${dow}`;
    }
    case "TimeTrigger": {
      // One-time trigger — treat as daily at same time
      const { h, m } = parseTime(t.StartBoundary);
      return `${m} ${h} * * *`;
    }
    default:
      return "0 * * * *"; // Boot, Logon, unknown → hourly fallback
  }
}

export type JobFilter = "user" | "all";

export function discoverWindowsTasks(deviceId: string, filter: JobFilter = "all"): DiscoveredJob[] {
  const jobs: DiscoveredJob[] = [];
  try {
    // Export scheduled tasks as JSON.
    // Use -EncodedCommand (base64 UTF-16LE) — no quoting/newline issues.
    // "user" filter excludes \Microsoft\* and \Windows\* system task paths.
    const pathFilter = filter === "user"
      ? `-and $_.TaskPath -notlike '\\Microsoft\\*' -and $_.TaskPath -notlike '\\Windows\\*'`
      : "";

    // BUG FIXES in the PS script:
    // 1. Wrap Actions/Triggers in @(...) — without it, a single-item collection
    //    serialises as an OBJECT not an ARRAY, so task.Actions[0] is undefined in JS.
    // 2. TriggerType doesn't exist as a direct CIM property; derive it from
    //    $_.CimClass.CimClassName so the TypeScript switch can match it.
    const ps = `Get-ScheduledTask | Where-Object {$_.State -ne 'Disabled' ${pathFilter}} | ForEach-Object {
  $t = $_
  [PSCustomObject]@{
    TaskName = $t.TaskName
    TaskPath = $t.TaskPath
    State    = $t.State
    Author   = $t.Author
    Actions  = @($t.Actions | ForEach-Object {
      [PSCustomObject]@{
        Execute   = [string]$_.Execute
        Arguments = [string]$_.Arguments
      }
    })
    Triggers = @($t.Triggers | ForEach-Object {
      $trigType = switch ($_.CimClass.CimClassName) {
        'MSFT_TaskDailyTrigger'  { 'Daily' }
        'MSFT_TaskWeeklyTrigger' { 'Weekly' }
        'MSFT_TaskTimeTrigger'   { 'TimeTrigger' }
        'MSFT_TaskBootTrigger'   { 'Boot' }
        'MSFT_TaskLogonTrigger'  { 'Logon' }
        default                  { $_.CimClass.CimClassName }
      }
      [PSCustomObject]@{
        TriggerType        = $trigType
        RepetitionInterval = if ($_.Repetition) { [string]$_.Repetition.Interval } else { $null }
        StartBoundary      = [string]$_.StartBoundary
        DaysOfWeek         = if ($_.DaysOfWeek) { [string]$_.DaysOfWeek } else { $null }
      }
    })
  }
} | ConvertTo-Json -Depth 5`;

    const encodedCmd = Buffer.from(ps, "utf16le").toString("base64");
    const out = execSync(
      `powershell.exe -NoProfile -NonInteractive -EncodedCommand ${encodedCmd}`,
      { encoding: "utf8", timeout: 30_000 }
    );

    let tasks: PSTask[] = [];
    try {
      const parsed = JSON.parse(out);
      tasks = Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      return [];
    }

    for (const task of tasks) {
      const name = `${task.TaskPath.replace(/\\/g, "/")}${task.TaskName}`.replace(/^\/+/, "");
      const action = task.Actions?.[0];
      const exe = action?.Execute ?? "";
      const args = action?.Arguments ?? "";
      const command = args ? `${exe} ${args}`.trim() : exe;
      const schedule = buildCronFromTrigger(task.Triggers);

      jobs.push({
        jobId: makeJobId(deviceId, name),
        name: task.TaskName,
        schedule,
        command: command || "(no action)",
        source: "windows-task-scheduler",
        user: task.Author ?? null,
        sourceFile: task.TaskPath,
        detectedAt: new Date().toISOString(),
      });
    }
  } catch (err) {
    // PowerShell unavailable or access denied
  }
  return jobs;
}

export function discoverAllWindows(deviceId: string, filter: JobFilter = "all"): DiscoveredJob[] {
  return discoverWindowsTasks(deviceId, filter);
}

// ─── Task patching ─────────────────────────────────────────────────────────────

/**
 * Modifies a Windows Scheduled Task action in-place so that every execution
 * is automatically wrapped with `watcher wrap --job-id <jobId>`.
 *
 * Returns "OK" if the task was patched, "ALREADY_WRAPPED" if it was already.
 * Throws if the task cannot be found or access is denied.
 */
export function patchWindowsTask(
  taskName: string,
  taskPath: string,
  jobId: string,
  nodeExe: string,
  scriptPath: string
): "OK" | "ALREADY_WRAPPED" {

  const ps = `
$taskName  = '${psq(taskName)}'
$taskPath  = '${psq(taskPath)}'
$jobId     = '${psq(jobId)}'
$nodeExe   = '${psq(nodeExe)}'
$scriptPath = '${psq(scriptPath)}'

$t = Get-ScheduledTask -TaskName $taskName -TaskPath $taskPath -ErrorAction Stop
$a = $t.Actions[0]

if ($a.Arguments -like '*wrap --job-id*') {
  Write-Output 'ALREADY_WRAPPED'
  exit 0
}

$origExe  = $a.Execute
$origArgs = if ($a.Arguments) { $a.Arguments.Trim() } else { '' }

# Build: "<scriptPath>" wrap --job-id <id> -- "<origExe>" [origArgs]
$wrapArgs = """$scriptPath"" wrap --job-id $jobId -- ""$origExe"""
if ($origArgs -ne '') { $wrapArgs = "$wrapArgs $origArgs" }

$newAction = New-ScheduledTaskAction -Execute $nodeExe -Argument $wrapArgs
Set-ScheduledTask -TaskName $taskName -TaskPath $taskPath -Action $newAction -ErrorAction Stop | Out-Null
Write-Output 'OK'
`.trim();

  const encodedCmd = Buffer.from(ps, "utf16le").toString("base64");
  const out = execSync(
    `powershell.exe -NoProfile -NonInteractive -EncodedCommand ${encodedCmd}`,
    { encoding: "utf8", timeout: 15_000 }
  ).trim();

  if (out.includes("ALREADY_WRAPPED")) return "ALREADY_WRAPPED";
  return "OK";
}

// ─── File-based wrapping (no elevation required) ───────────────────────────────

/**
 * Fallback when Set-ScheduledTask is denied.
 *
 * Reads the task's Execute path via a read-only PowerShell call, then wraps
 * the file in-place:
 *   - original.bat  → original-watcher-inner.bat  (copy of original)
 *   - original.bat  ← wrapper that calls `watcher wrap -- cmd.exe /c original-watcher-inner.bat`
 *
 * Works for .bat, .cmd, and .ps1 task executables. Does not touch the Task
 * Scheduler entry — the task still calls the same filename.
 *
 * Returns:
 *   "PATCHED"          — wrapper file written successfully
 *   "ALREADY_WRAPPED"  — file already contains a watcher wrap for this jobId
 *   "UNSUPPORTED"      — file type not supported (.exe, missing, unreadable)
 */
export function autoWrapTaskFile(
  taskName: string,
  taskPath: string,
  jobId: string,
  nodeExe: string,
  watcherScript: string
): "PATCHED" | "ALREADY_WRAPPED" | "UNSUPPORTED" {
  // ── 1. Get Execute path (read-only PS — no admin needed) ──────────────────
  const ps = `
$t = Get-ScheduledTask -TaskName '${psq(taskName)}' -TaskPath '${psq(taskPath)}' -ErrorAction Stop
$a = $t.Actions[0]
Write-Output $a.Execute.Trim('"')
`.trim();

  let exePath: string;
  try {
    const encodedCmd = Buffer.from(ps, "utf16le").toString("base64");
    exePath = execSync(
      `powershell.exe -NoProfile -NonInteractive -EncodedCommand ${encodedCmd}`,
      { encoding: "utf8", timeout: 10_000 }
    ).trim();
  } catch {
    return "UNSUPPORTED";
  }

  if (!exePath || !fs.existsSync(exePath)) return "UNSUPPORTED";

  // ── 2. Only .bat / .cmd / .ps1 can be swapped without admin ──────────────
  const ext = path.extname(exePath).toLowerCase();
  if (![".bat", ".cmd", ".ps1"].includes(ext)) return "UNSUPPORTED";

  // ── 3. Already wrapped? ───────────────────────────────────────────────────
  let content: string;
  try { content = fs.readFileSync(exePath, "utf8"); } catch { return "UNSUPPORTED"; }
  if (content.includes(`--job-id ${jobId}`)) return "ALREADY_WRAPPED";
  // File is a wrapper for a *different* job — two tasks share the same file.
  // We cannot overwrite it without breaking the other job's monitoring.
  if (content.includes("--job-id ")) return "UNSUPPORTED";

  // ── 4. Copy original → inner ──────────────────────────────────────────────
  const dir       = path.dirname(exePath);
  const base      = path.basename(exePath, ext);
  const innerPath = path.join(dir, `${base}-watcher-inner${ext}`);

  // Don't overwrite an existing inner file — it may already hold the real state machine
  if (!fs.existsSync(innerPath)) {
    fs.copyFileSync(exePath, innerPath);
  }

  // ── 5. Write wrapper ──────────────────────────────────────────────────────
  const wrapper = ext === ".ps1"
    ? `# watcher-wrapper — do not edit\n` +
      `& "${nodeExe}" "${watcherScript}" wrap --job-id ${jobId} -- ` +
      `powershell.exe -ExecutionPolicy Bypass -File "${innerPath}"\n`
    : `@echo off\r\n` +
      `"${nodeExe}" "${watcherScript}" wrap --job-id ${jobId} -- ` +
      `cmd.exe /c "${innerPath}"\r\n`;

  fs.writeFileSync(exePath, wrapper, "utf8");
  return "PATCHED";
}
