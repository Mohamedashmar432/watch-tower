import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDistanceToNow, format } from "date-fns";
import type { ExecutionWithMetadata } from "@shared/schema";
import { Eye, Clock, Globe, ChevronRight, CheckCircle2, AlertTriangle, Loader2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

interface ExecutionTimelineProps {
  executions: ExecutionWithMetadata[];
  isLoading?: boolean;
  onViewExecution?: (execution: ExecutionWithMetadata) => void;
  availableRegions?: string[];
}

function DurationBar({ duration, maxDuration }: { duration: number | null; maxDuration: number }) {
  if (!duration || maxDuration === 0) return null;
  const pct = Math.min(100, (duration / maxDuration) * 100);
  return (
    <div className="w-20 h-1.5 bg-muted rounded-full overflow-hidden shrink-0">
      <div
        className={cn(
          "h-full rounded-full transition-all duration-500",
          duration < 3000 ? "bg-emerald-500" : duration < 8000 ? "bg-amber-500" : "bg-red-500"
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

function StepDots({ stepResults }: { stepResults?: ExecutionWithMetadata["stepResults"] }) {
  if (!stepResults?.length) return null;
  const maxShow = 16;
  const dots = stepResults.slice(0, maxShow);
  return (
    <div className="flex items-center gap-0.5 shrink-0">
      {dots.map((s, i) => (
        <div
          key={i}
          className={cn(
            "w-1.5 h-1.5 rounded-full",
            s.status === "success" ? "bg-emerald-500/70" : s.status === "failed" ? "bg-red-500/70" : "bg-muted-foreground/30"
          )}
          title={`Step ${i + 1}: ${s.status}`}
        />
      ))}
      {stepResults.length > maxShow && (
        <span className="text-[9px] text-muted-foreground ml-0.5 font-mono">+{stepResults.length - maxShow}</span>
      )}
    </div>
  );
}

export function ExecutionTimeline({
  executions,
  isLoading,
  onViewExecution,
  availableRegions = [],
}: ExecutionTimelineProps) {
  const [regionFilter, setRegionFilter] = useState<string>("all");

  if (isLoading) {
    return (
      <div className="rounded-xl border border-border/60 bg-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border/60">
          <Skeleton className="h-5 w-40" />
        </div>
        <div className="divide-y divide-border/50">
          {[1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-4 px-5 py-4">
              <Skeleton className="h-8 w-8 rounded-lg shrink-0" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3.5 w-36" />
                <Skeleton className="h-3 w-24" />
              </div>
              <Skeleton className="h-6 w-20" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (executions.length === 0) {
    return (
      <div className="rounded-xl border border-border/60 bg-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border/60">
          <span className="text-sm font-semibold">Execution History</span>
        </div>
        <div className="flex flex-col items-center justify-center py-14 text-center gap-3">
          <div className="h-12 w-12 rounded-xl bg-muted flex items-center justify-center">
            <Clock className="h-6 w-6 text-muted-foreground/50" />
          </div>
          <div>
            <p className="text-sm font-semibold text-muted-foreground">No executions yet</p>
            <p className="text-xs text-muted-foreground/60 mt-0.5">Run a flow to see execution history here.</p>
          </div>
        </div>
      </div>
    );
  }

  const regions = availableRegions.length > 0
    ? availableRegions
    : Array.from(new Set(executions.map((e) => (e as any).region).filter(Boolean)));

  const filtered = regionFilter === "all"
    ? executions
    : regionFilter === "__local__"
    ? executions.filter((e) => !(e as any).region)
    : executions.filter((e) => (e as any).region === regionFilter);

  const maxDuration = Math.max(...filtered.map(e => e.totalDuration || 0), 1);

  // Compute a sparkline of the last 20 for the header
  const recentStatuses = executions.slice(0, 20).map(e => e.status);
  const passCount = recentStatuses.filter(s => s === "success").length;

  return (
    <div className="rounded-xl border border-border/60 bg-card overflow-hidden" style={{ fontFamily: "'Oxanium', sans-serif" }}>
      {/* Header */}
      <div className="px-5 py-3.5 border-b border-border/60 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold">Execution History</span>
          {/* Mini sparkline dots */}
          <div className="hidden sm:flex items-center gap-0.5">
            {recentStatuses.slice(0, 10).reverse().map((s, i) => (
              <div
                key={i}
                className={cn(
                  "w-1.5 rounded-full",
                  s === "success" ? "bg-emerald-500" : s === "failed" ? "bg-red-500" : "bg-blue-500",
                )}
                style={{ height: s === "success" ? "10px" : s === "failed" ? "16px" : "6px" }}
              />
            ))}
          </div>
          <span
            className="text-xs text-muted-foreground"
            style={{ fontFamily: "'JetBrains Mono', monospace" }}
          >
            {passCount}/{recentStatuses.length} passed
          </span>
        </div>

        {regions.length > 0 && (
          <div className="flex items-center gap-2">
            <Globe className="h-3.5 w-3.5 text-muted-foreground" />
            <Select value={regionFilter} onValueChange={setRegionFilter}>
              <SelectTrigger className="h-7 text-xs w-40 rounded-lg">
                <SelectValue placeholder="All regions" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All locations</SelectItem>
                <SelectItem value="__local__">Main (local)</SelectItem>
                {regions.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {/* Rows */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-10 gap-2 text-center">
          <Globe className="h-7 w-7 text-muted-foreground/25" />
          <p className="text-sm text-muted-foreground">No executions for region <strong>{regionFilter}</strong></p>
        </div>
      ) : (
        <div className="divide-y divide-border/40">
          {filtered.map((execution, rowIdx) => {
            const isSuccess = execution.status === "success";
            const isFailed = execution.status === "failed";
            const isRunning = execution.status === "running";
            const region = (execution as any).region as string | undefined;

            return (
              <div
                key={execution.id}
                className="group flex items-center gap-3 px-5 py-3.5 hover:bg-muted/30 transition-colors"
                data-testid={`row-execution-${execution.id}`}
                style={{
                  animationDelay: `${rowIdx * 20}ms`,
                }}
              >
                {/* Status icon */}
                <div className={cn(
                  "shrink-0 h-8 w-8 rounded-lg flex items-center justify-center",
                  isSuccess ? "bg-emerald-500/10 text-emerald-500" : isFailed ? "bg-red-500/10 text-red-500" : isRunning ? "bg-blue-500/10 text-blue-500" : "bg-muted text-muted-foreground"
                )}>
                  {isRunning
                    ? <Loader2 className="h-4 w-4 animate-spin" />
                    : isSuccess
                    ? <CheckCircle2 className="h-4 w-4" />
                    : isFailed
                    ? <AlertTriangle className="h-4 w-4" />
                    : <Clock className="h-4 w-4" />}
                </div>

                {/* Main info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className="text-sm font-semibold tabular-nums"
                      style={{ fontFamily: "'JetBrains Mono', monospace" }}
                    >
                      {format(new Date(execution.startedAt), "MMM d, HH:mm:ss")}
                    </span>
                    <span className={cn(
                      "text-[10px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded",
                      isSuccess ? "bg-emerald-500/10 text-emerald-500" : isFailed ? "bg-red-500/10 text-red-500" : isRunning ? "bg-blue-500/10 text-blue-500" : "bg-muted text-muted-foreground"
                    )} style={{ fontFamily: "'JetBrains Mono', monospace" }}>
                      {execution.status}
                    </span>
                    {region && (
                      <span className="text-[10px] font-mono text-muted-foreground border border-border/60 rounded px-1.5 py-0.5 flex items-center gap-1" style={{ fontFamily: "'JetBrains Mono', monospace" }}>
                        <Globe className="h-2.5 w-2.5" />{region}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 mt-1">
                    <span className="text-xs text-muted-foreground">
                      {formatDistanceToNow(new Date(execution.startedAt), { addSuffix: true })}
                    </span>
                    {execution.totalDuration != null && (
                      <span className="text-xs font-mono text-muted-foreground" style={{ fontFamily: "'JetBrains Mono', monospace" }}>
                        {execution.totalDuration.toLocaleString()}ms
                      </span>
                    )}
                    {execution.stepResults && (
                      <span className="text-xs text-muted-foreground hidden sm:block">
                        {execution.stepResults.filter(s => s.status === "success").length}/{execution.stepResults.length} steps
                      </span>
                    )}
                  </div>
                </div>

                {/* Visual indicators */}
                <div className="hidden md:flex items-center gap-3 shrink-0">
                  <DurationBar duration={execution.totalDuration ?? null} maxDuration={maxDuration} />
                  <StepDots stepResults={execution.stepResults} />
                </div>

                {/* View button */}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onViewExecution?.(execution)}
                  className="shrink-0 rounded-lg h-7 text-xs opacity-0 group-hover:opacity-100 transition-opacity"
                  data-testid={`button-view-execution-${execution.id}`}
                >
                  <Eye className="h-3.5 w-3.5 mr-1.5" />
                  View
                  <ChevronRight className="h-3 w-3 ml-0.5" />
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
