import { useQuery, useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useClientContext } from "@/contexts/ClientContext";
import { useAppSettings } from "@/hooks/use-app-settings";
import {
  Activity, Workflow, Globe, Timer, Database,
  CheckCircle, XCircle, Building2, FolderOpen,
  PlayCircle, PauseCircle, LayoutGrid,
} from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────────────────

interface ProjectStats {
  clientName: string;
  projectName: string;
  clientLogoUrl?: string;
  monitors: { synthetic: number; api: number; batch: number; sql: number };
  status: { active: number; inactive: number };
}

interface OverviewResponse {
  projects: ProjectStats[];
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function totalMonitors(m: ProjectStats["monitors"]) {
  return m.synthetic + m.api + m.batch + m.sql;
}

function initials(name: string) {
  return name
    .split(/[\s_-]+/)
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

// ── Client Logo Avatar ─────────────────────────────────────────────────────────

function ClientAvatar({ name, logoUrl, size = "sm" }: { name: string; logoUrl?: string; size?: "sm" | "md" }) {
  const dim = size === "md" ? "h-10 w-10 text-sm" : "h-7 w-7 text-xs";
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={name}
        className={`${dim} rounded-full object-cover border border-border shrink-0`}
        onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
      />
    );
  }
  return (
    <div className={`${dim} rounded-full bg-primary/10 text-primary font-semibold flex items-center justify-center shrink-0 border border-primary/20`}>
      {initials(name)}
    </div>
  );
}

// ── Stat Pill ────────────────────────────────────────────────────────────────

function StatPill({ icon: Icon, label, count, color }: { icon: React.ElementType; label: string; count: number; color: string }) {
  if (count === 0) return null;
  return (
    <div className={`flex items-center gap-1 text-xs ${color}`}>
      <Icon className="h-3 w-3 shrink-0" />
      <span className="font-semibold tabular-nums">{count}</span>
      <span className="text-muted-foreground hidden sm:inline">{label}</span>
    </div>
  );
}

// ── Project Card ──────────────────────────────────────────────────────────────

function ProjectCard({ project }: { project: ProjectStats }) {
  const total = totalMonitors(project.monitors);
  const healthPct = total > 0 ? Math.round((project.status.active / total) * 100) : 0;
  const healthColor = healthPct === 100 ? "text-green-600" : healthPct >= 70 ? "text-amber-600" : "text-red-600";

  return (
    <Card className="hover:shadow-md transition-shadow flex flex-col gap-0 overflow-hidden">
      {/* Card header */}
      <CardHeader className="pb-3 pt-4 px-4">
        <div className="flex items-start gap-3">
          <ClientAvatar name={project.clientName} logoUrl={project.clientLogoUrl} />
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-sm leading-tight truncate">{project.projectName}</p>
            <p className="text-xs text-muted-foreground truncate">{project.clientName}</p>
          </div>
          <div className="shrink-0 text-right">
            <p className={`text-lg font-bold tabular-nums leading-tight ${healthColor}`}>{healthPct}%</p>
            <p className="text-[10px] text-muted-foreground">health</p>
          </div>
        </div>
      </CardHeader>

      <Separator />

      {/* Monitor type counts */}
      <CardContent className="px-4 py-3 space-y-3">
        <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
          <StatPill icon={Workflow} label="Synthetic" count={project.monitors.synthetic} color="text-green-600" />
          <StatPill icon={Globe} label="API" count={project.monitors.api} color="text-blue-600" />
          <StatPill icon={Timer} label="Batch" count={project.monitors.batch} color="text-purple-600" />
          <StatPill icon={Database} label="SQL" count={project.monitors.sql} color="text-orange-600" />
          {total === 0 && (
            <span className="col-span-2 text-xs text-muted-foreground italic">No monitors yet</span>
          )}
        </div>

        <Separator />

        <div className="flex items-center justify-between text-xs">
          <div className="flex items-center gap-1 text-green-600">
            <CheckCircle className="h-3 w-3" />
            <span className="font-semibold">{project.status.active}</span>
            <span className="text-muted-foreground">active</span>
          </div>
          <div className="flex items-center gap-1 text-muted-foreground">
            <XCircle className="h-3 w-3" />
            <span className="font-semibold">{project.status.inactive}</span>
            <span>inactive</span>
          </div>
          <Badge variant="outline" className="text-[10px] h-5 px-1.5">
            {total} total
          </Badge>
        </div>
      </CardContent>
    </Card>
  );
}

// ── Client Summary Banner ─────────────────────────────────────────────────────

function ClientSummaryBanner({ projects, clientName }: { projects: ProjectStats[]; clientName: string }) {
  const logo = projects[0]?.clientLogoUrl;
  const totals = projects.reduce(
    (acc, p) => {
      acc.synthetic += p.monitors.synthetic;
      acc.api += p.monitors.api;
      acc.batch += p.monitors.batch;
      acc.sql += p.monitors.sql;
      acc.active += p.status.active;
      acc.inactive += p.status.inactive;
      return acc;
    },
    { synthetic: 0, api: 0, batch: 0, sql: 0, active: 0, inactive: 0 }
  );
  const total = totals.synthetic + totals.api + totals.batch + totals.sql;

  return (
    <Card className="bg-gradient-to-br from-primary/5 to-primary/10 border-primary/20">
      <CardContent className="py-4 px-5">
        <div className="flex items-center gap-4 flex-wrap">
          <ClientAvatar name={clientName} logoUrl={logo} size="md" />
          <div className="flex-1 min-w-0">
            <p className="font-bold text-base">{clientName}</p>
            <p className="text-xs text-muted-foreground">{projects.length} project{projects.length !== 1 ? "s" : ""}</p>
          </div>
          <div className="flex items-center gap-5 flex-wrap">
            {totals.synthetic > 0 && (
              <div className="text-center">
                <p className="text-lg font-bold tabular-nums text-green-600">{totals.synthetic}</p>
                <p className="text-[10px] text-muted-foreground">Synthetic</p>
              </div>
            )}
            {totals.api > 0 && (
              <div className="text-center">
                <p className="text-lg font-bold tabular-nums text-blue-600">{totals.api}</p>
                <p className="text-[10px] text-muted-foreground">API</p>
              </div>
            )}
            {totals.batch > 0 && (
              <div className="text-center">
                <p className="text-lg font-bold tabular-nums text-purple-600">{totals.batch}</p>
                <p className="text-[10px] text-muted-foreground">Batch</p>
              </div>
            )}
            {totals.sql > 0 && (
              <div className="text-center">
                <p className="text-lg font-bold tabular-nums text-orange-600">{totals.sql}</p>
                <p className="text-[10px] text-muted-foreground">SQL</p>
              </div>
            )}
            <Separator orientation="vertical" className="h-8" />
            <div className="text-center">
              <p className="text-lg font-bold tabular-nums">{total}</p>
              <p className="text-[10px] text-muted-foreground">Total</p>
            </div>
            <div className="text-center">
              <p className="text-lg font-bold tabular-nums text-green-600">{totals.active}</p>
              <p className="text-[10px] text-muted-foreground">Active</p>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ── Main Dashboard ────────────────────────────────────────────────────────────

export default function Dashboard() {
  const { toast } = useToast();
  const { settings } = useAppSettings();
  const { selectedClient } = useClientContext();
  const [schedulerPaused, setSchedulerPaused] = useState(false);

  const { data: overview, isLoading } = useQuery<OverviewResponse>({
    queryKey: ["/api/overview", selectedClient],
    queryFn: async () => {
      const url = selectedClient !== "all"
        ? `/api/overview?clientName=${encodeURIComponent(selectedClient)}`
        : "/api/overview";
      const res = await fetch(url);
      if (!res.ok) throw new Error("Failed to fetch overview");
      return res.json();
    },
    staleTime: 30_000,
  });

  const { data: schedulerStatus } = useQuery<{ paused: boolean }>({
    queryKey: ["/api/scheduler/status"],
  });

  const toggleSchedulerMutation = useMutation({
    mutationFn: async () => {
      const paused = schedulerStatus?.paused ?? false;
      const res = await apiRequest("POST", paused ? "/api/scheduler/resume" : "/api/scheduler/pause");
      return res.json();
    },
    onSuccess: (data) => {
      setSchedulerPaused(data.paused);
      queryClient.invalidateQueries({ queryKey: ["/api/scheduler/status"] });
      toast({
        title: data.paused ? "Scheduler paused" : "Scheduler resumed",
      });
    },
  });

  const projects = overview?.projects ?? [];

  // Group by client (needed for "all" view)
  const byClient: Record<string, ProjectStats[]> = {};
  for (const p of projects) {
    if (!byClient[p.clientName]) byClient[p.clientName] = [];
    byClient[p.clientName].push(p);
  }
  const clientNames = Object.keys(byClient).sort();

  // Global totals for top metric strip
  const globalTotals = projects.reduce(
    (acc, p) => {
      acc.synthetic += p.monitors.synthetic;
      acc.api += p.monitors.api;
      acc.batch += p.monitors.batch;
      acc.sql += p.monitors.sql;
      acc.active += p.status.active;
      acc.inactive += p.status.inactive;
      return acc;
    },
    { synthetic: 0, api: 0, batch: 0, sql: 0, active: 0, inactive: 0 }
  );

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2" data-testid="text-page-title">
            <LayoutGrid className="h-6 w-6" />
            Overview
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {selectedClient === "all"
              ? "Monitoring health across all clients and projects"
              : `Monitoring health for ${selectedClient}`}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => toggleSchedulerMutation.mutate()}
          disabled={toggleSchedulerMutation.isPending}
          data-testid="button-toggle-scheduler"
        >
          {schedulerStatus?.paused ? (
            <><PlayCircle className="h-4 w-4 mr-2" />Resume Scheduler</>
          ) : (
            <><PauseCircle className="h-4 w-4 mr-2" />Pause Scheduler</>
          )}
        </Button>
      </div>

      {/* Global metric strip */}
      {!isLoading && projects.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
          {[
            { label: "Synthetic", count: globalTotals.synthetic, icon: Workflow, color: "text-green-600", href: "/flows" },
            { label: "API", count: globalTotals.api, icon: Globe, color: "text-blue-600", href: "/api-monitors" },
            { label: "Batch", count: globalTotals.batch, icon: Timer, color: "text-purple-600", href: "/batch-monitors" },
            { label: "SQL", count: globalTotals.sql, icon: Database, color: "text-orange-600", href: "/sql-jobs" },
            { label: "Active", count: globalTotals.active, icon: CheckCircle, color: "text-green-600", href: "/" },
            { label: "Inactive", count: globalTotals.inactive, icon: XCircle, color: "text-muted-foreground", href: "/" },
          ].map(({ label, count, icon: Icon, color, href }) => (
            <Link key={label} href={href}>
              <Card className="cursor-pointer hover:shadow-sm transition-shadow">
                <CardContent className="py-3 px-4 flex items-center gap-3">
                  <Icon className={`h-4 w-4 shrink-0 ${color}`} />
                  <div>
                    <p className={`text-lg font-bold tabular-nums leading-tight ${color}`}>{count}</p>
                    <p className="text-[10px] text-muted-foreground">{label}</p>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}

      {/* Loading state */}
      {isLoading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {[...Array(6)].map((_, i) => (
            <Card key={i}>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center gap-3">
                  <Skeleton className="h-7 w-7 rounded-full" />
                  <div className="flex-1 space-y-1">
                    <Skeleton className="h-3 w-3/4" />
                    <Skeleton className="h-2.5 w-1/2" />
                  </div>
                </div>
                <Skeleton className="h-px w-full" />
                <div className="space-y-1.5">
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-2/3" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Empty state */}
      {!isLoading && projects.length === 0 && (
        <Card className="border-dashed bg-muted/20">
          <CardContent className="py-16 flex flex-col items-center text-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted">
              <Activity className="h-7 w-7 text-muted-foreground" />
            </div>
            <div>
              <p className="font-semibold text-lg">No monitors configured</p>
              <p className="text-sm text-muted-foreground mt-1 max-w-sm">
                Create synthetic, API, batch, or SQL monitors to start tracking system health.
              </p>
            </div>
            <div className="flex items-center gap-3 flex-wrap justify-center">
              <Button asChild variant="default">
                <Link href="/flows/new"><Workflow className="h-4 w-4 mr-2" />New Synthetic Monitor</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/batch-monitors/new"><Timer className="h-4 w-4 mr-2" />New Batch Monitor</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Client filter: specific client — show summary banner + project cards */}
      {!isLoading && selectedClient !== "all" && projects.length > 0 && (
        <div className="space-y-4">
          <ClientSummaryBanner projects={projects} clientName={selectedClient} />
          <div className="flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Projects</h2>
            <Badge variant="secondary" className="text-xs">{projects.length}</Badge>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {projects.map((p) => (
              <ProjectCard key={`${p.clientName}::${p.projectName}`} project={p} />
            ))}
          </div>
        </div>
      )}

      {/* Client filter: all clients — group by client */}
      {!isLoading && selectedClient === "all" && projects.length > 0 && (
        <div className="space-y-8">
          {clientNames.map((client) => {
            const clientProjects = byClient[client];
            return (
              <div key={client} className="space-y-3">
                <div className="flex items-center gap-3">
                  <ClientAvatar name={client} logoUrl={clientProjects[0]?.clientLogoUrl} />
                  <div>
                    <h2 className="font-semibold text-base flex items-center gap-2">
                      <Building2 className="h-4 w-4 text-primary" />
                      {client}
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      {clientProjects.length} project{clientProjects.length !== 1 ? "s" : ""}
                      {" · "}
                      {clientProjects.reduce((s, p) => s + totalMonitors(p.monitors), 0)} monitors
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {clientProjects.map((p) => (
                    <ProjectCard key={`${p.clientName}::${p.projectName}`} project={p} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
