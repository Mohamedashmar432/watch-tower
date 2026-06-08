import { useQuery, useMutation } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatusBadge } from "@/components/status-badge";
import { TagBadge } from "@/components/tag-badge";
import { PaginationControls } from "@/components/pagination-controls";
import { DeleteFlowDialog } from "@/components/delete-flow-dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { FlowWithStatus } from "@shared/schema";
import {
  Plus, Play, MoreVertical, Eye, Edit, Trash2, Monitor, Globe,
  ChevronDown, ChevronRight, Tag, FolderOpen, Search,
  Clock,
} from "lucide-react";
import { useAppSettings } from "@/hooks/use-app-settings";
import { useClientContext } from "@/contexts/ClientContext";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuTrigger, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { formatDistanceToNow } from "date-fns";

type FlowWithMeta = FlowWithStatus & { clientName?: string; projectName?: string; tags?: string[] };

export default function FlowsPage() {
  const { toast } = useToast();
  const { settings } = useAppSettings();
  const [runningFlowId, setRunningFlowId] = useState<string | null>(null);
  const [deletingFlowId, setDeletingFlowId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ flowId: string; flowName: string } | null>(null);

  const [tabVisible, setTabVisible] = useState(true);

  // Global client filter from header selector
  const { matchesClientFilter, isAllClients } = useClientContext();

  // Filtering & pagination
  const [search, setSearch] = useState("");
  const [selectedProject, setSelectedProject] = useState<string>("all");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [collapsedProjects, setCollapsedProjects] = useState<Record<string, boolean>>({});
  const [collapsedClients, setCollapsedClients] = useState<Record<string, boolean>>({});

  // Visibility API
  useEffect(() => {
    const handleVisibility = () => setTabVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, []);

  const refreshMs = settings.dashboard.autoRefreshInterval > 0
    ? settings.dashboard.autoRefreshInterval * 1000
    : false;

  const { data: flows = [], isLoading } = useQuery<FlowWithMeta[]>({
    queryKey: ["/api/flows"],
    refetchInterval: tabVisible ? refreshMs : false,
    refetchIntervalInBackground: false,
  });

  // Compute metadata
  const allProjects = ["all", ...Array.from(new Set(
    flows
      .filter((f) => matchesClientFilter(f.clientName))
      .map((f) => f.projectName || "Default")
  ))];
  const allTags = Array.from(new Set(flows.flatMap((f) => f.tags || [])));

  // Filter flows
  const filteredFlows = flows.filter((f) => {
    const q = search.toLowerCase();
    const matchSearch = !search ||
      f.name.toLowerCase().includes(q) ||
      (f.clientName || "").toLowerCase().includes(q) ||
      (f.projectName || "").toLowerCase().includes(q) ||
      (f.tags || []).some((t) => t.toLowerCase().includes(q));
    const matchClient = matchesClientFilter(f.clientName);
    const matchProject = selectedProject === "all" || (f.projectName || "Default") === selectedProject;
    const matchTags = selectedTags.length === 0 || selectedTags.every((t) => (f.tags || []).includes(t));
    return matchSearch && matchClient && matchProject && matchTags;
  });

  // Grouping helpers
  const allClientsInFiltered = Array.from(new Set(filteredFlows.map((f) => f.clientName || "Default Client"))).sort();
  // Group by client → project
  const groupedByClient = filteredFlows.reduce((acc, flow) => {
    const client = flow.clientName || "Default Client";
    const project = flow.projectName || "Default";
    if (!acc[client]) acc[client] = {};
    if (!acc[client][project]) acc[client][project] = [];
    acc[client][project].push(flow);
    return acc;
  }, {} as Record<string, Record<string, FlowWithMeta[]>>);
  // Group by project only (when client is selected)
  const grouped = filteredFlows.reduce((acc, flow) => {
    const project = flow.projectName || "Default";
    if (!acc[project]) acc[project] = [];
    acc[project].push(flow);
    return acc;
  }, {} as Record<string, FlowWithMeta[]>);

  const projectNames = Object.keys(grouped).sort();

  // Grouping mode
  const use2LevelGrouping = isAllClients && selectedProject === "all" && allClientsInFiltered.length > 1;
  const use1LevelGrouping = !use2LevelGrouping && selectedProject === "all" && projectNames.length > 1;
  const useGrouping = use2LevelGrouping || use1LevelGrouping;
  const paginatedFlows = filteredFlows.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage);

  const runFlowMutation = useMutation({
    mutationFn: async (flowId: string) => {
      setRunningFlowId(flowId);
      const response = await apiRequest("POST", `/api/run/${flowId}`);
      return response.json();
    },
    onSuccess: (data) => {
      toast({ title: "Flow execution started", description: `Execution ID: ${data.executionId}` });
      queryClient.invalidateQueries({ queryKey: ["/api/flows"] });
    },
    onError: (error: Error) => {
      toast({ title: "Failed to run flow", description: error.message, variant: "destructive" });
    },
    onSettled: () => setRunningFlowId(null),
  });

  const deleteFlowMutation = useMutation({
    mutationFn: async ({ flowId, deleteData }: { flowId: string; deleteData: boolean }) => {
      setDeletingFlowId(flowId);
      await apiRequest("DELETE", `/api/flows/${flowId}?deleteData=${deleteData}`);
    },
    onSuccess: (_, { deleteData }) => {
      toast({
        title: "Flow deleted",
        description: deleteData ? "Flow and all its data have been removed." : "Flow has been removed.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/flows"] });
    },
    onError: (error: Error) => {
      toast({ title: "Failed to delete flow", description: error.message, variant: "destructive" });
    },
    onSettled: () => setDeletingFlowId(null),
  });

  function toggleClient(name: string) {
    setCollapsedClients((prev) => ({ ...prev, [name]: !prev[name] }));
  }

  function toggleProject(name: string) {
    setCollapsedProjects((prev) => ({ ...prev, [name]: !prev[name] }));
  }

  function toggleTag(tag: string) {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
    setCurrentPage(1);
  }

  function getFlowStatus(flow: FlowWithMeta) {
    if (runningFlowId === flow.id) return "running";
    if (!flow.lastExecution) return "not-started";
    return flow.lastExecution.status as any;
  }

  function FlowRow({ flow }: { flow: FlowWithMeta }) {
    return (
      <div
        className="flex items-center justify-between gap-4 px-6 py-3.5 hover:bg-muted/30 transition-colors group border-b last:border-0"
        data-testid={`row-flow-${flow.id}`}
      >
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            {flow.type === "api" ? (
              <Globe className="h-4 w-4 text-blue-500 shrink-0" aria-label="API Flow" />
            ) : (
              <Monitor className="h-4 w-4 text-green-500 shrink-0" aria-label="Application Flow" />
            )}
            <Link
              href={`/flows/${flow.id}`}
              className="font-medium text-sm hover:underline truncate"
              data-testid={`link-flow-${flow.id}`}
            >
              {flow.name}
            </Link>
            <StatusBadge status={getFlowStatus(flow)} />
            {(flow.tags || []).map((tag) => (
              <TagBadge key={tag} tag={tag} />
            ))}
          </div>
          <div className="flex items-center gap-3 mt-1 flex-wrap">
            {(flow.clientName || flow.projectName) && (
              <span className="text-xs text-muted-foreground/70">
                {[flow.clientName, flow.projectName].filter(Boolean).join(" / ")}
              </span>
            )}
            <span className="text-xs text-muted-foreground">
              {flow.type === "api"
                ? flow.apiConfig ? `${flow.apiConfig.method} ${flow.apiConfig.url}` : "API Flow"
                : `${flow.steps.length} step${flow.steps.length !== 1 ? "s" : ""}`}
            </span>
            {flow.lastExecution && (
              <>
                <span className="text-xs text-muted-foreground flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {formatDistanceToNow(new Date(flow.lastExecution.startedAt), { addSuffix: true })}
                </span>
                {flow.lastExecution.totalDuration && (
                  <span className="text-xs font-mono text-muted-foreground">
                    {flow.lastExecution.totalDuration}ms
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => runFlowMutation.mutate(flow.id)}
            disabled={runningFlowId === flow.id}
            data-testid={`button-run-flow-${flow.id}`}
            aria-label={`Run ${flow.name}`}
          >
            <Play className={`h-3.5 w-3.5 ${runningFlowId === flow.id ? "animate-pulse" : ""}`} />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8" data-testid={`button-flow-menu-${flow.id}`}>
                <MoreVertical className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link href={`/flows/${flow.id}`} className="flex items-center gap-2">
                  <Eye className="h-4 w-4" />View Details
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/flows/${flow.id}/edit`} className="flex items-center gap-2">
                  <Edit className="h-4 w-4" />Edit Flow
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onClick={() => setPendingDelete({ flowId: flow.id, flowName: flow.name })}
                disabled={deletingFlowId === flow.id}
              >
                <Trash2 className="h-4 w-4 mr-2" />
                {deletingFlowId === flow.id ? "Deleting…" : "Delete Flow"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="p-6 space-y-3">
        {[...Array(5)].map((_, i) => (
          <div key={i} className="h-16 rounded-xl bg-muted animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold" data-testid="text-page-title">
            Synthetic Monitors
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Manage and monitor your synthetic user flows
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button asChild data-testid="button-create-flow">
            <Link href="/flows/new">
              <Plus className="h-4 w-4 mr-2" />
              New Monitor
            </Link>
          </Button>
        </div>
      </div>

      {/* Filter bar */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-48 max-w-sm">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="Search flows…"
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

        {allTags.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <Tag className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            {allTags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => toggleTag(tag)}
                className={`text-xs px-2 py-0.5 rounded-full border transition-colors ${
                  selectedTags.includes(tag)
                    ? "bg-primary text-primary-foreground border-primary"
                    : "border-border text-muted-foreground hover:border-primary/50"
                }`}
              >
                {tag}
              </button>
            ))}
          </div>
        )}

        {(search || selectedProject !== "all" || selectedTags.length > 0) && (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 text-xs"
            onClick={() => { setSearch(""); setSelectedProject("all"); setSelectedTags([]); setCurrentPage(1); }}
          >
            Clear filters
          </Button>
        )}
      </div>

      {/* Content */}
      {filteredFlows.length === 0 ? (
        <Card className="border-dashed bg-muted/20">
          <CardContent className="py-12 flex flex-col items-center text-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
              <Monitor className="h-6 w-6 text-muted-foreground" />
            </div>
            <div>
              <p className="font-medium">No flows found</p>
              <p className="text-sm text-muted-foreground mt-1">
                {flows.length === 0
                  ? "Create your first synthetic monitor to get started."
                  : "No flows match the current filters."}
              </p>
            </div>
            {flows.length === 0 && (
              <Button asChild>
                <Link href="/flows/new">
                  <Plus className="h-4 w-4 mr-2" />
                  Create Your First Flow
                </Link>
              </Button>
            )}
          </CardContent>
        </Card>
      ) : use2LevelGrouping ? (
        // 2-level: Client → Project → Flows
        <div className="space-y-5">
          {allClientsInFiltered.map((client) => {
            const clientProjects = groupedByClient[client] ?? {};
            const projectList = Object.keys(clientProjects).sort();
            const clientTotal = projectList.reduce((s, p) => s + clientProjects[p].length, 0);
            const isClientCollapsed = collapsedClients[client];
            return (
              <div key={client} className="space-y-2">
                <button
                  type="button"
                  onClick={() => toggleClient(client)}
                  className="w-full flex items-center gap-2 px-1 py-1 text-left"
                >
                  {isClientCollapsed ? <ChevronRight className="h-4 w-4 text-primary shrink-0" /> : <ChevronDown className="h-4 w-4 text-primary shrink-0" />}
                  <span className="font-bold text-sm text-primary">{client}</span>
                  <Badge variant="outline" className="text-xs">{clientTotal}</Badge>
                </button>
                {!isClientCollapsed && (
                  <div className="space-y-3 pl-4 border-l-2 border-primary/20">
                    {projectList.map((project) => {
                      const projectFlows = clientProjects[project];
                      const isCollapsed = collapsedProjects[`${client}::${project}`];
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
                              <Badge variant="secondary" className="text-xs">{projectFlows.length}</Badge>
                            </div>
                            {isCollapsed ? <ChevronRight className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                          </button>
                          {!isCollapsed && projectFlows.map((flow) => <FlowRow key={flow.id} flow={flow} />)}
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
        // 1-level: Project → Flows
        <div className="space-y-4">
          {projectNames.map((project) => {
            const projectFlows = grouped[project];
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
                    <Badge variant="secondary" className="text-xs">{projectFlows.length}</Badge>
                  </div>
                  {isCollapsed ? <ChevronRight className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                </button>
                {!isCollapsed && (
                  <>
                    {projectFlows.map((flow) => <FlowRow key={flow.id} flow={flow} />)}
                    {projectFlows.length > rowsPerPage && (
                      <PaginationControls
                        currentPage={currentPage}
                        totalRows={projectFlows.length}
                        rowsPerPage={rowsPerPage}
                        onPageChange={setCurrentPage}
                        onRowsPerPageChange={setRowsPerPage}
                      />
                    )}
                  </>
                )}
              </Card>
            );
          })}
        </div>
      ) : (
        // Flat view with pagination
        <Card>
          <CardHeader className="pb-0 pt-4 px-5">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base font-semibold">
                {selectedProject === "all" ? "All Monitors" : selectedProject}
                <Badge variant="secondary" className="ml-2 text-xs">{filteredFlows.length}</Badge>
              </CardTitle>
            </div>
          </CardHeader>
          <CardContent className="p-0 mt-2">
            {paginatedFlows.map((flow) => <FlowRow key={flow.id} flow={flow} />)}
            <PaginationControls
              currentPage={currentPage}
              totalRows={filteredFlows.length}
              rowsPerPage={rowsPerPage}
              onPageChange={setCurrentPage}
              onRowsPerPageChange={setRowsPerPage}
            />
          </CardContent>
        </Card>
      )}

      <DeleteFlowDialog
        open={pendingDelete !== null}
        flowName={pendingDelete?.flowName ?? ""}
        onCancel={() => setPendingDelete(null)}
        onConfirm={(deleteData) => {
          if (!pendingDelete) return;
          deleteFlowMutation.mutate({ flowId: pendingDelete.flowId, deleteData });
          setPendingDelete(null);
        }}
        isDeleting={!!deletingFlowId && deletingFlowId === pendingDelete?.flowId}
      />
    </div>
  );
}
