import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/status-badge";
import { Play, MoreVertical, Eye, Edit, Trash2, Monitor, Globe } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import type { FlowWithStatus } from "@shared/schema";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Link } from "wouter";
import { Skeleton } from "@/components/ui/skeleton";
import { DeleteFlowDialog } from "@/components/delete-flow-dialog";

interface FlowListProps {
  flows: FlowWithStatus[];
  isLoading?: boolean;
  onRunFlow?: (flowId: string) => void;
  onDeleteFlow?: (flowId: string, deleteData: boolean) => void;
  isRunning?: string | null;
  isDeletingFlow?: string | null;
}

export function FlowList({
  flows,
  isLoading,
  onRunFlow,
  onDeleteFlow,
  isRunning,
  isDeletingFlow,
}: FlowListProps) {
  const [pendingDelete, setPendingDelete] = useState<{ flowId: string; flowName: string } | null>(null);

  const handleDeleteClick = (flowId: string, flowName: string) => {
    setPendingDelete({ flowId, flowName });
  };

  const handleDeleteConfirm = (deleteData: boolean) => {
    if (!pendingDelete) return;
    onDeleteFlow?.(pendingDelete.flowId, deleteData);
    setPendingDelete(null);
  };

  const handleDeleteCancel = () => {
    setPendingDelete(null);
  };

  if (isLoading) {
    return (
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4 pb-4">
          <CardTitle className="text-lg font-semibold">User Flows</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="divide-y divide-border">
            {[1, 2, 3].map((i) => (
              <div key={i} className="flex items-center justify-between gap-4 px-6 py-4">
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-5 w-48" />
                  <Skeleton className="h-4 w-32" />
                </div>
                <Skeleton className="h-6 w-20" />
                <Skeleton className="h-9 w-9" />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    );
  }

  if (flows.length === 0) {
    return (
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4 pb-4">
          <CardTitle className="text-lg font-semibold">User Flows</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted mb-4">
              <Play className="h-6 w-6 text-muted-foreground" />
            </div>
            <h3 className="text-lg font-medium mb-2">No flows yet</h3>
            <p className="text-sm text-muted-foreground mb-4 max-w-sm">
              Create your first user flow to start monitoring your application's critical paths.
            </p>
            <Button asChild>
              <Link href="/flows/new" data-testid="button-create-first-flow">
                Create Your First Flow
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const getFlowStatus = (flow: FlowWithStatus): "success" | "failed" | "running" | "pending" | "not-started" => {
    if (isRunning === flow.id) return "running";
    if (!flow.lastExecution) return "not-started";
    return flow.lastExecution.status as "success" | "failed" | "pending";
  };

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4 pb-4">
          <CardTitle className="text-lg font-semibold">User Flows</CardTitle>
          <Button asChild size="sm">
            <Link href="/flows/new" data-testid="button-new-flow">
              New Flow
            </Link>
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          <div className="divide-y divide-border">
            {flows.map((flow) => (
              <div
                key={flow.id}
                className="flex items-center justify-between gap-4 px-6 py-4 hover-elevate"
                data-testid={`row-flow-${flow.id}`}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-2">
                      {flow.type === "api" ? (
                        <Globe className="h-4 w-4 text-blue-500" aria-label="API Flow" />
                      ) : (
                        <Monitor className="h-4 w-4 text-green-500" aria-label="Application Flow" />
                      )}
                      <Link
                        href={`/flows/${flow.id}`}
                        className="font-medium truncate hover:underline"
                        data-testid={`link-flow-${flow.id}`}
                      >
                        {flow.name}
                      </Link>
                    </div>
                    <StatusBadge status={getFlowStatus(flow)} />
                  </div>
                  <div className="flex items-center gap-4 mt-1">
                    <span className="text-sm text-muted-foreground">
                      {flow.type === "api" ? (
                        flow.apiConfig ? `${flow.apiConfig.method} ${flow.apiConfig.url}` : "API Flow"
                      ) : (
                        `${flow.steps.length} step${flow.steps.length !== 1 ? "s" : ""}`
                      )}
                    </span>
                    {flow.lastExecution && (
                      <span className="text-sm text-muted-foreground">
                        Last run:{" "}
                        {formatDistanceToNow(new Date(flow.lastExecution.startedAt), { addSuffix: true })}
                      </span>
                    )}
                    {flow.lastExecution?.totalDuration && (
                      <span className="text-sm font-mono text-muted-foreground">
                        {flow.lastExecution.totalDuration}ms
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => onRunFlow?.(flow.id)}
                    disabled={isRunning === flow.id}
                    data-testid={`button-run-flow-${flow.id}`}
                    aria-label={`Run ${flow.name}`}
                  >
                    <Play className={isRunning === flow.id ? "animate-pulse" : ""} />
                  </Button>

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        data-testid={`button-flow-menu-${flow.id}`}
                        aria-label="Flow options"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem asChild>
                        <Link href={`/flows/${flow.id}`} className="flex items-center gap-2">
                          <Eye className="h-4 w-4" />
                          View Details
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link href={`/flows/${flow.id}/edit`} className="flex items-center gap-2">
                          <Edit className="h-4 w-4" />
                          Edit Flow
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onClick={() => handleDeleteClick(flow.id, flow.name)}
                        disabled={isDeletingFlow === flow.id}
                        data-testid={`button-delete-flow-${flow.id}`}
                      >
                        <Trash2 className="h-4 w-4 mr-2" />
                        {isDeletingFlow === flow.id ? "Deleting…" : "Delete Flow"}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <DeleteFlowDialog
        open={pendingDelete !== null}
        flowName={pendingDelete?.flowName ?? ""}
        onCancel={handleDeleteCancel}
        onConfirm={handleDeleteConfirm}
        isDeleting={!!isDeletingFlow && isDeletingFlow === pendingDelete?.flowId}
      />
    </>
  );
}
