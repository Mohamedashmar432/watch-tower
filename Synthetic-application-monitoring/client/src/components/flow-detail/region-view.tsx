/**
 * RegionView — per-region detail tab.
 *
 * Shows:
 *  - Region header (flag, name, status)
 *  - Deprovisioned banner if the worker was removed
 *  - Stats: uptime, avg latency, total runs, failures
 *  - Historical data (last executions from this region)
 */

import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ServerOff,
  XCircle,
  Activity,
  TrendingDown,
  Zap,
  Gauge,
  MousePointer,
  Globe,
  Type,
  Eye,
  Key,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { getRegionLabel } from "./view-switcher";
import { formatDistanceToNow } from "date-fns";

// ── Types ─────────────────────────────────────────────────────────────────────

interface RegionResult {
  region: string;
  latestStatus: "success" | "failed" | "timeout";
  latestDurationMs: number | null;
  latestResponseTime: number | null;
  latestLoadTime: number | null;
  latestCompletedAt: string | null;
  successRate: number;
  totalRuns: number;
}

interface WorkerRecord {
  workerId: string;
  workerName: string;
  region: string;
  status: "online" | "offline" | "busy";
  currentLoad: number;
  lastSeen: string;
}

interface RegionExecution {
  _id: string;
  flowId: string;
  region: string;
  status: "success" | "failed" | "timeout";
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
  error: string | null;
}

interface StepPerf {
  stepIndex: number;
  action: string;
  avgDurationMs: number;
  maxDurationMs: number;
  totalRuns: number;
  failCount: number;
  failRate: number;
}

interface RegionViewProps {
  flowId: string;
  region: string;
  /** All regions configured on the flow — used to detect deprovisioned state */
  flowRegions: string[];
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtMs(ms: number | null): string {
  if (ms === null) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${ms}ms`;
}

function timeAgo(iso: string | null): string {
  if (!iso) return "—";
  return formatDistanceToNow(new Date(iso), { addSuffix: true });
}

function uptimeColor(rate: number) {
  if (rate >= 95) return "text-emerald-400";
  if (rate >= 80) return "text-amber-400";
  return "text-red-400";
}

const ACTION_META: Record<string, { label: string; Icon: React.ElementType; color: string }> = {
  goto:             { label: "Navigate",       Icon: Globe,        color: "text-blue-400" },
  click:            { label: "Click",          Icon: MousePointer, color: "text-violet-400" },
  fill:             { label: "Fill",           Icon: Type,         color: "text-emerald-400" },
  waitForSelector:  { label: "Wait",           Icon: Eye,          color: "text-amber-400" },
  wait_for_selector:{ label: "Wait",           Icon: Eye,          color: "text-amber-400" },
  use_credentials:  { label: "Credentials",   Icon: Key,          color: "text-rose-400" },
  screenshot:       { label: "Screenshot",    Icon: Eye,          color: "text-cyan-400" },
  evaluate:         { label: "Script",        Icon: Zap,          color: "text-orange-400" },
};

function getActionMeta(action: string) {
  return ACTION_META[action] ?? { label: action, Icon: Activity, color: "text-muted-foreground" };
}

function durationColor(ms: number) {
  if (ms < 500) return "text-emerald-400";
  if (ms < 2000) return "text-foreground";
  if (ms < 5000) return "text-amber-400";
  return "text-red-400";
}

function BottleneckBar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className="w-20 h-1.5 rounded-full bg-muted overflow-hidden">
      <div
        className={cn(
          "h-full rounded-full",
          pct > 66 ? "bg-red-500" : pct > 33 ? "bg-amber-500" : "bg-emerald-500"
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

function statusBadge(status: "success" | "failed" | "timeout") {
  if (status === "success")
    return (
      <span className="flex items-center gap-1 text-emerald-400 text-xs font-semibold">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Success
      </span>
    );
  if (status === "timeout")
    return (
      <span className="flex items-center gap-1 text-amber-400 text-xs font-semibold">
        <AlertTriangle className="h-3.5 w-3.5" />
        Timeout
      </span>
    );
  return (
    <span className="flex items-center gap-1 text-red-400 text-xs font-semibold">
      <XCircle className="h-3.5 w-3.5" />
      Failed
    </span>
  );
}

// ── Component ─────────────────────────────────────────────────────────────────

export function RegionView({ flowId, region, flowRegions }: RegionViewProps) {
  const meta = getRegionLabel(region);

  // Region execution stats
  const { data: regionData, isLoading: regionLoading } = useQuery<{
    flowId: string;
    regionResults: RegionResult[];
  }>({
    queryKey: ["/api/flows", flowId, "region-results"],
    queryFn: async () => {
      const res = await fetch(`/api/flows/${flowId}/region-results`);
      if (!res.ok) throw new Error("failed");
      return res.json();
    },
    refetchInterval: 30_000,
  });

  // Active workers for this region
  const { data: workersData } = useQuery<{
    workers: WorkerRecord[];
  }>({
    queryKey: ["/api/workers"],
    refetchInterval: 30_000,
  });

  // Recent executions for this region
  const { data: recentExecs, isLoading: execsLoading } = useQuery<
    RegionExecution[]
  >({
    queryKey: ["/api/flows", flowId, "executions-by-region", region],
    queryFn: async () => {
      const res = await fetch(
        `/api/flows/${flowId}/executions-by-region?region=${encodeURIComponent(region)}&limit=10`
      );
      if (!res.ok) return [];
      return res.json();
    },
    staleTime: 30_000,
  });

  // Step-level performance for this region
  const { data: stepPerfData, isLoading: stepPerfLoading } = useQuery<{
    flowId: string;
    region: string;
    steps: StepPerf[];
  }>({
    queryKey: ["/api/flows", flowId, "step-performance", region],
    queryFn: async () => {
      const res = await fetch(
        `/api/flows/${flowId}/step-performance?region=${encodeURIComponent(region)}&limit=8`
      );
      if (!res.ok) return { flowId, region, steps: [] };
      return res.json();
    },
    staleTime: 60_000,
  });

  const regionResult = regionData?.regionResults.find((r) => r.region === region);
  const regionWorkers =
    workersData?.workers.filter(
      (w) => w.region.toLowerCase() === region.toLowerCase()
    ) ?? [];
  const onlineWorkers = regionWorkers.filter((w) => w.status !== "offline");

  // Deprovisioned = region was removed from flow's region list
  const isDeprovisioned = !flowRegions.includes(region);
  // Offline = still in flow regions but no active workers
  const isOffline = !isDeprovisioned && onlineWorkers.length === 0;

  const executions = recentExecs ?? [];

  return (
    <div className="space-y-5">
      {/* ── Region Header ──────────────────────────────────────────────────── */}
      <div className="rounded-xl border border-border/60 bg-card px-5 py-4 flex items-center gap-4 flex-wrap">
        <span className="text-4xl leading-none">{meta.flag}</span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-xl font-bold">{meta.label}</h2>
            <code className="text-xs font-mono text-muted-foreground bg-muted px-2 py-0.5 rounded">
              {region}
            </code>
            {isDeprovisioned ? (
              <Badge
                variant="outline"
                className="text-xs border-muted-foreground/40 text-muted-foreground"
              >
                Deprovisioned
              </Badge>
            ) : isOffline ? (
              <Badge
                variant="outline"
                className="text-xs border-amber-500/40 text-amber-400"
              >
                No active workers
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="text-xs border-emerald-500/40 text-emerald-400"
              >
                {onlineWorkers.length} worker{onlineWorkers.length !== 1 ? "s" : ""} online
              </Badge>
            )}
          </div>
          {regionResult?.latestCompletedAt && (
            <p className="text-xs text-muted-foreground mt-0.5">
              Last run {timeAgo(regionResult.latestCompletedAt)}
            </p>
          )}
        </div>
      </div>

      {/* ── Deprovisioned Banner ────────────────────────────────────────────── */}
      {isDeprovisioned && (
        <div className="rounded-xl border border-border/50 bg-muted/20 px-5 py-4 flex items-start gap-3">
          <ServerOff className="h-5 w-5 text-muted-foreground shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-foreground">
              This region has been deprovisioned
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              The worker for{" "}
              <strong className="text-foreground">{meta.label}</strong> was
              removed from this flow. Historical data is preserved below and
              execution history remains accessible.
            </p>
          </div>
        </div>
      )}

      {/* ── Offline Banner ──────────────────────────────────────────────────── */}
      {isOffline && !isDeprovisioned && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-5 py-3 flex items-center gap-3">
          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
          <p className="text-sm text-amber-400">
            No active workers in this region — executions will queue until a
            worker comes online.
          </p>
        </div>
      )}

      {/* ── Stats Row ───────────────────────────────────────────────────────── */}
      {regionLoading ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : regionResult ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[
            {
              label: "UPTIME",
              value: `${regionResult.successRate.toFixed(2)}%`,
              icon: <CheckCircle2 className="h-4 w-4" />,
              sub: regionResult.successRate >= 95 ? "healthy" : regionResult.successRate >= 80 ? "degraded" : "critical",
            },
            {
              label: "AVG LATENCY",
              value: fmtMs(regionResult.latestDurationMs),
              icon: <Clock className="h-4 w-4" />,
              sub: "last execution",
            },
            {
              label: "TOTAL RUNS",
              value: regionResult.totalRuns.toLocaleString(),
              icon: <Activity className="h-4 w-4" />,
              sub: "executions",
            },
            {
              label: "FAILURES",
              value: Math.round(
                regionResult.totalRuns * (1 - regionResult.successRate / 100)
              ).toLocaleString(),
              icon: <TrendingDown className="h-4 w-4" />,
              sub: "failed runs",
            },
          ].map((m) => (
            <div
              key={m.label}
              className="rounded-xl border border-border/60 bg-card p-4 space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold tracking-widest uppercase text-muted-foreground font-mono">
                  {m.label}
                </span>
                <span className="opacity-25 text-foreground">{m.icon}</span>
              </div>
              <div className="text-3xl font-black tabular-nums leading-none text-foreground">
                {m.value}
              </div>
              <p className="text-xs text-muted-foreground">{m.sub}</p>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-border/60 bg-card px-5 py-8 flex flex-col items-center text-center gap-3">
          <Zap className="h-8 w-8 text-muted-foreground/30" />
          <p className="text-sm font-medium text-muted-foreground">
            No executions recorded in this region yet
          </p>
          <p className="text-xs text-muted-foreground/60">
            Run the flow in <strong>{meta.label}</strong> to start collecting data.
          </p>
        </div>
      )}

      {/* ── Performance Bottlenecks ──────────────────────────────────────────── */}
      <div className="rounded-xl border border-border/60 bg-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border/60 flex items-center gap-2">
          <Gauge className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-semibold">Performance Bottlenecks</span>
          <span className="text-xs text-muted-foreground ml-auto">
            slowest steps · {meta.flag} {meta.label}
          </span>
        </div>

        {stepPerfLoading ? (
          <div className="p-5 space-y-2">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-10 rounded-lg" />
            ))}
          </div>
        ) : !stepPerfData?.steps.length ? (
          <div className="px-5 py-8 flex flex-col items-center text-center gap-2">
            <Gauge className="h-8 w-8 text-muted-foreground/30" />
            <p className="text-sm text-muted-foreground">
              No step timing data yet for this region
            </p>
          </div>
        ) : (
          <>
            {/* Table header */}
            <div
              className="grid px-5 py-2 border-b border-border/40 text-[10px] font-bold uppercase tracking-widest text-muted-foreground font-mono"
              style={{ gridTemplateColumns: "30px 1fr 90px 80px 70px 80px" }}
            >
              <span>#</span>
              <span>Action</span>
              <span className="text-right">Avg Duration</span>
              <span className="text-right">Max</span>
              <span className="text-right">Fail %</span>
              <span className="text-right">Runs</span>
            </div>

            {(() => {
              const maxAvg = Math.max(
                ...stepPerfData.steps.map((s) => s.avgDurationMs),
                1
              );
              return stepPerfData.steps.map((step, idx) => {
                const { label, Icon, color } = getActionMeta(step.action);
                const isSlow = step.avgDurationMs >= 3000;
                const isMedium = step.avgDurationMs >= 1000;
                return (
                  <div
                    key={`${step.stepIndex}-${step.action}-${idx}`}
                    className={cn(
                      "grid px-5 py-3 border-b border-border/20 items-center hover:bg-muted/20 transition-colors",
                      idx === stepPerfData.steps.length - 1 && "border-b-0"
                    )}
                    style={{ gridTemplateColumns: "30px 1fr 90px 80px 70px 80px" }}
                  >
                    {/* Step index */}
                    <span className="text-xs font-mono text-muted-foreground/60">
                      {step.stepIndex + 1}
                    </span>

                    {/* Action label + bar */}
                    <div className="flex items-center gap-2 min-w-0">
                      <Icon className={cn("h-3.5 w-3.5 shrink-0", color)} />
                      <div className="flex flex-col gap-1 min-w-0">
                        <span className={cn("text-xs font-semibold truncate", color)}>
                          {label}
                        </span>
                        <BottleneckBar value={step.avgDurationMs} max={maxAvg} />
                      </div>
                      {isSlow && (
                        <Badge
                          variant="outline"
                          className="text-[9px] px-1 py-0 border-red-500/40 text-red-400 shrink-0"
                        >
                          SLOW
                        </Badge>
                      )}
                    </div>

                    {/* Avg duration */}
                    <span
                      className={cn(
                        "text-xs font-mono font-bold text-right",
                        durationColor(step.avgDurationMs)
                      )}
                    >
                      {fmtMs(step.avgDurationMs)}
                    </span>

                    {/* Max duration */}
                    <span className="text-xs font-mono text-muted-foreground text-right">
                      {fmtMs(step.maxDurationMs)}
                    </span>

                    {/* Fail rate */}
                    <span
                      className={cn(
                        "text-xs font-mono text-right",
                        step.failRate > 20
                          ? "text-red-400 font-bold"
                          : step.failRate > 5
                          ? "text-amber-400"
                          : "text-muted-foreground"
                      )}
                    >
                      {step.failRate.toFixed(1)}%
                    </span>

                    {/* Total runs */}
                    <span className="text-xs font-mono text-muted-foreground text-right">
                      {step.totalRuns.toLocaleString()}
                    </span>
                  </div>
                );
              });
            })()}

            {/* Footer hint */}
            <div className="px-5 py-2.5 border-t border-border/20 flex items-center gap-2">
              <AlertTriangle className="h-3 w-3 text-amber-400/60 shrink-0" />
              <span className="text-[10px] text-muted-foreground/60">
                Steps sorted by average duration — high fail % or slow avg indicate bottlenecks worth optimising
              </span>
            </div>
          </>
        )}
      </div>

      {/* ── Recent Executions in this Region ────────────────────────────────── */}
      <div className="rounded-xl border border-border/60 bg-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border/60 flex items-center gap-2">
          <Activity className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-semibold">Recent Executions — {meta.flag} {meta.label}</span>
          {isDeprovisioned && (
            <span className="text-xs text-muted-foreground ml-auto font-mono">
              historical data
            </span>
          )}
        </div>
        <div>
          {execsLoading ? (
            <div className="p-5 space-y-2">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-10 rounded-lg" />
              ))}
            </div>
          ) : executions.length === 0 ? (
            <div className="px-5 py-10 flex flex-col items-center text-center gap-2">
              <Activity className="h-8 w-8 text-muted-foreground/30" />
              <p className="text-sm text-muted-foreground">No executions found for this region</p>
            </div>
          ) : (
            <div>
              {/* Table header */}
              <div className="grid px-5 py-2 border-b border-border/40 text-[10px] font-bold uppercase tracking-widest text-muted-foreground font-mono"
                style={{ gridTemplateColumns: "1fr 80px 90px 80px" }}>
                <span>Timestamp</span>
                <span className="text-center">Status</span>
                <span className="text-center">Duration</span>
                <span className="text-right">Actions</span>
              </div>
              {executions.map((exec) => (
                <div
                  key={exec._id}
                  className="grid px-5 py-3 border-b border-border/20 hover:bg-muted/20 transition-colors items-center"
                  style={{ gridTemplateColumns: "1fr 80px 90px 80px" }}
                >
                  <span className="text-xs font-mono text-muted-foreground">
                    {exec.startedAt
                      ? new Date(exec.startedAt).toLocaleString()
                      : "—"}
                  </span>
                  <div className="flex justify-center">
                    {statusBadge(exec.status)}
                  </div>
                  <span className="text-xs font-mono font-bold text-center">
                    {fmtMs(exec.durationMs)}
                  </span>
                  <div className="text-right">
                    <span className="text-xs text-muted-foreground">
                      {exec.completedAt ? timeAgo(exec.completedAt) : "—"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
