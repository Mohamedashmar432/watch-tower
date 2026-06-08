import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export interface WatcherConfig {
  deviceId: string;
  deviceSecret: string;
  serverUrl: string;
  hostname: string;
  registeredAt: string;
}

// ─── Config file path ──────────────────────────────────────────────────────────

function configDir(): string {
  if (process.platform === "win32") {
    return path.join(process.env.PROGRAMDATA ?? "C:\\ProgramData", "watcher");
  }
  return path.join(os.homedir(), ".watcher");
}

function configPath(): string {
  return path.join(configDir(), "config.json");
}

// ─── Read / Write ─────────────────────────────────────────────────────────────

export function configExists(): boolean {
  return fs.existsSync(configPath());
}

export function readConfig(): WatcherConfig {
  const p = configPath();
  if (!fs.existsSync(p)) {
    throw new Error(
      `No watcher config found at ${p}\nRun: watcher init --server <URL>`
    );
  }
  try {
    return JSON.parse(fs.readFileSync(p, "utf8")) as WatcherConfig;
  } catch {
    throw new Error(`Failed to parse config at ${p}`);
  }
}

export function clearConfig(): void {
  const dir = configDir();
  const cfg = path.join(dir, "config.json");
  const jobs = path.join(dir, "jobs.json");
  try { fs.unlinkSync(cfg); } catch { /* already gone */ }
  try { fs.unlinkSync(jobs); } catch { /* already gone */ }
}

export function writeConfig(cfg: WatcherConfig): void {
  const dir = configDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  // On Unix, restrict permissions so deviceSecret is not world-readable
  fs.writeFileSync(configPath(), JSON.stringify(cfg, null, 2), { mode: 0o600 });
}

// ─── Jobs cache ────────────────────────────────────────────────────────────────

export interface CachedJob {
  jobId: string;
  name: string;
  slug: string | null;
  secret: string | null;
  monitoringEnabled: boolean;
}

function jobsCachePath(): string {
  return path.join(configDir(), "jobs.json");
}

export function readJobsCache(): CachedJob[] {
  const p = jobsCachePath();
  if (!fs.existsSync(p)) return [];
  try {
    return JSON.parse(fs.readFileSync(p, "utf8")) as CachedJob[];
  } catch {
    return [];
  }
}

export function writeJobsCache(jobs: CachedJob[]): void {
  const dir = configDir();
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(jobsCachePath(), JSON.stringify(jobs, null, 2));
}
