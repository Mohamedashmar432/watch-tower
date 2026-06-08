import { useState, useRef, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  LayoutDashboard, Calendar, Monitor, Archive, Bell, Server,
  CheckCircle2, XCircle, Loader2, RefreshCw, Play, PauseCircle,
  PlayCircle, Plus, Trash2, Mail, Globe, Shield, Clock, Save,
  Info, AlertTriangle, ChevronRight, Zap, Database, HardDrive,
  SlidersHorizontal, Settings2, Users, Pencil,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useAppSettings, DEFAULT_SETTINGS, type AppSettings, type AlertChannel } from "@/hooks/use-app-settings";
import { apiRequest, queryClient } from "@/lib/queryClient";

// ── Sub-components ─────────────────────────────────────────────────────────────

function SettingPreset<T extends string | number>({
  value,
  current,
  label,
  onClick,
}: {
  value: T;
  current: T;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
        current === value
          ? "bg-primary text-primary-foreground border-primary shadow-sm"
          : "bg-background border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"
      }`}
    >
      {label}
    </button>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
      {children}
    </p>
  );
}

function FieldRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-6 py-4 border-b last:border-0">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{label}</p>
        {hint && <p className="text-xs text-muted-foreground mt-0.5">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function SaveButton({
  onClick,
  isPending,
  saved,
}: {
  onClick: () => void;
  isPending: boolean;
  saved: boolean;
}) {
  return (
    <Button
      type="button"
      onClick={onClick}
      disabled={isPending}
      size="sm"
      className={`gap-2 transition-all ${saved ? "bg-green-600 hover:bg-green-700" : ""}`}
    >
      {isPending ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : saved ? (
        <CheckCircle2 className="h-3.5 w-3.5" />
      ) : (
        <Save className="h-3.5 w-3.5" />
      )}
      {saved ? "Saved" : "Save Changes"}
    </Button>
  );
}

// ── Nav sections ───────────────────────────────────────────────────────────────

const SECTIONS = [
  { id: "general",        label: "General",           icon: LayoutDashboard },
  { id: "scheduler",      label: "Scheduler",          icon: Calendar },
  { id: "monitors",       label: "Synthetic Monitors", icon: Monitor },
  { id: "retention",      label: "Retention",          icon: Archive },
  { id: "alerts",         label: "Alerts",             icon: Bell },
  { id: "clients",        label: "Clients",            icon: Users },
  { id: "infrastructure", label: "Infrastructure",     icon: Server },
] as const;

type SectionId = typeof SECTIONS[number]["id"];

// ── Main page ──────────────────────────────────────────────────────────────────

export default function SettingsPage() {
  const { toast } = useToast();
  const { settings, updateSettings } = useAppSettings();
  const [activeSection, setActiveSection] = useState<SectionId>("general");
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  // Local draft states per section (so editing one doesn't affect others)
  const [generalDraft, setGeneralDraft] = useState(settings.dashboard);
  const [monitorDraft, setMonitorDraft] = useState(settings.syntheticMonitors);
  const [retentionDraft, setRetentionDraft] = useState(settings.retention);
  const [alertDraft, setAlertDraft] = useState(settings.alerts);
  const [pendingSection, setPendingSection] = useState<string | null>(null);
  const [savedSection, setSavedSection] = useState<string | null>(null);

  // Sync drafts when settings load
  useEffect(() => {
    setGeneralDraft(settings.dashboard);
    setMonitorDraft(settings.syntheticMonitors);
    setRetentionDraft(settings.retention);
    setAlertDraft(settings.alerts);
  }, [settings]);

  // Scheduler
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
      queryClient.invalidateQueries({ queryKey: ["/api/scheduler/status"] });
      toast({ title: data.paused ? "Scheduler paused" : "Scheduler resumed" });
    },
  });
  const runAllMutation = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/run/all")).json(),
    onSuccess: (data) => toast({ title: `Started ${data.count} flow executions` }),
    onError: () => toast({ title: "Failed to run flows", variant: "destructive" }),
  });

  // Retention
  const { data: retentionConfig } = useQuery<{
    retentionDays: number;
    cleanupIntervalHours: number;
  }>({
    queryKey: ["/api/retention/config"],
  });
  const [cleanupResult, setCleanupResult] = useState<{
    executionsDeleted: number;
    screenshotsDeleted: number;
  } | null>(null);
  const runCleanupMutation = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/retention/run")).json(),
    onSuccess: (data) => {
      setCleanupResult(data);
      toast({ title: "Cleanup complete", description: `${data.executionsDeleted} executions deleted` });
    },
    onError: () => toast({ title: "Cleanup failed", variant: "destructive" }),
  });

  // Azure Blob test
  const [azureStatus, setAzureStatus] = useState<"unknown" | "ok" | "error">("unknown");
  const [azureTesting, setAzureTesting] = useState(false);
  async function testAzure() {
    setAzureTesting(true);
    try {
      const res = await apiRequest("GET", "/api/minio/test");
      const data = await res.json();
      setAzureStatus(data.connected ? "ok" : "error");
    } catch {
      setAzureStatus("error");
    } finally {
      setAzureTesting(false);
    }
  }

  // Scroll-spy
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveSection(entry.target.id as SectionId);
          }
        }
      },
      { rootMargin: "-20% 0px -70% 0px", threshold: 0 }
    );
    Object.values(sectionRefs.current).forEach((el) => el && observer.observe(el));
    return () => observer.disconnect();
  }, []);

  function scrollTo(id: string) {
    sectionRefs.current[id]?.scrollIntoView({ behavior: "smooth", block: "start" });
    setActiveSection(id as SectionId);
  }

  async function save(section: string, payload: Record<string, any>) {
    setPendingSection(section);
    try {
      await updateSettings(payload);
      setSavedSection(section);
      toast({ title: "Settings saved" });
      setTimeout(() => setSavedSection(null), 2500);
    } catch {
      toast({ title: "Failed to save", variant: "destructive" });
    } finally {
      setPendingSection(null);
    }
  }

  // Project overrides helpers
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectDays, setNewProjectDays] = useState(30);

  function addProjectOverride() {
    if (!newProjectName.trim()) return;
    setRetentionDraft((d) => ({
      ...d,
      projectOverrides: { ...d.projectOverrides, [newProjectName.trim()]: newProjectDays },
    }));
    setNewProjectName("");
    setNewProjectDays(30);
  }

  function removeProjectOverride(key: string) {
    setRetentionDraft((d) => {
      const next = { ...d.projectOverrides };
      delete next[key];
      return { ...d, projectOverrides: next };
    });
  }

  // Alert channel helpers
  function addAlertChannel(type: "email" | "webhook") {
    setAlertDraft((d) => ({
      ...d,
      globalChannels: [...d.globalChannels, { type, recipient: "" }],
    }));
  }

  function updateAlertChannel(i: number, recipient: string) {
    setAlertDraft((d) => {
      const ch = [...d.globalChannels];
      ch[i] = { ...ch[i], recipient };
      return { ...d, globalChannels: ch };
    });
  }

  function removeAlertChannel(i: number) {
    setAlertDraft((d) => ({
      ...d,
      globalChannels: d.globalChannels.filter((_, j) => j !== i),
    }));
  }

  // ── Clients ─────────────────────────────────────────────────────────────────
  const { data: clients = [] } = useQuery<{ id: string; name: string; logoUrl?: string; createdAt: string }[]>({
    queryKey: ["/api/clients"],
    staleTime: 30_000,
  });
  const [newClientName, setNewClientName] = useState("");
  const [newClientLogoUrl, setNewClientLogoUrl] = useState("");
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [editingClientName, setEditingClientName] = useState("");
  const [editingClientLogoUrl, setEditingClientLogoUrl] = useState("");

  const createClientMutation = useMutation({
    mutationFn: async ({ name, logoUrl }: { name: string; logoUrl?: string }) =>
      (await apiRequest("POST", "/api/clients", { name, logoUrl: logoUrl || undefined })).json(),
    onSuccess: () => {
      setNewClientName("");
      setNewClientLogoUrl("");
      queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
      toast({ title: "Client created" });
    },
    onError: (err: any) => toast({ title: err.message || "Failed to create client", variant: "destructive" }),
  });

  const updateClientMutation = useMutation({
    mutationFn: async ({ id, name, logoUrl }: { id: string; name: string; logoUrl?: string }) =>
      (await apiRequest("PATCH", `/api/clients/${id}`, { name, logoUrl: logoUrl ?? null })).json(),
    onSuccess: () => {
      setEditingClientId(null);
      queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
      toast({ title: "Client updated" });
    },
    onError: (err: any) => toast({ title: err.message || "Failed to update client", variant: "destructive" }),
  });

  const deleteClientMutation = useMutation({
    mutationFn: async (id: string) => (await apiRequest("DELETE", `/api/clients/${id}`)).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
      toast({ title: "Client deleted" });
    },
    onError: () => toast({ title: "Failed to delete client", variant: "destructive" }),
  });

  // Helpers to pick logo from file (converts to data URL for local storage)
  function handleLogoFile(file: File, setter: (url: string) => void) {
    const reader = new FileReader();
    reader.onload = (e) => setter(e.target?.result as string ?? "");
    reader.readAsDataURL(file);
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="p-6 max-w-6xl mx-auto">
      {/* Page header */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10">
            <Settings2 className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
            <p className="text-sm text-muted-foreground">
              Configure your Watch Tower observability platform
            </p>
          </div>
        </div>
      </div>

      <div className="flex gap-8">
        {/* Left nav */}
        <aside className="w-52 shrink-0">
          <nav className="sticky top-6 space-y-0.5">
            {SECTIONS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => scrollTo(id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-all text-left ${
                  activeSection === id
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {label}
              </button>
            ))}
          </nav>

          {/* Info card */}
          <div className="mt-6 rounded-lg border bg-muted/40 p-3">
            <p className="text-xs font-medium mb-1">Need help?</p>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Settings are persisted to your database and apply platform-wide.
            </p>
          </div>
        </aside>

        {/* Right content */}
        <div className="flex-1 space-y-10 min-w-0">

          {/* ── GENERAL ────────────────────────────────────────────────────── */}
          <section
            id="general"
            ref={(el) => { sectionRefs.current["general"] = el; }}
            className="scroll-mt-4"
          >
            <div className="flex items-start justify-between mb-5">
              <div>
                <h2 className="text-lg font-semibold flex items-center gap-2">
                  <LayoutDashboard className="h-5 w-5 text-primary" />
                  General
                </h2>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Dashboard display and refresh preferences.
                </p>
              </div>
              <SaveButton
                onClick={() => save("general", { dashboard: generalDraft })}
                isPending={pendingSection === "general"}
                saved={savedSection === "general"}
              />
            </div>

            <Card>
              <CardContent className="py-2 px-6">
                {/* Auto-refresh */}
                <FieldRow
                  label="Auto-Refresh Interval"
                  hint="How often execution data automatically refreshes across dashboards and monitor lists."
                >
                  <div className="flex items-center gap-1.5 flex-wrap justify-end">
                    {([0, 10, 15, 30, 60] as const).map((s) => (
                      <SettingPreset
                        key={s}
                        value={s}
                        current={generalDraft.autoRefreshInterval}
                        label={s === 0 ? "Off" : `${s}s`}
                        onClick={() => setGeneralDraft((d) => ({ ...d, autoRefreshInterval: s }))}
                      />
                    ))}
                  </div>
                </FieldRow>

                {/* Rows per page */}
                <FieldRow
                  label="Default Rows Per Page"
                  hint="Default number of items shown in all paginated tables."
                >
                  <div className="flex items-center gap-1.5 flex-wrap justify-end">
                    {([10, 25, 50, 100] as const).map((n) => (
                      <SettingPreset
                        key={n}
                        value={n}
                        current={generalDraft.defaultRowsPerPage}
                        label={String(n)}
                        onClick={() => setGeneralDraft((d) => ({ ...d, defaultRowsPerPage: n }))}
                      />
                    ))}
                  </div>
                </FieldRow>
              </CardContent>
            </Card>
          </section>

          {/* ── SCHEDULER ──────────────────────────────────────────────────── */}
          <section
            id="scheduler"
            ref={(el) => { sectionRefs.current["scheduler"] = el; }}
            className="scroll-mt-4"
          >
            <div className="mb-5">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <Calendar className="h-5 w-5 text-primary" />
                Execution Scheduler
              </h2>
              <p className="text-sm text-muted-foreground mt-0.5">
                Control the automated flow execution scheduler.
              </p>
            </div>

            <Card>
              <CardContent className="py-2 px-6">
                <FieldRow
                  label="Scheduler Status"
                  hint="When paused, scheduled flows won't run automatically. Manual runs still work."
                >
                  <div className="flex items-center gap-3">
                    {schedulerStatus?.paused ? (
                      <Badge variant="outline" className="text-xs text-amber-600 border-amber-300 bg-amber-50 dark:bg-amber-950/30">
                        <PauseCircle className="h-3 w-3 mr-1" />Paused
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-xs text-green-600 border-green-300 bg-green-50 dark:bg-green-950/30">
                        <PlayCircle className="h-3 w-3 mr-1" />Running
                      </Badge>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => toggleSchedulerMutation.mutate()}
                      disabled={toggleSchedulerMutation.isPending}
                      className="h-7 text-xs gap-1.5"
                    >
                      {toggleSchedulerMutation.isPending ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : schedulerStatus?.paused ? (
                        <PlayCircle className="h-3 w-3" />
                      ) : (
                        <PauseCircle className="h-3 w-3" />
                      )}
                      {schedulerStatus?.paused ? "Resume" : "Pause"}
                    </Button>
                  </div>
                </FieldRow>

                <FieldRow
                  label="Run All Flows Now"
                  hint="Immediately trigger all active flows regardless of their schedule."
                >
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => runAllMutation.mutate()}
                    disabled={runAllMutation.isPending}
                    className="h-7 text-xs gap-1.5"
                  >
                    {runAllMutation.isPending ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Play className="h-3 w-3" />
                    )}
                    Run All Flows
                  </Button>
                </FieldRow>
              </CardContent>
            </Card>
          </section>

          {/* ── SYNTHETIC MONITORS ─────────────────────────────────────────── */}
          <section
            id="monitors"
            ref={(el) => { sectionRefs.current["monitors"] = el; }}
            className="scroll-mt-4"
          >
            <div className="flex items-start justify-between mb-5">
              <div>
                <h2 className="text-lg font-semibold flex items-center gap-2">
                  <Monitor className="h-5 w-5 text-primary" />
                  Synthetic Monitors
                </h2>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Default settings applied to new browser-based monitors.
                </p>
              </div>
              <SaveButton
                onClick={() => save("monitors", { syntheticMonitors: monitorDraft })}
                isPending={pendingSection === "monitors"}
                saved={savedSection === "monitors"}
              />
            </div>

            <Card>
              <CardContent className="py-2 px-6">
                {/* Default browser */}
                <FieldRow
                  label="Default Browser"
                  hint="Playwright browser engine used for new synthetic monitors."
                >
                  <div className="flex items-center gap-1.5">
                    {(["chromium", "firefox", "webkit"] as const).map((b) => (
                      <SettingPreset
                        key={b}
                        value={b}
                        current={monitorDraft.defaultBrowser}
                        label={b.charAt(0).toUpperCase() + b.slice(1)}
                        onClick={() => setMonitorDraft((d) => ({ ...d, defaultBrowser: b }))}
                      />
                    ))}
                  </div>
                </FieldRow>

                {/* Default timeout */}
                <FieldRow
                  label="Default Step Timeout"
                  hint="Maximum time to wait for each step to complete before marking it as failed."
                >
                  <div className="flex items-center gap-3 flex-wrap justify-end">
                    <div className="flex gap-1.5">
                      {([10000, 30000, 60000, 120000] as const).map((ms) => (
                        <SettingPreset
                          key={ms}
                          value={ms}
                          current={monitorDraft.defaultTimeout}
                          label={ms >= 60000 ? `${ms / 60000}m` : `${ms / 1000}s`}
                          onClick={() => setMonitorDraft((d) => ({ ...d, defaultTimeout: ms }))}
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Input
                        type="number"
                        min={1000}
                        step={1000}
                        value={monitorDraft.defaultTimeout}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          if (!isNaN(v) && v >= 1000)
                            setMonitorDraft((d) => ({ ...d, defaultTimeout: v }));
                        }}
                        className="w-24 h-7 text-xs font-mono"
                      />
                      <span className="text-xs text-muted-foreground">ms</span>
                    </div>
                  </div>
                </FieldRow>

                {/* Parallel execution */}
                <FieldRow
                  label="Parallel Execution"
                  hint="Allow multiple browser instances to run simultaneously for the same flow."
                >
                  <Switch
                    checked={monitorDraft.parallelEnabled}
                    onCheckedChange={(v) => setMonitorDraft((d) => ({ ...d, parallelEnabled: v }))}
                  />
                </FieldRow>

                {/* Screenshot on failure */}
                <FieldRow
                  label="Screenshot on Failure"
                  hint="Automatically capture a screenshot when a step fails to aid debugging."
                >
                  <Switch
                    checked={monitorDraft.screenshotOnFailure}
                    onCheckedChange={(v) => setMonitorDraft((d) => ({ ...d, screenshotOnFailure: v }))}
                  />
                </FieldRow>
              </CardContent>
            </Card>
          </section>

          {/* ── RETENTION ──────────────────────────────────────────────────── */}
          <section
            id="retention"
            ref={(el) => { sectionRefs.current["retention"] = el; }}
            className="scroll-mt-4"
          >
            <div className="flex items-start justify-between mb-5">
              <div>
                <h2 className="text-lg font-semibold flex items-center gap-2">
                  <Archive className="h-5 w-5 text-primary" />
                  Screenshot Retention
                </h2>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Control how long execution records and screenshots are kept.
                </p>
              </div>
              <SaveButton
                onClick={() => save("retention", { retention: retentionDraft })}
                isPending={pendingSection === "retention"}
                saved={savedSection === "retention"}
              />
            </div>

            <div className="space-y-4">
              <Card>
                <CardHeader className="pb-3 pt-5 px-6">
                  <CardTitle className="text-sm font-semibold flex items-center gap-2">
                    <HardDrive className="h-4 w-4 text-primary" />
                    Global Retention Period
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Executions and screenshots older than this are automatically deleted.
                    {retentionConfig && (
                      <span className="ml-1 text-muted-foreground">
                        (System env: {retentionConfig.retentionDays}d — overridden here if different)
                      </span>
                    )}
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-6 pb-5 space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {([7, 14, 30, 60, 90, 180] as const).map((d) => (
                      <SettingPreset
                        key={d}
                        value={d}
                        current={retentionDraft.defaultDays}
                        label={d >= 30 ? (d % 30 === 0 ? `${d / 30}mo` : `${d}d`) : `${d}d`}
                        onClick={() => setRetentionDraft((r) => ({ ...r, defaultDays: d }))}
                      />
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={1}
                      value={retentionDraft.defaultDays}
                      onChange={(e) => {
                        const v = parseInt(e.target.value, 10);
                        if (!isNaN(v) && v >= 1)
                          setRetentionDraft((r) => ({ ...r, defaultDays: v }));
                      }}
                      className="w-20 h-7 text-xs font-mono"
                    />
                    <span className="text-xs text-muted-foreground">
                      days — deletes data older than <strong>{retentionDraft.defaultDays}</strong> day{retentionDraft.defaultDays !== 1 ? "s" : ""}
                    </span>
                  </div>
                </CardContent>
              </Card>

              {/* Per-project overrides */}
              <Card>
                <CardHeader className="pb-3 pt-5 px-6">
                  <CardTitle className="text-sm font-semibold flex items-center gap-2">
                    <SlidersHorizontal className="h-4 w-4 text-primary" />
                    Per-Project Retention Overrides
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Override the global retention period for specific projects. Useful for critical projects that need longer history.
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-6 pb-5 space-y-3">
                  {/* Existing overrides */}
                  {Object.entries(retentionDraft.projectOverrides).length === 0 ? (
                    <p className="text-xs text-muted-foreground italic">No project-specific overrides configured.</p>
                  ) : (
                    <div className="space-y-2">
                      {Object.entries(retentionDraft.projectOverrides).map(([project, days]) => (
                        <div key={project} className="flex items-center gap-3 p-2.5 rounded-lg border bg-muted/30">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium truncate">{project}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Input
                              type="number"
                              min={1}
                              value={days}
                              onChange={(e) => {
                                const v = parseInt(e.target.value, 10);
                                if (!isNaN(v) && v >= 1) {
                                  setRetentionDraft((r) => ({
                                    ...r,
                                    projectOverrides: { ...r.projectOverrides, [project]: v },
                                  }));
                                }
                              }}
                              className="w-16 h-7 text-xs font-mono"
                            />
                            <span className="text-xs text-muted-foreground shrink-0">days</span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-muted-foreground hover:text-destructive"
                              onClick={() => removeProjectOverride(project)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Add new override */}
                  <div className="flex items-center gap-2 pt-1">
                    <Input
                      placeholder="Project name…"
                      value={newProjectName}
                      onChange={(e) => setNewProjectName(e.target.value)}
                      className="h-7 text-xs flex-1"
                    />
                    <Input
                      type="number"
                      min={1}
                      value={newProjectDays}
                      onChange={(e) => setNewProjectDays(parseInt(e.target.value, 10) || 30)}
                      className="w-16 h-7 text-xs font-mono"
                    />
                    <span className="text-xs text-muted-foreground shrink-0">days</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs gap-1 shrink-0"
                      onClick={addProjectOverride}
                      disabled={!newProjectName.trim()}
                    >
                      <Plus className="h-3 w-3" />
                      Add
                    </Button>
                  </div>
                </CardContent>
              </Card>

              {/* Manual cleanup */}
              <Card>
                <CardHeader className="pb-3 pt-5 px-6">
                  <CardTitle className="text-sm font-semibold flex items-center gap-2">
                    <RefreshCw className="h-4 w-4 text-primary" />
                    Manual Cleanup
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Trigger a cleanup run immediately. Removes executions and screenshots beyond the retention period.
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-6 pb-5">
                  <div className="flex items-center gap-4 flex-wrap">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-2"
                      onClick={() => runCleanupMutation.mutate()}
                      disabled={runCleanupMutation.isPending}
                    >
                      {runCleanupMutation.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      Run Cleanup Now
                    </Button>
                    {cleanupResult && (
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <CheckCircle2 className="h-3.5 w-3.5 text-green-500" />
                        Last run: {cleanupResult.executionsDeleted} execution{cleanupResult.executionsDeleted !== 1 ? "s" : ""} and{" "}
                        {cleanupResult.screenshotsDeleted} screenshot{cleanupResult.screenshotsDeleted !== 1 ? "s" : ""} deleted.
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            </div>
          </section>

          {/* ── ALERTS ─────────────────────────────────────────────────────── */}
          <section
            id="alerts"
            ref={(el) => { sectionRefs.current["alerts"] = el; }}
            className="scroll-mt-4"
          >
            <div className="flex items-start justify-between mb-5">
              <div>
                <h2 className="text-lg font-semibold flex items-center gap-2">
                  <Bell className="h-5 w-5 text-primary" />
                  Global Alerts
                </h2>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Platform-wide recipients that receive alerts from all monitors.
                </p>
              </div>
              <SaveButton
                onClick={() => save("alerts", { alerts: alertDraft })}
                isPending={pendingSection === "alerts"}
                saved={savedSection === "alerts"}
              />
            </div>

            <Card>
              <CardContent className="py-4 px-6 space-y-3">
                {alertDraft.globalChannels.length === 0 ? (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
                    <Info className="h-4 w-4" />
                    No global alert channels. Per-monitor channels still apply.
                  </div>
                ) : (
                  alertDraft.globalChannels.map((ch, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <div className="flex items-center gap-1.5 w-22 shrink-0">
                        {ch.type === "email" ? (
                          <Mail className="h-3.5 w-3.5 text-blue-500" />
                        ) : (
                          <Globe className="h-3.5 w-3.5 text-purple-500" />
                        )}
                        <span className="text-xs text-muted-foreground capitalize">{ch.type}</span>
                      </div>
                      <Input
                        value={ch.recipient}
                        onChange={(e) => updateAlertChannel(i, e.target.value)}
                        placeholder={ch.type === "email" ? "team@example.com" : "https://hooks.example.com/abc"}
                        className="h-8 text-sm"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                        onClick={() => removeAlertChannel(i)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))
                )}
                <div className="flex gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs gap-1.5"
                    onClick={() => addAlertChannel("email")}
                  >
                    <Mail className="h-3 w-3" />
                    Add Email
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs gap-1.5"
                    onClick={() => addAlertChannel("webhook")}
                  >
                    <Globe className="h-3 w-3" />
                    Add Webhook
                  </Button>
                </div>
              </CardContent>
            </Card>
          </section>

          {/* ── CLIENTS ───────────────────────────────────────────────────── */}
          <section
            id="clients"
            ref={(el) => { sectionRefs.current["clients"] = el; }}
            className="scroll-mt-4"
          >
            <div className="mb-5">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <Users className="h-5 w-5 text-primary" />
                Clients
              </h2>
              <p className="text-sm text-muted-foreground mt-0.5">
                Manage client organizations. Select a client in the top bar to scope all monitoring data.
              </p>
            </div>

            <div className="space-y-4">
              {/* Add new client */}
              <Card>
                <CardHeader className="pb-3 pt-5 px-6">
                  <CardTitle className="text-sm font-semibold">Add Client</CardTitle>
                </CardHeader>
                <CardContent className="px-6 pb-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <Input
                      placeholder="Client name…"
                      value={newClientName}
                      onChange={(e) => setNewClientName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && newClientName.trim())
                          createClientMutation.mutate({ name: newClientName.trim(), logoUrl: newClientLogoUrl || undefined });
                      }}
                      className="h-8 text-sm flex-1"
                    />
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 gap-1.5"
                      disabled={!newClientName.trim() || createClientMutation.isPending}
                      onClick={() => createClientMutation.mutate({ name: newClientName.trim(), logoUrl: newClientLogoUrl || undefined })}
                    >
                      {createClientMutation.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" />
                      )}
                      Add Client
                    </Button>
                  </div>
                  {/* Logo URL or file upload */}
                  <div className="flex items-center gap-2">
                    <Input
                      placeholder="Logo URL (optional)…"
                      value={newClientLogoUrl}
                      onChange={(e) => setNewClientLogoUrl(e.target.value)}
                      className="h-8 text-xs flex-1"
                    />
                    <label className="shrink-0 cursor-pointer">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border rounded-md bg-background hover:bg-muted transition-colors">
                        Upload
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleLogoFile(f, setNewClientLogoUrl);
                        }}
                      />
                    </label>
                    {newClientLogoUrl && (
                      <img src={newClientLogoUrl} alt="preview" className="h-8 w-8 rounded-full object-cover border shrink-0" />
                    )}
                  </div>
                </CardContent>
              </Card>

              {/* Client list */}
              <Card>
                <CardHeader className="pb-3 pt-5 px-6">
                  <CardTitle className="text-sm font-semibold flex items-center justify-between">
                    <span>All Clients</span>
                    <span className="text-xs font-normal text-muted-foreground">{clients.length} client{clients.length !== 1 ? "s" : ""}</span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-6 pb-5">
                  {clients.length === 0 ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
                      <Info className="h-4 w-4" />
                      No clients yet. Add one above to start scoping your monitors.
                    </div>
                  ) : (
                    <div className="divide-y">
                      {clients.map((client) => (
                        <div key={client.id} className="flex items-start justify-between gap-3 py-3">
                          {editingClientId === client.id ? (
                            <div className="flex flex-col gap-2 flex-1">
                              <div className="flex items-center gap-2">
                                <Input
                                  value={editingClientName}
                                  onChange={(e) => setEditingClientName(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter" && editingClientName.trim())
                                      updateClientMutation.mutate({ id: client.id, name: editingClientName.trim(), logoUrl: editingClientLogoUrl });
                                    if (e.key === "Escape") setEditingClientId(null);
                                  }}
                                  className="h-7 text-sm flex-1"
                                  autoFocus
                                />
                                <Button
                                  size="sm"
                                  className="h-7 text-xs"
                                  disabled={!editingClientName.trim() || updateClientMutation.isPending}
                                  onClick={() => updateClientMutation.mutate({ id: client.id, name: editingClientName.trim(), logoUrl: editingClientLogoUrl })}
                                >
                                  {updateClientMutation.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : "Save"}
                                </Button>
                                <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setEditingClientId(null)}>
                                  Cancel
                                </Button>
                              </div>
                              <div className="flex items-center gap-2">
                                <Input
                                  placeholder="Logo URL…"
                                  value={editingClientLogoUrl}
                                  onChange={(e) => setEditingClientLogoUrl(e.target.value)}
                                  className="h-7 text-xs flex-1"
                                />
                                <label className="shrink-0 cursor-pointer">
                                  <span className="inline-flex items-center gap-1 px-2 py-1 text-xs border rounded-md bg-background hover:bg-muted transition-colors">
                                    Upload
                                  </span>
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="sr-only"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      if (f) handleLogoFile(f, setEditingClientLogoUrl);
                                    }}
                                  />
                                </label>
                                {editingClientLogoUrl && (
                                  <img src={editingClientLogoUrl} alt="preview" className="h-7 w-7 rounded-full object-cover border shrink-0" />
                                )}
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="flex items-center gap-2.5 min-w-0">
                                {client.logoUrl ? (
                                  <img src={client.logoUrl} alt={client.name} className="h-7 w-7 rounded-full object-cover border shrink-0" />
                                ) : (
                                  <div className="h-7 w-7 rounded-full bg-primary/10 text-primary text-xs font-semibold flex items-center justify-center shrink-0">
                                    {client.name.slice(0, 2).toUpperCase()}
                                  </div>
                                )}
                                <span className="text-sm font-medium truncate">{client.name}</span>
                                <span className="text-xs text-muted-foreground">
                                  {new Date(client.createdAt).toLocaleDateString()}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  onClick={() => {
                                    setEditingClientId(client.id);
                                    setEditingClientName(client.name);
                                    setEditingClientLogoUrl(client.logoUrl || "");
                                  }}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-destructive hover:text-destructive"
                                  onClick={() => deleteClientMutation.mutate(client.id)}
                                  disabled={deleteClientMutation.isPending}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </section>

          {/* ── INFRASTRUCTURE ─────────────────────────────────────────────── */}
          <section
            id="infrastructure"
            ref={(el) => { sectionRefs.current["infrastructure"] = el; }}
            className="scroll-mt-4 pb-12"
          >
            <div className="mb-5">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <Server className="h-5 w-5 text-primary" />
                Infrastructure
              </h2>
              <p className="text-sm text-muted-foreground mt-0.5">
                Storage connectivity and system status.
              </p>
            </div>

            <div className="space-y-4">
              {/* Azure Blob */}
              <Card>
                <CardHeader className="pb-3 pt-5 px-6">
                  <CardTitle className="text-sm font-semibold flex items-center gap-2">
                    <Database className="h-4 w-4 text-primary" />
                    Azure Blob Storage
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Screenshots are stored in Azure Blob Storage. Requires{" "}
                    <code className="bg-muted px-1 rounded text-xs">AZURE_STORAGE_ACCOUNT</code>,{" "}
                    <code className="bg-muted px-1 rounded text-xs">AZURE_STORAGE_KEY</code>, and{" "}
                    <code className="bg-muted px-1 rounded text-xs">AZURE_STORAGE_CONTAINER</code>.
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-6 pb-5">
                  <div className="flex items-center gap-4 flex-wrap">
                    {azureStatus === "ok" && (
                      <Badge className="gap-1.5 bg-green-100 text-green-700 border-green-300 dark:bg-green-950/30">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Connected
                      </Badge>
                    )}
                    {azureStatus === "error" && (
                      <Badge className="gap-1.5 bg-red-100 text-red-700 border-red-300 dark:bg-red-950/30">
                        <XCircle className="h-3.5 w-3.5" />
                        Not connected
                      </Badge>
                    )}
                    {azureStatus === "unknown" && (
                      <Badge variant="outline" className="gap-1.5 text-muted-foreground">
                        <div className="w-2 h-2 rounded-full bg-muted-foreground/40" />
                        Not tested
                      </Badge>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-2 h-7 text-xs"
                      onClick={testAzure}
                      disabled={azureTesting}
                    >
                      {azureTesting ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Zap className="h-3 w-3" />
                      )}
                      Test Connection
                    </Button>
                  </div>

                  {azureStatus === "error" && (
                    <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300/50 bg-amber-50 dark:bg-amber-950/20 px-3 py-2.5 text-xs text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                      <span>
                        Azure Blob is not configured. Screenshots will be saved locally only. Set the required
                        environment variables and restart the server.
                      </span>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* System info */}
              <Card>
                <CardHeader className="pb-3 pt-5 px-6">
                  <CardTitle className="text-sm font-semibold flex items-center gap-2">
                    <Shield className="h-4 w-4 text-primary" />
                    System Information
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-6 pb-5">
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      { label: "Platform", value: "Watch Tower v2.0" },
                      { label: "Database", value: "MongoDB Atlas" },
                      { label: "Scheduler", value: schedulerStatus?.paused ? "Paused" : "Active" },
                      { label: "Retention interval", value: retentionConfig ? `Every ${retentionConfig.cleanupIntervalHours}h` : "24h" },
                    ].map(({ label, value }) => (
                      <div key={label} className="flex flex-col gap-0.5 p-3 rounded-lg border bg-muted/30">
                        <span className="text-xs text-muted-foreground">{label}</span>
                        <span className="text-sm font-medium">{value}</span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>
          </section>

        </div>
      </div>
    </div>
  );
}
