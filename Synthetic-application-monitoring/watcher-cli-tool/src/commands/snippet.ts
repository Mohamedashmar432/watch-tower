import { readConfig, readJobsCache } from "../config.js";
import { get } from "../http.js";
import { ansi } from "../ansi.js";

interface SnippetsResponse {
  slug: string;
  secret: string;
  snippets: Record<string, string>;
}

type Lang = "curl" | "bash" | "python" | "node" | "go" | "php";
const LANGS: Lang[] = ["curl", "bash", "python", "node", "go", "php"];

interface SnippetOptions {
  lang: Lang;
}

export async function cmdSnippet(jobId: string, opts: SnippetOptions): Promise<void> {
  const lang = opts.lang ?? "bash";
  if (!LANGS.includes(lang)) {
    console.error(ansi.err(`Unknown language: ${lang}. Choose from: ${LANGS.join(", ")}`));
    process.exit(1);
  }

  // Check cache first
  const jobs = readJobsCache();
  const cached = jobs.find((j) => j.jobId === jobId);
  if (cached && !cached.monitoringEnabled) {
    console.error(ansi.err("Monitoring not enabled for this job. Enable it in the dashboard first."));
    process.exit(1);
  }

  const cfg = readConfig();

  try {
    const data = await get<SnippetsResponse>(
      `${cfg.serverUrl}/api/watcher/jobs/${jobId}/snippets`,
      {
        "X-Device-Id": cfg.deviceId,
        "X-Device-Secret": cfg.deviceSecret,
      }
    );

    const code = data.snippets[lang];
    if (!code) {
      console.error(ansi.err(`No snippet available for language: ${lang}`));
      process.exit(1);
    }

    console.log(code);
  } catch (err: any) {
    console.error(ansi.err(`Failed to get snippet: ${err.message}`));
    process.exit(1);
  }
}
