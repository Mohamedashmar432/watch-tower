import { useQuery, useMutation } from "@tanstack/react-query";
import { useState, useMemo } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/status-badge";
import { TagBadge } from "@/components/tag-badge";
import { PaginationControls } from "@/components/pagination-controls";
import { DeleteFlowDialog } from "@/components/delete-flow-dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { FlowWithStatus } from "@shared/schema";
import { Plus, Play, MoreVertical, Eye, Edit, Trash2, Globe, Clock, Search } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuTrigger, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { formatDistanceToNow } from "date-fns";
import { useClientContext } from "@/contexts/ClientContext";
import { useAppSettings } from "@/hooks/use-app-settings";

type ApiFlow = FlowWithStatus & { clientName?: string; projectName?: string; tags?: string[] };

export default function ApiMonitorsPage() {
  const { toast } = useToast();
  const { settings } = useAppSettings();
  const { matchesClientFilter } = useClientContext();
  const [runningFlowId, setRunningFlowId] = useState<string | null>(null);
  const [deletingFlowId, setDeletingFlowId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ flowId: string; flowName: string } | null>(null);
  const [search, setSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(settings.dashboard.defaultRowsPerPage);

  const { data: allFlows = [], isLoading } = useQuery<ApiFlow[]>({
    queryKey: ["/api/flows"],
  });

  // Filter to API-type flows only
  const apiFlows = useMemo(() => {
    return allFlows.filter((f) => (f as any).type === "api");
  }, [allFlows]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return apiFlows.filter((f) => {
      const matchSearch = !search ||
        f.name.toLowerCase().includes(q) ||
        (f.clientName || "").toLowerCase().includes(q) ||
        (f.projectName || "").toLowerCase().includes(q);
      const matchClient = matchesClientFilter(f.clientName);
      return matchSearch && matchClient;
    });
  }, [apiFlows, search, matchesClientFilter]);

  const paginated = filtered.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage);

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
        title: "Monitor deleted",
        description: deleteData ? "Monitor and all its data removed." : "Monitor removed.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/flows"] });
    },
    onError: (error: Error) => {
      toast({ title: "Failed to delete", description: error.message, variant: "destructive" });
    },
    onSettled: () => setDeletingFlowId(null),
  });

  function getStatus(flow: ApiFlow) {
    if (runningFlowId === flow.id) return "running";
    if (!flow.lastExecution) return "not-started";
    return flow.lastExecution.status as any;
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
          <h1 className="text-2xl font-semibold flex items-center gap-2" data-testid="text-page-title">
            <Globe className="h-6 w-6" />
            API Monitors
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Monitor API endpoints and HTTP health checks
          </p>
        </div>
        <Button asChild>
          <Link href="/flows/new">
            <Plus className="h-4 w-4 mr-2" />
            New API Monitor
          </Link>
        </Button>
      </div>

      {/* Search */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1 min-w-48 max-w-sm">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="Search monitors…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setCurrentPage(1); }}
            className="pl-8 h-8 text-sm"
          />
        </div>
        {search && (
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => { setSearch(""); setCurrentPage(1); }}>
            Clear
          </Button>
        )}
      </div>

      {/* Content */}
      {filtered.length === 0 ? (
        <Card className="border-dashed bg-muted/20">
          <CardContent className="py-12 flex flex-col items-center text-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
              <Globe className="h-6 w-6 text-muted-foreground" />
            </div>
            <div>
              <p className="font-medium">No API monitors found</p>
              <p className="text-sm text-muted-foreground mt-1">
                {apiFlows.length === 0
                  ? "Create an API monitor to start tracking endpoint health."
                  : "No monitors match the current filters."}
              </p>
            </div>
            {apiFlows.length === 0 && (
              <Button asChild>
                <Link href="/flows/new">
                  <Plus className="h-4 w-4 mr-2" />
                  Create Your First API Monitor
                </Link>
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="pb-0 pt-4 px-5">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base font-semibold">
                All API Monitors
                <Badge variant="secondary" className="ml-2 text-xs">{filtered.length}</Badge>
              </CardTitle>
            </div>
          </CardHeader>
          <CardContent className="p-0 mt-2">
            {paginated.map((flow) => (
              <div
                key={flow.id}
                className="flex items-center justify-between gap-4 px-6 py-3.5 hover:bg-muted/30 transition-colors group border-b last:border-0"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Globe className="h-4 w-4 text-blue-500 shrink-0" />
                    <Link
                      href={`/flows/${flow.id}`}
                      className="font-medium text-sm hover:underline truncate"
                    >
                      {flow.name}
                    </Link>
                    <StatusBadge status={getStatus(flow)} />
                    {(flow.tags || []).map((tag) => <TagBadge key={tag} tag={tag} />)}
                  </div>
                  <div className="flex items-center gap-3 mt-1 flex-wrap">
                    {(flow.clientName || flow.projectName) && (
                      <span className="text-xs text-muted-foreground/70">
                        {[flow.clientName, flow.projectName].filter(Boolean).join(" / ")}
                      </span>
                    )}
                    <span className="text-xs text-muted-foreground font-mono">
                      {(flow as any).apiConfig ? `${(flow as any).apiConfig.method} ${(flow as any).apiConfig.url}` : "API Monitor"}
                    </span>
                    {flow.lastExecution && (
                      <span className="text-xs text-muted-foreground flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {formatDistanceToNow(new Date(flow.lastExecution.startedAt), { addSuffix: true })}
                      </span>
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
                  >
                    <Play className={`h-3.5 w-3.5 ${runningFlowId === flow.id ? "animate-pulse" : ""}`} />
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-8 w-8">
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
                          <Edit className="h-4 w-4" />Edit
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onClick={() => setPendingDelete({ flowId: flow.id, flowName: flow.name })}
                        disabled={deletingFlowId === flow.id}
                      >
                        <Trash2 className="h-4 w-4 mr-2" />Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            ))}
            <PaginationControls
              currentPage={currentPage}
              totalRows={filtered.length}
              rowsPerPage={rowsPerPage}
              onPageChange={setCurrentPage}
              onRowsPerPageChange={(rows) => { setRowsPerPage(rows); setCurrentPage(1); }}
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
