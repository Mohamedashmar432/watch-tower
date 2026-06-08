import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  Plus,
  Database,
  CheckCircle2,
  Clock,
  MoreVertical,
  Trash2,
  Pencil,
  Search,
  FolderOpen,
  Building2,
  Tag,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { PaginationControls } from "@/components/pagination-controls";
import { useClientContext } from "@/contexts/ClientContext";

// ── Types ─────────────────────────────────────────────────────────────────────

interface SqlJobExecution {
  id: string;
  status: "success" | "failed" | "missed" | "timeout" | "cancelled";
  checkedAt: string;
  durationMs: number | null;
  errorMessage: string | null;
}

interface SqlJobMonitor {
  id: string;
  name: string;
  host: string;
  database: string;
  jobName: string;
  databaseType: "mssql" | "azure_sql";
  connectionMode: "direct" | "azure_monitor";
  enabled: boolean;
  lastCheckedAt: string | null;
  lastExecution: SqlJobExecution | null;
  createdAt: string;
  clientName?: string;
  projectName?: string;
  tags?: string[];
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

function fmtDate(d: string | null): string {
  if (!d) return "Never";
  return new Date(d).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// ── Status badge ──────────────────────────────────────────────────────────────

const STATUS_CONFIG = {
  success:   { label: "Success",   cls: "text-green-600 border-green-200 bg-green-50 dark:bg-green-950/30 dark:border-green-900" },
  failed:    { label: "Failed",    cls: "text-red-600 border-red-200 bg-red-50 dark:bg-red-950/30 dark:border-red-900" },
  missed:    { label: "Missed",    cls: "text-yellow-600 border-yellow-200 bg-yellow-50 dark:bg-yellow-950/30 dark:border-yellow-900" },
  timeout:   { label: "Timeout",   cls: "text-orange-600 border-orange-200 bg-orange-50 dark:bg-orange-950/30 dark:border-orange-900" },
  cancelled: { label: "Cancelled", cls: "text-gray-600 border-gray-200 bg-gray-50 dark:bg-gray-900/30 dark:border-gray-800" },
} as const;

function StatusBadge({ status }: { status: string | undefined }) {
  if (!status) {
    return (
      <Badge variant="outline" className="text-xs text-muted-foreground">
        No data
      </Badge>
    );
  }
  const cfg = STATUS_CONFIG[status as keyof typeof STATUS_CONFIG] ?? {
    label: status,
    cls: "text-gray-600 border-gray-200 bg-gray-50",
  };
  return (
    <Badge variant="outline" className={`text-xs ${cfg.cls}`}>
      {cfg.label}
    </Badge>
  );
}

// ── Monitor row ───────────────────────────────────────────────────────────────

function MonitorRow({ m, onDelete }: { m: SqlJobMonitor; onDelete: (id: string, name: string) => void }) {
  return (
    <Card className="hover:shadow-sm transition-shadow group">
      <CardContent className="grid grid-cols-12 items-center gap-2 py-3.5 px-5">
        {/* Monitor name + job name */}
        <div className="col-span-3 min-w-0">
          <div className="flex items-center gap-2">
            <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${m.enabled ? "bg-primary/10" : "bg-muted"}`}>
              <Database className={`h-3.5 w-3.5 ${m.enabled ? "text-primary" : "text-muted-foreground"}`} />
            </div>
            <div className="min-w-0">
              <Link href={`/sql-jobs/${m.id}`} className="font-medium text-sm hover:underline truncate block">
                {m.name}
              </Link>
              <p className="text-xs text-muted-foreground truncate">{m.jobName}</p>
            </div>
          </div>
        </div>

        {/* Database info */}
        <div className="col-span-2 min-w-0">
          <p className="text-sm truncate">{m.database}</p>
          <p className="text-xs text-muted-foreground truncate">{m.host}</p>
        </div>

        {/* Last run */}
        <div className="col-span-2">
          <p className="text-sm text-muted-foreground">
            {m.lastExecution ? fmtDate(m.lastExecution.checkedAt) : "Never"}
          </p>
        </div>

        {/* Duration */}
        <div className="col-span-1 text-right">
          <span className="text-sm font-mono text-muted-foreground">
            {m.lastExecution ? fmtDuration(m.lastExecution.durationMs) : "—"}
          </span>
        </div>

        {/* Status */}
        <div className="col-span-2 flex justify-center">
          {m.enabled ? (
            <StatusBadge status={m.lastExecution?.status} />
          ) : (
            <Badge variant="outline" className="text-xs text-muted-foreground">Paused</Badge>
          )}
        </div>

        {/* Actions */}
        <div className="col-span-2 flex items-center justify-end gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
          <Button variant="outline" size="sm" className="h-7 text-xs" asChild>
            <Link href={`/sql-jobs/${m.id}`}>Open</Link>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-7 w-7">
                <MoreVertical className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link href={`/sql-jobs/${m.id}/edit`}>
                  <Pencil className="h-4 w-4 mr-2" />Edit
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onClick={() => onDelete(m.id, m.name)}
              >
                <Trash2 className="h-4 w-4 mr-2" />Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </CardContent>
    </Card>
  );
}

// ── Table header ──────────────────────────────────────────────────────────────

function TableHeader() {
  return (
    <div className="grid grid-cols-12 px-5 py-2 text-xs font-medium text-muted-foreground uppercase tracking-wide">
      <span className="col-span-3">Monitor / Job</span>
      <span className="col-span-2">Database</span>
      <span className="col-span-2">Last Run</span>
      <span className="col-span-1 text-right">Duration</span>
      <span className="col-span-2 text-center">Status</span>
      <span className="col-span-2 text-right">Actions</span>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function SqlJobMonitorsPage() {
  const { toast } = useToast();
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteName, setDeleteName] = useState<string>("");
  const [search, setSearch] = useState("");
  const { matchesClientFilter, isAllClients } = useClientContext();
  const [selectedProject, setSelectedProject] = useState("all");
  const [selectedTag, setSelectedTag] = useState("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [collapsedClients, setCollapsedClients] = useState<Record<string, boolean>>({});
  const [collapsedProjects, setCollapsedProjects] = useState<Record<string, boolean>>({});

  const { data: monitors = [], isLoading } = useQuery<SqlJobMonitor[]>({
    queryKey: ["/api/sql-job-monitors"],
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/sql-job-monitors/${id}`),
    onSuccess: () => {
      toast({ title: "Monitor deleted" });
      queryClient.invalidateQueries({ queryKey: ["/api/sql-job-monitors"] });
      setDeleteId(null);
    },
    onError: () => toast({ title: "Failed to delete", variant: "destructive" }),
  });

  const allProjects = ["all", ...Array.from(new Set(
    monitors
      .filter((m) => matchesClientFilter(m.clientName))
      .map((m) => m.projectName || "Default")
  ))];
  const allTags = ["all", ...Array.from(new Set(monitors.flatMap((m) => m.tags || [])))];

  const filteredMonitors = monitors.filter((m) => {
    const q = search.toLowerCase();
    const matchSearch = !search ||
      m.name.toLowerCase().includes(q) ||
      m.jobName.toLowerCase().includes(q) ||
      m.database.toLowerCase().includes(q) ||
      (m.clientName || "").toLowerCase().includes(q) ||
      (m.projectName || "").toLowerCase().includes(q) ||
      (m.tags || []).some((t) => t.toLowerCase().includes(q));
    const matchClient = matchesClientFilter(m.clientName);
    const matchProject = selectedProject === "all" || (m.projectName || "Default") === selectedProject;
    const matchTag = selectedTag === "all" || (m.tags || []).includes(selectedTag);
    return matchSearch && matchClient && matchProject && matchTag;
  });

  const allClientsInFiltered = Array.from(new Set(filteredMonitors.map((m) => m.clientName || "Default Client"))).sort();
  const use2LevelGrouping = isAllClients && selectedProject === "all" && allClientsInFiltered.length > 1;

  const grouped = filteredMonitors.reduce((acc, m) => {
    const project = m.projectName || "Default";
    if (!acc[project]) acc[project] = [];
    acc[project].push(m);
    return acc;
  }, {} as Record<string, SqlJobMonitor[]>);
  const projectNames = Object.keys(grouped).sort();
  const use1LevelGrouping = !use2LevelGrouping && selectedProject === "all" && projectNames.length > 1;

  const clientGrouped = filteredMonitors.reduce((acc, m) => {
    const client = m.clientName || "Default Client";
    const project = m.projectName || "Default";
    if (!acc[client]) acc[client] = {};
    if (!acc[client][project]) acc[client][project] = [];
    acc[client][project].push(m);
    return acc;
  }, {} as Record<string, Record<string, SqlJobMonitor[]>>);

  const paginatedMonitors = filteredMonitors.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage);

  function handleDelete(id: string, name: string) {
    setDeleteId(id);
    setDeleteName(name);
  }

  if (isLoading) {
    return (
      <div className="p-6 space-y-3">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="h-20 rounded-xl bg-muted animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="p-6 space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">SQL Job Monitors</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            Monitor SQL Server Agent jobs and Azure SQL job execution health.
          </p>
        </div>
        <Button asChild>
          <Link href="/sql-jobs/new">
            <Plus className="h-4 w-4 mr-2" />
            New Monitor
          </Link>
        </Button>
      </div>

      {/* Empty state */}
      {monitors.length === 0 && (
        <Card className="border-dashed bg-muted/20">
          <CardContent className="py-10 px-8 flex flex-col items-center text-center gap-6">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10">
              <Database className="h-7 w-7 text-primary" />
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-lg">No SQL job monitors yet</p>
              <p className="text-muted-foreground text-sm max-w-sm">
                Connect to a SQL Server or Azure SQL database and monitor your
                SQL Agent jobs. SynthMon will alert you on failures, missed
                runs, and timeouts.
              </p>
            </div>
            <Button asChild>
              <Link href="/sql-jobs/new">
                <Plus className="h-4 w-4 mr-2" />
                Create your first monitor
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Search + filter bar */}
      {monitors.length > 0 && (
        <div className="flex items-center gap-3 flex-wrap">
          <div className="relative flex-1 min-w-48 max-w-sm">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Search monitors…"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setCurrentPage(1); }}
              className="pl-8 h-8 text-sm"
            />
          </div>
          <Select value={selectedProject} onValueChange={(v) => { setSelectedProject(v); setCurrentPage(1); }}>
            <SelectTrigger className="h-8 w-44 text-xs">
              <FolderOpen className="h-3.5 w-3.5 mr-1" />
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
          {allTags.length > 1 && (
            <Select value={selectedTag} onValueChange={(v) => { setSelectedTag(v); setCurrentPage(1); }}>
              <SelectTrigger className="h-8 w-36 text-xs">
                <Tag className="h-3.5 w-3.5 mr-1" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {allTags.map((t) => (
                  <SelectItem key={t} value={t} className="text-xs">
                    {t === "all" ? "All Tags" : t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {(search || selectedProject !== "all" || selectedTag !== "all") && (
            <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => { setSearch(""); setSelectedProject("all"); setSelectedTag("all"); setCurrentPage(1); }}>
              Clear filters
            </Button>
          )}
        </div>
      )}

      {/* Monitor list */}
      {monitors.length > 0 && (
        <>
        {use2LevelGrouping ? (
          /* Client → Project → Monitors */
          <div className="space-y-5">
            {allClientsInFiltered.map((client) => {
              const clientProjects = clientGrouped[client] || {};
              const clientProjectNames = Object.keys(clientProjects).sort();
              const totalCount = clientProjectNames.reduce((n, p) => n + clientProjects[p].length, 0);
              const isClientCollapsed = collapsedClients[client];
              return (
                <div key={client} className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setCollapsedClients((prev) => ({ ...prev, [client]: !prev[client] }))}
                    className="w-full flex items-center justify-between px-1 py-1 hover:opacity-80 transition-opacity"
                  >
                    <div className="flex items-center gap-2">
                      <Building2 className="h-4 w-4 text-muted-foreground" />
                      <span className="font-semibold text-sm">{client}</span>
                      <Badge variant="secondary" className="text-xs">{totalCount}</Badge>
                    </div>
                    {isClientCollapsed ? <ChevronRight className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                  </button>
                  {!isClientCollapsed && (
                    <div className="space-y-3 pl-4 border-l-2 border-muted">
                      {clientProjectNames.map((project) => {
                        const projectMonitors = clientProjects[project];
                        const isProjectCollapsed = collapsedProjects[`${client}::${project}`];
                        return (
                          <Card key={project} className="overflow-hidden">
                            <button
                              type="button"
                              onClick={() => setCollapsedProjects((prev) => ({ ...prev, [`${client}::${project}`]: !prev[`${client}::${project}`] }))}
                              className="w-full flex items-center justify-between px-5 py-3 hover:bg-muted/30 transition-colors border-b"
                            >
                              <div className="flex items-center gap-2">
                                <FolderOpen className="h-4 w-4 text-primary" />
                                <span className="font-semibold text-sm">{project}</span>
                                <Badge variant="secondary" className="text-xs">{projectMonitors.length}</Badge>
                              </div>
                              {isProjectCollapsed ? <ChevronRight className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                            </button>
                            {!isProjectCollapsed && (
                              <div className="space-y-0 divide-y">
                                <TableHeader />
                                {projectMonitors.map((m) => <MonitorRow key={m.id} m={m} onDelete={handleDelete} />)}
                              </div>
                            )}
                          </Card>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : use1LevelGrouping ? (
          /* Project → Monitors */
          <div className="space-y-4">
            {projectNames.map((project) => {
              const projectMonitors = grouped[project];
              const isCollapsed = collapsedProjects[project];
              return (
                <Card key={project} className="overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setCollapsedProjects((prev) => ({ ...prev, [project]: !prev[project] }))}
                    className="w-full flex items-center justify-between px-5 py-3 hover:bg-muted/30 transition-colors border-b"
                  >
                    <div className="flex items-center gap-2">
                      <FolderOpen className="h-4 w-4 text-primary" />
                      <span className="font-semibold text-sm">{project}</span>
                      <Badge variant="secondary" className="text-xs">{projectMonitors.length}</Badge>
                    </div>
                    {isCollapsed ? <ChevronRight className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                  </button>
                  {!isCollapsed && (
                    <div className="space-y-0 divide-y">
                      <TableHeader />
                      {projectMonitors.map((m) => <MonitorRow key={m.id} m={m} onDelete={handleDelete} />)}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        ) : (
          /* Flat list + pagination */
          <div className="space-y-2">
            <TableHeader />
            {paginatedMonitors.map((m) => (
              <MonitorRow key={m.id} m={m} onDelete={handleDelete} />
            ))}
            <PaginationControls
              currentPage={currentPage}
              totalRows={filteredMonitors.length}
              rowsPerPage={rowsPerPage}
              onPageChange={setCurrentPage}
              onRowsPerPageChange={setRowsPerPage}
            />
          </div>
        )}
        </>
      )}

      {/* Delete confirmation dialog */}
      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{deleteName}"?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes the monitor and all its execution history.
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteId && deleteMutation.mutate(deleteId)}
            >
              Delete Monitor
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
