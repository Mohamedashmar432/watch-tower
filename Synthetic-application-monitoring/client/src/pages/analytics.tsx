import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MetricCard } from "@/components/metric-card";
import { AnalyticsChart } from "@/components/analytics-chart";
import { SlowestStepsTable } from "@/components/slowest-steps-table";
import type { DashboardSummary, FlowWithStatus, FlowAnalytics } from "@shared/schema";
import { Activity, CheckCircle, Clock, TrendingUp, FolderOpen, BarChart2, CalendarDays } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "wouter";
import { StatusBadge } from "@/components/status-badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { useState } from "react";
import { useClientContext } from "@/contexts/ClientContext";

type TimeRange = "7d" | "30d" | "90d" | "12m";

const TIME_RANGE_OPTIONS: { value: TimeRange; label: string }[] = [
  { value: "7d",  label: "Last 7 Days"    },
  { value: "30d", label: "Last 30 Days"   },
  { value: "90d", label: "Last 3 Months"  },
  { value: "12m", label: "Last 12 Months" },
];

function getCutoff(range: TimeRange): Date {
  const d = new Date();
  if (range === "7d")  d.setDate(d.getDate() - 7);
  if (range === "30d") d.setDate(d.getDate() - 30);
  if (range === "90d") d.setDate(d.getDate() - 90);
  if (range === "12m") d.setFullYear(d.getFullYear() - 1);
  return d;
}

export default function AnalyticsPage() {
  const { matchesClientFilter } = useClientContext();
  const [selectedProject, setSelectedProject] = useState("all");
  const [timeRange, setTimeRange] = useState<TimeRange>("30d");

  const { data: summary, isLoading: summaryLoading } = useQuery<DashboardSummary>({
    queryKey: ["/api/dashboard/summary"],
  });

  const { data: flows = [], isLoading: flowsLoading } = useQuery<FlowWithStatus[]>({
    queryKey: ["/api/flows"],
  });

  const { data: allAnalytics = [], isLoading: analyticsLoading } = useQuery<FlowAnalytics[]>({
    queryKey: ["/api/analytics"],
  });

  // Client-scoped flows
  const clientFlows = flows.filter((f) => matchesClientFilter((f as any).clientName));

  const allProjects = ["all", ...Array.from(new Set(clientFlows.map((f: any) => f.projectName || "Default")))];

  const filteredAnalytics = allAnalytics.filter((a) => {
    const flow = flows.find((f) => f.id === a.flowId);
    const matchClient = matchesClientFilter((flow as any)?.clientName);
    const matchProject = selectedProject === "all" || (flow as any)?.projectName === selectedProject || (!(flow as any)?.projectName && selectedProject === "Default");
    return matchClient && matchProject;
  });

  const formatPercentage = (value: number | undefined) => {
    if (value === undefined || isNaN(value)) return "0%";
    return `${value.toFixed(1)}%`;
  };

  const formatDuration = (value: number | undefined) => {
    if (value === undefined || isNaN(value)) return "0ms";
    return `${Math.round(value)}ms`;
  };

  const cutoff = getCutoff(timeRange);

  const aggregatedTrends = filteredAnalytics.reduce((acc, analytics) => {
    analytics.responseTimeTrends
      .filter((t) => new Date(t.date) >= cutoff)
      .forEach((trend) => {
        const existing = acc.find((t) => t.date === trend.date);
        if (existing) {
          existing.value = (existing.value + trend.averageDuration) / 2;
        } else {
          acc.push({ date: trend.date, value: trend.averageDuration });
        }
      });
    return acc;
  }, [] as { date: string; value: number }[]).sort((a, b) => a.date.localeCompare(b.date));

  const executionsByDate = filteredAnalytics.reduce((acc, analytics) => {
    analytics.recentExecutions
      .filter((e) => new Date(e.startedAt) >= cutoff)
      .forEach((exec) => {
        const date = new Date(exec.startedAt).toISOString().slice(0, 10); // YYYY-MM-DD for consistent sort
        const existing = acc.find((t) => t.date === date);
        if (existing) {
          existing.value += 1;
        } else {
          acc.push({ date, value: 1 });
        }
      });
    return acc;
  }, [] as { date: string; value: number }[]).sort((a, b) => a.date.localeCompare(b.date));

  const allSlowestSteps = filteredAnalytics
    .filter((a) => a.slowestStep)
    .map((a) => ({
      stepId: a.slowestStep!.stepId,
      action: a.slowestStep!.action,
      selector: undefined,
      averageResponseTime: a.slowestStep!.averageResponseTime,
      executionCount: a.totalExecutions,
      failureRate: (1 - a.successRate / 100) * 100,
    }))
    .sort((a, b) => b.averageResponseTime - a.averageResponseTime)
    .slice(0, 10);

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-semibold" data-testid="text-page-title">
          Analytics
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Performance metrics and insights across all flows
        </p>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        {/* Time range filter */}
        <Select value={timeRange} onValueChange={(v) => setTimeRange(v as TimeRange)}>
          <SelectTrigger className="h-8 w-40 text-xs">
            <CalendarDays className="h-3.5 w-3.5 mr-1 shrink-0" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TIME_RANGE_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value} className="text-xs">
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Project filter */}
        <Select value={selectedProject} onValueChange={setSelectedProject}>
          <SelectTrigger className="h-8 w-48 text-xs">
            <FolderOpen className="h-3.5 w-3.5 mr-1 shrink-0" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {allProjects.map((p) => (
              <SelectItem key={p} value={p} className="text-xs">
                {p === "all" ? "All Projects" : p}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {selectedProject !== "all" && (
          <Badge variant="outline" className="text-xs">
            Filtered: {selectedProject}
          </Badge>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <MetricCard
          title="Total Flows"
          value={summaryLoading ? "-" : summary?.totalFlows || 0}
          subtitle={`${summary?.activeFlows || 0} active`}
          icon={<Activity className="h-5 w-5" />}
        />
        <MetricCard
          title="Total Executions"
          value={summaryLoading ? "-" : summary?.totalExecutions || 0}
          subtitle="All time"
          icon={<TrendingUp className="h-5 w-5" />}
        />
        <MetricCard
          title="Overall Success Rate"
          value={summaryLoading ? "-" : formatPercentage(summary?.successRate)}
          icon={<CheckCircle className="h-5 w-5" />}
        />
        <MetricCard
          title="Avg Response Time"
          value={summaryLoading ? "-" : formatDuration(summary?.averageResponseTime)}
          icon={<Clock className="h-5 w-5" />}
        />
      </div>

      {/* ── 3 Charts ────────────────────────────────────────────────────────── */}
      <div className="grid gap-6 lg:grid-cols-2">
        <AnalyticsChart
          title="Response Time Trend"
          subtitle="Average duration across all monitored flows"
          data={aggregatedTrends}
          dataKey="value"
          type="area"
          isLoading={analyticsLoading}
          formatValue={(value) => `${Math.round(value)}ms`}
          showAvgLine
        />
        <AnalyticsChart
          title="Executions Over Time"
          subtitle="Total check count per day"
          data={executionsByDate}
          dataKey="value"
          type="bar"
          color="hsl(var(--chart-2))"
          isLoading={analyticsLoading}
          showAvgLine
        />
      </div>

      {/* Success rate per flow */}
      {filteredAnalytics.length > 0 && (
        <AnalyticsChart
          title="Flow Success Rate Breakdown"
          subtitle="Per-flow health — 100% = fully passing, 0% = all runs failed"
          data={filteredAnalytics.map((a) => ({
            date: flows.find((f) => f.id === a.flowId)?.name ?? a.flowId,
            value: a.successRate ?? 0,
          }))}
          dataKey="value"
          type="bar"
          color="hsl(var(--chart-3))"
          isLoading={analyticsLoading}
          formatValue={(v) => `${v.toFixed(1)}%`}
          coloredBars
          coloredBarsThreshold={80}
          showAvgLine
          height={280}
          xAxisAngle={-38}
          xTickFormatter={(v) => v.length > 20 ? v.slice(0, 18) + "…" : v}
        />
      )}

      <SlowestStepsTable steps={allSlowestSteps} isLoading={analyticsLoading} />

      {/* ── Flow Health Overview ─────────────────────────────────────────────── */}
      <Card>
        <CardHeader className="pb-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <CardTitle className="text-base font-semibold">Flow Health Overview</CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                Success rate per flow — thresholds: ≥95% healthy · ≥80% degraded · &lt;80% critical
              </p>
            </div>
            {!flowsLoading && !analyticsLoading && (
              <div className="flex gap-3 text-[11px] text-muted-foreground">
                <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-500" />Healthy ≥95%</span>
                <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-500" />Degraded ≥80%</span>
                <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-red-500" />Critical &lt;80%</span>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {flowsLoading || analyticsLoading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="flex items-center gap-4">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-2.5 flex-1" />
                  <Skeleton className="h-4 w-10" />
                </div>
              ))}
            </div>
          ) : clientFlows.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 gap-2 text-muted-foreground">
              <BarChart2 className="h-8 w-8 opacity-30" />
              <p className="text-sm">No flows yet — create a flow to see health metrics.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {clientFlows
                .map((flow) => {
                  const analytics = allAnalytics.find((a) => a.flowId === flow.id);
                  const successRate = analytics?.successRate ?? 0;
                  const executions  = analytics?.totalExecutions ?? 0;
                  const avgMs       = analytics?.averageDuration ?? null;
                  return { flow, successRate, executions, avgMs };
                })
                .sort((a, b) => a.successRate - b.successRate)
                .map(({ flow, successRate, executions, avgMs }) => {
                  const status = successRate >= 95 ? "healthy" : successRate >= 80 ? "degraded" : "failed";
                  const barColor = successRate >= 95 ? "bg-emerald-500" : successRate >= 80 ? "bg-amber-500" : "bg-red-500";
                  return (
                    <div key={flow.id} className="group rounded-lg border border-border/50 px-4 py-3 hover:bg-muted/30 transition-colors" data-testid={`row-flow-health-${flow.id}`}>
                      <div className="flex items-center gap-3 mb-2">
                        <Link href={`/flows/${flow.id}`} className="font-medium text-sm min-w-0 flex-1 truncate hover:underline">
                          {flow.name}
                        </Link>
                        <StatusBadge status={status} />
                        <div className="flex gap-3 text-[11px] text-muted-foreground shrink-0">
                          {avgMs != null && <span className="font-mono">{Math.round(avgMs)}ms avg</span>}
                          <span>{executions} runs</span>
                        </div>
                        <span className={`font-mono text-sm font-bold tabular-nums w-12 text-right ${successRate >= 95 ? "text-emerald-600" : successRate >= 80 ? "text-amber-600" : "text-red-600"}`}>
                          {successRate.toFixed(0)}%
                        </span>
                      </div>
                      <div className="h-2 bg-muted rounded-full overflow-hidden">
                        <div className={`h-full transition-all duration-500 ${barColor}`} style={{ width: `${successRate}%` }} />
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
