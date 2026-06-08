import { useState, useEffect } from "react";
import { useRoute, useLocation } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  ArrowLeft, ArrowRight, Check, ChevronRight, Info,
  Mail, Globe, Trash2, Tag, Timer, Bell, Calendar,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { CronBuilder, describeCron } from "@/components/cron-builder";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";

// ── Types ─────────────────────────────────────────────────────────────────────

interface AlertChannel {
  type: "email" | "webhook";
  recipient: string;
}

interface FormData {
  name: string;
  slug: string;
  cronExpression: string;
  timezone: string;
  expectedDurationSec: number;
  gracePeriodSec: number;
  alertChannels: AlertChannel[];
  clientName: string;
  projectName: string;
  tags: string[];
}

// ── Constants ─────────────────────────────────────────────────────────────────

const STEPS = ["Identity", "Schedule", "Thresholds", "Alerts & Review"];

const TIMEZONES = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Kolkata",
  "Asia/Tokyo",
  "Asia/Shanghai",
  "Australia/Sydney",
];

const DEFAULT_FORM: FormData = {
  name: "",
  slug: "",
  cronExpression: "0 9 * * *",
  timezone: "UTC",
  expectedDurationSec: 3600,
  gracePeriodSec: 300,
  alertChannels: [],
  clientName: "Default Client",
  projectName: "Default",
  tags: [],
};

const DURATION_PRESETS = [
  { label: "5 min", value: 300 },
  { label: "15 min", value: 900 },
  { label: "30 min", value: 1800 },
  { label: "1 hour", value: 3600 },
  { label: "2 hours", value: 7200 },
  { label: "6 hours", value: 21600 },
  { label: "12 hours", value: 43200 },
];

const GRACE_PRESETS = [
  { label: "1 min", value: 60 },
  { label: "5 min", value: 300 },
  { label: "10 min", value: 600 },
  { label: "30 min", value: 1800 },
  { label: "1 hour", value: 3600 },
];

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtSeconds(s: number): string {
  if (s < 60) return `${s} seconds`;
  if (s < 3600) {
    const m = Math.round(s / 60);
    return `${m} minute${m !== 1 ? "s" : ""}`;
  }
  const h = s / 3600;
  return `${h % 1 === 0 ? h : h.toFixed(1)} hour${h !== 1 ? "s" : ""}`;
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

// ── Sub-components ────────────────────────────────────────────────────────────

function StepIndicator({ step }: { step: number }) {
  return (
    <div className="flex items-center gap-1 flex-wrap">
      {STEPS.map((label, i) => {
        const n = i + 1;
        const done = step > n;
        const active = step === n;
        return (
          <div key={i} className="flex items-center gap-1">
            <div
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
                done
                  ? "bg-primary text-primary-foreground"
                  : active
                  ? "bg-primary/15 text-primary border border-primary/30"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {done ? <Check className="h-3 w-3" /> : <span className="font-bold">{n}</span>}
              <span>{label}</span>
            </div>
            {i < STEPS.length - 1 && (
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            )}
          </div>
        );
      })}
    </div>
  );
}

function Preset({
  value,
  current,
  label,
  onClick,
}: {
  value: number;
  current: number;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors border ${
        current === value
          ? "bg-primary text-primary-foreground border-primary"
          : "bg-background text-muted-foreground border-border hover:border-primary/50"
      }`}
    >
      {label}
    </button>
  );
}

function InfoNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-2 items-start rounded-lg border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
      <Info className="h-3.5 w-3.5 mt-0.5 shrink-0 text-primary" />
      <span>{children}</span>
    </div>
  );
}

function ReviewRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2 border-b last:border-0">
      <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide w-32 shrink-0">
        {label}
      </span>
      <span className="text-sm text-right">{value}</span>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function BatchMonitorFormPage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const [matchEdit, paramsEdit] = useRoute("/batch-monitors/:id/edit");
  const editId = matchEdit ? paramsEdit?.id : null;
  const isEditing = !!editId;

  const [step, setStep] = useState(1);
  const [form, setForm] = useState<FormData>(DEFAULT_FORM);
  const [slugManual, setSlugManual] = useState(false);
  const [tagInput, setTagInput] = useState("");

  const { data: existing } = useQuery({
    queryKey: [`/api/batch-monitors/${editId}`],
    enabled: !!editId,
  }) as { data: any };

  const { data: clients = [] } = useQuery<{ id: string; name: string }[]>({
    queryKey: ["/api/clients"],
    staleTime: 30_000,
  });

  useEffect(() => {
    if (existing) {
      setForm({
        name: existing.name,
        slug: existing.slug,
        cronExpression: existing.cronExpression,
        timezone: existing.timezone,
        expectedDurationSec: existing.expectedDurationSec,
        gracePeriodSec: existing.gracePeriodSec,
        alertChannels: existing.alertChannels ?? [],
        clientName: existing.clientName ?? "Default Client",
        projectName: existing.projectName ?? "Default",
        tags: existing.tags ?? [],
      });
      setSlugManual(true);
    }
  }, [existing]);

  function handleNameChange(name: string) {
    setForm((f) => ({ ...f, name, slug: slugManual ? f.slug : slugify(name) }));
  }

  const saveMutation = useMutation({
    mutationFn: () =>
      isEditing
        ? apiRequest("PATCH", `/api/batch-monitors/${editId}`, form).then((r) => r.json())
        : apiRequest("POST", "/api/batch-monitors", form).then((r) => r.json()),
    onSuccess: (data) => {
      toast({ title: isEditing ? "Monitor updated" : "Monitor created" });
      queryClient.invalidateQueries({ queryKey: ["/api/batch-monitors"] });
      setLocation(`/batch-monitors/${data.id}`);
    },
    onError: (err: Error) =>
      toast({ title: "Save failed", description: err.message, variant: "destructive" }),
  });

  function validateStep(s: number): boolean {
    if (s === 1) {
      if (!form.name.trim()) {
        toast({ title: "Monitor name is required", variant: "destructive" });
        return false;
      }
      if (!form.slug.trim()) {
        toast({ title: "Slug is required", variant: "destructive" });
        return false;
      }
    }
    if (s === 3) {
      if (form.expectedDurationSec < 1) {
        toast({ title: "Max duration must be at least 1 second", variant: "destructive" });
        return false;
      }
    }
    return true;
  }

  function goNext() {
    if (!validateStep(step)) return;
    setStep((s) => Math.min(s + 1, STEPS.length));
  }

  function goBack() {
    setStep((s) => Math.max(s - 1, 1));
  }

  function handleSave() {
    saveMutation.mutate();
  }

  // ── Edit full-page view ─────────────────────────────────────────────────────

  function renderEditFullPage() {
    return (
      <div className="p-6 max-w-3xl mx-auto space-y-6 pb-12">
        {/* Header */}
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" className="shrink-0" onClick={() => setLocation(`/batch-monitors/${editId}`)}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-xl font-bold">Edit Batch Monitor</h1>
            <p className="text-sm text-muted-foreground mt-0.5">All settings on one page — update and save.</p>
          </div>
        </div>

        {/* Card: Identity */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
                <Tag className="h-4 w-4 text-primary" />
              </div>
              <div>
                <CardTitle className="text-base">Identity</CardTitle>
                <CardDescription className="text-xs">Name, slug, and project grouping.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="edit-name">Monitor Name *</Label>
              <Input
                id="edit-name"
                placeholder=""
                value={form.name}
                onChange={(e) => handleNameChange(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-slug">
                Slug
                <span className="text-muted-foreground text-xs font-normal ml-1.5">used in heartbeat URLs</span>
              </Label>
              <Input
                id="edit-slug"
                placeholder=""
                value={form.slug}
                onChange={(e) => { setSlugManual(true); setForm((f) => ({ ...f, slug: e.target.value })); }}
                className="font-mono text-sm"
              />
              <p className="text-xs text-muted-foreground flex items-start gap-1">
                <Info className="h-3 w-3 mt-0.5 shrink-0 text-amber-500" />
                Changing the slug will break existing integrations that use the current heartbeat URLs.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-client">Client</Label>
              {clients.length > 0 ? (
                <Select value={form.clientName} onValueChange={(v) => setForm((f) => ({ ...f, clientName: v }))}>
                  <SelectTrigger id="edit-client">
                    <SelectValue placeholder="Select a client…" />
                  </SelectTrigger>
                  <SelectContent>
                    {clients.map((c) => (
                      <SelectItem key={c.id} value={c.name}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <p className="text-xs text-muted-foreground border rounded-md px-3 py-2 bg-muted/40">
                  No clients configured — go to <strong>Settings → Clients</strong> to add one.
                </p>
              )}
              <p className="text-xs text-muted-foreground">The client or business unit this monitor belongs to.</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-project">Project</Label>
              <Input
                id="edit-project"
                placeholder=""
                value={form.projectName}
                onChange={(e) => setForm((f) => ({ ...f, projectName: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">Group this monitor under a project for filtering.</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-tags">Tags</Label>
              <div className="flex gap-2">
                <Input
                  id="edit-tags"
                  placeholder="Add tag, press Enter"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const t = tagInput.trim();
                      if (t && !form.tags.includes(t)) setForm((f) => ({ ...f, tags: [...f.tags, t] }));
                      setTagInput("");
                    }
                  }}
                  className="text-sm"
                />
              </div>
              {form.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {form.tags.map((tag) => (
                    <Badge key={tag} variant="secondary" className="text-xs gap-1 cursor-pointer" onClick={() => setForm((f) => ({ ...f, tags: f.tags.filter((t) => t !== tag) }))}>
                      {tag} ×
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            {form.slug && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">Heartbeat endpoints</p>
                <div className="space-y-1">
                  {["start", "success", "fail"].map((action) => (
                    <div key={action} className="rounded-md bg-muted/60 border px-3 py-1.5 text-xs font-mono text-muted-foreground">
                      POST &nbsp;/api/cron/<span className="text-foreground font-semibold">{form.slug}</span>/{action}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Card: Schedule */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
                <Calendar className="h-4 w-4 text-primary" />
              </div>
              <div>
                <CardTitle className="text-base">Schedule</CardTitle>
                <CardDescription className="text-xs">When do you expect this job to run?</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <CronBuilder
              value={form.cronExpression}
              onChange={(cron) => setForm((f) => ({ ...f, cronExpression: cron }))}
            />
            <Separator />
            <div className="space-y-1.5">
              <Label>Timezone</Label>
              <Select value={form.timezone} onValueChange={(v) => setForm((f) => ({ ...f, timezone: v }))}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TIMEZONES.map((tz) => (
                    <SelectItem key={tz} value={tz}>{tz}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        {/* Card: Thresholds */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
                <Timer className="h-4 w-4 text-primary" />
              </div>
              <div>
                <CardTitle className="text-base">Alert Thresholds</CardTitle>
                <CardDescription className="text-xs">How long the job is allowed to run and how long to wait before marking as missed.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <Label>Max Duration</Label>
              <p className="text-xs text-muted-foreground">Alert if the job is still running after this long.</p>
              <div className="flex flex-wrap gap-1.5">
                {DURATION_PRESETS.map((p) => (
                  <Preset key={p.value} value={p.value} current={form.expectedDurationSec} label={p.label}
                    onClick={() => setForm((f) => ({ ...f, expectedDurationSec: p.value }))} />
                ))}
              </div>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={1}
                  value={form.expectedDurationSec}
                  onChange={(e) => { const val = parseInt(e.target.value, 10); if (!isNaN(val) && val >= 1) setForm((f) => ({ ...f, expectedDurationSec: val })); }}
                  className="w-28 font-mono text-sm"
                />
                <span className="text-xs text-muted-foreground">
                  seconds = <span className="font-medium text-foreground">{fmtSeconds(form.expectedDurationSec)}</span>
                </span>
              </div>
            </div>

            <Separator />

            <div className="space-y-2">
              <Label>Grace Period</Label>
              <p className="text-xs text-muted-foreground">How long after the scheduled start time before marking as missed.</p>
              <div className="flex flex-wrap gap-1.5">
                {GRACE_PRESETS.map((p) => (
                  <Preset key={p.value} value={p.value} current={form.gracePeriodSec} label={p.label}
                    onClick={() => setForm((f) => ({ ...f, gracePeriodSec: p.value }))} />
                ))}
              </div>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={0}
                  value={form.gracePeriodSec}
                  onChange={(e) => { const val = parseInt(e.target.value, 10); if (!isNaN(val) && val >= 0) setForm((f) => ({ ...f, gracePeriodSec: val })); }}
                  className="w-28 font-mono text-sm"
                />
                <span className="text-xs text-muted-foreground">
                  seconds = <span className="font-medium text-foreground">{fmtSeconds(form.gracePeriodSec)}</span>
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Card: Alert Channels */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
                  <Bell className="h-4 w-4 text-primary" />
                </div>
                <div>
                  <CardTitle className="text-base">Alert Channels</CardTitle>
                  <CardDescription className="text-xs mt-0.5">Notified when a job misses, fails, or times out.</CardDescription>
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs gap-1.5"
                  onClick={() => setForm((f) => ({ ...f, alertChannels: [...f.alertChannels, { type: "email", recipient: "" }] }))}
                >
                  <Mail className="h-3 w-3" /> Add Email
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs gap-1.5"
                  onClick={() => setForm((f) => ({ ...f, alertChannels: [...f.alertChannels, { type: "webhook", recipient: "" }] }))}
                >
                  <Globe className="h-3 w-3" /> Add Webhook
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {form.alertChannels.length === 0 && (
              <p className="text-xs text-muted-foreground italic">No alert channels configured — you can add some or save without.</p>
            )}
            {form.alertChannels.map((ch, i) => (
              <div key={i} className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 w-20 shrink-0">
                  {ch.type === "email" ? <Mail className="h-3.5 w-3.5 text-muted-foreground" /> : <Globe className="h-3.5 w-3.5 text-muted-foreground" />}
                  <span className="text-xs text-muted-foreground capitalize">{ch.type}</span>
                </div>
                <Input
                  value={ch.recipient}
                  onChange={(e) => {
                    const channels = [...form.alertChannels];
                    channels[i] = { ...channels[i], recipient: e.target.value };
                    setForm((f) => ({ ...f, alertChannels: channels }));
                  }}
                  placeholder={ch.type === "email" ? "" : ""}
                  className="text-sm h-8"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                  onClick={() => setForm((f) => ({ ...f, alertChannels: f.alertChannels.filter((_, j) => j !== i) }))}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Action bar */}
        <div className="flex items-center justify-between pt-2 border-t">
          <Button
            type="button"
            variant="outline"
            onClick={() => setLocation(`/batch-monitors/${editId}`)}
            disabled={saveMutation.isPending}
          >
            <ArrowLeft className="h-4 w-4 mr-1.5" /> Cancel
          </Button>
          <Button
            type="button"
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending}
            className="gap-2"
          >
            {saveMutation.isPending
              ? "Saving…"
              : <><ArrowRight className="h-4 w-4" /> Save Changes</>}
          </Button>
        </div>
      </div>
    );
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  if (isEditing) return renderEditFullPage();

  return (
    <div className="p-6 max-w-2xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0"
          onClick={() => setLocation("/batch-monitors")}
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="min-w-0">
          <h1 className="text-xl font-bold">{isEditing ? "Edit Batch Monitor" : "New Batch Monitor"}</h1>
          <p className="text-sm text-muted-foreground">
            {isEditing
              ? "Update monitor settings."
              : "SynthMon alerts you when a job misses, times out, or fails."}
          </p>
        </div>
      </div>

      <StepIndicator step={step} />

      {/* ── Step 1: Identity ──────────────────────────────────────────────── */}
      {step === 1 && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
                <Tag className="h-4 w-4 text-primary" />
              </div>
              <div>
                <CardTitle className="text-base">Identity</CardTitle>
                <CardDescription className="text-xs">Name your monitor and set its unique slug.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="name">Monitor Name *</Label>
              <Input
                id="name"
                placeholder=""
                value={form.name}
                onChange={(e) => handleNameChange(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="slug">
                Slug
                <span className="text-muted-foreground text-xs font-normal ml-1.5">used in heartbeat URL</span>
              </Label>
              <Input
                id="slug"
                placeholder=""
                value={form.slug}
                onChange={(e) => {
                  setSlugManual(true);
                  setForm((f) => ({ ...f, slug: e.target.value }));
                }}
                className="font-mono text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="clientName">Client</Label>
              {clients.length > 0 ? (
                <Select value={form.clientName} onValueChange={(v) => setForm((f) => ({ ...f, clientName: v }))}>
                  <SelectTrigger id="clientName">
                    <SelectValue placeholder="Select a client…" />
                  </SelectTrigger>
                  <SelectContent>
                    {clients.map((c) => (
                      <SelectItem key={c.id} value={c.name}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <p className="text-xs text-muted-foreground border rounded-md px-3 py-2 bg-muted/40">
                  No clients configured — go to <strong>Settings → Clients</strong> to add one.
                </p>
              )}
              <p className="text-xs text-muted-foreground">The client or business unit this monitor belongs to.</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="projectName">Project</Label>
              <Input
                id="projectName"
                placeholder=""
                value={form.projectName}
                onChange={(e) => setForm((f) => ({ ...f, projectName: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">Group this monitor under a project for filtering.</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tags">Tags</Label>
              <div className="flex gap-2">
                <Input
                  id="tags"
                  placeholder="Add tag, press Enter"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const t = tagInput.trim();
                      if (t && !form.tags.includes(t)) setForm((f) => ({ ...f, tags: [...f.tags, t] }));
                      setTagInput("");
                    }
                  }}
                  className="text-sm"
                />
              </div>
              {form.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {form.tags.map((tag) => (
                    <Badge key={tag} variant="secondary" className="text-xs gap-1 cursor-pointer" onClick={() => setForm((f) => ({ ...f, tags: f.tags.filter((t) => t !== tag) }))}>
                      {tag} ×
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            {form.slug && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">Heartbeat endpoints</p>
                <div className="space-y-1">
                  {["start", "success", "fail"].map((action) => (
                    <div
                      key={action}
                      className="rounded-md bg-muted/60 border px-3 py-1.5 text-xs font-mono text-muted-foreground"
                    >
                      POST &nbsp;/api/cron/
                      <span className="text-foreground font-semibold">{form.slug}</span>/{action}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <InfoNote>
              The slug is used in your heartbeat URLs. Once set, changing it will break existing integrations.
            </InfoNote>
          </CardContent>
        </Card>
      )}

      {/* ── Step 2: Schedule ──────────────────────────────────────────────── */}
      {step === 2 && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
                <Calendar className="h-4 w-4 text-primary" />
              </div>
              <div>
                <CardTitle className="text-base">Schedule</CardTitle>
                <CardDescription className="text-xs">
                  When do you expect this job to run? SynthMon watches for missed runs.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <CronBuilder
              value={form.cronExpression}
              onChange={(cron) => setForm((f) => ({ ...f, cronExpression: cron }))}
            />

            <Separator />

            <div className="space-y-1.5">
              <Label>Timezone</Label>
              <Select
                value={form.timezone}
                onValueChange={(v) => setForm((f) => ({ ...f, timezone: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TIMEZONES.map((tz) => (
                    <SelectItem key={tz} value={tz}>
                      {tz}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <InfoNote>
              Schedule is interpreted in the selected timezone. SynthMon marks a run as "missed" if
              the job doesn't start a heartbeat within the grace period.
            </InfoNote>
          </CardContent>
        </Card>
      )}

      {/* ── Step 3: Thresholds ────────────────────────────────────────────── */}
      {step === 3 && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
                <Timer className="h-4 w-4 text-primary" />
              </div>
              <div>
                <CardTitle className="text-base">Alert Thresholds</CardTitle>
                <CardDescription className="text-xs">
                  Set how long the job is allowed to run and how long after schedule to wait before alerting.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Max Duration */}
            <div className="space-y-2">
              <Label>Max Duration</Label>
              <p className="text-xs text-muted-foreground">
                Alert if the job is still running after this long.
              </p>
              <div className="flex flex-wrap gap-1.5">
                {DURATION_PRESETS.map((p) => (
                  <Preset
                    key={p.value}
                    value={p.value}
                    current={form.expectedDurationSec}
                    label={p.label}
                    onClick={() => setForm((f) => ({ ...f, expectedDurationSec: p.value }))}
                  />
                ))}
              </div>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={1}
                  value={form.expectedDurationSec}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    if (!isNaN(val) && val >= 1)
                      setForm((f) => ({ ...f, expectedDurationSec: val }));
                  }}
                  className="w-28 font-mono text-sm"
                />
                <span className="text-xs text-muted-foreground">
                  seconds = <span className="font-medium text-foreground">{fmtSeconds(form.expectedDurationSec)}</span>
                </span>
              </div>
            </div>

            <Separator />

            {/* Grace Period */}
            <div className="space-y-2">
              <Label>Grace Period</Label>
              <p className="text-xs text-muted-foreground">
                How long after the scheduled start time before marking as missed.
              </p>
              <div className="flex flex-wrap gap-1.5">
                {GRACE_PRESETS.map((p) => (
                  <Preset
                    key={p.value}
                    value={p.value}
                    current={form.gracePeriodSec}
                    label={p.label}
                    onClick={() => setForm((f) => ({ ...f, gracePeriodSec: p.value }))}
                  />
                ))}
              </div>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={0}
                  value={form.gracePeriodSec}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    if (!isNaN(val) && val >= 0)
                      setForm((f) => ({ ...f, gracePeriodSec: val }));
                  }}
                  className="w-28 font-mono text-sm"
                />
                <span className="text-xs text-muted-foreground">
                  seconds = <span className="font-medium text-foreground">{fmtSeconds(form.gracePeriodSec)}</span>
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Step 4: Alerts & Review ───────────────────────────────────────── */}
      {step === 4 && (
        <div className="space-y-4">
          {/* Alert channels */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
                  <Bell className="h-4 w-4 text-primary" />
                </div>
                <div>
                  <CardTitle className="text-base">Alerts</CardTitle>
                  <CardDescription className="text-xs">
                    Get notified by email or webhook when a job misses, fails, or times out.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {form.alertChannels.length === 0 && (
                <p className="text-xs text-muted-foreground italic">No alert channels configured — you can add some or skip.</p>
              )}
              {form.alertChannels.map((ch, i) => (
                <div key={i} className="flex items-center gap-2">
                  <div className="flex items-center gap-1.5 w-20 shrink-0">
                    {ch.type === "email" ? (
                      <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                    ) : (
                      <Globe className="h-3.5 w-3.5 text-muted-foreground" />
                    )}
                    <span className="text-xs text-muted-foreground capitalize">{ch.type}</span>
                  </div>
                  <Input
                    value={ch.recipient}
                    onChange={(e) => {
                      const channels = [...form.alertChannels];
                      channels[i] = { ...channels[i], recipient: e.target.value };
                      setForm((f) => ({ ...f, alertChannels: channels }));
                    }}
                    placeholder={ch.type === "email" ? "" : ""}
                    className="text-sm h-8"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        alertChannels: f.alertChannels.filter((_, j) => j !== i),
                      }))
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
              <div className="flex gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs gap-1.5"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      alertChannels: [...f.alertChannels, { type: "email", recipient: "" }],
                    }))
                  }
                >
                  <Mail className="h-3 w-3" />
                  Add Email
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs gap-1.5"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      alertChannels: [...f.alertChannels, { type: "webhook", recipient: "" }],
                    }))
                  }
                >
                  <Globe className="h-3 w-3" />
                  Add Webhook
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Review Summary */}
          <Card className="border-primary/20 bg-primary/5">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Review</CardTitle>
              <CardDescription className="text-xs">Confirm your configuration before saving.</CardDescription>
            </CardHeader>
            <CardContent>
              <ReviewRow label="Name" value={form.name || <span className="text-muted-foreground italic">—</span>} />
              <ReviewRow
                label="Slug"
                value={
                  form.slug ? (
                    <code className="text-xs bg-muted px-1.5 py-0.5 rounded">{form.slug}</code>
                  ) : (
                    <span className="text-muted-foreground italic">—</span>
                  )
                }
              />
              <ReviewRow label="Client" value={form.clientName || "Default Client"} />
              <ReviewRow label="Project" value={form.projectName || "Default"} />
              <ReviewRow
                label="Tags"
                value={
                  form.tags.length > 0 ? (
                    <div className="flex flex-wrap gap-1 justify-end">
                      {form.tags.map((t) => (
                        <Badge key={t} variant="secondary" className="text-xs">{t}</Badge>
                      ))}
                    </div>
                  ) : (
                    <span className="text-muted-foreground italic">None</span>
                  )
                }
              />
              <ReviewRow
                label="Schedule"
                value={
                  <span>
                    <span className="block">{describeCron(form.cronExpression)}</span>
                    <code className="text-xs text-muted-foreground">{form.cronExpression}</code>
                  </span>
                }
              />
              <ReviewRow label="Timezone" value={form.timezone} />
              <ReviewRow
                label="Max Duration"
                value={fmtSeconds(form.expectedDurationSec)}
              />
              <ReviewRow
                label="Grace Period"
                value={fmtSeconds(form.gracePeriodSec)}
              />
              <ReviewRow
                label="Alerts"
                value={
                  form.alertChannels.length === 0 ? (
                    <span className="text-muted-foreground italic">None configured</span>
                  ) : (
                    <div className="space-y-1 text-right">
                      {form.alertChannels.map((ch, i) => (
                        <div key={i} className="flex items-center justify-end gap-1.5">
                          <Badge variant="outline" className="text-xs capitalize">
                            {ch.type}
                          </Badge>
                          <span className="text-xs truncate max-w-40">{ch.recipient || "—"}</span>
                        </div>
                      ))}
                    </div>
                  )
                }
              />
            </CardContent>
          </Card>
        </div>
      )}

      {/* ── Navigation ────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between pt-1">
        <Button
          type="button"
          variant="outline"
          onClick={step === 1 ? () => setLocation("/batch-monitors") : goBack}
          className="gap-2"
        >
          <ArrowLeft className="h-4 w-4" />
          {step === 1 ? "Cancel" : "Back"}
        </Button>

        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">
            Step {step} of {STEPS.length}
          </span>
          {step < STEPS.length ? (
            <Button type="button" onClick={goNext} className="gap-2">
              Next
              <ArrowRight className="h-4 w-4" />
            </Button>
          ) : (
            <Button
              type="button"
              onClick={handleSave}
              disabled={saveMutation.isPending}
              className="gap-2"
            >
              {saveMutation.isPending ? (
                "Saving…"
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  {isEditing ? "Save Changes" : "Create Monitor"}
                </>
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
