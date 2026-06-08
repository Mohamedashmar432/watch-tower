import { execSync } from "node:child_process";
import fs from "node:fs";
import { readConfig, configExists, readJobsCache } from "../config.js";
import { get } from "../http.js";
import { ansi } from "../ansi.js";

function check(label: string, ok: boolean, detail?: string) {
  const icon = ok ? ansi.green("✓") : ansi.red("✗");
  const msg = ok ? ansi.green(label) : ansi.red(label);
  console.log(`  ${icon}  ${msg}${detail ? ansi.dim("  " + detail) : ""}`);
  return ok;
}

function checkWarn(label: string, ok: boolean, detail?: string) {
  const icon = ok ? ansi.green("✓") : ansi.yellow("⚠");
  const msg = ok ? ansi.green(label) : ansi.yellow(label);
  console.log(`  ${icon}  ${msg}${detail ? ansi.dim("  " + detail) : ""}`);
  return ok;
}

export async function cmdDoctor(): Promise<void> {
  console.log(ansi.bold("Watcher Doctor — diagnostics\n"));
  let allOk = true;

  // 1. Config
  console.log(ansi.dim("── Configuration ─────────────────────────────"));
  const hasConfig = configExists();
  allOk = check("Config file exists", hasConfig, hasConfig ? "" : "Run: watcher init --server <URL>") && allOk;

  if (hasConfig) {
    let cfg;
    try { cfg = readConfig(); } catch (e: any) {
      check("Config parseable", false, e.message);
      allOk = false;
    }

    if (cfg) {
      check("deviceId present", !!cfg.deviceId);
      check("deviceSecret present", !!cfg.deviceSecret);
      check("serverUrl present", !!cfg.serverUrl, cfg.serverUrl);
    }
  }

  console.log();

  // 2. Server connectivity
  if (hasConfig) {
    const cfg = readConfig();
    console.log(ansi.dim("── Server Connectivity ────────────────────────"));
    try {
      const res = await get<{ ok: boolean; version: string }>(`${cfg.serverUrl}/api/watcher/ping`);
      check("Server reachable", res.ok, `v${res.version}`);
    } catch (err: any) {
      check("Server reachable", false, err.message);
      allOk = false;
    }
    console.log();
  }

  // 3. Job cache
  console.log(ansi.dim("── Job Cache ──────────────────────────────────"));
  const jobs = readJobsCache();
  checkWarn("Jobs synced", jobs.length > 0, jobs.length === 0 ? "Run: watcher sync" : `${jobs.length} jobs`);
  const monitored = jobs.filter((j) => j.monitoringEnabled);
  checkWarn("Monitored jobs", monitored.length > 0 || jobs.length === 0,
    jobs.length > 0 ? `${monitored.length}/${jobs.length} jobs monitored` : "");
  console.log();

  // 4. System tools
  console.log(ansi.dim("── System Tools ───────────────────────────────"));

  if (process.platform === "win32") {
    try {
      execSync("powershell.exe -Command \"exit 0\"", { timeout: 5000, stdio: "ignore" });
      check("PowerShell available", true);
    } catch {
      check("PowerShell available", false, "Required for Windows task discovery");
      allOk = false;
    }
  } else {
    try {
      execSync("crontab -l 2>/dev/null; exit 0", { timeout: 3000, stdio: "ignore" });
      check("crontab accessible", true);
    } catch {
      checkWarn("crontab accessible", false, "User crontab may be empty");
    }
    checkWarn("/etc/cron.d readable", fs.existsSync("/etc/cron.d"));
    checkWarn("systemd available", (() => {
      try { execSync("systemctl --version", { timeout: 2000, stdio: "ignore" }); return true; } catch { return false; }
    })());
  }

  console.log();

  if (allOk) {
    console.log(ansi.ok("All checks passed!"));
  } else {
    console.log(ansi.err("Some checks failed. Fix the issues above and re-run."));
    process.exit(1);
  }
}
