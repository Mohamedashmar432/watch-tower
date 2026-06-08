import { useLocation } from "wouter";
import {
  ArrowLeft, Copy, Terminal, Server, Folder, Wrench,
  MonitorCheck, Layers, FileCode2, HelpCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";

// ─── Code block ───────────────────────────────────────────────────────────────

function CodeBlock({ code }: { code: string }) {
  const { toast } = useToast();
  return (
    <div className="relative group">
      <pre className="rounded-md bg-zinc-950 text-zinc-100 dark:bg-zinc-900 p-4 text-xs font-mono overflow-x-auto whitespace-pre leading-relaxed">
        {code}
      </pre>
      <Button
        size="icon"
        variant="ghost"
        className="absolute top-2 right-2 h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
        onClick={() => { navigator.clipboard.writeText(code); toast({ title: "Copied!" }); }}
      >
        <Copy className="h-3 w-3" />
      </Button>
    </div>
  );
}

// ─── Section wrapper ──────────────────────────────────────────────────────────

function Section({
  id, icon: Icon, title, description, children,
}: {
  id: string;
  icon: React.ElementType;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="space-y-4 scroll-mt-4">
      <div className="flex items-start gap-2">
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10">
          <Icon className="h-4 w-4 text-primary" />
        </div>
        <div>
          <h2 className="text-base font-semibold leading-tight">{title}</h2>
          {description && (
            <p className="text-sm text-muted-foreground mt-0.5">{description}</p>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}

// ─── Command reference row ────────────────────────────────────────────────────

function CmdCard({
  cmd, desc, flags, example,
}: {
  cmd: string;
  desc: string;
  flags?: { flag: string; desc: string; required?: boolean }[];
  example?: string;
}) {
  return (
    <Card>
      <CardContent className="pt-4 space-y-3">
        <div className="flex items-start gap-3">
          <code className="rounded bg-primary/10 text-primary px-2 py-0.5 font-mono text-xs font-semibold shrink-0">
            {cmd}
          </code>
          <p className="text-sm text-muted-foreground leading-relaxed">{desc}</p>
        </div>
        {flags && flags.length > 0 && (
          <div className="rounded-md bg-muted/50 border px-3 py-2 space-y-1.5">
            {flags.map((f) => (
              <div key={f.flag} className="grid grid-cols-[10rem_1fr] gap-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <code className="font-mono text-foreground">{f.flag}</code>
                  {f.required && (
                    <Badge variant="destructive" className="text-[10px] px-1 py-0 h-4">required</Badge>
                  )}
                </div>
                <span className="text-muted-foreground">{f.desc}</span>
              </div>
            ))}
          </div>
        )}
        {example && (
          <CodeBlock code={example} />
        )}
      </CardContent>
    </Card>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function WatcherCliDocsPage() {
  const [, setLocation] = useLocation();

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-10">

      {/* Header */}
      <div className="flex items-start gap-3">
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0 mt-0.5"
          onClick={() => setLocation("/watcher/devices")}
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold">Watcher CLI Reference</h1>
          <p className="text-sm text-muted-foreground mt-1 max-w-xl">
            The <code className="font-mono text-xs bg-muted px-1 rounded">watcher</code> agent
            runs on any machine — Linux, macOS, or Windows — and auto-discovers scheduled
            jobs, uploading them to SynthMon for heartbeat monitoring.
          </p>
          <div className="flex items-center gap-2 mt-2">
            <Badge variant="outline" className="text-xs gap-1">
              <Terminal className="h-3 w-3" /> v0.1.0
            </Badge>
            <Badge variant="outline" className="text-xs">Node 18+ required</Badge>
          </div>
        </div>
      </div>

      <Separator />

      {/* ── Installation ─────────────────────────────────────────────────── */}
      <Section
        id="install"
        icon={Server}
        title="Installation"
        description="Choose your platform below. Node.js 18 or later must already be installed."
      >
        <Tabs defaultValue="linux">
          <TabsList className="flex-wrap h-auto gap-1">
            <TabsTrigger value="linux">Linux / macOS</TabsTrigger>
            <TabsTrigger value="windows">Windows</TabsTrigger>
          </TabsList>

          {/* Linux / macOS */}
          <TabsContent value="linux" className="space-y-3 mt-4">
            <p className="text-sm text-muted-foreground">
              One-line installer — downloads the binary to{" "}
              <code className="font-mono text-xs bg-muted px-1 rounded">~/.local/bin/watcher</code>{" "}
              and prints next steps.
            </p>
            <CodeBlock code={`curl -fsSL http://YOUR_SERVER/install.sh | sh`} />

            <p className="text-sm font-medium mt-2">Manual install</p>
            <CodeBlock code={`# 1. Download binary
curl -fsSL http://YOUR_SERVER/install/watcher -o ~/.local/bin/watcher
chmod +x ~/.local/bin/watcher

# 2. Add ~/.local/bin to PATH if not already there
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc && source ~/.bashrc

# 3. Verify
watcher --version`} />
          </TabsContent>

          {/* Windows */}
          <TabsContent value="windows" className="space-y-3 mt-4">
            <p className="text-sm text-muted-foreground">
              Run the one-liner in PowerShell. It downloads the binary to{" "}
              <code className="font-mono text-xs bg-muted px-1 rounded">
                %LOCALAPPDATA%\watcher\
              </code>{" "}
              and creates a <code className="font-mono text-xs bg-muted px-1 rounded">watcher.cmd</code>{" "}
              launcher so you can run <code className="font-mono text-xs bg-muted px-1 rounded">watcher</code>{" "}
              from any terminal.
            </p>
            <CodeBlock code={`# PowerShell (5.1 or later)
iwr -useb http://YOUR_SERVER/install.ps1 | iex`} />

            <p className="text-sm font-medium mt-2">Manual install (PowerShell)</p>
            <CodeBlock code={`$dir = "$env:LOCALAPPDATA\\watcher"
New-Item -ItemType Directory -Force $dir | Out-Null

# Download the binary
iwr http://YOUR_SERVER/install/watcher -OutFile "$dir\\watcher.js" -UseBasicParsing

# Create a .cmd launcher
'@echo off
node "%LOCALAPPDATA%\\watcher\\watcher.js" %*' | Set-Content "$dir\\watcher.cmd" -Encoding ASCII

# Add to user PATH (restart terminal after)
$p = [Environment]::GetEnvironmentVariable("PATH","User")
[Environment]::SetEnvironmentVariable("PATH","$p;$dir","User")

# Verify (after restarting terminal)
watcher --version`} />

            <div className="rounded-md bg-blue-500/10 border border-blue-500/20 px-3 py-2 text-xs text-muted-foreground">
              <strong className="text-foreground">Note:</strong> After installation you must restart
              your terminal (or open a new one) so the updated PATH is applied.
            </div>
          </TabsContent>
        </Tabs>
      </Section>

      {/* ── Quick start ──────────────────────────────────────────────────── */}
      <Section
        id="quickstart"
        icon={MonitorCheck}
        title="Quick Start"
        description="Three commands to get a machine reporting into SynthMon."
      >
        <CodeBlock code={`# 1. Register this machine with SynthMon
watcher init --server http://YOUR_SERVER

# 2. Discover scheduled jobs and upload them
watcher sync

# 3. Check everything is working
watcher status`} />
        <p className="text-xs text-muted-foreground">
          After <code className="font-mono">sync</code>, open the dashboard and click the device to
          enable monitoring on individual jobs.
        </p>
      </Section>

      {/* ── Commands ─────────────────────────────────────────────────────── */}
      <Section
        id="commands"
        icon={Terminal}
        title="Commands"
        description="All commands accept --help for inline usage."
      >
        <div className="space-y-3">
          <CmdCard
            cmd="watcher init"
            desc="Register this machine with the SynthMon dashboard. Saves a config file with your device ID and secret."
            flags={[
              { flag: "--server <url>", desc: "Dashboard base URL, e.g. http://synthmon.example.com", required: true },
              { flag: "--force",        desc: "Re-register even if a config already exists" },
            ]}
            example={`watcher init --server http://localhost:5000`}
          />

          <CmdCard
            cmd="watcher sync"
            desc="Scan this machine for scheduled jobs (crontab, /etc/cron.d, systemd timers, Windows Task Scheduler) and upload them to the dashboard. Safe to run repeatedly — job IDs are deterministic so there are no duplicates. On Windows you will be prompted to choose between user-created tasks only or all tasks."
            flags={[
              { flag: "--filter user",  desc: "Windows only: only user-created tasks (skips \\Microsoft\\* and \\Windows\\* system tasks) — recommended default" },
              { flag: "--filter all",   desc: "Windows only: all 300+ enabled tasks including system tasks, auto-chunked in batches of 50" },
            ]}
            example={`# Interactive (prompts on Windows)
watcher sync

# Non-interactive
watcher sync --filter user
watcher sync --filter all`}
          />

          <CmdCard
            cmd="watcher status"
            desc="Print your device ID, server URL, and ping the dashboard to verify connectivity."
            example={`watcher status\n# Watcher Status\n#   Device ID : a1b2c3d4-...\n#   Hostname  : my-server\n#   Server    : http://localhost:5000\n#   Server health: ✓ OK (v0.1.0)`}
          />

          <CmdCard
            cmd="watcher list"
            desc="List jobs from the last sync using the local cache. No network call — works offline."
            example={`watcher list`}
          />

          <CmdCard
            cmd="watcher discover"
            desc="Preview what jobs would be discovered on this machine without uploading. Useful for debugging or testing before running sync."
            flags={[
              { flag: "--filter user", desc: "Windows: show only user-created tasks (default on Windows)" },
              { flag: "--filter all",  desc: "Windows: show all tasks including system tasks" },
            ]}
            example={`watcher discover
watcher discover --filter user`}
          />

          <CmdCard
            cmd="watcher apply"
            desc="Interactively enable monitoring for selected jobs and — on Windows — automatically patch the Task Scheduler action so every execution is wrapped with watcher wrap. No code changes needed in your scripts."
            example={`# Lists all synced jobs, select which ones to monitor
watcher apply

# After apply, the Windows task action becomes:
#   node watcher.cjs wrap --job-id <id> -- <original-command>`}
          />

          <CmdCard
            cmd="watcher wrap"
            desc="Run any command with automatic heartbeat monitoring. Sends /start before the process starts, then /success or /fail based on exit code. The monitored job must have monitoring enabled in the dashboard first."
            flags={[
              { flag: "--job-id <id>",  desc: "Job ID from watcher list — looks up slug and secret automatically" },
              { flag: "--slug <slug>",  desc: "Override: use this heartbeat slug directly" },
              { flag: "--secret <s>",   desc: "Override: use this heartbeat secret directly" },
            ]}
            example={`# Using job ID (recommended)
watcher wrap --job-id abc123def456 -- python3 /opt/jobs/export.py

# Using slug + secret directly
watcher wrap --slug my-job --secret sk_abc123 -- bash /etc/cron.daily/backup

# Can also wrap a cron command verbatim
watcher wrap --job-id abc123def456 -- /usr/local/bin/my-script.sh --arg value`}
          />

          <CmdCard
            cmd="watcher snippet"
            desc="Print a heartbeat integration snippet for a job, ready to paste into your cron script."
            flags={[
              { flag: "<job-id>",       desc: "Job ID (from watcher list)", required: true },
              { flag: "--lang <lang>",  desc: "Output language: curl | bash | python | node | go | php  (default: bash)" },
            ]}
            example={`watcher snippet abc123def456 --lang python`}
          />

          <CmdCard
            cmd="watcher doctor"
            desc="Run a full diagnostics check: config file, server connectivity, job cache state, and platform-specific tools (crontab or PowerShell)."
            example={`watcher doctor\n# Watcher Doctor — diagnostics\n# ── Configuration ────────\n#   ✓  Config file exists\n#   ✓  deviceId present\n# ── Server Connectivity ──\n#   ✓  Server reachable  v0.1.0\n# ── System Tools ─────────\n#   ✓  crontab accessible`}
          />

          <CmdCard
            cmd="watcher ping"
            desc="Send a single GET /api/watcher/ping to the configured server and print the response. Quick connectivity check."
            example={`watcher ping\n# ✓ Server OK — v0.1.0`}
          />
        </div>
      </Section>

      {/* ── Discovery sources ────────────────────────────────────────────── */}
      <Section
        id="discovery"
        icon={Layers}
        title="Job Discovery Sources"
        description="What the agent scans on each platform."
      >
        <div className="grid sm:grid-cols-2 gap-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Terminal className="h-4 w-4 text-primary" />
                Linux / macOS
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5 text-xs text-muted-foreground">
              <p>• <strong className="text-foreground">User crontab</strong> — <code className="font-mono">crontab -l</code></p>
              <p>• <strong className="text-foreground">/etc/cron.d</strong> — system-wide cron files</p>
              <p>• <strong className="text-foreground">cron.{"{hourly,daily,weekly,monthly}"}</strong></p>
              <p>• <strong className="text-foreground">systemd timers</strong> — <code className="font-mono">systemctl list-timers</code></p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <MonitorCheck className="h-4 w-4 text-primary" />
                Windows
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5 text-xs text-muted-foreground">
              <p>• <strong className="text-foreground">Task Scheduler</strong> — all non-disabled tasks</p>
              <p>• Reads task name, path, author, triggers, actions</p>
              <p>• Uses PowerShell <code className="font-mono">Get-ScheduledTask</code></p>
              <p>• Trigger types: Daily, Weekly, Repetition, TimeTrigger</p>
            </CardContent>
          </Card>
        </div>
      </Section>

      {/* ── Heartbeat integration ────────────────────────────────────────── */}
      <Section
        id="heartbeat"
        icon={FileCode2}
        title="Heartbeat Integration"
        description="Once monitoring is enabled in the dashboard, instrument your job to send heartbeats."
      >
        <Tabs defaultValue="wrap">
          <TabsList className="flex-wrap h-auto gap-1">
            <TabsTrigger value="wrap">watcher wrap</TabsTrigger>
            <TabsTrigger value="bash">bash</TabsTrigger>
            <TabsTrigger value="python">Python</TabsTrigger>
            <TabsTrigger value="node">Node.js</TabsTrigger>
          </TabsList>

          <TabsContent value="wrap" className="mt-4 space-y-2">
            <p className="text-sm text-muted-foreground">
              Easiest option — wraps your existing command with zero code changes. Requires the job to
              be monitored in the dashboard and{" "}
              <code className="font-mono text-xs bg-muted px-1 rounded">watcher sync</code> to have run.
            </p>
            <CodeBlock code={`# List jobs to find the job ID
watcher list

# Wrap your existing cron command
watcher wrap --job-id abc123def456 -- python3 /opt/jobs/export.py

# Or use it directly in a crontab entry:
# 0 9 * * * /usr/local/bin/watcher wrap --job-id abc123def456 -- /opt/jobs/export.py`} />
          </TabsContent>

          <TabsContent value="bash" className="mt-4 space-y-2">
            <p className="text-sm text-muted-foreground">
              Copy the snippet from the dashboard or run{" "}
              <code className="font-mono text-xs bg-muted px-1 rounded">
                watcher snippet &lt;job-id&gt; --lang bash
              </code>.
            </p>
            <CodeBlock code={`#!/usr/bin/env bash
set -euo pipefail

SECRET="<heartbeat-secret>"
BASE="http://YOUR_SERVER/api/cron/<slug>"

_ping() {
  curl -sf -X POST "$BASE/$1" \\
       -H "X-Heartbeat-Secret: $SECRET" \\
       \${2:+-H "Content-Type: application/json" -d "$2"}
}

_ping start
trap '_ping fail "{\"error\":\"unexpected exit\"}"' ERR

# --- your job here ---

_ping success`} />
          </TabsContent>

          <TabsContent value="python" className="mt-4">
            <CodeBlock code={`import requests, sys

SECRET = "<heartbeat-secret>"
BASE   = "http://YOUR_SERVER/api/cron/<slug>"
HEADERS = {"X-Heartbeat-Secret": SECRET}

def ping(path, body=None):
    try:
        requests.post(BASE + path, headers=HEADERS, json=body, timeout=10)
    except Exception:
        pass  # never block the job

ping("/start")
try:
    # --- your job here ---
    ping("/success")
except Exception as e:
    ping("/fail", {"error": str(e)})
    sys.exit(1)`} />
          </TabsContent>

          <TabsContent value="node" className="mt-4">
            <CodeBlock code={`// Node 18+ built-in fetch
const SECRET = "<heartbeat-secret>";
const BASE   = "http://YOUR_SERVER/api/cron/<slug>";

async function ping(path, body) {
  try {
    await fetch(BASE + path, {
      method: "POST",
      headers: body
        ? { "X-Heartbeat-Secret": SECRET, "Content-Type": "application/json" }
        : { "X-Heartbeat-Secret": SECRET },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {}  // never block the job
}

await ping("/start");
try {
  // --- your job here ---
  await ping("/success");
} catch (err) {
  await ping("/fail", { error: err.message });
  process.exit(1);
}`} />
          </TabsContent>
        </Tabs>

        <div className="rounded-md bg-muted/50 border px-3 py-2.5 text-xs text-muted-foreground space-y-1 mt-2">
          <p className="font-medium text-foreground">Heartbeat endpoints</p>
          <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 font-mono">
            <span>POST /api/cron/{"{slug}"}/start</span>   <span className="text-muted-foreground">Job started</span>
            <span>POST /api/cron/{"{slug}"}/success</span> <span className="text-muted-foreground">Job finished OK</span>
            <span>POST /api/cron/{"{slug}"}/fail</span>    <span className="text-muted-foreground">Job failed — body: <code>{"{ \"error\": \"reason\" }"}</code></span>
          </div>
          <p className="mt-1">All endpoints require the <code className="font-mono">X-Heartbeat-Secret</code> header.</p>
        </div>
      </Section>

      {/* ── Config file ──────────────────────────────────────────────────── */}
      <Section
        id="config"
        icon={Folder}
        title="Config File"
        description="Created by watcher init. Keep this file secure — it contains your device secret."
      >
        <div className="grid sm:grid-cols-2 gap-3 text-xs">
          {[
            { platform: "Linux / macOS", path: "~/.watcher/config.json" },
            { platform: "Windows", path: "%PROGRAMDATA%\\watcher\\config.json" },
          ].map(({ platform, path }) => (
            <div key={platform} className="rounded-md border p-3 space-y-1">
              <p className="font-medium">{platform}</p>
              <code className="font-mono text-muted-foreground block break-all">{path}</code>
            </div>
          ))}
        </div>
        <CodeBlock code={`{
  "deviceId":     "550e8400-e29b-41d4-a716-446655440000",
  "deviceSecret": "kept-private-used-for-api-auth",
  "serverUrl":    "http://your-server:5000",
  "hostname":     "my-production-server",
  "registeredAt": "2026-01-01T00:00:00.000Z"
}`} />
      </Section>

      {/* ── Troubleshooting ──────────────────────────────────────────────── */}
      <Section
        id="troubleshooting"
        icon={HelpCircle}
        title="Troubleshooting"
      >
        <div className="space-y-3">
          {[
            {
              q: "command not found: watcher",
              a: `~/.local/bin is not in your PATH. Add it:\n  echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc && source ~/.bashrc\n\nOn Windows, restart your terminal after installation so the updated PATH takes effect.`,
            },
            {
              q: "Registration failed: connect ECONNREFUSED",
              a: `The server is not reachable at the URL provided.\n\nCheck that the SynthMon server is running (npm run dev) and the URL is correct.\nExample: watcher init --server http://localhost:5000`,
            },
            {
              q: "No scheduled jobs found after watcher sync",
              a: `On Linux/macOS: check you have cron entries (crontab -l).\nOn Windows: open Task Scheduler and verify tasks exist.\n\nRun watcher discover to preview what the agent can see without uploading.`,
            },
            {
              q: "watcher doctor: PowerShell unavailable",
              a: `PowerShell must be in PATH on Windows. Run Get-Host in a PowerShell window to verify.\nIf running from a restricted shell, try running as Administrator or from PowerShell directly.`,
            },
            {
              q: "Jobs disappear (show as removed) after sync",
              a: `If a job no longer appears in crontab / Task Scheduler, the watcher marks it as removed.\nRe-add the cron entry and run watcher sync again to restore it.`,
            },
            {
              q: "watcher wrap exits with error: Monitoring not configured",
              a: `Enable monitoring for this job — either from the SynthMon dashboard or by running:\n  watcher apply\n\nThen run watcher sync again so the local cache is updated with the heartbeat slug and secret.`,
            },
          ].map(({ q, a }) => (
            <div key={q} className="rounded-md border p-3 space-y-2">
              <p className="text-sm font-medium">{q}</p>
              <pre className="text-xs text-muted-foreground whitespace-pre-wrap font-sans leading-relaxed">{a}</pre>
            </div>
          ))}
        </div>
      </Section>

      {/* ── Diagnostics quick-ref ─────────────────────────────────────────── */}
      <Section
        id="diagnostics"
        icon={Wrench}
        title="Diagnostics Reference"
        description="Run watcher doctor to check all of these at once."
      >
        <div className="rounded-md border overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-muted/50">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Check</th>
                <th className="text-left px-3 py-2 font-medium">What it verifies</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {[
                ["Config file exists",     "~/.watcher/config.json or %PROGRAMDATA%\\watcher\\config.json"],
                ["Config parseable",       "JSON is valid, deviceId and deviceSecret are present"],
                ["Server reachable",       "GET /api/watcher/ping returns { ok: true }"],
                ["Jobs synced",            "Local jobs cache (~/.watcher/jobs.json) is not empty"],
                ["Monitored jobs",         "At least one job has monitoring enabled"],
                ["crontab accessible",     "(Linux/macOS) crontab -l runs without error"],
                ["/etc/cron.d readable",   "(Linux) directory exists and is readable"],
                ["systemd available",      "(Linux) systemctl --version succeeds"],
                ["PowerShell available",   "(Windows) powershell.exe -Command exit 0 succeeds"],
              ].map(([check, detail]) => (
                <tr key={check} className="hover:bg-muted/30">
                  <td className="px-3 py-2 font-mono font-medium">{check}</td>
                  <td className="px-3 py-2 text-muted-foreground">{detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

    </div>
  );
}
