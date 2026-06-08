/**
 * Flow Detail Page — enterprise multi-region observability dashboard.
 *
 * Layout:
 *  - Sticky header: back, flow name, health pill, run button
 *  - [Global | Region1 | Region2 …] view switcher  (when multiRegionEnabled)
 *  - View 1 — Global:    uptime matrix, latency chart, bottlenecks, insights
 *  - View 2 — Region:    per-region stats + deprovisioned state
 *  - Section 3 (always): Execution History table (redesigned)
 *  - Live execution terminal (overlay when running)
 */

import { useQuery, useMutation } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { useParams, Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AnalyticsChart } from "@/components/analytics-chart";
import { ScreenshotViewer } from "@/components/screenshot-viewer";
import { ApiResponseViewer } from "@/components/api-response-viewer";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { Flow, FlowAnalytics, ExecutionWithMetadata } from "@shared/schema";

// ── Sub-components ────────────────────────────────────────────────────────────
import { ViewSwitcher, type ActiveView } from "@/components/flow-detail/view-switcher";
import { GlobalView } from "@/components/flow-detail/global-view";
import { RegionView } from "@/components/flow-detail/region-view";
import { ExecutionHistoryView } from "@/components/flow-detail/execution-history-view";

import {
  ArrowLeft,
  Play,
  Settings2,
  Globe,
  MousePointer,
  Type,
  Eye,
  Clock,
  Monitor,
  Key,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Activity,
  Zap,
  BarChart2,
  Shield,
  X,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// ── Types ─────────────────────────────────────────────────────────────────────

interface Recommendation {
  type: "slow_page" | "tight_timeout" | "heavy_page" | "flaky_step" | "improving_trend";
  severity: "critical" | "warning" | "info";
  title: string;
  description: string;
  stepId?: string;
  stepAction?: string;
  metric?: number;
  unit?: string;
}

// ── Step icon / color maps ─────────────────────────────────────────────────────

const actionIcons: Record<string, typeof Globe> = {
  goto: Globe,
  click: MousePointer,
  fill: Type,
  waitForSelector: Eye,
  wait_for_selector: Eye,
  use_credentials: Key,
  screenshot: Eye,
  evaluate: Zap,
};

const actionColors: Record<string, string> = {
  goto: "text-blue-400 bg-blue-500/10 border-blue-500/20",
  click: "text-violet-400 bg-violet-500/10 border-violet-500/20",
  fill: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
  waitForSelector: "text-amber-400 bg-amber-500/10 border-amber-500/20",
  wait_for_selector: "text-amber-400 bg-amber-500/10 border-amber-500/20",
  use_credentials: "text-rose-400 bg-rose-500/10 border-rose-500/20",
  screenshot: "text-cyan-400 bg-cyan-500/10 border-cyan-500/20",
  evaluate: "text-orange-400 bg-orange-500/10 border-orange-500/20",
};

// ── Health pill ────────────────────────────────────────────────────────────────

function HealthPill({ rate }: { rate: number }) {
  const isHealthy = rate >= 95;
  const isDegraded = rate >= 80;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold tracking-wide",
        isHealthy
          ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
          : isDegraded
          ? "bg-amber-500/15 text-amber-400 border border-amber-500/30"
          : "bg-red-500/15 text-red-400 border border-red-500/30"
      )}
    >
      <span
        className={cn(
          "w-1.5 h-1.5 rounded-full",
          isHealthy
            ? "bg-emerald-400 animate-pulse"
            : isDegraded
            ? "bg-amber-400"
            : "bg-red-400"
        )}
      />
      {isHealthy ? "Healthy" : isDegraded ? "Degraded" : "Critical"}
    </span>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function FlowDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();

  // ── State ──
  const [activeView, setActiveView] = useState<ActiveView>("global");
  const [isRunning, setIsRunning] = useState(false);
  const [isRegionRunning, setIsRegionRunning] = useState(false);
  const [selectedExecution, setSelectedExecution] =
    useState<ExecutionWithMetadata | null>(null);
  const [execPage, setExecPage] = useState(1);
  const [execPageSize, setExecPageSize] = useState(25);
  const [screenshotViewerOpen, setScreenshotViewerOpen] = useState(false);
  const [apiResponseViewerOpen, setApiResponseViewerOpen] = useState(false);
  const [liveExecution, setLiveExecution] = useState<{
    executionId: string;
    totalSteps: number;
    completedSteps: {
      index: number;
      status: "success" | "failed";
      responseTime?: number;
      error?: string | null;
      action: string;
      selector?: string;
      url?: string;
    }[];
    currentStepIndex: number | null;
    currentAction: string | null;
    done: boolean;
    overallStatus?: "success" | "failed";
  } | null>(null);

  // ── Queries ──
  const { data: flow, isLoading: flowLoading } = useQuery<Flow>({
    queryKey: ["/api/flows", id],
  });

  const { data: analytics, isLoading: analyticsLoading } =
    useQuery<FlowAnalytics>({
      queryKey: ["/api/analytics", id],
    });

  const {
    data: pagedExecutions,
    isLoading: executionsLoading,
  } = useQuery<{
    data: ExecutionWithMetadata[];
    total: number;
    page: number;
    pageSize: number;
  }>({
    queryKey: ["/api/flows", id, "executions", execPage, execPageSize],
    queryFn: async () => {
      const res = await fetch(
        `/api/flows/${id}/executions?page=${execPage}&pageSize=${execPageSize}`
      );
      if (!res.ok) throw new Error("Failed to fetch executions");
      return res.json();
    },
  });
  const executions: ExecutionWithMetadata[] = pagedExecutions?.data ?? [];
  const execTotal = pagedExecutions?.total ?? 0;

  const { data: recommendations = [], isLoading: recommendationsLoading } =
    useQuery<Recommendation[]>({
      queryKey: ["/api/flows", id, "recommendations"],
      staleTime: 5 * 60 * 1000,
    });

  // ── Live SSE ──
  useEffect(() => {
    if (!liveExecution?.executionId || liveExecution.done) return;
    const es = new EventSource(
      `/api/executions/${liveExecution.executionId}/progress`
    );
    const MAX = 10 * 60 * 1000;
    const timer = setTimeout(() => {
      es.close();
      setLiveExecution((p) => (p ? { ...p, done: true } : p));
    }, MAX);

    es.onmessage = (e) => {
      const ev = JSON.parse(e.data);
      setLiveExecution((p) => {
        if (!p) return p;
        if (ev.type === "step_start")
          return {
            ...p,
            currentStepIndex: ev.stepIndex,
            currentAction: ev.action,
            totalSteps: ev.totalSteps ?? p.totalSteps,
          };
        if (ev.type === "step_done")
          return {
            ...p,
            currentStepIndex:
              p.currentStepIndex === ev.stepIndex ? null : p.currentStepIndex,
            completedSteps: [
              ...p.completedSteps,
              {
                index: ev.stepIndex,
                status: ev.status,
                responseTime: ev.responseTime,
                error: ev.error,
                action: ev.action,
                selector: ev.selector,
                url: ev.url,
              },
            ],
          };
        if (ev.type === "execution_done")
          return {
            ...p,
            done: true,
            currentStepIndex: null,
            currentAction: null,
            overallStatus: ev.status,
          };
        return p;
      });
      if (ev.type === "execution_done") {
        clearTimeout(timer);
        es.close();
        queryClient.invalidateQueries({ queryKey: ["/api/flows", id] });
        queryClient.invalidateQueries({ queryKey: ["/api/analytics", id] });
        queryClient.invalidateQueries({
          queryKey: ["/api/flows", id, "executions"],
        });
        queryClient.invalidateQueries({
          queryKey: ["/api/flows", id, "recommendations"],
        });
      }
    };
    es.onerror = () => {
      clearTimeout(timer);
      es.close();
    };
    return () => {
      clearTimeout(timer);
      es.close();
    };
  }, [liveExecution?.executionId, liveExecution?.done, id]);

  // ── Mutations ──
  const runFlowMutation = useMutation({
    mutationFn: async () => {
      setIsRunning(true);
      const res = await apiRequest("POST", `/api/run/${id}`);
      return res.json();
    },
    onSuccess: (data) => {
      toast({ title: "Flow execution started", description: `ID: ${data.executionId}` });
      setLiveExecution({
        executionId: data.executionId,
        totalSteps: flow?.steps?.length ?? 0,
        completedSteps: [],
        currentStepIndex: null,
        currentAction: null,
        done: false,
      });
    },
    onError: (err: Error) =>
      toast({ title: "Failed to run flow", description: err.message, variant: "destructive" }),
    onSettled: () => setIsRunning(false),
  });

  async function runInRegion(region: string) {
    setIsRegionRunning(true);
    try {
      const res = await apiRequest("POST", `/api/flows/${id}/run-region`, {
        region,
      });
      const data = await res.json();
      toast({
        title: `Dispatched to ${data.regions?.join(", ") ?? region}`,
        description: `${data.dispatched} regional job${data.dispatched !== 1 ? "s" : ""} queued`,
      });
    } catch (err) {
      toast({
        title: "Failed to dispatch regional run",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "destructive",
      });
    } finally {
      setIsRegionRunning(false);
    }
  }

  function handleViewExecution(execution: ExecutionWithMetadata) {
    setSelectedExecution(execution);
    const ft = (execution as any).flowType || flow?.type || "application";
    if (ft === "api") setApiResponseViewerOpen(true);
    else setScreenshotViewerOpen(true);
  }

  // ── Derived ──
  const multiRegion =
    !!(flow as any)?.multiRegionEnabled &&
    Array.isArray((flow as any)?.regions) &&
    (flow as any).regions.length > 0;
  const flowRegions: string[] = (flow as any)?.regions ?? [];
  const successRate = analytics?.successRate ?? 0;
  const criticalCount = recommendations.filter((r) => r.severity === "critical").length;
  const chartData =
    analytics?.responseTimeTrends.map((t) => ({
      date: t.date,
      value: t.averageDuration,
    })) ?? [];

  // ── Loading skeleton ──
  if (flowLoading) {
    return (
      <div className="min-h-screen bg-background">
        <div className="max-w-7xl mx-auto p-6 space-y-6">
          <div className="flex items-center gap-4">
            <Skeleton className="h-9 w-9 rounded-lg" />
            <div className="space-y-2">
              <Skeleton className="h-7 w-56" />
              <Skeleton className="h-4 w-32" />
            </div>
          </div>
          <div className="grid gap-4 grid-cols-3">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-28 rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-64 rounded-xl" />
        </div>
      </div>
    );
  }

  if (!flow) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mx-auto">
            <AlertTriangle className="h-8 w-8 text-muted-foreground" />
          </div>
          <h2 className="text-xl font-semibold">Flow not found</h2>
          <p className="text-sm text-muted-foreground">
            This flow doesn't exist or has been deleted.
          </p>
          <Button asChild variant="outline">
            <Link href="/flows">← Back to Flows</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* ── Sticky Header ─────────────────────────────────────────────────────── */}
      <div className="sticky top-0 z-20 bg-background/90 backdrop-blur-md border-b border-border/60">
        <div className="max-w-7xl mx-auto px-6 py-3 flex items-center justify-between gap-4 flex-wrap">
          {/* Left: back + name + health */}
          <div className="flex items-center gap-3 min-w-0">
            <Button
              variant="ghost"
              size="icon"
              asChild
              className="shrink-0 rounded-lg h-8 w-8"
            >
              <Link href="/flows">
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </Button>
            <div className="flex items-center gap-2 min-w-0">
              <div
                className={cn(
                  "shrink-0 w-7 h-7 rounded-lg flex items-center justify-center",
                  flow.type === "api"
                    ? "bg-blue-500/15 text-blue-400"
                    : "bg-emerald-500/15 text-emerald-400"
                )}
              >
                {flow.type === "api" ? (
                  <Globe className="h-3.5 w-3.5" />
                ) : (
                  <Monitor className="h-3.5 w-3.5" />
                )}
              </div>
              <h1 className="text-lg font-bold truncate tracking-tight">
                {flow.name}
              </h1>
              {analytics && <HealthPill rate={successRate} />}
              {criticalCount > 0 && (
                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-medium bg-red-500/10 text-red-400 border border-red-500/20 rounded-full px-2 py-0.5">
                  <AlertTriangle className="h-2.5 w-2.5" />
                  {criticalCount} critical
                </span>
              )}
            </div>
          </div>

          {/* Right: edit + run */}
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              asChild
              className="rounded-lg h-8 text-xs"
            >
              <Link href={`/flows/${id}/edit`}>
                <Settings2 className="h-3.5 w-3.5 mr-1.5" />
                Configure
              </Link>
            </Button>
            <div className="flex">
              <Button
                size="sm"
                onClick={() => runFlowMutation.mutate()}
                disabled={isRunning || isRegionRunning}
                className={cn(
                  "rounded-lg h-8 text-xs font-semibold tracking-wide",
                  multiRegion ? "rounded-r-none" : ""
                )}
              >
                {isRunning ? (
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-current animate-pulse" />
                    Running
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5">
                    <Play className="h-3.5 w-3.5" />
                    Run Now
                  </span>
                )}
              </Button>
              {multiRegion && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="sm"
                      className="rounded-l-none border-l border-primary-foreground/20 px-2 h-8 rounded-r-lg"
                      disabled={isRunning || isRegionRunning}
                    >
                      {isRegionRunning ? (
                        <span className="h-3.5 w-3.5 rounded-full border-2 border-primary-foreground border-t-transparent animate-spin" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    <DropdownMenuLabel className="text-xs">
                      Run in region
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => runInRegion("all")}>
                      <Globe className="h-3.5 w-3.5 mr-2" />
                      All Regions
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    {flowRegions.map((r) => (
                      <DropdownMenuItem key={r} onClick={() => runInRegion(r)}>
                        <span className="font-mono text-xs">{r}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── Page Body ─────────────────────────────────────────────────────────── */}
      <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">

        {/* ── Flow subtitle / description ─────────────────────────────────────── */}
        {(flow as any).description && (
          <p className="text-sm text-muted-foreground -mt-2">
            {(flow as any).description}
          </p>
        )}

        {/* ── Hero KPI row ─────────────────────────────────────────────────────── */}
        <div className="grid gap-3 grid-cols-3">
          {[
            {
              label: "EXECUTIONS",
              value: analyticsLoading
                ? "—"
                : (analytics?.totalExecutions ?? 0).toLocaleString(),
              icon: <Activity className="h-4 w-4" />,
              sub: "total runs",
            },
            {
              label: "SUCCESS RATE",
              value: analyticsLoading ? "—" : `${successRate.toFixed(1)}%`,
              icon: <Shield className="h-4 w-4" />,
              sub:
                successRate >= 95
                  ? "all good"
                  : successRate >= 80
                  ? "degraded"
                  : "needs attention",
            },
            {
              label: "AVG DURATION",
              value: analyticsLoading
                ? "—"
                : `${Math.round(analytics?.averageDuration ?? 0).toLocaleString()}`,
              icon: <Clock className="h-4 w-4" />,
              sub: "milliseconds",
            },
          ].map((m) => (
            <div
              key={m.label}
              className="relative rounded-xl border border-border/60 bg-card p-5 overflow-hidden"
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-[10px] font-bold tracking-widest uppercase font-mono text-muted-foreground">
                  {m.label}
                </span>
                <span className="opacity-30 text-foreground">{m.icon}</span>
              </div>
              <div className="text-4xl font-black tabular-nums leading-none mb-1 text-foreground">
                {m.value}
              </div>
              <div className="text-xs text-muted-foreground font-mono">
                {m.sub}
              </div>
            </div>
          ))}
        </div>

        {/* ── View Switcher (multi-region only) ───────────────────────────────── */}
        {multiRegion && (
          <ViewSwitcher
            regions={flowRegions}
            activeView={activeView}
            onChange={setActiveView}
          />
        )}

        {/* ── Global View ─────────────────────────────────────────────────────── */}
        {(!multiRegion || activeView === "global") && (
          <>
            {multiRegion ? (
              /* Full global dashboard */
              <GlobalView
                flowId={id}
                analytics={analytics}
                analyticsLoading={analyticsLoading}
                recommendations={recommendations}
                recommendationsLoading={recommendationsLoading}
              />
            ) : (
              /* Single-region: analytics chart + recommendations */
              <div className="space-y-5">
                <AnalyticsChart
                  title="Response Time Trend"
                  data={chartData}
                  dataKey="value"
                  type="area"
                  isLoading={analyticsLoading}
                  formatValue={(v) => `${v}ms`}
                />
              </div>
            )}
          </>
        )}

        {/* ── Region View ─────────────────────────────────────────────────────── */}
        {multiRegion && activeView !== "global" && (
          <RegionView
            flowId={id}
            region={activeView}
            flowRegions={flowRegions}
          />
        )}

        {/* ── Flow Pipeline (always shown, below the view) ─────────────────────── */}
        <div className="rounded-xl border border-border/60 bg-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border/60 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BarChart2 className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm font-semibold">
                {flow.type === "api" ? "API Configuration" : "Flow Pipeline"}
              </span>
              {flow.type !== "api" && (
                <span className="text-xs text-muted-foreground px-2 py-0.5 bg-muted rounded-full font-mono">
                  {flow.steps.length} steps
                </span>
              )}
            </div>
          </div>
          <div className="p-5">
            {flow.type === "api" && flow.apiConfig ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground mb-1">Method</p>
                  <Badge variant="outline" className="font-mono text-xs">
                    {flow.apiConfig.method}
                  </Badge>
                </div>
                <div className="sm:col-span-3">
                  <p className="text-xs text-muted-foreground mb-1">URL</p>
                  <code className="text-xs bg-muted px-2 py-1 rounded break-all font-mono">
                    {flow.apiConfig.url}
                  </code>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-1">Timeout</p>
                  <span className="font-mono text-sm">{flow.apiConfig.timeout}ms</span>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-1">Retries</p>
                  <span className="font-mono text-sm">{flow.apiConfig.retries}</span>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-0 flex-wrap">
                {flow.steps.map((step, index) => {
                  const Icon = actionIcons[step.action] || Globe;
                  const colorClass =
                    actionColors[step.action] ||
                    "text-slate-400 bg-slate-500/10 border-slate-500/20";
                  const isLast = index === flow.steps.length - 1;
                  return (
                    <div key={step.id} className="flex items-center">
                      <div className="flex flex-col items-center gap-1.5 py-1">
                        <div
                          className={cn(
                            "flex items-center gap-1.5 border rounded-lg px-2.5 py-2 text-xs font-medium transition-all hover:scale-105 font-mono",
                            colorClass
                          )}
                        >
                          <span className="text-[10px] opacity-50 tabular-nums">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          <Icon className="h-3 w-3 shrink-0" />
                          <span className="font-semibold">{step.action}</span>
                        </div>
                        {(step.selector || (step as any).url) && (
                          <div className="text-[10px] text-muted-foreground font-mono truncate max-w-[120px] px-1">
                            {step.selector || (step as any).url}
                          </div>
                        )}
                      </div>
                      {!isLast && (
                        <div className="flex items-center self-start mt-3.5 mx-1">
                          <div className="h-px w-4 bg-border" />
                          <div className="h-1 w-1 rounded-full bg-muted-foreground/30" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* ── Live Execution Terminal ──────────────────────────────────────────── */}
        {liveExecution && (
          <div
            className={cn(
              "rounded-xl border overflow-hidden",
              liveExecution.done
                ? liveExecution.overallStatus === "success"
                  ? "border-emerald-500/30 bg-emerald-500/3"
                  : "border-red-500/30 bg-red-500/3"
                : "border-blue-500/30 bg-blue-500/3"
            )}
          >
            <div
              className={cn(
                "flex items-center justify-between px-4 py-2.5 border-b",
                liveExecution.done
                  ? liveExecution.overallStatus === "success"
                    ? "border-emerald-500/20 bg-emerald-500/5"
                    : "border-red-500/20 bg-red-500/5"
                  : "border-blue-500/20 bg-blue-500/5"
              )}
            >
              <div className="flex items-center gap-2.5">
                {liveExecution.done ? (
                  liveExecution.overallStatus === "success" ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-red-400" />
                  )
                ) : (
                  <span className="relative flex h-3 w-3">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-3 w-3 bg-blue-500" />
                  </span>
                )}
                <span className="text-sm font-bold tracking-wide">
                  {liveExecution.done
                    ? liveExecution.overallStatus === "success"
                      ? "EXECUTION COMPLETE"
                      : "EXECUTION FAILED"
                    : "LIVE EXECUTION"}
                </span>
                <span className="text-xs font-mono text-muted-foreground">
                  {liveExecution.completedSteps.length}/{liveExecution.totalSteps} steps
                </span>
              </div>
              {liveExecution.done && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 rounded"
                  onClick={() => setLiveExecution(null)}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>

            <div className="h-0.5 bg-muted/50">
              <div
                className={cn(
                  "h-full transition-all duration-700 ease-out",
                  liveExecution.overallStatus === "failed"
                    ? "bg-red-500"
                    : "bg-blue-500"
                )}
                style={{
                  width: `${
                    liveExecution.totalSteps
                      ? (liveExecution.completedSteps.length /
                          liveExecution.totalSteps) *
                        100
                      : 0
                  }%`,
                }}
              />
            </div>

            <div className="p-4 space-y-0.5 font-mono text-xs">
              {Array.from({ length: liveExecution.totalSteps }, (_, i) => {
                const completed = liveExecution.completedSteps.find(
                  (s) => s.index === i
                );
                const isCurrent = liveExecution.currentStepIndex === i;
                const flowStep = flow?.steps[i];
                const action =
                  completed?.action ?? flowStep?.action ?? "";
                const label =
                  completed?.selector ??
                  completed?.url ??
                  flowStep?.selector ??
                  (flowStep as any)?.url ??
                  "";
                const Icon = actionIcons[action] || Globe;

                return (
                  <div
                    key={i}
                    className={cn(
                      "flex items-center gap-3 px-3 py-2 rounded-lg transition-all duration-200",
                      isCurrent
                        ? "bg-blue-500/10 border border-blue-500/20"
                        : completed?.status === "success"
                        ? "bg-emerald-500/5"
                        : completed?.status === "failed"
                        ? "bg-red-500/5"
                        : "opacity-40"
                    )}
                  >
                    <span className="text-muted-foreground w-5 text-right shrink-0 tabular-nums text-[10px]">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <div className="shrink-0">
                      {completed ? (
                        completed.status === "success" ? (
                          <span className="text-emerald-400">✓</span>
                        ) : (
                          <span className="text-red-400">✗</span>
                        )
                      ) : isCurrent ? (
                        <span className="inline-block h-3 w-3 rounded-full border-2 border-blue-400 border-t-transparent animate-spin" />
                      ) : (
                        <span className="text-muted-foreground/30">○</span>
                      )}
                    </div>
                    <Icon className="h-3 w-3 text-muted-foreground shrink-0" />
                    <span
                      className={cn(
                        "text-[11px] font-semibold shrink-0",
                        actionColors[action]?.split(" ")[0] ||
                          "text-muted-foreground"
                      )}
                    >
                      {action}
                    </span>
                    {label && (
                      <span className="text-muted-foreground truncate flex-1 text-[10px]">
                        {label}
                      </span>
                    )}
                    {isCurrent && !completed && (
                      <span className="ml-auto text-blue-400 text-[10px] animate-pulse shrink-0">
                        running...
                      </span>
                    )}
                    {completed?.responseTime != null && (
                      <span
                        className={cn(
                          "ml-auto shrink-0 text-[10px] tabular-nums",
                          completed.responseTime < 1000
                            ? "text-emerald-400"
                            : completed.responseTime < 5000
                            ? "text-amber-400"
                            : "text-red-400"
                        )}
                      >
                        {completed.responseTime}ms
                      </span>
                    )}
                    {completed?.status === "failed" && completed.error && (
                      <span
                        className="text-red-400 truncate max-w-40 shrink-0 text-[10px]"
                        title={completed.error}
                      >
                        {completed.error.split(":")[0]}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── Execution History ────────────────────────────────────────────────── */}
        <ExecutionHistoryView
          executions={executions}
          isLoading={executionsLoading}
          totalRows={execTotal}
          currentPage={execPage}
          pageSize={execPageSize}
          onPageChange={setExecPage}
          onPageSizeChange={(n) => {
            setExecPageSize(n);
            setExecPage(1);
          }}
          availableRegions={flowRegions}
          onViewExecution={handleViewExecution}
        />
      </div>

      {/* ── Modals ──────────────────────────────────────────────────────────────── */}
      {selectedExecution && (selectedExecution as any).flowType !== "api" && (
        <ScreenshotViewer
          isOpen={screenshotViewerOpen}
          onClose={() => setScreenshotViewerOpen(false)}
          steps={selectedExecution.stepResults || []}
          executionError={selectedExecution.error ?? undefined}
          flowId={id}
        />
      )}

      {selectedExecution && (selectedExecution as any).flowType === "api" && (
        <div
          className={cn(
            "fixed inset-0 z-50",
            apiResponseViewerOpen ? "block" : "hidden"
          )}
        >
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setApiResponseViewerOpen(false)}
          />
          <div className="fixed inset-4 bg-background rounded-2xl shadow-2xl overflow-auto border border-border/60">
            <div className="sticky top-0 bg-background/95 backdrop-blur-md border-b border-border/60 px-6 py-4 flex items-center justify-between">
              <h2 className="text-base font-bold tracking-tight">
                API Response Details
              </h2>
              <Button
                variant="ghost"
                size="icon"
                className="rounded-lg"
                onClick={() => setApiResponseViewerOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="p-6">
              {selectedExecution.stepResults?.[0] ? (
                <ApiResponseViewer
                  stepResult={selectedExecution.stepResults[0]}
                />
              ) : (
                <div className="flex flex-col items-center justify-center h-64 text-center gap-3">
                  <p className="text-sm text-muted-foreground">
                    This API execution failed before any requests could be made.
                  </p>
                  {selectedExecution.error && (
                    <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 text-left max-w-xl w-full">
                      <p className="text-[11px] font-bold text-red-400 mb-2 uppercase tracking-widest font-mono">
                        Execution Error
                      </p>
                      <p className="font-mono text-xs text-red-400 whitespace-pre-wrap">
                        {selectedExecution.error}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
