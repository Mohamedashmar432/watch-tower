import os from "node:os";
import { post, request } from "../http.js";
import { writeConfig, readConfig, configExists, clearConfig } from "../config.js";
import { ansi } from "../ansi.js";

interface InitOptions {
  server: string;
  force?: boolean;
}

export async function cmdInit(opts: InitOptions): Promise<void> {
  const serverUrl = opts.server.replace(/\/$/, "");

  if (configExists() && !opts.force) {
    // Verify the device is still active on the server before refusing re-registration.
    // The device may have been deleted from the dashboard while the local config file remains.
    const cfg = readConfig();
    try {
      const res = await request(`${cfg.serverUrl}/api/watcher/devices/verify`, {
        method: "GET",
        headers: { "X-Device-Id": cfg.deviceId, "X-Device-Secret": cfg.deviceSecret },
        timeoutMs: 8_000,
      });

      if (res.status === 200) {
        // Device is still valid on the server
        console.log(ansi.warn("Device already registered. Use --force to re-register."));
        process.exit(1);
      }

      // 401 / 404 = device was deleted from the dashboard
      console.log(ansi.warn("Device was deleted from the dashboard. Clearing local config and re-registering…"));
      clearConfig();
    } catch {
      // Network error — server unreachable; don't silently re-register
      console.error(ansi.err("Cannot reach the server to verify device status. Check your network and server URL."));
      process.exit(1);
    }
  }

  console.log(ansi.info(`Registering with ${serverUrl}…`));

  const hostname = os.hostname();
  const platform = process.platform;
  const arch = process.arch;
  const nodeOs = platform === "win32" ? "win32" : platform === "darwin" ? "darwin" : "linux";

  try {
    const data = await post<{ deviceId: string; deviceSecret: string; registered: boolean }>(
      `${serverUrl}/api/watcher/devices/init`,
      {
        hostname,
        os: nodeOs,
        platform,
        arch,
        agentVersion: "0.1.0",
      }
    );

    writeConfig({
      deviceId: data.deviceId,
      deviceSecret: data.deviceSecret,
      serverUrl,
      hostname,
      registeredAt: new Date().toISOString(),
    });

    console.log(ansi.ok(`Registered successfully!`));
    console.log(`  Device ID : ${ansi.cyan(data.deviceId)}`);
    console.log(`  Server    : ${ansi.cyan(serverUrl)}`);
    console.log(`  Hostname  : ${ansi.cyan(hostname)}`);
    console.log();
    console.log(`Next step: run ${ansi.bold("watcher sync")} to discover and upload your cron jobs.`);
  } catch (err: any) {
    console.error(ansi.err(`Registration failed: ${err.message}`));
    process.exit(1);
  }
}
