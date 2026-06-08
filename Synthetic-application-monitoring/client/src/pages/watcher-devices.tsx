import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Monitor, Clock, Layers, BookOpen, Copy, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";

interface WatcherDevice {
  id: string;
  deviceId: string;
  hostname: string;
  os: string;
  platform: string;
  arch: string;
  agentVersion: string;
  lastSeenAt: string;
  enabled: boolean;
  jobCount: number;
  monitoredCount: number;
  createdAt: string;
}

function timeAgo(dateStr: string): string {
  const ms = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function onlineStatus(lastSeenAt: string): boolean {
  return Date.now() - new Date(lastSeenAt).getTime() < 5 * 60_000;
}

function InlineCode({ children }: { children: string }) {
  const { toast } = useToast();
  return (
    <span
      className="font-mono text-xs bg-background border px-2 py-0.5 rounded cursor-pointer hover:bg-muted transition-colors inline-flex items-center gap-1 group"
      onClick={() => { navigator.clipboard.writeText(children); toast({ title: "Copied!" }); }}
      title="Click to copy"
    >
      {children}
      <Copy className="h-2.5 w-2.5 opacity-0 group-hover:opacity-60 transition-opacity" />
    </span>
  );
}

function InstallGuide() {
  const origin = window.location.origin;

  return (
    <Card className="bg-muted/40 border-dashed">
      <CardContent className="py-4 px-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Add a new device</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Install the watcher agent on any machine to auto-discover scheduled jobs.
            </p>
          </div>
          <Button variant="outline" size="sm" asChild className="shrink-0 gap-1.5">
            <Link href="/watcher/docs">
              <BookOpen className="h-3.5 w-3.5" />
              CLI Docs
            </Link>
          </Button>
        </div>

        <Tabs defaultValue="linux">
          <TabsList className="h-8 text-xs">
            <TabsTrigger value="linux" className="text-xs">Linux / macOS</TabsTrigger>
            <TabsTrigger value="windows" className="text-xs">Windows</TabsTrigger>
          </TabsList>

          {/* ── Linux / macOS ── */}
          <TabsContent value="linux" className="mt-3 space-y-3">
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground font-medium">Step 1 — Install</p>
              <div className="rounded-md bg-background border p-3 font-mono text-xs overflow-x-auto">
                <span className="text-muted-foreground select-none"># Requires Node 18+{"\n"}</span>
                <InlineCode>{`curl -fsSL ${origin}/install.sh | sh`}</InlineCode>
              </div>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground font-medium">Step 2 — Register</p>
              <div className="rounded-md bg-background border p-3 font-mono text-xs overflow-x-auto">
                <InlineCode>{`watcher init --server ${origin}`}</InlineCode>
              </div>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground font-medium">Step 3 — Discover jobs</p>
              <div className="rounded-md bg-background border p-3 font-mono text-xs overflow-x-auto">
                <InlineCode>watcher sync</InlineCode>
              </div>
            </div>
          </TabsContent>

          {/* ── Windows ── */}
          <TabsContent value="windows" className="mt-3 space-y-3">
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground font-medium">Step 1 — Install (PowerShell)</p>
              <div className="rounded-md bg-background border p-3 font-mono text-xs overflow-x-auto">
                <span className="text-muted-foreground select-none"># Requires Node 18+, run in PowerShell{"\n"}</span>
                <InlineCode>{`iwr -useb ${origin}/install.ps1 | iex`}</InlineCode>
              </div>
              <p className="text-xs text-muted-foreground">
                Installs to <code className="font-mono">%LOCALAPPDATA%\watcher\</code> and adds it to your user PATH.
                Restart your terminal after installing.
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground font-medium">Step 2 — Register (new terminal)</p>
              <div className="rounded-md bg-background border p-3 font-mono text-xs">
                <InlineCode>{`watcher init --server ${origin}`}</InlineCode>
              </div>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground font-medium">Step 3 — Discover jobs</p>
              <div className="rounded-md bg-background border p-3 font-mono text-xs">
                <InlineCode>watcher sync</InlineCode>
              </div>
            </div>
            <div className="rounded-md bg-blue-500/10 border border-blue-500/20 px-3 py-2 text-xs text-muted-foreground">
              <strong className="text-foreground">Windows note:</strong> The agent discovers jobs from{" "}
              <strong>Windows Task Scheduler</strong>. It reads all non-disabled tasks via PowerShell's{" "}
              <code className="font-mono">Get-ScheduledTask</code>. Run{" "}
              <code className="font-mono">watcher discover</code> first to preview what will be found.
            </div>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}

export default function WatcherDevicesPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [deviceToDelete, setDeviceToDelete] = useState<WatcherDevice | null>(null);

  const { data: devices = [], isLoading } = useQuery<WatcherDevice[]>({
    queryKey: ["/api/watcher/devices"],
    refetchInterval: 30_000,
  });

  const deleteMutation = useMutation({
    mutationFn: async (deviceId: string) => {
      const res = await fetch(`/api/watcher/devices/${deviceId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete device");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/watcher/devices"] });
      setDeviceToDelete(null);
      toast({ title: "Device deleted", description: "Device and all associated data removed." });
    },
    onError: () => {
      toast({ title: "Delete failed", description: "Could not delete device. Please try again.", variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <div className="p-6 space-y-4">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="h-24 rounded-lg bg-muted animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Watcher Devices</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Machines running the watcher agent — auto-discovers and monitors cron jobs and scheduled tasks.
          </p>
        </div>
        <Button variant="outline" size="sm" asChild className="gap-1.5 shrink-0">
          <Link href="/watcher/docs">
            <BookOpen className="h-3.5 w-3.5" />
            CLI Docs
          </Link>
        </Button>
      </div>

      <InstallGuide />

      {devices.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 gap-4 text-center">
            <Monitor className="h-12 w-12 text-muted-foreground/40" />
            <div>
              <p className="font-medium">No watcher devices registered yet</p>
              <p className="text-muted-foreground text-sm mt-1">
                Follow the steps above to install the agent on a machine, then run{" "}
                <code className="font-mono text-xs bg-muted px-1 rounded">watcher sync</code>.
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3">
          {devices.map((d) => {
            const online = onlineStatus(d.lastSeenAt);
            return (
              <Card key={d.id} className="hover:shadow-sm transition-shadow">
                <CardContent className="flex items-center gap-4 py-4 px-5">
                  <div className="relative">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                      <Monitor className="h-5 w-5 text-primary" />
                    </div>
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-background ${
                        online ? "bg-green-500" : "bg-muted-foreground/40"
                      }`}
                    />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Link
                        href={`/watcher/devices/${d.deviceId}`}
                        className="font-medium hover:underline truncate"
                      >
                        {d.hostname}
                      </Link>
                      <Badge variant="outline" className="text-xs gap-1">
                        {d.os} · {d.arch}
                      </Badge>
                      <Badge variant={d.enabled ? "outline" : "secondary"} className="text-xs">
                        {d.enabled ? "Enabled" : "Disabled"}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {online ? "Online" : `Last seen ${timeAgo(d.lastSeenAt)}`}
                      </span>
                      <span className="text-muted-foreground/60">·</span>
                      <span className="flex items-center gap-1">
                        <Layers className="h-3 w-3" />
                        {d.jobCount} job{d.jobCount !== 1 ? "s" : ""}
                        {d.monitoredCount > 0 && `, ${d.monitoredCount} monitored`}
                      </span>
                      <span className="text-muted-foreground/60">·</span>
                      <span>v{d.agentVersion}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button variant="outline" size="sm" asChild>
                      <Link href={`/watcher/devices/${d.deviceId}`}>View Jobs</Link>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive hover:bg-destructive/10"
                      onClick={() => setDeviceToDelete(d)}
                      title="Delete device"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* ── Delete confirmation dialog ── */}
      <AlertDialog
        open={!!deviceToDelete}
        onOpenChange={(open) => { if (!open) setDeviceToDelete(null); }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{deviceToDelete?.hostname}"?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>This will permanently remove:</p>
                <ul className="list-disc pl-5 space-y-1 text-sm">
                  <li>
                    All <strong>{deviceToDelete?.jobCount ?? 0}</strong> discovered job
                    {(deviceToDelete?.jobCount ?? 0) !== 1 ? "s" : ""}
                  </li>
                  {(deviceToDelete?.monitoredCount ?? 0) > 0 && (
                    <li>
                      <strong>{deviceToDelete!.monitoredCount}</strong> active batch monitor
                      {deviceToDelete!.monitoredCount !== 1 ? "s" : ""} and their full execution
                      history
                    </li>
                  )}
                </ul>
                <p className="font-medium text-destructive">This action cannot be undone.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deviceToDelete && deleteMutation.mutate(deviceToDelete.deviceId)}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete Device"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
