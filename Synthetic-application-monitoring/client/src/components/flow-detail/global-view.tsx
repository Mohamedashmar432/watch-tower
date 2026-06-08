/**
 * GlobalView — the default "Global" tab on the Flow Detail page.
 *
 * Sections:
 *  1. Regional Uptime Matrix  (left) + Stats side card (right)
 *  2. Latency Progression — multi-region line chart
 *  3. Performance Bottlenecks table
 *  4. Global Insights with region tags
 */

import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  TrendingUp,
  TrendingDown,
  Zap,
  XCircle,
  BarChart2,
} from "lucide-react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { getRegionLabel } from "./view-switcher";
import type { FlowAnalytics } from "@shared/schema";

// ── Types ─────────────────────────────────────────────────────────────────────

interface RegionResult {
  region: string;
  latestStatus: "success" | "failed" | "timeout";
  latestDurationMs: number | null;
  successRate: number;
  totalRuns: number;
  latestCompletedAt: string | null;
}

interface RegionTrends {
  flowId: string;
  regions: string[];
  trends: Array<Record<string, string | number>>;
}

interface Recommendation {
  type: string;
  severity: "critical" | "warning" | "info";
  title: string;
  description: string;
  stepId?: string;
  stepAction?: string;
  metric?: number;
  unit?: string;
}

interface GlobalViewProps {
  flowId: string;
  analytics: FlowAnalytics | undefined;
  analyticsLoading: boolean;
  recommendations: Recommendation[];
  recommendationsLoading: boolean;
}

// ── Palette for up to 6 regions ───────────────────────────────────────────────
const REGION_COLORS = [
  "#29ABE2", // chart-1 blue
  "#00B87A", // chart-2 teal
  "#FBBA25", // chart-3 amber
  "#D93B6E", // chart-5 pink
  "#a78bfa", // violet
  "#f97316", // orange
];

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtMs(ms: number | null): string {
  if (ms === null) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${ms}ms`;
}

function uptimeColor(rate: number) {
  if (rate >= 95) return "text-emerald-400";
  if (rate >= 80) return "text-amber-400";
  return "text-red-400";
}

function uptimeBarColor(rate: number) {
  if (rate >= 95) return "bg-emerald-500";
  if (rate >= 80) return "bg-amber-500";
  return "bg-red-500";
}

function latencyColor(ms: number | null) {
  if (!ms) return "text-muted-foreground";
  if (ms < 1500) return "text-emerald-400";
  if (ms < 3000) return "text-amber-400";
  return "text-red-400";
}

// ── Regional Uptime Matrix ────────────────────────────────────────────────────

function RegionalUptimeMatrix({
  results,
  isLoading,
}: {
  results: RegionResult[];
  isLoading: boolean;
}) {
  if (isLoading) {
    return (
      <div className="space-y-2">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-12 rounded-lg" />
        ))}
      </div>
    );
  }

  if (results.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-10 text-center gap-2">
        <BarChart2 className="h-8 w-8 text-muted-foreground/30" />
        <p className="text-sm text-muted-foreground">No regional data yet</p>
        <p className="text-xs text-muted-foreground/60">
          Execute the flow in multiple regions to see uptime data
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {results.map((r) => {
        const meta = getRegionLabel(r.region);
        const isOk = r.latestStatus === "success";
        const isTmt = r.latestStatus === "timeout";
        return (
          <div
            key={r.region}
            className="flex items-center gap-3 rounded-lg px-3 py-2.5 bg-muted/20 hover:bg-muted/40 transition-colors"
          >
            {/* Flag + name */}
            <span className="text-lg leading-none shrink-0" aria-hidden>
              {meta.flag}
            </span>
            <div className="min-w-0 w-24 shrink-0">
              <p className="text-xs font-semibold truncate">{meta.label}</p>
              <p className="text-[10px] font-mono text-muted-foreground truncate">
                {r.region}
              </p>
            </div>

            {/* Uptime bar */}
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono">
                <span className={cn("font-bold", uptimeColor(r.successRate))}>
                  {r.successRate.toFixed(1)}%
                </span>
                <span className="text-muted-foreground/60">
                  {r.totalRuns} run{r.totalRuns !== 1 ? "s" : ""}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                <div
                  className={cn(
                    "h-full rounded-full transition-all duration-700",
                    uptimeBarColor(r.successRate)
                  )}
                  style={{ width: `${r.successRate}%` }}
                />
              </div>
            </div>

            {/* Latest status badge */}
            <div className="shrink-0">
              {isOk ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              ) : isTmt ? (
                <AlertTriangle className="h-4 w-4 text-amber-400" />
              ) : (
                <XCircle className="h-4 w-4 text-red-400" />
              )}
            </div>

            {/* Latency */}
            <div className="shrink-0 text-right w-16">
              <span
                className={cn(
                  "text-xs font-mono font-bold",
                  latencyColor(r.latestDurationMs)
                )}
              >
                {fmtMs(r.latestDurationMs)}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Stats Side Card ───────────────────────────────────────────────────────────

function StatsSideCard({
  results,
  analytics,
  isLoading,
}: {
  results: RegionResult[];
  analytics: FlowAnalytics | undefined;
  isLoading: boolean;
}) {
  const avgLatencyMs =
    results.length > 0
      ? results
          .filter((r) => r.latestDurationMs !== null)
          .reduce((s, r) => s + (r.latestDurationMs ?? 0), 0) /
        Math.max(
          1,
          results.filter((r) => r.latestDurationMs !== null).length
        )
      : analytics?.averageDuration ?? 0;

  const globalUptime =
    results.length > 0
      ? results.reduce((s, r) => s + r.successRate, 0) / results.length
      : analytics?.successRate ?? 0;

  const totalRuns = results.reduce((s, r) => s + r.totalRuns, 0);
  const totalFailed = results.reduce(
    (s, r) => s + Math.round(r.totalRuns * (1 - r.successRate / 100)),
    0
  );

  const stats = [
    {
      label: "AVG LATENCY",
      value: isLoading ? "—" : fmtMs(Math.round(avgLatencyMs)),
      icon: <Clock className="h-4 w-4" />,
    },
    {
      label: "GLOBAL UPTIME",
      value: isLoading ? "—" : `${globalUptime.toFixed(2)}%`,
      icon: <TrendingUp className="h-4 w-4" />,
    },
    {
      label: "TOTAL FAILURES",
      value: isLoading ? "—" : totalFailed.toLocaleString(),
      icon: <TrendingDown className="h-4 w-4" />,
    },
    {
      label: "TOTAL RUNS",
      value: isLoading ? "—" : (totalRuns || analytics?.totalExecutions || 0).toLocaleString(),
      icon: <Zap className="h-4 w-4" />,
    },
  ];

  return (
    <div className="rounded-xl border border-border/60 bg-card p-5 space-y-4 h-fit">
      {stats.map((s) => (
        <div key={s.label} className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold tracking-widest uppercase text-muted-foreground font-mono">
              {s.label}
            </span>
            <span className="opacity-25 text-foreground">{s.icon}</span>
          </div>
          <div className="text-3xl font-black tabular-nums leading-none text-foreground">
            {s.value}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Multi-Region Latency Chart ────────────────────────────────────────────────

const CHART_COLORS: Record<number, string> = {
  0: "#29ABE2",
  1: "#00B87A",
  2: "#FBBA25",
  3: "#D93B6E",
  4: "#a78bfa",
  5: "#f97316",
};

function MultiRegionLatencyChart({
  flowId,
  knownRegions,
}: {
  flowId: string;
  knownRegions: string[];
}) {
  const { data, isLoading } = useQuery<RegionTrends>({
    queryKey: ["/api/flows", flowId, "region-trends"],
    queryFn: async () => {
      const res = await fetch(`/api/flows/${flowId}/region-trends`);
      if (!res.ok) throw new Error("failed");
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
  });

  const regions = data?.regions ?? knownRegions;
  const trends = data?.trends ?? [];

  if (isLoading) return <Skeleton className="h-56 rounded-xl" />;

  if (trends.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-40 gap-2 text-center">
        <BarChart2 className="h-8 w-8 text-muted-foreground/30" />
        <p className="text-sm text-muted-foreground">
          No trend data yet — run the flow to generate metrics
        </p>
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={220}>
      <LineChart data={trends} margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
        <CartesianGrid
          strokeDasharray="3 3"
          stroke="hsl(var(--border))"
          strokeOpacity={0.4}
        />
        <XAxis
          dataKey="date"
          tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))", fontFamily: "monospace" }}
          tickFormatter={(v: string) => v.slice(5)} // MM-DD
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))", fontFamily: "monospace" }}
          tickFormatter={(v: number) => `${v}ms`}
          axisLine={false}
          tickLine={false}
          width={52}
        />
        <Tooltip
          contentStyle={{
            background: "hsl(var(--card))",
            border: "1px solid hsl(var(--border))",
            borderRadius: "8px",
            fontSize: 11,
            fontFamily: "monospace",
          }}
          formatter={(value: number, name: string) => {
            const meta = getRegionLabel(name);
            return [`${value}ms`, `${meta.flag} ${meta.label}`];
          }}
        />
        <Legend
          formatter={(value: string) => {
            const meta = getRegionLabel(value);
            return `${meta.flag} ${meta.label}`;
          }}
          wrapperStyle={{ fontSize: 11, paddingTop: 8 }}
        />
        {regions.map((region, idx) => (
          <Line
            key={region}
            type="monotone"
            dataKey={region}
            stroke={CHART_COLORS[idx % 6] ?? REGION_COLORS[idx % 6]}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4 }}
            connectNulls
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

// ── Performance Bottlenecks ───────────────────────────────────────────────────

function PerformanceBottlenecks({
  results,
  analytics,
  isLoading,
}: {
  results: RegionResult[];
  analytics: FlowAnalytics | undefined;
  isLoading: boolean;
}) {
  if (isLoading) return <Skeleton className="h-24 rounded-lg" />;

  // Derive bottleneck rows from region results + analytics
  const rows: Array<{
    label: string;
    region?: string;
    value: string;
    kind: "slow" | "failure" | "timeout";
  }> = [];

  // Slow regions (>3s avg)
  results
    .filter((r) => r.latestDurationMs !== null && r.latestDurationMs > 3000)
    .sort((a, b) => (b.latestDurationMs ?? 0) - (a.latestDurationMs ?? 0))
    .forEach((r) => {
      const meta = getRegionLabel(r.region);
      rows.push({
        label: `${meta.flag} ${meta.label}`,
        region: r.region,
        value: fmtMs(r.latestDurationMs),
        kind: "slow",
      });
    });

  // Failed regions
  results
    .filter((r) => r.successRate < 80)
    .forEach((r) => {
      const meta = getRegionLabel(r.region);
      rows.push({
        label: `${meta.flag} ${meta.label}`,
        region: r.region,
        value: `${r.successRate.toFixed(0)}% uptime`,
        kind: "failure",
      });
    });

  // Slowest step from analytics
  if (analytics?.slowestStep) {
    rows.push({
      label: analytics.slowestStep.action,
      value: fmtMs(analytics.slowestStep.averageResponseTime),
      kind: "slow",
    });
  }

  if (rows.length === 0) {
    return (
      <div className="flex items-center gap-3 py-3 px-4 rounded-lg bg-emerald-500/5 border border-emerald-500/20">
        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
        <p className="text-sm text-emerald-400 font-medium">
          No bottlenecks detected — all regions performing well
        </p>
      </div>
    );
  }

  const kindStyle = {
    slow: {
      bar: "bg-amber-500",
      badge: "text-amber-400 bg-amber-500/10 border-amber-500/20",
      label: "SLOW",
    },
    failure: {
      bar: "bg-red-500",
      badge: "text-red-400 bg-red-500/10 border-red-500/20",
      label: "FAILING",
    },
    timeout: {
      bar: "bg-orange-500",
      badge: "text-orange-400 bg-orange-500/10 border-orange-500/20",
      label: "TIMEOUT",
    },
  };

  return (
    <div className="space-y-2">
      {rows.slice(0, 6).map((row, idx) => {
        const style = kindStyle[row.kind];
        return (
          <div
            key={idx}
            className="flex items-center gap-3 rounded-lg px-3 py-2.5 bg-muted/20 relative overflow-hidden"
          >
            <div
              className={cn("absolute left-0 inset-y-0 w-0.5", style.bar)}
            />
            <div className="ml-1 flex-1 min-w-0 flex items-center gap-2">
              <span className="text-sm font-semibold truncate">{row.label}</span>
              {row.region && (
                <span className="text-[10px] font-mono text-muted-foreground/60 truncate">
                  {row.region}
                </span>
              )}
            </div>
            <span
              className={cn(
                "shrink-0 text-[10px] font-bold tracking-widest px-2 py-0.5 rounded-full border font-mono",
                style.badge
              )}
            >
              {style.label}
            </span>
            <span className="shrink-0 text-xs font-mono font-bold text-muted-foreground w-16 text-right">
              {row.value}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ── Global Insights ───────────────────────────────────────────────────────────

function GlobalInsights({
  recommendations,
  isLoading,
  results,
}: {
  recommendations: Recommendation[];
  isLoading: boolean;
  results: RegionResult[];
}) {
  if (isLoading) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-12 rounded-lg" />
        <Skeleton className="h-12 rounded-lg" />
      </div>
    );
  }

  // Build insights — recommendations + auto-detected region-level observations
  const insights: Array<{
    region?: string;
    severity: "critical" | "warning" | "info";
    title: string;
    description: string;
  }> = [...recommendations.map((r) => ({ severity: r.severity, title: r.title, description: r.description }))];

  // Auto-detect region-level spikes
  results.forEach((r) => {
    const meta = getRegionLabel(r.region);
    if (r.latestDurationMs !== null && r.latestDurationMs > 4000) {
      insights.push({
        region: r.region,
        severity: "warning",
        title: `High response time in ${meta.label}`,
        description: `Latest execution took ${fmtMs(r.latestDurationMs)} — above the 4s threshold.`,
      });
    }
    if (r.successRate < 70) {
      insights.push({
        region: r.region,
        severity: "critical",
        title: `Failure spike in ${meta.label}`,
        description: `Only ${r.successRate.toFixed(0)}% success rate across ${r.totalRuns} runs.`,
      });
    }
  });

  if (insights.length === 0) {
    return (
      <div className="flex items-center gap-3 py-3 px-4 rounded-lg bg-emerald-500/5 border border-emerald-500/20">
        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
        <div>
          <p className="text-sm font-medium text-emerald-400">All clear</p>
          <p className="text-xs text-muted-foreground">No issues detected globally.</p>
        </div>
      </div>
    );
  }

  const styles = {
    critical: {
      bar: "bg-red-500",
      icon: <AlertTriangle className="h-3.5 w-3.5 text-red-400" />,
      regionTag: "bg-red-500/10 text-red-400 border-red-500/20",
    },
    warning: {
      bar: "bg-amber-500",
      icon: <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />,
      regionTag: "bg-amber-500/10 text-amber-400 border-amber-500/20",
    },
    info: {
      bar: "bg-blue-500",
      icon: <TrendingUp className="h-3.5 w-3.5 text-blue-400" />,
      regionTag: "bg-blue-500/10 text-blue-400 border-blue-500/20",
    },
  };

  return (
    <div className="space-y-2">
      {insights.slice(0, 8).map((ins, idx) => {
        const style = styles[ins.severity];
        const regionMeta = ins.region ? getRegionLabel(ins.region) : null;
        return (
          <div
            key={idx}
            className="flex gap-3 rounded-lg border border-border/40 p-3 bg-muted/10 relative overflow-hidden"
          >
            <div className={cn("absolute left-0 inset-y-0 w-0.5", style.bar)} />
            <div className="ml-1 h-6 w-6 rounded-md bg-muted flex items-center justify-center shrink-0">
              {style.icon}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap mb-0.5">
                {regionMeta && (
                  <span
                    className={cn(
                      "text-[10px] font-bold font-mono px-1.5 py-0.5 rounded border",
                      style.regionTag
                    )}
                  >
                    [{regionMeta.flag} {regionMeta.label.toUpperCase()}]
                  </span>
                )}
                <p className="text-sm font-semibold">{ins.title}</p>
              </div>
              <p className="text-xs text-muted-foreground">{ins.description}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Main GlobalView ───────────────────────────────────────────────────────────

export function GlobalView({
  flowId,
  analytics,
  analyticsLoading,
  recommendations,
  recommendationsLoading,
}: GlobalViewProps) {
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

  const results = regionData?.regionResults ?? [];
  const knownRegions = results.map((r) => r.region);

  const criticalCount = recommendations.filter((r) => r.severity === "critical").length;
  const warnCount = recommendations.filter((r) => r.severity === "warning").length;

  return (
    <div className="space-y-5">
      {/* ── Section 1: Regional Uptime Matrix + Stats Side Card ─────────────── */}
      <div className="grid gap-5 lg:grid-cols-[1fr_220px]">
        {/* Uptime matrix */}
        <div className="rounded-xl border border-border/60 bg-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border/60 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BarChart2 className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm font-semibold">Regional Uptime Matrix</span>
              {!regionLoading && results.length > 0 && (
                <span className="text-xs text-muted-foreground font-mono bg-muted rounded-full px-2 py-0.5">
                  {results.length} region{results.length !== 1 ? "s" : ""}
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 text-[10px] text-muted-foreground font-mono">
              <span className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block" />
                ≥95%
              </span>
              <span className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 inline-block" />
                80–95%
              </span>
              <span className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 inline-block" />
                &lt;80%
              </span>
            </div>
          </div>
          <div className="p-5">
            <RegionalUptimeMatrix results={results} isLoading={regionLoading} />
          </div>
        </div>

        {/* Stats side card */}
        <StatsSideCard
          results={results}
          analytics={analytics}
          isLoading={analyticsLoading || regionLoading}
        />
      </div>

      {/* ── Section 2: Latency Progression ──────────────────────────────────── */}
      <div className="rounded-xl border border-border/60 bg-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border/60 flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-semibold">Latency Progression</span>
          <span className="text-xs text-muted-foreground">— last 14 days per region</span>
        </div>
        <div className="p-5">
          <MultiRegionLatencyChart flowId={flowId} knownRegions={knownRegions} />
        </div>
      </div>

      {/* ── Section 3: Performance Bottlenecks ──────────────────────────────── */}
      <div className="rounded-xl border border-border/60 bg-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border/60 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-semibold">Performance Bottlenecks</span>
        </div>
        <div className="p-5">
          <PerformanceBottlenecks
            results={results}
            analytics={analytics}
            isLoading={regionLoading || analyticsLoading}
          />
        </div>
      </div>

      {/* ── Section 4: Global Insights ───────────────────────────────────────── */}
      <div className="rounded-xl border border-border/60 bg-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border/60 flex items-center gap-2">
          <Info className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-semibold">Global Insights</span>
          {!recommendationsLoading && (criticalCount > 0 || warnCount > 0) && (
            <div className="flex items-center gap-1.5 ml-1">
              {criticalCount > 0 && (
                <span className="text-[11px] font-bold bg-red-500/15 text-red-400 border border-red-500/25 rounded-full px-2 py-0.5">
                  {criticalCount} critical
                </span>
              )}
              {warnCount > 0 && (
                <span className="text-[11px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/25 rounded-full px-2 py-0.5">
                  {warnCount} warnings
                </span>
              )}
            </div>
          )}
        </div>
        <div className="p-5">
          <GlobalInsights
            recommendations={recommendations}
            isLoading={recommendationsLoading}
            results={results}
          />
        </div>
      </div>
    </div>
  );
}
