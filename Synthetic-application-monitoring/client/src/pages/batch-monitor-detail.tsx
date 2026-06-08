import { useState } from "react";
import { useRoute, useLocation, Link } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  ArrowLeft, CheckCircle2, XCircle, AlertTriangle, Clock,
  RefreshCw, Copy, Eye, EyeOff, Pencil, Trash2, Play, Check,
  ChevronRight, ChevronLeft, Terminal, ChevronsLeft, ChevronsRight,
  Hourglass, Info, Mail, Globe,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { describeCron } from "@/components/cron-builder";
import {
  ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ResponsiveContainer,
} from "recharts";

// ─── Types ────────────────────────────────────────────────────────────────────

interface BatchMonitor {
  id: string;
  name: string;
  slug: string;
  cronExpression: string;
  timezone: string;
  enabled: boolean;
  expectedDurationSec: number;
  gracePeriodSec: number;
  heartbeatSecret: string;
  alertChannels: Array<{ type: string; recipient: string }>;
  createdAt: string;
}

interface MonitorStats {
  nextRun: string | null;
  total: number;
  succeeded: number;
  delayed: number;
  missed: number;
  avgDuration: number | null;
  uptimePct: number | null;
  recent: Array<{ startedAt: string; status: string }>;
}

interface Execution {
  id: string;
  status: "running" | "success" | "failed" | "missed" | "timeout" | "delayed";
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
  errorMessage: string | null;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtDuration(ms: number | null): string {
  if (!ms) return "—";
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.floor((ms % 60_000) / 1000)}s`;
}

function fmtSeconds(s: number): string {
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  return `${(s / 3600) % 1 === 0 ? s / 3600 : (s / 3600).toFixed(1)}h`;
}

function fmtDate(d: string | null): string {
  if (!d) return "—";
  return new Date(d).toLocaleString(undefined, {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

function fmtDateFull(d: string | null): string {
  if (!d) return "—";
  return new Date(d).toLocaleString();
}

// ─── Status config ────────────────────────────────────────────────────────────

const STATUS = {
  success: { label: "Success", color: "text-green-600",  dot: "bg-green-500",  icon: CheckCircle2 },
  failed:  { label: "Failed",  color: "text-red-600",    dot: "bg-red-500",    icon: XCircle      },
  missed:  { label: "Missed",  color: "text-yellow-600", dot: "bg-yellow-400", icon: AlertTriangle},
  timeout: { label: "Timeout", color: "text-orange-600", dot: "bg-orange-400", icon: Clock        },
  running: { label: "Running", color: "text-blue-600",   dot: "bg-blue-400",   icon: RefreshCw    },
  delayed: { label: "Delayed", color: "text-amber-600",  dot: "bg-amber-400",  icon: Hourglass    },
} as const;

type StatusKey = keyof typeof STATUS;

function StatusPill({ status }: { status: string }) {
  const s = STATUS[status as StatusKey] ?? STATUS.running;
  const Icon = s.icon;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${s.color}`}>
      <Icon className={`h-3.5 w-3.5 ${status === "running" ? "animate-spin" : ""}`} />
      {s.label}
    </span>
  );
}

// ─── Copy button ──────────────────────────────────────────────────────────────

function CopyBtn({ text, className = "" }: { text: string; className?: string }) {
  const { toast } = useToast();
  const [ok, setOk] = useState(false);
  function copy() {
    navigator.clipboard.writeText(text);
    setOk(true);
    setTimeout(() => setOk(false), 1500);
    toast({ title: "Copied!" });
  }
  return (
    <Button size="icon" variant="ghost" className={`h-7 w-7 shrink-0 ${className}`} onClick={copy}>
      {ok ? <Check className="h-3.5 w-3.5 text-green-500" /> : <Copy className="h-3.5 w-3.5" />}
    </Button>
  );
}

// ─── Code snippet block ───────────────────────────────────────────────────────

function SnippetBlock({ code }: { code: string }) {
  return (
    <div className="relative group/code">
      <pre className="rounded-lg bg-zinc-950 dark:bg-zinc-900 text-zinc-100 p-4 text-xs font-mono overflow-x-auto whitespace-pre leading-relaxed border border-zinc-800">
        {code}
      </pre>
      <div className="absolute top-2 right-2 opacity-0 group-hover/code:opacity-100 transition-opacity">
        <CopyBtn text={code} className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700" />
      </div>
    </div>
  );
}

// ─── Stat card ────────────────────────────────────────────────────────────────

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border bg-card px-5 py-4">
      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</p>
      <p className="text-2xl font-bold mt-1.5 tabular-nums leading-none">{value}</p>
      {sub && <p className="text-xs text-muted-foreground mt-1">{sub}</p>}
    </div>
  );
}

// ─── Chart data builder ───────────────────────────────────────────────────────

function buildBatchChartData(executions: Execution[]) {
  const byDate: Record<string, {
    success: number; failed: number; missed: number; timeout: number; delayed: number;
    durationSum: number; durationCount: number;
  }> = {};
  // oldest first for chart rendering
  [...executions].slice(0, 90).reverse().forEach((e) => {
    const day = new Date(e.startedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    if (!byDate[day]) byDate[day] = { success: 0, failed: 0, missed: 0, timeout: 0, delayed: 0, durationSum: 0, durationCount: 0 };
    const s = e.status;
    if (s === "success") byDate[day].success++;
    else if (s === "failed") byDate[day].failed++;
    else if (s === "missed") byDate[day].missed++;
    else if (s === "timeout") byDate[day].timeout++;
    else if (s === "delayed") byDate[day].delayed++;
    if (e.durationMs != null) {
      byDate[day].durationSum += e.durationMs;
      byDate[day].durationCount++;
    }
  });
  return Object.entries(byDate).map(([date, d]) => ({
    date,
    success: d.success,
    failed: d.failed,
    missed: d.missed,
    timeout: d.timeout,
    delayed: d.delayed,
    avgDuration: d.durationCount > 0 ? Math.round(d.durationSum / d.durationCount) : null,
  }));
}

// ─── Section header ───────────────────────────────────────────────────────────

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">{children}</h2>
  );
}

// ─── Snippet langs ────────────────────────────────────────────────────────────

const LANGS = ["bash", "curl", "python", "node", "go", "php"] as const;

// ─── Page ─────────────────────────────────────────────────────────────────────

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

export default function BatchMonitorDetailPage() {
  const [, setLocation] = useLocation();
  const [, params] = useRoute("/batch-monitors/:id");
  const id = params?.id ?? "";
  const { toast } = useToast();

  const [showSecret, setShowSecret] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [execPage, setExecPage] = useState(0);
  const [execPageSize, setExecPageSize] = useState<number>(10);
  const [snippetLang, setSnippetLang] = useState<string>("bash");

  const { data: monitor, isLoading } = useQuery<BatchMonitor>({
    queryKey: [`/api/batch-monitors/${id}`],
    enabled: !!id,
  });

  const { data: stats } = useQuery<MonitorStats>({
    queryKey: [`/api/batch-monitors/${id}/stats`],
    enabled: !!id,
    refetchInterval: 30_000,
  });

  const { data: executions = [] } = useQuery<Execution[]>({
    queryKey: [`/api/batch-monitors/${id}/executions`],
    enabled: !!id,
    refetchInterval: 15_000,
  });

  const rotateMutation = useMutation({
    mutationFn: () =>
      apiRequest("POST", `/api/batch-monitors/${id}/regenerate-secret`).then((r) => r.json()),
    onSuccess: () => {
      toast({ title: "Secret rotated", description: "Update your job scripts with the new secret." });
      queryClient.invalidateQueries({ queryKey: [`/api/batch-monitors/${id}`] });
    },
    onError: () => toast({ title: "Failed to rotate", variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: () => apiRequest("DELETE", `/api/batch-monitors/${id}`),
    onSuccess: () => {
      toast({ title: "Monitor deleted" });
      queryClient.invalidateQueries({ queryKey: ["/api/batch-monitors"] });
      setLocation("/batch-monitors");
    },
    onError: () => toast({ title: "Delete failed", variant: "destructive" }),
  });

  // ── Loading / not found ────────────────────────────────────────────────────

  if (isLoading) {
    return (
      <div className="p-6 max-w-4xl mx-auto space-y-4">
        <div className="h-8 w-64 rounded-lg bg-muted animate-pulse" />
        <div className="grid grid-cols-4 gap-3">
          {[...Array(4)].map((_, i) => <div key={i} className="h-24 rounded-xl bg-muted animate-pulse" />)}
        </div>
        <div className="h-48 rounded-xl bg-muted animate-pulse" />
        <div className="h-64 rounded-xl bg-muted animate-pulse" />
      </div>
    );
  }

  if (!monitor) {
    return (
      <div className="p-6 text-center space-y-2">
        <p className="text-muted-foreground">Monitor not found.</p>
        <Button variant="ghost" onClick={() => setLocation("/batch-monitors")}>← Back to monitors</Button>
      </div>
    );
  }

  const baseUrl    = `${window.location.protocol}//${window.location.host}`;
  const pingBase   = `${baseUrl}/api/cron/${monitor.slug}`;
  const humanSched = describeCron(monitor.cronExpression);
  const secret     = monitor.heartbeatSecret;

  // ── Pagination ─────────────────────────────────────────────────────────────
  const totalExecPages = Math.max(1, Math.ceil(executions.length / execPageSize));
  const pagedExecs = executions.slice(execPage * execPageSize, (execPage + 1) * execPageSize);

  // ── Chart data ─────────────────────────────────────────────────────────────
  const batchChartData = buildBatchChartData(executions);

  // ── Snippets ───────────────────────────────────────────────────────────────
  const snippets: Record<string, string> = {
    bash: `#!/usr/bin/env bash
set -euo pipefail

SECRET="${secret}"
BASE="${pingBase}"

_ping() {
  curl -sf -X POST "$BASE/$1" \\
    -H "X-Heartbeat-Secret: $SECRET" \\
    \${2:+-H "Content-Type: application/json" -d "$2"}
}

_ping start
trap '_ping fail "{\\"error\\":\\"unexpected exit\\"}"' ERR

# ── your job here ───────────────────────────────────────────
echo "Running..."
# your commands go here
# ────────────────────────────────────────────────────────────

_ping success`,

    curl: `SECRET="${secret}"
BASE="${pingBase}"

# 1. Before your job starts
curl -sf -X POST "$BASE/start" -H "X-Heartbeat-Secret: $SECRET"

# 2. Run your job...

# 3a. On success
curl -sf -X POST "$BASE/success" -H "X-Heartbeat-Secret: $SECRET"

# 3b. On failure
curl -sf -X POST "$BASE/fail" \\
  -H "X-Heartbeat-Secret: $SECRET" \\
  -H "Content-Type: application/json" \\
  -d '{"error":"describe the error here"}'`,

    python: `import requests, sys

SECRET = "${secret}"
BASE   = "${pingBase}"

def ping(path: str, body: dict | None = None) -> None:
    """Send a heartbeat – never raises, so the job is never blocked."""
    try:
        requests.post(
            BASE + path,
            headers={"X-Heartbeat-Secret": SECRET},
            json=body,
            timeout=10,
        )
    except Exception:
        pass

ping("/start")
try:
    # ── your job here ─────────────────────────────────────────
    print("Running...")
    # your code goes here
    # ──────────────────────────────────────────────────────────
    ping("/success")
except Exception as exc:
    ping("/fail", {"error": str(exc)})
    sys.exit(1)`,

    node: `// Node 18+ built-in fetch, or: npm i node-fetch
const SECRET = "${secret}";
const BASE   = "${pingBase}";

async function ping(path, body) {
  try {
    await fetch(BASE + path, {
      method: "POST",
      headers: {
        "X-Heartbeat-Secret": SECRET,
        ...(body && { "Content-Type": "application/json" }),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { /* never block the job */ }
}

await ping("/start");
try {
  // ── your job here ─────────────────────────────────────────
  console.log("Running...");
  // your code goes here
  // ──────────────────────────────────────────────────────────
  await ping("/success");
} catch (err) {
  await ping("/fail", { error: err.message });
  process.exit(1);
}`,

    go: `package main

import (
  "bytes"
  "fmt"
  "log"
  "net/http"
)

const (
  secret = "${secret}"
  base   = "${pingBase}"
)

func ping(path string, body []byte) {
  req, _ := http.NewRequest("POST", base+path, bytes.NewBuffer(body))
  req.Header.Set("X-Heartbeat-Secret", secret)
  if body != nil {
    req.Header.Set("Content-Type", "application/json")
  }
  http.DefaultClient.Do(req) //nolint:errcheck
}

func main() {
  ping("/start", nil)
  if err := runJob(); err != nil {
    ping("/fail", []byte(fmt.Sprintf(\`{"error":%q}\`, err)))
    log.Fatal(err)
  }
  ping("/success", nil)
}

func runJob() error {
  // ── your job here ─────────────────────────────────────────
  fmt.Println("Running...")
  return nil
}`,

    php: `<?php
$secret = "${secret}";
$base   = "${pingBase}";

function ping(string $path, ?array $body = null): void {
    global $secret, $base;
    $ch = curl_init($base . $path);
    $headers = ["X-Heartbeat-Secret: {$secret}"];
    if ($body !== null) $headers[] = "Content-Type: application/json";
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_HTTPHEADER     => $headers,
        CURLOPT_POSTFIELDS     => $body ? json_encode($body) : "",
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 10,
    ]);
    curl_exec($ch);
    curl_close($ch);
}

ping("/start");
try {
    // ── your job here ─────────────────────────────────────────
    echo "Running...\n";
    // your code goes here
    // ──────────────────────────────────────────────────────────
    ping("/success");
} catch (\Throwable $e) {
    ping("/fail", ["error" => $e->getMessage()]);
    throw $e;
}`,
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-7">

      {/* ── Header ──────────────────────────────────────────────────────────── */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <Button variant="ghost" size="icon" className="shrink-0"
            onClick={() => setLocation("/batch-monitors")}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold truncate">{monitor.name}</h1>
              <Badge
                variant={monitor.enabled ? "default" : "secondary"}
                className="text-xs shrink-0"
              >
                {monitor.enabled ? "Active" : "Paused"}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground font-mono mt-0.5">{monitor.slug}</p>
          </div>
        </div>
        <div className="flex gap-2 shrink-0 flex-wrap">
          <Button variant="outline" size="sm" onClick={() => setInfoOpen(true)}>
            <Info className="h-3.5 w-3.5 mr-1.5" />Info
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href={`/batch-monitors/${id}/edit`}>
              <Pencil className="h-3.5 w-3.5 mr-1.5" />Edit
            </Link>
          </Button>
          <Button
            variant="outline" size="sm"
            className="text-destructive hover:bg-destructive/5 border-destructive/30 hover:border-destructive/60"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="h-3.5 w-3.5 mr-1.5" />Delete
          </Button>
        </div>
      </div>

      {/* ── Stats ───────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard
          label="Next Run"
          value={stats?.nextRun ? fmtDate(stats.nextRun) : "—"}
          sub={stats?.nextRun ? new Date(stats.nextRun).toLocaleTimeString() : undefined}
        />
        <StatCard
          label="Success Rate"
          value={stats?.uptimePct != null ? `${stats.uptimePct.toFixed(0)}%` : "—"}
          sub={stats?.total ? `${stats.succeeded} of ${stats.total} runs` : "No runs yet"}
        />
        <StatCard
          label="Total Runs"
          value={stats ? String(stats.total) : "—"}
          sub={
            stats
              ? [
                  stats.missed  ? `${stats.missed} missed`  : null,
                  stats.delayed ? `${stats.delayed} delayed` : null,
                ].filter(Boolean).join(" · ") || "All on time"
              : undefined
          }
        />
        <StatCard
          label="Avg Duration"
          value={stats?.avgDuration != null ? fmtDuration(stats.avgDuration) : "—"}
          sub={`Limit: ${fmtSeconds(monitor.expectedDurationSec)}`}
        />
      </div>

      {/* ── Execution History Chart ───────────────────────────────────────────── */}
      {batchChartData.length > 0 && (() => {
        const total    = batchChartData.reduce((s, d) => s + d.success + d.failed + d.missed + d.timeout + d.delayed, 0);
        const success  = batchChartData.reduce((s, d) => s + d.success, 0);
        const failed   = batchChartData.reduce((s, d) => s + d.failed, 0);
        const missed   = batchChartData.reduce((s, d) => s + d.missed, 0);
        const delayed  = batchChartData.reduce((s, d) => s + d.delayed, 0);
        const uptime   = total > 0 ? (((success + delayed) / total) * 100).toFixed(1) : "—";
        return (
          <Card>
            <CardHeader className="pb-3 pt-5 px-6">
              <div className="flex items-start justify-between flex-wrap gap-3">
                <div>
                  <SectionTitle>Execution History Chart</SectionTitle>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Outcomes by day — stacked bars + avg duration line
                  </p>
                </div>
                <div className="flex gap-1.5 flex-wrap">
                  {[
                    { label: "Uptime",   val: `${uptime}%`, cls: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-900" },
                    { label: "Success",  val: success,      cls: "bg-green-50  text-green-700  border-green-200  dark:bg-green-950/30  dark:text-green-400  dark:border-green-900"  },
                    { label: "Delayed",  val: delayed,      cls: "bg-amber-50  text-amber-700  border-amber-200  dark:bg-amber-950/30  dark:text-amber-400  dark:border-amber-900"  },
                    { label: "Failed",   val: failed,       cls: "bg-red-50    text-red-700    border-red-200    dark:bg-red-950/30    dark:text-red-400    dark:border-red-900"    },
                    { label: "Missed",   val: missed,       cls: "bg-yellow-50 text-yellow-700 border-yellow-200 dark:bg-yellow-950/30 dark:text-yellow-400 dark:border-yellow-900" },
                  ].map(({ label, val, cls }) => (
                    <span key={label} className={`inline-flex items-center gap-1 text-[11px] font-medium border rounded-md px-2 py-0.5 ${cls}`}>
                      {label}: <strong>{val}</strong>
                    </span>
                  ))}
                </div>
              </div>
            </CardHeader>
            <CardContent className="px-4 pb-5">
              <ResponsiveContainer width="100%" height={260}>
                <ComposedChart data={batchChartData} margin={{ top: 8, right: 56, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} strokeOpacity={0.5} />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                    tickLine={false} axisLine={false} tickMargin={8}
                    interval={0} minTickGap={52}
                  />
                  <YAxis
                    yAxisId="left"
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                    tickLine={false} axisLine={false} tickMargin={8} width={32}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    tick={{ fontSize: 10, fill: "#818cf8" }}
                    tickLine={false} axisLine={false} tickMargin={6} width={52}
                    tickFormatter={(v) => v >= 60000 ? `${Math.round(v/60000)}m` : v >= 1000 ? `${(v/1000).toFixed(1)}s` : `${v}ms`}
                  />
                  <Tooltip
                    contentStyle={{ fontSize: 12, border: "1px solid hsl(var(--border))", borderRadius: 8, background: "hsl(var(--background))", padding: "8px 12px" }}
                    cursor={{ fill: "hsl(var(--muted))", fillOpacity: 0.35 }}
                    formatter={((value: any, name: string) => {
                      if (name === "Avg Duration") {
                        if (value == null) return ["—", name];
                        return [value >= 60000 ? `${Math.floor(value/60000)}m ${Math.floor((value%60000)/1000)}s` : value >= 1000 ? `${(value/1000).toFixed(1)}s` : `${value}ms`, name];
                      }
                      return [value, name.charAt(0).toUpperCase() + name.slice(1)];
                    }) as any}
                  />
                  <Legend
                    wrapperStyle={{ fontSize: 11, paddingTop: 12 }}
                    formatter={(value) => <span style={{ color: "hsl(var(--muted-foreground))", textTransform: "capitalize" }}>{value}</span>}
                  />
                  <Bar yAxisId="left" dataKey="success" stackId="a" fill="#22c55e" fillOpacity={0.88} name="success" radius={[0,0,0,0]} maxBarSize={48} />
                  <Bar yAxisId="left" dataKey="delayed" stackId="a" fill="#f59e0b" fillOpacity={0.88} name="delayed" maxBarSize={48} />
                  <Bar yAxisId="left" dataKey="failed"  stackId="a" fill="#ef4444" fillOpacity={0.88} name="failed"  maxBarSize={48} />
                  <Bar yAxisId="left" dataKey="missed"  stackId="a" fill="#eab308" fillOpacity={0.88} name="missed"  maxBarSize={48} />
                  <Bar yAxisId="left" dataKey="timeout" stackId="a" fill="#f97316" fillOpacity={0.88} name="timeout" radius={[3,3,0,0]} maxBarSize={48} />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="avgDuration"
                    stroke="#6366f1"
                    strokeWidth={2}
                    dot={{ r: 3, fill: "#6366f1", strokeWidth: 0 }}
                    activeDot={{ r: 5, fill: "#6366f1", stroke: "#fff", strokeWidth: 2 }}
                    name="Avg Duration"
                    connectNulls
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        );
      })()}


      {/* ── Integration Instructions ─────────────────────────────────────────── */}
      <Card>
        <CardHeader className="pb-0 pt-5 px-6">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-primary" />
              <SectionTitle>Integration Instructions</SectionTitle>
            </div>
          </div>

          {/* 3-step flow */}
          <div className="flex items-stretch gap-0 mt-4 rounded-xl border overflow-hidden">
            {[
              { icon: Play,     color: "bg-blue-500",   num: "1", title: "POST /start",   desc: "Before the job begins"   },
              { icon: Terminal, color: "bg-zinc-600",   num: "2", title: "Your Job",       desc: "Run your command / script" },
              { icon: Check,    color: "bg-green-500",  num: "3", title: "POST /success",  desc: "On successful completion" },
            ].map((step, i) => {
              const Icon = step.icon;
              return (
                <div key={i} className="flex-1 flex flex-col items-center text-center py-4 px-3 bg-muted/20 relative border-r last:border-r-0">
                  <div className={`h-8 w-8 rounded-full ${step.color} flex items-center justify-center text-white mb-2.5 shadow-sm`}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <p className="text-xs font-semibold font-mono">{step.title}</p>
                  <p className="text-xs text-muted-foreground mt-0.5 leading-snug">{step.desc}</p>
                  {i < 2 && (
                    <ChevronRight className="absolute right-0 top-1/2 -translate-y-1/2 translate-x-1/2 h-4 w-4 text-muted-foreground/40 z-10 bg-background rounded-full" />
                  )}
                </div>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground mt-2 mb-4">
            On failure send <code className="font-mono bg-muted px-1 rounded">POST /fail</code> with a JSON body{" "}
            <code className="font-mono bg-muted px-1 rounded">{`{"error":"reason"}`}</code> instead of <code className="font-mono bg-muted px-1 rounded">POST /success</code>.
          </p>
        </CardHeader>

        <CardContent className="px-6 pb-6">
          <div className="flex items-center gap-3 mb-3">
            <span className="text-xs text-muted-foreground">Language</span>
            <Select value={snippetLang} onValueChange={setSnippetLang}>
              <SelectTrigger className="w-32 h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LANGS.map((lang) => (
                  <SelectItem key={lang} value={lang} className="text-xs capitalize">{lang}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <SnippetBlock code={snippets[snippetLang] ?? ""} />
        </CardContent>
      </Card>

      {/* ── Execution History ────────────────────────────────────────────────── */}
      <Card>
        <CardHeader className="pb-0 pt-5 px-6">
          <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
            <div>
              <SectionTitle>Execution History</SectionTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                {executions.length > 0
                  ? `${executions.length} total run${executions.length !== 1 ? "s" : ""}`
                  : "No executions yet"}
              </p>
            </div>
            {executions.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Rows per page</span>
                <Select
                  value={String(execPageSize)}
                  onValueChange={(v) => { setExecPageSize(Number(v)); setExecPage(0); }}
                >
                  <SelectTrigger className="h-8 w-20 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAGE_SIZE_OPTIONS.map((n) => (
                      <SelectItem key={n} value={String(n)} className="text-xs">{n}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        </CardHeader>

        <CardContent className="px-0 pb-0">
          {executions.length === 0 ? (
            <div className="flex flex-col items-center py-12 gap-2 text-center px-6">
              <Clock className="h-10 w-10 text-muted-foreground/25" />
              <p className="text-sm font-medium text-muted-foreground">No executions recorded yet</p>
              <p className="text-xs text-muted-foreground max-w-sm">
                Once your job starts sending heartbeat pings, runs will appear here.
              </p>
            </div>
          ) : (
            <>
              {/* Table header */}
              <div className="grid grid-cols-12 px-6 py-2 text-xs font-medium text-muted-foreground uppercase tracking-wide bg-muted/40 border-y">
                <span className="col-span-3">Status</span>
                <span className="col-span-4">Started</span>
                <span className="col-span-3">Completed</span>
                <span className="col-span-2 text-right">Duration</span>
              </div>

              {/* Rows */}
              <div className="divide-y">
                {pagedExecs.map((exec) => {
                  const hasError = !!exec.errorMessage;
                  const isWarn   = exec.status === "delayed";
                  const errorBg  = isWarn
                    ? "bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/40 text-amber-800 dark:text-amber-300"
                    : "bg-red-50 dark:bg-red-950/20 border-red-100 dark:border-red-900/30 text-red-700 dark:text-red-400";

                  return (
                    <div key={exec.id} className="hover:bg-muted/30 transition-colors">
                      <div className="grid grid-cols-12 items-center px-6 py-3">
                        <div className="col-span-3">
                          <StatusPill status={exec.status} />
                        </div>
                        <div className="col-span-4">
                          <p className="text-sm">{fmtDate(exec.startedAt)}</p>
                          <p className="text-xs text-muted-foreground">{new Date(exec.startedAt).getFullYear()}</p>
                        </div>
                        <div className="col-span-3">
                          <p className="text-sm text-muted-foreground">
                            {exec.completedAt ? fmtDate(exec.completedAt) : "—"}
                          </p>
                        </div>
                        <div className="col-span-2 text-right">
                          <span className="text-sm font-mono">{fmtDuration(exec.durationMs)}</span>
                        </div>
                      </div>

                      {/* Error / delay reason */}
                      {hasError && (
                        <div className="px-6 pb-3">
                          <div className={`flex items-start gap-2 rounded-md border px-3 py-2 ${errorBg}`}>
                            {isWarn
                              ? <Hourglass className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-500" />
                              : <XCircle   className="h-3.5 w-3.5 shrink-0 mt-0.5 text-red-500"   />
                            }
                            <p className="text-xs font-mono break-all leading-relaxed">{exec.errorMessage}</p>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Pagination bar */}
              <div className="flex items-center justify-between px-6 py-3 border-t bg-muted/20">
                <p className="text-xs text-muted-foreground">
                  Showing {execPage * execPageSize + 1}–{Math.min((execPage + 1) * execPageSize, executions.length)} of {executions.length}
                </p>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="icon" className="h-7 w-7"
                    disabled={execPage === 0} onClick={() => setExecPage(0)}>
                    <ChevronsLeft className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-7 w-7"
                    disabled={execPage === 0} onClick={() => setExecPage((p) => p - 1)}>
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </Button>
                  <span className="text-xs px-2 tabular-nums">
                    {execPage + 1} / {totalExecPages}
                  </span>
                  <Button variant="ghost" size="icon" className="h-7 w-7"
                    disabled={execPage >= totalExecPages - 1} onClick={() => setExecPage((p) => p + 1)}>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-7 w-7"
                    disabled={execPage >= totalExecPages - 1} onClick={() => setExecPage(totalExecPages - 1)}>
                    <ChevronsRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* ── Info modal ───────────────────────────────────────────────────────── */}
      <Dialog open={infoOpen} onOpenChange={setInfoOpen}>
        <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto p-0">
          {/* Header */}
          <div className="flex items-center gap-2.5 px-5 py-4 border-b">
            <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
              <Terminal className="h-4 w-4 text-primary" />
            </div>
            <div>
              <DialogTitle className="text-sm font-semibold leading-tight">{monitor.name}</DialogTitle>
              <p className="text-[11px] text-muted-foreground font-mono mt-0.5">{monitor.slug}</p>
            </div>
          </div>

          <div className="px-5 py-4 space-y-5">

            {/* ── Schedule ──────────────────────────────────────────────── */}
            <section>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2.5">
                Schedule
              </p>
              <div className="rounded-lg border divide-y text-sm overflow-hidden">
                <div className="flex items-start justify-between px-3 py-2.5 gap-3">
                  <span className="text-muted-foreground text-xs shrink-0 pt-0.5">Cron</span>
                  <div className="text-right">
                    <code className="font-mono text-xs bg-muted px-1.5 py-0.5 rounded">{monitor.cronExpression}</code>
                    {humanSched && <p className="text-[11px] text-muted-foreground mt-0.5">{humanSched}</p>}
                  </div>
                </div>
                <div className="flex items-center justify-between px-3 py-2.5 gap-3">
                  <span className="text-muted-foreground text-xs">Timezone</span>
                  <code className="font-mono text-xs">{monitor.timezone}</code>
                </div>
                <div className="flex items-center justify-between px-3 py-2.5 gap-3">
                  <span className="text-muted-foreground text-xs">Max Duration</span>
                  <span className="text-xs font-medium">{fmtSeconds(monitor.expectedDurationSec)}</span>
                </div>
                <div className="flex items-center justify-between px-3 py-2.5 gap-3">
                  <span className="text-muted-foreground text-xs">Grace Period</span>
                  <span className="text-xs font-medium">{fmtSeconds(monitor.gracePeriodSec)}</span>
                </div>
                <div className="flex items-center justify-between px-3 py-2.5 gap-3">
                  <span className="text-muted-foreground text-xs">Status</span>
                  <span className={`text-xs font-semibold ${monitor.enabled ? "text-emerald-600" : "text-muted-foreground"}`}>
                    {monitor.enabled ? "Active" : "Paused"}
                  </span>
                </div>
                <div className="flex items-center justify-between px-3 py-2.5 gap-3">
                  <span className="text-muted-foreground text-xs">Created</span>
                  <span className="text-xs text-muted-foreground">{fmtDateFull(monitor.createdAt)}</span>
                </div>
              </div>
            </section>

            {/* ── Heartbeat Secret ──────────────────────────────────────── */}
            <section>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2.5">
                Heartbeat Secret
              </p>
              <div className="rounded-lg border bg-muted/30 px-3 py-2.5 flex items-center gap-2">
                <code className="font-mono text-xs flex-1 min-w-0 truncate text-muted-foreground">
                  {showSecret ? secret : "•".repeat(Math.min(secret.length, 36))}
                </code>
                <Button size="icon" variant="ghost" className="h-6 w-6 shrink-0"
                  onClick={() => setShowSecret((v) => !v)}>
                  {showSecret ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                </Button>
                <CopyBtn text={secret} />
              </div>
              <Button variant="outline" size="sm" className="w-full h-8 text-xs mt-2"
                onClick={() => rotateMutation.mutate()} disabled={rotateMutation.isPending}>
                <RefreshCw className={`h-3 w-3 mr-1.5 ${rotateMutation.isPending ? "animate-spin" : ""}`} />
                Rotate Secret
              </Button>
            </section>

            {/* ── Endpoints ─────────────────────────────────────────────── */}
            <section>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2.5">
                Heartbeat Endpoints
              </p>
              <div className="rounded-lg border divide-y overflow-hidden">
                {([
                  { path: "/start",   label: "POST /start",   badge: "bg-blue-50 text-blue-600 border-blue-200 dark:bg-blue-950/30 dark:text-blue-400 dark:border-blue-900",   desc: "Before job begins" },
                  { path: "/success", label: "POST /success", badge: "bg-green-50 text-green-600 border-green-200 dark:bg-green-950/30 dark:text-green-400 dark:border-green-900", desc: "On completion"   },
                  { path: "/fail",    label: "POST /fail",    badge: "bg-red-50 text-red-600 border-red-200 dark:bg-red-950/30 dark:text-red-400 dark:border-red-900",     desc: "On failure"      },
                ] as const).map(({ path, label, badge, desc }) => (
                  <div key={path} className="flex items-center gap-2.5 px-3 py-2.5">
                    <span className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border shrink-0 ${badge}`}>
                      {label}
                    </span>
                    <span className="text-[11px] text-muted-foreground flex-1 min-w-0 truncate font-mono">
                      {pingBase}{path}
                    </span>
                    <CopyBtn text={`${pingBase}${path}`} />
                  </div>
                ))}
              </div>
            </section>

            {/* ── Alert Channels ────────────────────────────────────────── */}
            {monitor.alertChannels.length > 0 && (
              <section>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2.5">
                  Alert Channels
                </p>
                <div className="rounded-lg border divide-y overflow-hidden">
                  {monitor.alertChannels.map((ch, i) => (
                    <div key={i} className="flex items-center gap-2.5 px-3 py-2.5">
                      {ch.type === "email"
                        ? <Mail className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        : <Globe className="h-3.5 w-3.5 text-muted-foreground shrink-0" />}
                      <span className="text-[11px] text-muted-foreground capitalize shrink-0 w-12">{ch.type}</span>
                      <span className="text-xs font-mono truncate flex-1">{ch.recipient}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}

          </div>
        </DialogContent>
      </Dialog>

      {/* ── Delete dialog ────────────────────────────────────────────────────── */}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{monitor.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes the monitor and all its execution history.
              Your running jobs won't be affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteMutation.mutate()}
            >
              Delete Monitor
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </div>
  );
}

