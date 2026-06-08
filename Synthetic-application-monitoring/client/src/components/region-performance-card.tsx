/**
 * RegionPerformanceCard — displays per-region execution metrics for a flow.
 *
 * Shows response time, status, and success rate for each region that has
 * executed the flow.  Color-coded latency: green / yellow / red.
 */

import { useQuery } from "@tanstack/react-query";
import {
  Globe,
  Loader2,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Wifi,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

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

interface RegionResultsResponse {
  flowId: string;
  regionResults: RegionResult[];
}

interface RegionPerformanceCardProps {
  flowId: string;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const REGION_LABELS: Record<string, { label: string; flag: string }> = {
  "ap-south-1":     { label: "India",         flag: "🇮🇳" },
  "ap-southeast-1": { label: "Singapore",     flag: "🇸🇬" },
  "ap-southeast-2": { label: "Australia",     flag: "🇦🇺" },
  "ap-northeast-1": { label: "Japan",         flag: "🇯🇵" },
  "ap-northeast-2": { label: "South Korea",   flag: "🇰🇷" },
  "us-east-1":      { label: "US East",       flag: "🇺🇸" },
  "us-east-2":      { label: "US East (Ohio)", flag: "🇺🇸" },
  "us-west-1":      { label: "US West",       flag: "🇺🇸" },
  "us-west-2":      { label: "US West (OR)",  flag: "🇺🇸" },
  "ca-central-1":   { label: "Canada",        flag: "🇨🇦" },
  "sa-east-1":      { label: "Brazil",        flag: "🇧🇷" },
  "eu-west-1":      { label: "Ireland",       flag: "🇮🇪" },
  "eu-west-2":      { label: "UK",            flag: "🇬🇧" },
  "eu-west-3":      { label: "France",        flag: "🇫🇷" },
  "eu-central-1":   { label: "Germany",       flag: "🇩🇪" },
  "eu-north-1":     { label: "Sweden",        flag: "🇸🇪" },
  "me-south-1":     { label: "Bahrain",       flag: "🇧🇭" },
  "af-south-1":     { label: "South Africa",  flag: "🇿🇦" },
};

function getRegionMeta(region: string) {
  return REGION_LABELS[region] ?? { label: region, flag: "🌐" };
}

/**
 * Latency thresholds (ms) for color coding.
 * Green  < 1500ms
 * Yellow 1500–3000ms
 * Red    > 3000ms
 */
function latencyColor(ms: number | null): string {
  if (ms === null) return "text-muted-foreground";
  if (ms < 1500) return "text-emerald-600 dark:text-emerald-400";
  if (ms < 3000) return "text-amber-500 dark:text-amber-400";
  return "text-red-500 dark:text-red-400";
}

function latencyBg(ms: number | null): string {
  if (ms === null) return "bg-muted/40";
  if (ms < 1500) return "bg-emerald-500/10 dark:bg-emerald-500/15";
  if (ms < 3000) return "bg-amber-500/10 dark:bg-amber-500/15";
  return "bg-red-500/10 dark:bg-red-500/15";
}

function successRateColor(rate: number): string {
  if (rate >= 95) return "text-emerald-600 dark:text-emerald-400";
  if (rate >= 80) return "text-amber-500 dark:text-amber-400";
  return "text-red-500 dark:text-red-400";
}

function statusIcon(status: "success" | "failed" | "timeout") {
  if (status === "success")
    return <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />;
  if (status === "timeout")
    return <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />;
  return <XCircle className="h-4 w-4 text-red-500 shrink-0" />;
}

function formatMs(ms: number | null): string {
  if (ms === null) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${ms}ms`;
}

function timeAgo(iso: string | null): string {
  if (!iso) return "—";
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

// ── Component ─────────────────────────────────────────────────────────────────

export function RegionPerformanceCard({ flowId }: RegionPerformanceCardProps) {
  const { data, isLoading } = useQuery<RegionResultsResponse>({
    queryKey: ["/api/flows", flowId, "region-results"],
    queryFn: async () => {
      const res = await fetch(`/api/flows/${flowId}/region-results`);
      if (!res.ok) throw new Error("Failed to fetch region results");
      return res.json();
    },
    refetchInterval: 30_000,
  });

  const results: RegionResult[] = data?.regionResults ?? [];

  // Don't render the card at all if there are no regional results
  if (!isLoading && results.length === 0) return null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg font-semibold flex items-center gap-2">
          <Globe className="h-5 w-5 text-primary" />
          Region Performance
          {!isLoading && results.length > 0 && (
            <Badge variant="secondary" className="ml-auto text-xs font-mono">
              {results.length} region{results.length !== 1 ? "s" : ""}
            </Badge>
          )}
        </CardTitle>
      </CardHeader>

      <CardContent className="px-4 pb-4">
        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-6 justify-center">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading regional metrics…
          </div>
        ) : (
          <div className="overflow-x-auto">
            {/* ── Fixed-column table header ── */}
            <div
              className="grid items-center gap-0 px-3 pb-2 border-b mb-1"
              style={{ gridTemplateColumns: "minmax(140px,1fr) 60px 100px 80px 90px" }}
            >
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground text-left">
                Region
              </span>
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground text-center">
                Status
              </span>
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground text-center">
                Response Time
              </span>
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground text-center">
                Success
              </span>
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground text-right">
                Last run
              </span>
            </div>

            {/* ── Data rows ── */}
            <div className="space-y-1">
              {results.map((r) => {
                const meta = getRegionMeta(r.region);
                const durationColor = latencyColor(r.latestDurationMs);
                const rowBg = latencyBg(r.latestDurationMs);

                return (
                  <div
                    key={r.region}
                    className={cn(
                      "grid items-center gap-0 rounded-lg px-3 py-2.5 transition-colors hover:bg-muted/60",
                      rowBg
                    )}
                    style={{ gridTemplateColumns: "minmax(140px,1fr) 60px 100px 80px 90px" }}
                  >
                    {/* ── Column 1: Region (left aligned) ── */}
                    <div className="flex items-center gap-2 min-w-0 pr-2">
                      <span className="text-xl leading-none shrink-0" aria-hidden="true">
                        {meta.flag}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate leading-tight">{meta.label}</p>
                        <p className="text-[10px] font-mono text-muted-foreground leading-tight mt-0.5 truncate">
                          {r.region}
                        </p>
                      </div>
                    </div>

                    {/* ── Column 2: Status (center aligned) ── */}
                    <div className="flex justify-center">
                      {statusIcon(r.latestStatus)}
                    </div>

                    {/* ── Column 3: Response time (center aligned) ── */}
                    <div className="flex flex-col items-center gap-0.5">
                      <span className={cn("text-sm font-mono font-bold tabular-nums", durationColor)}>
                        {formatMs(r.latestDurationMs)}
                      </span>
                      {/* mini progress bar for visual comparison */}
                      {r.latestDurationMs !== null && (
                        <div className="w-16 h-1 rounded-full bg-muted overflow-hidden">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all",
                              r.latestDurationMs < 1500 ? "bg-emerald-500" :
                              r.latestDurationMs < 3000 ? "bg-amber-500" : "bg-red-500"
                            )}
                            style={{
                              width: `${Math.min(100, (r.latestDurationMs / 5000) * 100).toFixed(0)}%`,
                            }}
                          />
                        </div>
                      )}
                  </div>

                    {/* ── Column 4: Success rate (center aligned) ── */}
                    <div className="flex flex-col items-center gap-0.5">
                      <span className={cn("text-sm font-mono font-bold tabular-nums", successRateColor(r.successRate))}>
                        {r.successRate.toFixed(0)}%
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        {r.totalRuns} run{r.totalRuns !== 1 ? "s" : ""}
                      </span>
                    </div>

                    {/* ── Column 5: Last run (right aligned) ── */}
                    <div className="text-right">
                      <span className="text-xs text-muted-foreground whitespace-nowrap">
                        {timeAgo(r.latestCompletedAt)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* ── Legend ── */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-3 mt-2 border-t text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-500" />
                Fast (&lt;1.5s)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-amber-500" />
                Medium (1.5–3s)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-red-500" />
                Slow (&gt;3s)
              </span>
              <span className="ml-auto flex items-center gap-1">
                <Wifi className="h-3 w-3" />
                Updates every 30s
              </span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
