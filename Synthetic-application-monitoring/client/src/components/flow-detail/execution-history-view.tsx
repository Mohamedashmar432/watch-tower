/**
 * ExecutionHistoryView — enterprise table matching the reference design.
 *
 * Columns: TIMESTAMP · REGION · STATUS · DURATION · STEPS · ACTIVITY · ACTIONS
 * Features: Region filter, Status filter, Pagination
 */

import { useState } from "react";
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Eye,
  Globe,
  Download,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { getRegionLabel } from "./view-switcher";
import type { ExecutionWithMetadata } from "@shared/schema";
import { format } from "date-fns";

// ── Types ─────────────────────────────────────────────────────────────────────

interface ExecutionHistoryViewProps {
  executions: ExecutionWithMetadata[];
  isLoading: boolean;
  totalRows: number;
  currentPage: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  availableRegions: string[];
  onViewExecution: (exec: ExecutionWithMetadata) => void;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDuration(ms: number | null): string {
  if (!ms) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${ms}ms`;
}

function stepDots(stepResults: ExecutionWithMetadata["stepResults"]) {
  if (!stepResults?.length) return null;
  const show = stepResults.slice(0, 14);
  return (
    <div className="flex items-center gap-px">
      {show.map((s, i) => (
        <div
          key={i}
          className={cn(
            "w-1.5 h-3.5 rounded-sm",
            s.status === "success"
              ? "bg-emerald-500/70"
              : s.status === "failed"
              ? "bg-red-500/70"
              : "bg-muted-foreground/20"
          )}
          title={`Step ${i + 1}: ${s.status}`}
        />
      ))}
      {stepResults.length > 14 && (
        <span className="text-[9px] text-muted-foreground ml-1 font-mono">
          +{stepResults.length - 14}
        </span>
      )}
    </div>
  );
}

function StatusCell({ status }: { status: string }) {
  if (status === "success")
    return (
      <span className="flex items-center gap-1.5 text-emerald-400 text-xs font-semibold">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        Success
      </span>
    );
  if (status === "timeout")
    return (
      <span className="flex items-center gap-1.5 text-amber-400 text-xs font-semibold">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        Timeout
      </span>
    );
  return (
    <span className="flex items-center gap-1.5 text-red-400 text-xs font-semibold">
      <XCircle className="h-3.5 w-3.5 shrink-0" />
      Failed
    </span>
  );
}

function RegionCell({ region }: { region?: string }) {
  if (!region)
    return (
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Globe className="h-3 w-3" />
        Local
      </span>
    );
  const meta = getRegionLabel(region);
  return (
    <span className="flex items-center gap-1 text-xs">
      <span className="text-sm leading-none">{meta.flag}</span>
      <span className="text-muted-foreground font-mono">{meta.label}</span>
    </span>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────

export function ExecutionHistoryView({
  executions,
  isLoading,
  totalRows,
  currentPage,
  pageSize,
  onPageChange,
  onPageSizeChange,
  availableRegions,
  onViewExecution,
}: ExecutionHistoryViewProps) {
  const [regionFilter, setRegionFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const filtered = executions.filter((e) => {
    const regionMatch =
      regionFilter === "all" || (e as any).region === regionFilter;
    const statusMatch =
      statusFilter === "all" || e.status === statusFilter;
    return regionMatch && statusMatch;
  });

  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));

  // Download CSV of visible executions
  function downloadCsv() {
    const header = ["Timestamp", "Region", "Status", "Duration (ms)", "Steps"];
    const rows = filtered.map((e) => [
      e.startedAt ? format(new Date(e.startedAt as unknown as string), "yyyy-MM-dd HH:mm:ss") : "",
      (e as any).region ?? "local",
      e.status,
      e.totalDuration ?? "",
      e.stepResults?.length ?? "",
    ]);
    const csv = [header, ...rows].map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `executions-p${currentPage}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="rounded-xl border border-border/60 bg-card overflow-hidden">
      {/* ── Header ──────────────────────────────────────────────────────────── */}
      <div className="px-5 py-3.5 border-b border-border/60 flex items-center gap-3 flex-wrap">
        <span className="text-xs font-black uppercase tracking-widest text-foreground font-mono flex-1">
          Execution History
        </span>

        {/* Region filter */}
        {availableRegions.length > 0 && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="hidden sm:inline font-semibold uppercase tracking-wide text-[10px]">
              Region:
            </span>
            <Select value={regionFilter} onValueChange={setRegionFilter}>
              <SelectTrigger className="h-7 text-xs w-36 border-border/50">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Regions</SelectItem>
                {availableRegions.map((r) => {
                  const m = getRegionLabel(r);
                  return (
                    <SelectItem key={r} value={r}>
                      {m.flag} {m.label}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
        )}

        {/* Status filter */}
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="hidden sm:inline font-semibold uppercase tracking-wide text-[10px]">
            Filter:
          </span>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-7 text-xs w-36 border-border/50">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="success">Success</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
              <SelectItem value="timeout">Timeout</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* CSV download */}
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-muted-foreground hover:text-foreground"
          title="Download CSV"
          onClick={downloadCsv}
        >
          <Download className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* ── Column Headers ────────────────────────────────────────────────────── */}
      <div
        className="grid px-5 py-2.5 border-b border-border/40 bg-muted/10"
        style={{
          gridTemplateColumns:
            availableRegions.length > 0
              ? "1fr 110px 90px 90px 120px 100px 80px"
              : "1fr 90px 90px 120px 100px 80px",
        }}
      >
        {["TIMESTAMP", ...(availableRegions.length > 0 ? ["REGION"] : []), "STATUS", "DURATION", "STEPS", "ACTIVITY", "ACTIONS"].map(
          (col) => (
            <span
              key={col}
              className="text-[10px] font-black uppercase tracking-widest text-muted-foreground font-mono"
            >
              {col}
            </span>
          )
        )}
      </div>

      {/* ── Rows ──────────────────────────────────────────────────────────────── */}
      <div>
        {isLoading ? (
          <div className="p-5 space-y-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-10 rounded-lg" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-5 py-12 flex flex-col items-center text-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-muted flex items-center justify-center">
              <Eye className="h-5 w-5 text-muted-foreground/50" />
            </div>
            <p className="text-sm font-medium text-muted-foreground">
              No executions match the current filters
            </p>
          </div>
        ) : (
          filtered.map((exec, idx) => {
            const execRegion = (exec as any).region as string | undefined;
            const steps = exec.stepResults ?? [];
            const passedSteps = steps.filter(
              (s) => s.status === "success"
            ).length;
            const isLast = idx === filtered.length - 1;

            return (
              <div
                key={exec.id}
                className={cn(
                  "grid px-5 py-3.5 items-center hover:bg-muted/20 transition-colors",
                  !isLast && "border-b border-border/20"
                )}
                style={{
                  gridTemplateColumns:
                    availableRegions.length > 0
                      ? "1fr 110px 90px 90px 120px 100px 80px"
                      : "1fr 90px 90px 120px 100px 80px",
                }}
              >
                {/* Timestamp */}
                <span className="text-xs font-mono text-muted-foreground">
                  {exec.startedAt
                    ? format(
                        new Date(exec.startedAt as unknown as string),
                        "yyyy-MM-dd HH:mm:ss"
                      )
                    : "—"}
                </span>

                {/* Region (conditional) */}
                {availableRegions.length > 0 && (
                  <RegionCell region={execRegion} />
                )}

                {/* Status */}
                <StatusCell status={exec.status} />

                {/* Duration */}
                <span
                  className={cn(
                    "text-xs font-mono font-bold",
                    !exec.totalDuration
                      ? "text-muted-foreground"
                      : exec.totalDuration < 3000
                      ? "text-foreground"
                      : exec.totalDuration < 8000
                      ? "text-amber-400"
                      : "text-red-400"
                  )}
                >
                  {fmtDuration(exec.totalDuration)}
                </span>

                {/* Steps */}
                <span className="text-xs font-mono text-muted-foreground">
                  {steps.length > 0 ? (
                    <span>
                      <span
                        className={cn(
                          "font-bold",
                          passedSteps === steps.length
                            ? "text-emerald-400"
                            : "text-red-400"
                        )}
                      >
                        {String(passedSteps).padStart(2, "0")}
                      </span>
                      <span className="text-muted-foreground/60">
                        {" / "}
                        {String(steps.length).padStart(2, "0")}
                      </span>
                    </span>
                  ) : (
                    "—"
                  )}
                </span>

                {/* Activity (step dots) */}
                <div>{stepDots(exec.stepResults)}</div>

                {/* Action */}
                <div className="text-right">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-xs font-semibold text-primary hover:text-primary hover:bg-primary/10"
                    onClick={() => onViewExecution(exec)}
                  >
                    View Trace
                  </Button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* ── Pagination ────────────────────────────────────────────────────────── */}
      {totalRows > 0 && (
        <div className="px-5 py-3.5 border-t border-border/40 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>Rows per page:</span>
            <Select
              value={String(pageSize)}
              onValueChange={(v) => onPageSizeChange(Number(v))}
            >
              <SelectTrigger className="h-6 w-16 text-xs border-border/50">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[10, 25, 50, 100].map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <span className="font-mono">
              {(currentPage - 1) * pageSize + 1}–
              {Math.min(currentPage * pageSize, totalRows)} of{" "}
              {totalRows.toLocaleString()}
            </span>
          </div>

          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              disabled={currentPage <= 1}
              onClick={() => onPageChange(currentPage - 1)}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <span className="text-xs font-mono text-muted-foreground px-2">
              {currentPage} / {totalPages}
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              disabled={currentPage >= totalPages}
              onClick={() => onPageChange(currentPage + 1)}
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
