import { useQuery, useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "wouter";
import {
  Plus, Timer, CheckCircle2, Clock,
  MoreVertical, Trash2, Pencil, FolderOpen, Search, ChevronDown, ChevronRight, Tag, Building2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useClientContext } from "@/contexts/ClientContext";
import { describeCron } from "@/components/cron-builder";
import { PaginationControls } from "@/components/pagination-controls";

interface BatchMonitor {
  id: string;
  name: string;
  slug: string;
  cronExpression: string;
  timezone: string;
  enabled: boolean;
  expectedDurationSec: number;
  gracePeriodSec: number;
  createdAt: string;
  clientName?: string;
  projectName?: string;
  tags?: string[];
}

function fmtSeconds(s: number): string {
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  return `${(s / 3600).toFixed(1)}h`;
}

export default function BatchMonitorsPage() {
  const { toast } = useToast();
  const { matchesClientFilter, isAllClients } = useClientContext();
  const [search, setSearch] = useState("");
  const [selectedProject, setSelectedProject] = useState("all");
  const [selectedTag, setSelectedTag] = useState("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [collapsedProjects, setCollapsedProjects] = useState<Record<string, boolean>>({});
  const [collapsedClients, setCollapsedClients] = useState<Record<string, boolean>>({});

  const { data: monitors = [], isLoading } = useQuery<BatchMonitor[]>({
    queryKey: ["/api/batch-monitors"],
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/batch-monitors/${id}`),
    onSuccess: () => {
      toast({ title: "Monitor deleted" });
      queryClient.invalidateQueries({ queryKey: ["/api/batch-monitors"] });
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
      (m.clientName || "").toLowerCase().includes(q) ||
      (m.projectName || "").toLowerCase().includes(q) ||
      (m.tags || []).some((t) => t.toLowerCase().includes(q));
    const matchClient = matchesClientFilter(m.clientName);
    const matchProject = selectedProject === "all" || (m.projectName || "Default") === selectedProject;
    const matchTag = selectedTag === "all" || (m.tags || []).includes(selectedTag);
    return matchSearch && matchClient && matchProject && matchTag;
  });

  // 2-level: Client → Project grouping
  const allClientsInFiltered = Array.from(new Set(filteredMonitors.map((m) => m.clientName || "Default Client"))).sort();
  const use2LevelGrouping = isAllClients && selectedProject === "all" && allClientsInFiltered.length > 1;

  // 1-level: Project grouping
  const grouped = filteredMonitors.reduce((acc, m) => {
    const project = m.projectName || "Default";
    if (!acc[project]) acc[project] = [];
    acc[project].push(m);
    return acc;
  }, {} as Record<string, BatchMonitor[]>);
  const projectNames = Object.keys(grouped).sort();
  const use1LevelGrouping = !use2LevelGrouping && selectedProject === "all" && projectNames.length > 1;

  // Client → Project nested grouping
  const clientGrouped = filteredMonitors.reduce((acc, m) => {
    const client = m.clientName || "Default Client";
    const project = m.projectName || "Default";
    if (!acc[client]) acc[client] = {};
    if (!acc[client][project]) acc[client][project] = [];
    acc[client][project].push(m);
    return acc;
  }, {} as Record<string, Record<string, BatchMonitor[]>>);

  const paginatedMonitors = filteredMonitors.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage);

  function toggleProject(name: string) {
    setCollapsedProjects((prev) => ({ ...prev, [name]: !prev[name] }));
  }
  function toggleClient(name: string) {
    setCollapsedClients((prev) => ({ ...prev, [name]: !prev[name] }));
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
          <h1 className="text-2xl font-bold tracking-tight">Batch Monitors</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            Monitor cron jobs and batch processes via heartbeat pings.
          </p>
        </div>
        <Button asChild>
          <Link href="/batch-monitors/new">
            <Plus className="h-4 w-4 mr-2" />
            New Monitor
          </Link>
        </Button>
      </div>

      {/* How it works — shown when empty */}
      {monitors.length === 0 && (
        <Card className="border-dashed bg-muted/20">
          <CardContent className="py-10 px-8 flex flex-col items-center text-center gap-6">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10">
              <Timer className="h-7 w-7 text-primary" />
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-lg">No monitors yet</p>
              <p className="text-muted-foreground text-sm max-w-sm">
                Create a monitor, then wrap your cron job with 3 heartbeat calls to detect missed runs, timeouts, and failures.
              </p>
            </div>

            {/* 3-step flow */}
            <div className="flex flex-col sm:flex-row items-center gap-2 text-sm w-full max-w-lg">
              {[
                { step: "1", label: "Ping /start", desc: "Before job runs" },
                { step: "→", label: "", desc: "" },
                { step: "2", label: "Your job", desc: "Runs normally" },
                { step: "→", label: "", desc: "" },
                { step: "3", label: "Ping /success", desc: "Or /fail on error" },
              ].map((item, i) =>
                item.label === "" ? (
                  <span key={i} className="text-muted-foreground/40 text-lg font-light hidden sm:block">→</span>
                ) : (
                  <div key={i} className="flex-1 rounded-lg border bg-background px-3 py-2 text-center min-w-0">
                    <div className="text-xs font-mono text-muted-foreground">{item.step}</div>
                    <div className="font-medium text-xs mt-0.5">{item.label}</div>
                    <div className="text-xs text-muted-foreground">{item.desc}</div>
                  </div>
                )
              )}
            </div>

            <Button asChild>
              <Link href="/batch-monitors/new">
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
                  {/* Client header */}
                  <button
                    type="button"
                    onClick={() => toggleClient(client)}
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
                                {projectMonitors.map((m) => <MonitorRow key={m.id} m={m} />)}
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
                    onClick={() => toggleProject(project)}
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
                      {projectMonitors.map((m) => <MonitorRow key={m.id} m={m} />)}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        ) : (
          /* Flat list + pagination */
          <div className="space-y-0">
            <div className="space-y-2">
              {paginatedMonitors.map((m) => <MonitorRow key={m.id} m={m} />)}
            </div>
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
    </div>
  );
}

function MonitorRow({ m }: { m: BatchMonitor }) {
  const { toast } = useToast();
  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/batch-monitors/${id}`),
    onSuccess: () => {
      toast({ title: "Monitor deleted" });
      queryClient.invalidateQueries({ queryKey: ["/api/batch-monitors"] });
    },
    onError: () => toast({ title: "Failed to delete", variant: "destructive" }),
  });
  const human = describeCron(m.cronExpression);
  return (
    <Card className="hover:shadow-sm transition-shadow group">
      <CardContent className="flex items-center gap-4 py-3.5 px-5">
        {/* Icon */}
        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
          m.enabled ? "bg-primary/10" : "bg-muted"
        }`}>
          <Timer className={`h-4.5 w-4.5 ${m.enabled ? "text-primary" : "text-muted-foreground"}`} />
        </div>

        {/* Name + schedule */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <Link
              href={`/batch-monitors/${m.id}`}
              className="font-medium text-sm hover:underline"
            >
              {m.name}
            </Link>
            {m.enabled ? (
              <Badge variant="outline" className="text-xs h-5 gap-1 text-green-600 border-green-200 bg-green-50 dark:bg-green-950/30 dark:border-green-900">
                <CheckCircle2 className="h-2.5 w-2.5" />Active
              </Badge>
            ) : (
              <Badge variant="outline" className="text-xs h-5 text-muted-foreground">Paused</Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1.5 flex-wrap">
            <Clock className="h-3 w-3 shrink-0" />
            <code className="font-mono">{m.cronExpression}</code>
            {human && <span className="text-muted-foreground/70">— {human}</span>}
            <span className="text-muted-foreground/40">·</span>
            <span>max {fmtSeconds(m.expectedDurationSec)}</span>
          </p>
          {m.tags && m.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1">
              {m.tags.map((tag) => (
                <Badge key={tag} variant="secondary" className="text-xs h-4 px-1.5">{tag}</Badge>
              ))}
            </div>
          )}
        </div>

        {/* Timezone */}
        <span className="text-xs text-muted-foreground hidden md:block shrink-0">{m.timezone}</span>

        {/* Actions */}
        <div className="flex items-center gap-1.5 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
          <Button variant="outline" size="sm" className="h-7 text-xs" asChild>
            <Link href={`/batch-monitors/${m.id}`}>Open</Link>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-7 w-7">
                <MoreVertical className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link href={`/batch-monitors/${m.id}/edit`}>
                  <Pencil className="h-4 w-4 mr-2" />Edit
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onClick={() => deleteMutation.mutate(m.id)}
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
