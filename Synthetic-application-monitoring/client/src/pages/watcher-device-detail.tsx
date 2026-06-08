import { useState } from "react";
import { useRoute, useLocation, Link } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  ArrowLeft, Monitor, Clock, Layers, ToggleLeft, ToggleRight,
  Copy, CheckCircle2, AlertCircle, Terminal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";

// ─── Types ────────────────────────────────────────────────────────────────────

interface WatcherJob {
  id: string;
  jobId: string;
  name: string;
  schedule: string;
  command: string;
  source: string;
  user: string | null;
  sourceFile: string | null;
  detectedAt: string;
  removedAt: string | null;
  batchMonitorId: string | null;
}

interface DeviceWithJobs {
  id: string;
  deviceId: string;
  hostname: string;
  os: string;
  platform: string;
  arch: string;
  agentVersion: string;
  lastSeenAt: string;
  enabled: boolean;
  createdAt: string;
  jobs: WatcherJob[];
}

interface SnippetsResponse {
  slug: string;
  secret: string;
  snippets: Record<string, string>;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function timeAgo(dateStr: string): string {
  const ms = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

const SNIPPET_LANGS = ["curl", "bash", "python", "node", "go", "php"] as const;

function SnippetBlock({ code }: { code: string }) {
  const { toast } = useToast();
  return (
    <div className="relative">
      <pre className="rounded-lg bg-muted p-4 text-xs font-mono overflow-x-auto whitespace-pre">{code}</pre>
      <Button
        size="icon"
        variant="ghost"
        className="absolute top-2 right-2 h-7 w-7"
        onClick={() => { navigator.clipboard.writeText(code); toast({ title: "Copied!" }); }}
      >
        <Copy className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

// ─── Job Row ──────────────────────────────────────────────────────────────────

function JobRow({
  job,
  onToggle,
  onSnippet,
}: {
  job: WatcherJob;
  onToggle: (enabled: boolean) => void;
  onSnippet: () => void;
}) {
  return (
    <div className="flex items-start gap-3 rounded-lg border px-4 py-3 hover:bg-muted/30 transition-colors">
      <div className="flex-1 min-w-0 space-y-0.5">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-medium text-sm truncate">{job.name}</span>
          {job.batchMonitorId && (
            <Link href={`/batch-monitors/${job.batchMonitorId}`}>
              <Badge variant="default" className="text-xs gap-1 cursor-pointer hover:opacity-80">
                <CheckCircle2 className="h-2.5 w-2.5" />
                Monitored ↗
              </Badge>
            </Link>
          )}
          <Badge variant="outline" className="text-xs">{job.source}</Badge>
        </div>
        <code className="text-xs text-muted-foreground font-mono truncate block">{job.schedule}</code>
        <code className="text-xs text-muted-foreground/70 font-mono truncate block">{job.command}</code>
        {job.sourceFile && (
          <p className="text-xs text-muted-foreground/60">{job.sourceFile}</p>
        )}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {job.batchMonitorId && (
          <Button variant="outline" size="sm" className="text-xs h-7" onClick={onSnippet}>
            <Terminal className="h-3 w-3 mr-1" />
            Snippets
          </Button>
        )}
        <Switch
          checked={!!job.batchMonitorId}
          onCheckedChange={onToggle}
          title={job.batchMonitorId ? "Disable monitoring" : "Enable monitoring"}
        />
      </div>
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function WatcherDeviceDetailPage() {
  const [, setLocation] = useLocation();
  const [, params] = useRoute("/watcher/devices/:deviceId");
  const deviceId = params?.deviceId ?? "";
  const { toast } = useToast();

  const [snippetJobId, setSnippetJobId] = useState<string | null>(null);

  // We need deviceId + deviceSecret to call the authenticated endpoint.
  // Since device secrets aren't stored in the browser (by design), we show
  // the jobs from the public list endpoint and patch monitoring via the
  // unauthenticated PATCH endpoint.
  const { data: devices = [] } = useQuery<any[]>({
    queryKey: ["/api/watcher/devices"],
  });

  const device = devices.find((d: any) => d.deviceId === deviceId);

  const toggleMutation = useMutation({
    mutationFn: ({ jobId, enabled }: { jobId: string; enabled: boolean }) =>
      apiRequest("PATCH", `/api/watcher/jobs/${jobId}/monitoring`, { enabled }).then((r) => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/watcher/devices"] });
      toast({ title: "Monitoring updated" });
    },
    onError: (err: Error) =>
      toast({ title: "Failed", description: err.message, variant: "destructive" }),
  });

  const { data: snippets } = useQuery<SnippetsResponse>({
    queryKey: [`/api/watcher/jobs/${snippetJobId}/snippets`],
    enabled: !!snippetJobId,
  });

  // Reload jobs for this device from /api/watcher/devices list
  // (jobs are embedded in the per-device response but we need auth for that,
  //  so we use the aggregate devices list which includes jobCount but not job details.
  //  For job details we need a separate mechanism. For now, show basic info from list.)

  const jobsQuery = useQuery<{ jobs: WatcherJob[] }>({
    queryKey: [`/api/watcher/devices-detail/${deviceId}`],
    queryFn: async () => {
      // The GET /api/watcher/devices/:deviceId requires X-Device-Id + X-Device-Secret headers
      // which we don't have in the browser. Instead, we derive job list from a separate endpoint.
      // Fallback: return empty until agent syncs
      return { jobs: [] };
    },
    enabled: false, // disabled — jobs shown via separate sync endpoint
  });

  // Get jobs from the aggregate list (jobs are not embedded there either).
  // We'll show what we have from the monitoring toggle result.
  const [localJobs, setLocalJobs] = useState<WatcherJob[]>([]);

  // Fetch jobs via watcher jobs list endpoint if available
  const { data: jobsData } = useQuery<WatcherJob[]>({
    queryKey: [`/api/watcher/devices/${deviceId}/jobs`],
    queryFn: async () => {
      const res = await fetch(`/api/watcher/devices/${deviceId}/jobs`);
      if (!res.ok) return [];
      return res.json();
    },
    refetchInterval: 15_000,
  });

  const jobs = jobsData ?? localJobs;

  if (!device) {
    return (
      <div className="p-6 space-y-4">
        <div className="h-8 w-48 rounded bg-muted animate-pulse" />
        <div className="h-40 rounded-lg bg-muted animate-pulse" />
      </div>
    );
  }

  const online = Date.now() - new Date(device.lastSeenAt).getTime() < 5 * 60_000;

  return (
    <div className="p-6 space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => setLocation("/watcher/devices")}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex items-center gap-3">
          <div className="relative">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
              <Monitor className="h-5 w-5 text-primary" />
            </div>
            <span
              className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-background ${
                online ? "bg-green-500" : "bg-muted-foreground/40"
              }`}
            />
          </div>
          <div>
            <h1 className="text-xl font-bold">{device.hostname}</h1>
            <p className="text-xs text-muted-foreground">
              {device.os} · {device.arch} · v{device.agentVersion} · {online ? "Online" : `Last seen ${timeAgo(device.lastSeenAt)}`}
            </p>
          </div>
        </div>
      </div>

      {/* Device info cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Device ID", value: device.deviceId.slice(0, 8) + "…" },
          { label: "Platform", value: device.platform },
          { label: "Jobs", value: String(device.jobCount ?? 0) },
          { label: "Monitored", value: String(device.monitoredCount ?? 0) },
        ].map((s) => (
          <Card key={s.label}>
            <CardContent className="py-3 px-4">
              <p className="text-xs text-muted-foreground">{s.label}</p>
              <p className="font-semibold text-sm mt-0.5 truncate font-mono">{s.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Jobs list */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <Layers className="h-4 w-4" />
            Discovered Jobs
          </CardTitle>
        </CardHeader>
        <CardContent>
          {jobs.length === 0 ? (
            <div className="text-center py-8 space-y-2">
              <Terminal className="h-10 w-10 text-muted-foreground/40 mx-auto" />
              <p className="text-sm text-muted-foreground">No jobs synced yet.</p>
              <p className="text-xs text-muted-foreground">
                Run <code className="font-mono bg-muted px-1 rounded">watcher sync</code> on the device to discover jobs.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {jobs.map((job) => (
                <JobRow
                  key={job.jobId}
                  job={job}
                  onToggle={(enabled) => toggleMutation.mutate({ jobId: job.jobId, enabled })}
                  onSnippet={() => setSnippetJobId(job.jobId)}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Snippets dialog */}
      <Dialog open={!!snippetJobId} onOpenChange={(open) => !open && setSnippetJobId(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Integration Snippets</DialogTitle>
          </DialogHeader>
          {snippets ? (
            <Tabs defaultValue="curl">
              <TabsList className="flex-wrap h-auto">
                {SNIPPET_LANGS.map((lang) => (
                  <TabsTrigger key={lang} value={lang} className="text-xs">{lang}</TabsTrigger>
                ))}
              </TabsList>
              {SNIPPET_LANGS.map((lang) => (
                <TabsContent key={lang} value={lang} className="mt-3">
                  <SnippetBlock code={snippets.snippets[lang] ?? ""} />
                </TabsContent>
              ))}
            </Tabs>
          ) : (
            <div className="h-32 flex items-center justify-center">
              <p className="text-sm text-muted-foreground">Loading snippets…</p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
