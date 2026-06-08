import { useState } from "react";
import { useRoute, useLocation, Link } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  RefreshCw,
  Pencil,
  Trash2,
  Database,
  Mail,
  Globe,
  Info,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { PaginationControls } from "@/components/pagination-controls";
import { useAppSettings } from "@/hooks/use-app-settings";
import {
  ComposedChart,
  BarChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Cell,
  ReferenceLine,
} from "recharts";

// ── Types ─────────────────────────────────────────────────────────────────────

interface SqlJobMonitor {
  id: string;
  name: string;
  host: string;
  port: number;
  database: string;
  databaseType: "mssql" | "azure_sql";
  connectionMode: "direct" | "azure_monitor";
  jobName: string;
  expectedSchedule: string;
  timeoutSeconds: number;
  checkIntervalSeconds: number;
  enabled: boolean;
  username: string;
  alertChannels: Array<{ type: string; recipient: string }>;
  lastCheckedAt: string | null;
  azureSubscriptionId: string | null;
  azureResourceGroup: string | null;
  azureSqlServerName: string | null;
  createdAt: string;
  executions: SqlJobExecution[];
}

interface SqlJobExecution {
  id: string;
  status: "success" | "failed" | "missed" | "timeout" | "cancelled";
  jobRunDate: string | null;
  checkedAt: string;
  durationMs: number | null;
  errorMessage: string | null;
  rawStatus: number | null;
  alertSentAt: string | null;
}

interface PagedExecutions {
  data: SqlJobExecution[];
  total: number;
  page: number;
  pageSize: number;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDuration(ms: number | null): string {
  if (ms == null) return "—";
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const m = Math.floor(ms / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${m}m ${s}s`;
}

function fmtDate(d: string | null | undefined): string {
  if (!d) return "—";
  return new Date(d).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtDateShort(d: string): string {
  return new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function fmtSeconds(s: number): string {
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  return `${(s / 3600) % 1 === 0 ? s / 3600 : (s / 3600).toFixed(1)}h`;
}

// ── Status config ─────────────────────────────────────────────────────────────

const STATUS = {
  success:   { label: "Success",   color: "text-green-600",  dot: "bg-green-500",  icon: CheckCircle2 },
  failed:    { label: "Failed",    color: "text-red-600",    dot: "bg-red-500",    icon: XCircle      },
  missed:    { label: "Missed",    color: "text-yellow-600", dot: "bg-yellow-400", icon: AlertTriangle },
  timeout:   { label: "Timeout",   color: "text-orange-600", dot: "bg-orange-400", icon: Clock        },
  cancelled: { label: "Cancelled", color: "text-gray-600",   dot: "bg-gray-400",   icon: XCircle      },
} as const;

type StatusKey = keyof typeof STATUS;

function StatusPill({ status }: { status: string }) {
  const s = STATUS[status as StatusKey] ?? STATUS.failed;
  const Icon = s.icon;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${s.color}`}>
      <Icon className="h-3.5 w-3.5" />
      {s.label}
    </span>
  );
}

// ── Info modal row ─────────────────────────────────────────────────────────────

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 border-t first:border-t-0">
      <span className="text-muted-foreground text-sm shrink-0">{label}</span>
      <span className="text-sm text-right">{value}</span>
    </div>
  );
}

// ── Execution chart data builder ───────────────────────────────────────────────

function buildChartData(executions: SqlJobExecution[]) {
  // Group by date (last 20), oldest first
  const byDate: Record<string, {
    success: number; failed: number; missed: number; timeout: number;
    durationSum: number; durationCount: number;
  }> = {};
  [...executions].reverse().forEach((e) => {
    const day = fmtDateShort(e.checkedAt);
    if (!byDate[day]) byDate[day] = { success: 0, failed: 0, missed: 0, timeout: 0, durationSum: 0, durationCount: 0 };
    const s = e.status as string;
    if (s === "success") byDate[day].success++;
    else if (s === "failed") byDate[day].failed++;
    else if (s === "missed") byDate[day].missed++;
    else if (s === "timeout") byDate[day].timeout++;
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
    avgDuration: d.durationCount > 0 ? Math.round(d.durationSum / d.durationCount) : null,
  }));
}

// ── Section title ──────────────────────────────────────────────────────────────

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
      {children}
    </h2>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function SqlJobMonitorDetailPage() {
  const [, setLocation] = useLocation();
  const [, params] = useRoute("/sql-jobs/:id");
  const id = params?.id ?? "";
  const { toast } = useToast();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [page, setPage] = useState(1);
  const { settings } = useAppSettings();
  const [pageSize, setPageSize] = useState<number | null>(null);
  const effectivePageSize = pageSize ?? settings?.dashboard?.defaultRowsPerPage ?? 25;

  const { data: monitor, isLoading } = useQuery<SqlJobMonitor>({
    queryKey: [`/api/sql-job-monitors/${id}`],
    enabled: !!id,
    refetchInterval: 30_000,
  });

  const { data: pagedExecutions } = useQuery<PagedExecutions>({
    queryKey: [`/api/sql-job-monitors/${id}/executions`, page, effectivePageSize],
    queryFn: async () => {
      const res = await fetch(`/api/sql-job-monitors/${id}/executions?page=${page}&pageSize=${effectivePageSize}`);
      if (!res.ok) throw new Error("Failed to fetch executions");
      return res.json();
    },
    enabled: !!id,
    refetchInterval: 15_000,
  });

  const executions = pagedExecutions?.data ?? [];
  const totalExecutions = pagedExecutions?.total ?? 0;

  const deleteMutation = useMutation({
    mutationFn: () => apiRequest("DELETE", `/api/sql-job-monitors/${id}`),
    onSuccess: () => {
      toast({ title: "Monitor deleted" });
      queryClient.invalidateQueries({ queryKey: ["/api/sql-job-monitors"] });
      setLocation("/sql-jobs");
    },
    onError: () => toast({ title: "Delete failed", variant: "destructive" }),
  });

  // ── Loading ────────────────────────────────────────────────────────────────

  if (isLoading) {
    return (
      <div className="p-6 max-w-4xl mx-auto space-y-4">
        <div className="h-8 w-64 rounded-lg bg-muted animate-pulse" />
        <div className="h-32 rounded-xl bg-muted animate-pulse" />
        <div className="h-48 rounded-xl bg-muted animate-pulse" />
        <div className="h-64 rounded-xl bg-muted animate-pulse" />
      </div>
    );
  }

  if (!monitor) {
    return (
      <div className="p-6 text-center space-y-2">
        <p className="text-muted-foreground">Monitor not found.</p>
        <Button variant="ghost" onClick={() => setLocation("/sql-jobs")}>
          Back to monitors
        </Button>
      </div>
    );
  }

  // Use the 20 most recent executions from the monitor detail endpoint for the chart
  const chartData = buildChartData(monitor.executions ?? []);
  const lastExecution = monitor.executions?.[0] ?? null;

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">

      {/* ── Header ──────────────────────────────────────────────────────────── */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0"
            onClick={() => setLocation("/sql-jobs")}
          >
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
              <Badge variant="outline" className="text-xs shrink-0 font-mono">
                {monitor.databaseType === "azure_sql" ? "Azure SQL" : "MSSQL"}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 font-mono">
              {monitor.host}:{monitor.port}/{monitor.database}
            </p>
          </div>
        </div>
        <div className="flex gap-2 shrink-0 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setInfoOpen(true)}
          >
            <Info className="h-3.5 w-3.5 mr-1.5" />
            Info
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href={`/sql-jobs/${id}/edit`}>
              <Pencil className="h-3.5 w-3.5 mr-1.5" />
              Edit
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="text-destructive hover:bg-destructive/5 border-destructive/30 hover:border-destructive/60"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="h-3.5 w-3.5 mr-1.5" />
            Delete
          </Button>
        </div>
      </div>

      {/* ── Last execution summary ───────────────────────────────────────────── */}
      {lastExecution && (
        <Card>
          <CardContent className="py-4 px-5">
            <div className="flex items-center gap-4 flex-wrap">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-medium">Latest Check</span>
              </div>
              <StatusPill status={lastExecution.status} />
              {lastExecution.durationMs != null && (
                <span className="text-sm text-muted-foreground font-mono">
                  {fmtDuration(lastExecution.durationMs)}
                </span>
              )}
              <span className="text-xs text-muted-foreground">
                Checked {fmtDate(lastExecution.checkedAt)}
              </span>
              {lastExecution.jobRunDate && (
                <span className="text-xs text-muted-foreground">
                  Job ran {fmtDate(lastExecution.jobRunDate)}
                </span>
              )}
            </div>
            {lastExecution.errorMessage && (
              <div className="mt-3 rounded-md border border-red-100 dark:border-red-900/30 bg-red-50 dark:bg-red-950/20 px-3 py-2">
                <p className="text-xs font-mono text-red-700 dark:text-red-400 break-all">
                  {lastExecution.errorMessage}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── Execution Chart ──────────────────────────────────────────────────── */}
      {chartData.length > 0 && (() => {
        const total   = chartData.reduce((s, d) => s + d.success + d.failed + d.missed + d.timeout, 0);
        const success = chartData.reduce((s, d) => s + d.success, 0);
        const failed  = chartData.reduce((s, d) => s + d.failed, 0);
        const missed  = chartData.reduce((s, d) => s + d.missed, 0);
        const timeout = chartData.reduce((s, d) => s + d.timeout, 0);
        const uptime  = total > 0 ? ((success / total) * 100).toFixed(1) : "—";
        return (
          <Card>
            <CardHeader className="pb-3 pt-5 px-6">
              <div className="flex items-start justify-between flex-wrap gap-3">
                <div>
                  <SectionTitle>Execution History Chart</SectionTitle>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Job outcomes by date — last {monitor.executions?.length ?? 0} checks
                  </p>
                </div>
                <div className="flex gap-1.5 flex-wrap">
                  {[
                    { label: "Uptime",   val: `${uptime}%`, cls: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-900" },
                    { label: "Success",  val: success,      cls: "bg-green-50  text-green-700  border-green-200  dark:bg-green-950/30  dark:text-green-400  dark:border-green-900"  },
                    { label: "Failed",   val: failed,       cls: "bg-red-50    text-red-700    border-red-200    dark:bg-red-950/30    dark:text-red-400    dark:border-red-900"    },
                    { label: "Missed",   val: missed,       cls: "bg-yellow-50 text-yellow-700 border-yellow-200 dark:bg-yellow-950/30 dark:text-yellow-400 dark:border-yellow-900" },
                    { label: "Timeout",  val: timeout,      cls: "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/30 dark:text-orange-400 dark:border-orange-900" },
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
                <ComposedChart data={chartData} margin={{ top: 8, right: 56, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="sqlDurationGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#6366f1" stopOpacity={0.2} />
                      <stop offset="100%" stopColor="#6366f1" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} strokeOpacity={0.5} />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                    tickLine={false} axisLine={false} tickMargin={8}
                    interval={0} minTickGap={52}
                  />
                  {/* Left Y: outcome counts */}
                  <YAxis
                    yAxisId="left"
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                    tickLine={false} axisLine={false} tickMargin={8} width={32}
                  />
                  {/* Right Y: duration in ms */}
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
                        return [value >= 60000 ? `${Math.round(value/60000)}m ${Math.round((value%60000)/1000)}s` : value >= 1000 ? `${(value/1000).toFixed(1)}s` : `${value}ms`, name];
                      }
                      return [value, name.charAt(0).toUpperCase() + name.slice(1)];
                    }) as any}
                  />
                  <Legend
                    wrapperStyle={{ fontSize: 11, paddingTop: 12 }}
                    formatter={(value) => <span style={{ color: "hsl(var(--muted-foreground))", textTransform: "capitalize" }}>{value}</span>}
                  />
                  <Bar yAxisId="left" dataKey="success" stackId="a" fill="#22c55e" fillOpacity={0.88} name="success" radius={[0, 0, 0, 0]} maxBarSize={48} />
                  <Bar yAxisId="left" dataKey="failed"  stackId="a" fill="#ef4444" fillOpacity={0.88} name="failed"  maxBarSize={48} />
                  <Bar yAxisId="left" dataKey="missed"  stackId="a" fill="#eab308" fillOpacity={0.88} name="missed"  maxBarSize={48} />
                  <Bar yAxisId="left" dataKey="timeout" stackId="a" fill="#f97316" fillOpacity={0.88} name="timeout" radius={[3, 3, 0, 0]} maxBarSize={48} />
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

      {/* ── Execution History ────────────────────────────────────────────────── */}
      <Card>
        <CardHeader className="pb-0 pt-5 px-6">
          <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
            <div>
              <SectionTitle>Execution History</SectionTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                {totalExecutions > 0
                  ? `${totalExecutions} check${totalExecutions !== 1 ? "s" : ""} recorded`
                  : "No checks recorded yet"}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1.5"
              onClick={() => {
                queryClient.invalidateQueries({
                  queryKey: [`/api/sql-job-monitors/${id}/executions`],
                });
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
          </div>
        </CardHeader>

        <CardContent className="px-0 pb-0">
          {totalExecutions === 0 ? (
            <div className="flex flex-col items-center py-12 gap-2 text-center px-6">
              <Clock className="h-10 w-10 text-muted-foreground/25" />
              <p className="text-sm font-medium text-muted-foreground">
                No executions recorded yet
              </p>
              <p className="text-xs text-muted-foreground max-w-sm">
                SynthMon will poll the job according to the check interval and
                record results here.
              </p>
            </div>
          ) : (
            <>
              {/* Table header */}
              <div className="grid grid-cols-12 px-6 py-2 text-xs font-medium text-muted-foreground uppercase tracking-wide bg-muted/40 border-y">
                <span className="col-span-3">Status</span>
                <span className="col-span-3">Checked At</span>
                <span className="col-span-3">Job Run Date</span>
                <span className="col-span-2 text-right">Duration</span>
                <span className="col-span-1" />
              </div>

              {/* Rows */}
              <div className="divide-y">
                {executions.map((exec) => {
                  const hasError = !!exec.errorMessage;
                  return (
                    <div key={exec.id} className="hover:bg-muted/30 transition-colors">
                      <div className="grid grid-cols-12 items-center px-6 py-3">
                        <div className="col-span-3">
                          <StatusPill status={exec.status} />
                        </div>
                        <div className="col-span-3">
                          <p className="text-sm">{fmtDate(exec.checkedAt)}</p>
                        </div>
                        <div className="col-span-3">
                          <p className="text-sm text-muted-foreground">
                            {exec.jobRunDate ? fmtDate(exec.jobRunDate) : "—"}
                          </p>
                        </div>
                        <div className="col-span-2 text-right">
                          <span className="text-sm font-mono">
                            {fmtDuration(exec.durationMs)}
                          </span>
                        </div>
                        <div className="col-span-1 text-right">
                          {exec.alertSentAt && (
                            <span title="Alert sent" className="text-xs text-muted-foreground">
                              🔔
                            </span>
                          )}
                        </div>
                      </div>
                      {hasError && (
                        <div className="px-6 pb-3">
                          <div className="flex items-start gap-2 rounded-md border border-red-100 dark:border-red-900/30 bg-red-50 dark:bg-red-950/20 px-3 py-2">
                            <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-red-500" />
                            <p className="text-xs font-mono break-all leading-relaxed text-red-700 dark:text-red-400">
                              {exec.errorMessage}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Pagination */}
              {totalExecutions > effectivePageSize && (
                <div className="px-6 py-4 border-t">
                  <PaginationControls
                    currentPage={page}
                    totalRows={totalExecutions}
                    rowsPerPage={effectivePageSize}
                    onPageChange={setPage}
                    onRowsPerPageChange={(rows) => { setPageSize(rows); setPage(1); }}
                  />
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* ── Delete dialog ────────────────────────────────────────────────────── */}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{monitor.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes the monitor and all its execution
              history. This action cannot be undone.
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

      {/* ── Info modal ───────────────────────────────────────────────────────── */}
      <Dialog open={infoOpen} onOpenChange={setInfoOpen}>
        <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Database className="h-4 w-4 text-primary" />
              Monitor Configuration
            </DialogTitle>
          </DialogHeader>

          <div className="divide-y text-sm">
            <InfoRow label="Host" value={<code className="font-mono text-xs">{monitor.host}:{monitor.port}</code>} />
            <InfoRow label="Database" value={<code className="font-mono text-xs">{monitor.database}</code>} />
            <InfoRow label="Username" value={<code className="font-mono text-xs">{monitor.username}</code>} />
            <InfoRow label="Job Name" value={<code className="font-mono text-xs">{monitor.jobName}</code>} />
            <InfoRow label="Schedule" value={monitor.expectedSchedule} />
            <InfoRow label="Check Interval" value={fmtSeconds(monitor.checkIntervalSeconds)} />
            <InfoRow label="Timeout" value={fmtSeconds(monitor.timeoutSeconds)} />
            <InfoRow
              label="Mode"
              value={monitor.connectionMode === "azure_monitor" ? "Azure Monitor" : "Direct (SQL Agent)"}
            />
            <InfoRow
              label="Last Checked"
              value={<span className="text-muted-foreground">{fmtDate(monitor.lastCheckedAt)}</span>}
            />
            <InfoRow
              label="Created"
              value={<span className="text-muted-foreground">{fmtDate(monitor.createdAt)}</span>}
            />

            {monitor.connectionMode === "azure_monitor" && (
              <>
                <InfoRow
                  label="Subscription ID"
                  value={<code className="font-mono text-xs">{monitor.azureSubscriptionId ?? "—"}</code>}
                />
                <InfoRow
                  label="Resource Group"
                  value={<code className="font-mono text-xs">{monitor.azureResourceGroup ?? "—"}</code>}
                />
                <InfoRow
                  label="SQL Server Name"
                  value={<code className="font-mono text-xs">{monitor.azureSqlServerName ?? "—"}</code>}
                />
              </>
            )}
          </div>

          {/* Alert channels */}
          <div className="pt-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
              Alert Channels
            </p>
            {monitor.alertChannels.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No alert channels configured.{" "}
                <Link href={`/sql-jobs/${id}/edit`} className="underline">
                  Add one
                </Link>
              </p>
            ) : (
              <div className="space-y-2">
                {monitor.alertChannels.map((ch, i) => (
                  <div key={i} className="flex items-center gap-2">
                    {ch.type === "email" ? (
                      <Mail className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    ) : (
                      <Globe className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    )}
                    <span className="text-xs text-muted-foreground capitalize shrink-0">
                      {ch.type}
                    </span>
                    <span className="text-xs font-mono truncate">{ch.recipient}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
