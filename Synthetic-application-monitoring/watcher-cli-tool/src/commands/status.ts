import { readConfig, configExists } from "../config.js";
import { get } from "../http.js";
import { ansi } from "../ansi.js";

export async function cmdStatus(): Promise<void> {
  if (!configExists()) {
    console.log(ansi.warn("Not initialized. Run: watcher init --server <URL>"));
    process.exit(1);
  }

  const cfg = readConfig();
  console.log(ansi.bold("Watcher Status"));
  console.log(`  Device ID : ${ansi.cyan(cfg.deviceId)}`);
  console.log(`  Hostname  : ${cfg.hostname}`);
  console.log(`  Server    : ${cfg.serverUrl}`);
  console.log(`  Registered: ${new Date(cfg.registeredAt).toLocaleString()}`);
  console.log();

  // Ping server
  process.stdout.write(`  Server health: `);
  try {
    const res = await get<{ ok: boolean; version: string }>(`${cfg.serverUrl}/api/watcher/ping`);
    console.log(ansi.ok(`OK (v${res.version})`));
  } catch {
    console.log(ansi.err("Unreachable"));
  }
}
