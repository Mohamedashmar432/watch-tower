import { readConfig } from "../config.js";
import { get } from "../http.js";
import { ansi } from "../ansi.js";

export async function cmdPing(): Promise<void> {
  const cfg = readConfig();
  const url = `${cfg.serverUrl}/api/watcher/ping`;
  process.stdout.write(`Pinging ${url}… `);
  try {
    const start = Date.now();
    const res = await get<{ ok: boolean; version: string; timestamp: number }>(url);
    const ms = Date.now() - start;
    if (res.ok) {
      console.log(ansi.ok(`${ms}ms (server v${res.version})`));
    } else {
      console.log(ansi.err("Server returned ok=false"));
      process.exit(1);
    }
  } catch (err: any) {
    console.log(ansi.err(`Failed: ${err.message}`));
    process.exit(1);
  }
}
