import { spawn } from "node:child_process";
import { readConfig, readJobsCache } from "../config.js";
import { post } from "../http.js";
import { ansi } from "../ansi.js";

interface WrapOptions {
  jobId?: string;
  slug?: string;
  secret?: string;
}

export async function cmdWrap(command: string[], opts: WrapOptions): Promise<void> {
  if (command.length === 0) {
    console.error(ansi.err("No command specified. Usage: watcher wrap [options] -- <command>"));
    process.exit(1);
  }

  // Resolve slug + secret
  let slug: string | null = opts.slug ?? null;
  let secret: string | null = opts.secret ?? null;
  let serverUrl: string;

  try {
    const cfg = readConfig();
    serverUrl = cfg.serverUrl;

    if (!slug && opts.jobId) {
      const jobs = readJobsCache();
      const job = jobs.find((j) => j.jobId === opts.jobId);
      if (job) { slug = job.slug; secret = job.secret; }
    }
  } catch (err: any) {
    if (!slug || !secret) {
      console.error(ansi.err(`${err.message}\nProvide --slug and --secret explicitly.`));
      process.exit(1);
    }
    serverUrl = "";
  }

  if (!slug || !secret) {
    console.error(ansi.err("Monitoring not configured for this job. Run `watcher sync` first, or provide --slug and --secret."));
    process.exit(1);
  }

  const base = `${serverUrl}/api/cron/${slug}`;
  const headers = { "X-Heartbeat-Secret": secret, "Content-Type": "application/json" };

  async function ping(path: string, body?: object) {
    try {
      await post(`${base}${path}`, body ?? {}, { "X-Heartbeat-Secret": secret! });
    } catch (err: any) {
      // Never block the job
      console.error(ansi.warn(`Heartbeat ${path} failed: ${err.message}`));
    }
  }

  // Fire start heartbeat
  await ping("/start");
  console.log(ansi.info(`Started job monitoring: ${slug}`));

  let [bin, ...args] = command;
  // On Windows, .bat and .cmd files cannot be spawned directly (no shell interpreter).
  // Wrap them with cmd.exe /c so Task Scheduler tasks that point directly to batch
  // files still execute correctly when called via watcher wrap.
  if (process.platform === "win32" && /\.(bat|cmd)$/i.test(bin ?? "")) {
    args = ["/c", bin!, ...args];
    bin  = "cmd.exe";
  }
  const proc = spawn(bin!, args, { stdio: "inherit", shell: false });

  const exitCode = await new Promise<number>((resolve) => {
    proc.on("close", (code) => resolve(code ?? 1));
    proc.on("error", async (err) => {
      await ping("/fail", { error: err.message });
      console.error(ansi.err(`Failed to start process: ${err.message}`));
      resolve(1);
    });
  });

  if (exitCode === 0) {
    await ping("/success");
    console.log(ansi.ok(`Job completed successfully`));
  } else {
    await ping("/fail", { error: `Process exited with code ${exitCode}` });
    console.error(ansi.err(`Job failed with exit code ${exitCode}`));
    process.exit(exitCode);
  }
}
