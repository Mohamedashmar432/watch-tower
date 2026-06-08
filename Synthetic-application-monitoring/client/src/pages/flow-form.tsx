import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, useLocation, Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { StepBuilder } from "@/components/step-builder";
import { ApiFlowEditor } from "@/components/api-flow-editor";
import { FlowTypeSelector } from "@/components/flow-type-selector";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Flow, FlowStepDefinition, InsertFlow, FlowType, ApiFlowConfig } from "@shared/schema";
import {
  ArrowLeft, Save, Loader2, Chrome, CheckCircle2, AlertTriangle,
  Download, MousePointer2, Eye, Shield, Zap, ChevronRight,
  ExternalLink, Play, Square, Bell, FileText, Code2, Send, Globe,
  BellPlus, Trash2, Plus, ToggleLeft, ToggleRight,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tabs, TabsContent, TabsList, TabsTrigger,
} from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { FlowBrowser, AlertTrigger, AlertType } from "@shared/schema";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { TagBadge } from "@/components/tag-badge";
import { RegionSelector } from "@/components/region-selector";
import { cn } from "@/lib/utils";

// ── Section navigation config ─────────────────────────────────────────────────

const CONFIG_SECTIONS = [
  { id: "identity" as const, label: "Identity",     icon: FileText },
  { id: "alerts"   as const, label: "Alerts",       icon: Bell     },
  { id: "regions"  as const, label: "Multi-Region", icon: Globe    },
  { id: "flow"     as const, label: "Edit Flow",    icon: Code2    },
] as const;

type ConfigSection = typeof CONFIG_SECTIONS[number]["id"];

// ── Alert email preview card ──────────────────────────────────────────────────

function AlertEmailPreviewCard({ data }: {
  data: { monitorName: string; event: string; detail: string; timestamp: string };
}) {
  return (
    <div className="rounded-xl overflow-hidden border border-red-200 dark:border-red-800/30 text-sm shadow-sm">
      {/* Mock email header */}
      <div className="bg-zinc-900 px-5 py-4">
        <div className="flex items-center gap-2 mb-3">
          <div className="w-2 h-2 rounded-full bg-red-500" />
          <span className="text-[10px] font-bold text-white/50 uppercase tracking-widest">SynthMon Alert</span>
        </div>
        <div className="text-center py-3 bg-red-500/15 border border-red-500/20 rounded-lg">
          <div className="text-2xl mb-1">🔴</div>
          <p className="text-white font-bold text-lg">{data.event.toUpperCase()}</p>
          <p className="text-white/50 text-xs mt-0.5">Synthetic Monitor Alert</p>
        </div>
      </div>
      {/* Mock email body */}
      <div className="bg-white dark:bg-zinc-950 px-5 py-4 space-y-4">
        <table className="w-full text-xs border-collapse">
          <tbody>
            <tr className="border-b border-border">
              <td className="py-2 pr-4 text-muted-foreground w-24">Monitor</td>
              <td className="py-2 font-medium">{data.monitorName}</td>
            </tr>
            <tr className="border-b border-border">
              <td className="py-2 pr-4 text-muted-foreground">Event</td>
              <td className="py-2 font-bold text-red-600 dark:text-red-400">{data.event.toUpperCase()}</td>
            </tr>
            <tr className="border-b border-border last:border-0">
              <td className="py-2 pr-4 text-muted-foreground">Time</td>
              <td className="py-2 font-mono">{new Date(data.timestamp).toLocaleString()}</td>
            </tr>
          </tbody>
        </table>
        {data.detail && (
          <div className="bg-red-50 dark:bg-red-950/30 border-l-4 border-red-500 px-4 py-3 rounded-sm">
            <p className="text-xs font-mono text-red-800 dark:text-red-300 break-words leading-relaxed">{data.detail}</p>
          </div>
        )}
        <div className="pt-1">
          <div className="inline-block bg-blue-600 text-white text-xs font-medium px-5 py-2 rounded-md opacity-80 select-none pointer-events-none">
            View Dashboard →
          </div>
        </div>
        <p className="text-[10px] text-muted-foreground/60 border-t border-border pt-3">
          This is a test alert from SynthMon. Your flow is running normally.
        </p>
      </div>
    </div>
  );
}

// ── Log Alert Rules card (shown in Alerts section when editing) ───────────────

interface LogAlertRule {
  id: string;
  flowId: string;
  source: "console" | "failed_request" | "error";
  pattern: string;
  matchType: "contains" | "exact";
  description: string;
  recipients: string[];
  webhooks: string[];
  enabled: boolean;
  triggerCount: number;
  lastTriggeredAt: string | null;
  createdAt: string;
}

const SOURCE_LABELS: Record<string, string> = {
  console:         "Console log",
  failed_request:  "Failed request",
  error:           "Step error",
};

const SOURCE_COLORS: Record<string, string> = {
  console:        "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20",
  failed_request: "bg-destructive/10 text-destructive border-destructive/20",
  error:          "bg-orange-500/10 text-orange-700 dark:text-orange-400 border-orange-500/20",
};

function LogAlertRulesCard({ flowId }: { flowId: string }) {
  const { toast } = useToast();
  const { data: rules = [], refetch, isLoading } = useQuery<LogAlertRule[]>({
    queryKey: [`/api/flows/${flowId}/log-alerts`],
    staleTime: 10_000,
  });

  // ── Inline "create rule" form ────────────────────────────────────────────
  const [showForm, setShowForm]           = useState(false);
  const [fSource, setFSource]             = useState<LogAlertRule["source"]>("console");
  const [fPattern, setFPattern]           = useState("");
  const [fMatchType, setFMatchType]       = useState<"contains" | "exact">("contains");
  const [fDescription, setFDescription]  = useState("");
  const [fEmailInput, setFEmailInput]     = useState("");
  const [fRecipients, setFRecipients]     = useState<string[]>([]);
  const [fSaving, setFSaving]             = useState(false);

  const addEmail = () => {
    const e = fEmailInput.trim();
    if (!e || fRecipients.includes(e)) return;
    setFRecipients((p) => [...p, e]);
    setFEmailInput("");
  };

  const resetForm = () => {
    setFSource("console"); setFPattern(""); setFMatchType("contains");
    setFDescription(""); setFEmailInput(""); setFRecipients([]);
    setShowForm(false);
  };

  const handleCreate = async () => {
    if (!fPattern.trim()) {
      toast({ title: "Pattern is required", variant: "destructive" });
      return;
    }
    if (fRecipients.length === 0) {
      toast({ title: "Add at least one email recipient", variant: "destructive" });
      return;
    }
    setFSaving(true);
    try {
      await apiRequest("POST", `/api/flows/${flowId}/log-alerts`, {
        source: fSource,
        pattern: fPattern.trim(),
        matchType: fMatchType,
        description: fDescription.trim() || undefined,
        recipients: fRecipients,
      });
      toast({ title: "Log alert created" });
      resetForm();
      refetch();
    } catch (err) {
      toast({ title: "Failed to create rule", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" });
    } finally {
      setFSaving(false);
    }
  };

  const handleToggle = async (rule: LogAlertRule) => {
    try {
      await apiRequest("PATCH", `/api/log-alerts/${rule.id}`, { enabled: !rule.enabled });
      refetch();
    } catch (err) {
      toast({ title: "Failed to update rule", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" });
    }
  };

  const handleDelete = async (rule: LogAlertRule) => {
    try {
      await apiRequest("DELETE", `/api/log-alerts/${rule.id}`);
      toast({ title: "Rule deleted" });
      refetch();
    } catch (err) {
      toast({ title: "Failed to delete rule", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" });
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <BellPlus className="h-4 w-4 text-primary" />
              Log Alert Rules
              {rules.length > 0 && (
                <span className="text-xs font-normal bg-primary/10 text-primary px-1.5 py-0.5 rounded-full">
                  {rules.length}
                </span>
              )}
            </CardTitle>
            <CardDescription className="mt-1">
              Get notified when specific console logs, failed requests, or step errors appear during execution.
              Rules are created from the screenshot viewer — or add one below.
            </CardDescription>
          </div>
          {!showForm && (
            <Button type="button" variant="outline" size="sm" onClick={() => setShowForm(true)} className="shrink-0">
              <Plus className="h-3.5 w-3.5 mr-1.5" />Add Rule
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">

        {/* ── Create form ──────────────────────────────────────────────────── */}
        {showForm && (
          <div className="border border-primary/30 bg-primary/5 rounded-lg p-4 space-y-4 text-sm">
            <p className="font-semibold text-sm flex items-center gap-1.5 text-primary">
              <BellPlus className="h-3.5 w-3.5" />New Log Alert Rule
            </p>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label className="text-xs">Source</Label>
                <select
                  value={fSource}
                  onChange={(e) => setFSource(e.target.value as LogAlertRule["source"])}
                  className="mt-1.5 w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <option value="console">Console log</option>
                  <option value="failed_request">Failed request (URL match)</option>
                  <option value="error">Step error message</option>
                </select>
              </div>
              <div>
                <Label className="text-xs">Match type</Label>
                <div className="flex gap-2 mt-1.5">
                  {(["contains", "exact"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setFMatchType(t)}
                      className={cn(
                        "px-3 py-1.5 rounded-md text-xs font-medium border transition-colors flex-1",
                        fMatchType === t
                          ? "bg-primary text-primary-foreground border-primary"
                          : "border-border text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <Label className="text-xs">Pattern *</Label>
              <Input
                value={fPattern}
                onChange={(e) => setFPattern(e.target.value)}
                placeholder={
                  fSource === "console"         ? "TypeError: Cannot read..."
                  : fSource === "failed_request" ? "/api/payments or 404"
                  :                               "Timeout exceeded"
                }
                className="mt-1.5 font-mono text-sm"
              />
              <p className="text-xs text-muted-foreground mt-1">
                {fMatchType === "contains"
                  ? "Alert fires when the text contains this pattern (case-insensitive)."
                  : "Alert fires only on an exact match."}
              </p>
            </div>

            <div>
              <Label className="text-xs">Label (optional)</Label>
              <Input
                value={fDescription}
                onChange={(e) => setFDescription(e.target.value)}
                placeholder="e.g. Payment API 500 errors"
                className="mt-1.5"
              />
            </div>

            <div className="space-y-2">
              <Label className="text-xs">Alert recipients *</Label>
              <div className="flex gap-2">
                <Input
                  type="email"
                  value={fEmailInput}
                  onChange={(e) => setFEmailInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addEmail(); }}}
                  placeholder="you@example.com"
                  className="flex-1 text-sm"
                />
                <Button type="button" variant="outline" size="sm" onClick={addEmail}>
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </div>
              {fRecipients.length > 0 && (
                <div className="flex flex-col gap-1">
                  {fRecipients.map((r) => (
                    <div key={r} className="flex items-center justify-between bg-muted rounded px-2.5 py-1 text-xs font-mono">
                      <span>{r}</span>
                      <button type="button" onClick={() => setFRecipients((p) => p.filter((x) => x !== r))} className="text-muted-foreground hover:text-destructive ml-2">
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-3 pt-1">
              <Button type="button" onClick={handleCreate} disabled={fSaving} size="sm">
                {fSaving
                  ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />Saving…</>
                  : <><Bell className="h-3.5 w-3.5 mr-1.5" />Create Rule</>}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={resetForm}>Cancel</Button>
            </div>
          </div>
        )}

        {/* ── Rules list ───────────────────────────────────────────────────── */}
        {isLoading ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />Loading rules…
          </div>
        ) : rules.length === 0 && !showForm ? (
          <div className="text-center py-6 text-xs text-muted-foreground border border-dashed rounded-lg">
            <BellPlus className="h-6 w-6 mx-auto mb-2 opacity-30" />
            <p>No log alert rules yet.</p>
            <p className="mt-1">Open the Screenshot Viewer on any execution and click the <strong>bell icon</strong> next to a log entry or failed request.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {rules.map((rule) => (
              <div
                key={rule.id}
                className={cn(
                  "border rounded-lg px-4 py-3 space-y-2 transition-opacity",
                  !rule.enabled && "opacity-50"
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={cn("text-[10px] font-semibold px-1.5 py-0.5 rounded border", SOURCE_COLORS[rule.source])}>
                        {SOURCE_LABELS[rule.source]}
                      </span>
                      <span className="text-[10px] bg-muted px-1.5 py-0.5 rounded border border-border font-mono text-muted-foreground">
                        {rule.matchType}
                      </span>
                      {rule.triggerCount > 0 && (
                        <span className="text-[10px] bg-amber-500/10 text-amber-700 dark:text-amber-400 px-1.5 py-0.5 rounded border border-amber-500/20 font-semibold">
                          Triggered {rule.triggerCount}×
                        </span>
                      )}
                    </div>

                    {rule.description && (
                      <p className="text-xs font-medium text-foreground">{rule.description}</p>
                    )}
                    <p className="text-xs font-mono text-muted-foreground break-all bg-muted/60 rounded px-2 py-1 border border-border">
                      {rule.pattern}
                    </p>
                    <div className="flex items-center gap-1 flex-wrap">
                      {rule.recipients.map((r) => (
                        <span key={r} className="text-[10px] bg-muted rounded px-1.5 py-0.5 text-muted-foreground font-mono">
                          {r}
                        </span>
                      ))}
                    </div>
                    {rule.lastTriggeredAt && (
                      <p className="text-[10px] text-muted-foreground">
                        Last triggered: {new Date(rule.lastTriggeredAt).toLocaleString()}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      title={rule.enabled ? "Disable rule" : "Enable rule"}
                      onClick={() => handleToggle(rule)}
                      className={cn(
                        "p-1.5 rounded-md transition-colors",
                        rule.enabled
                          ? "text-primary hover:bg-primary/10"
                          : "text-muted-foreground hover:bg-muted"
                      )}
                    >
                      {rule.enabled
                        ? <ToggleRight className="h-4 w-4" />
                        : <ToggleLeft  className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      title="Delete rule"
                      onClick={() => handleDelete(rule)}
                      className="p-1.5 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ── Extension detection ───────────────────────────────────────────────────────

function useExtensionDetected() {
  const [detected, setDetected] = useState(false);
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    const attr = document.documentElement.getAttribute("data-synthmon-extension");
    if (attr) { setDetected(true); setVersion(attr); return; }
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as { version?: string } | undefined;
      setDetected(true);
      setVersion(detail?.version ?? null);
    };
    window.addEventListener("synthmon-extension-ready", handler);
    const timer = setTimeout(() => window.removeEventListener("synthmon-extension-ready", handler), 3000);
    return () => { clearTimeout(timer); window.removeEventListener("synthmon-extension-ready", handler); };
  }, []);

  return { detected, version };
}

// ── Inline extension guide ────────────────────────────────────────────────────

function ExtensionRecorderPanel() {
  const { detected, version } = useExtensionDetected();
  const [showInstall, setShowInstall] = useState(!detected);

  useEffect(() => { if (detected) setShowInstall(false); }, [detected]);

  return (
    <div className="space-y-4">
      {detected ? (
        <Alert className="border-green-500/40 bg-green-500/5">
          <CheckCircle2 className="h-4 w-4 text-green-500" />
          <AlertTitle className="text-green-600 dark:text-green-400 text-sm">
            SynthMon Recorder detected{version ? ` — v${version}` : ""}
          </AlertTitle>
          <AlertDescription className="text-xs">
            Your extension is active. Enter a start URL below and click Start Recording.
          </AlertDescription>
        </Alert>
      ) : (
        <Alert className="border-amber-500/40 bg-amber-500/5">
          <AlertTriangle className="h-4 w-4 text-amber-500" />
          <AlertTitle className="text-amber-600 dark:text-amber-400 text-sm">Extension not detected</AlertTitle>
          <AlertDescription className="text-xs flex items-center justify-between gap-2 flex-wrap">
            <span>Install the SynthMon Recorder Chrome extension to enable browser recording.</span>
            <button
              type="button"
              className="text-xs font-medium underline underline-offset-2 text-amber-700 dark:text-amber-400 whitespace-nowrap"
              onClick={() => setShowInstall((v) => !v)}
            >
              {showInstall ? "Hide setup guide" : "Show setup guide"}
            </button>
          </AlertDescription>
        </Alert>
      )}

      {!detected && !showInstall && (
        <div className="grid grid-cols-2 gap-2">
          {[
            { icon: MousePointer2, title: "Clicks & navigation", desc: "Every click and page nav captured with smart CSS selectors." },
            { icon: Eye,           title: "Form interactions",   desc: "Text inputs, dropdowns, checkboxes — all recorded with debouncing." },
            { icon: Shield,        title: "Credential-safe",     desc: "Passwords replaced with encrypted credential references." },
            { icon: Zap,           title: "Smart page metrics",  desc: "Load time and idle waits captured for reliable replays." },
          ].map(({ icon: Icon, title, desc }) => (
            <div key={title} className="flex gap-2.5 rounded-lg border bg-card p-3">
              <div className="w-7 h-7 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
                <Icon className="h-3.5 w-3.5 text-primary" />
              </div>
              <div>
                <div className="text-xs font-semibold">{title}</div>
                <div className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{desc}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {showInstall && (
        <div className="rounded-xl border bg-card overflow-hidden">
          <div className="flex items-center gap-2 px-4 py-3 border-b bg-muted/40">
            <Chrome className="h-4 w-4 text-primary" />
            <span className="text-sm font-semibold">Extension Setup</span>
            <Badge variant="secondary" className="ml-auto text-xs">One-time</Badge>
          </div>
          <div className="p-4 space-y-0">
            {[
              {
                title: "Download the extension",
                content: (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5">
                        <Download className="h-3.5 w-3.5" />Download synthmon-extension.zip
                      </Button>
                      <Button variant="ghost" size="sm" className="h-7 text-xs gap-1.5 text-muted-foreground">
                        <ExternalLink className="h-3.5 w-3.5" />View on GitHub
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Or build from source:{" "}
                      <code className="bg-muted px-1.5 py-0.5 rounded text-xs">cd synthmon-extension && yarn build</code>
                    </p>
                  </div>
                ),
              },
              {
                title: "Open chrome://extensions and enable Developer Mode",
                content: (
                  <div className="flex items-center gap-2 bg-muted rounded-lg px-3 py-2 text-xs border w-fit">
                    <div className="w-8 h-4 rounded-full bg-primary flex items-center justify-end px-0.5">
                      <div className="w-3 h-3 rounded-full bg-white shadow" />
                    </div>
                    <span className="font-medium">Developer mode</span>
                    <Badge variant="secondary" className="text-xs">Required</Badge>
                  </div>
                ),
              },
              {
                title: 'Click "Load unpacked" → select the dist/ folder',
                content: (
                  <div className="space-y-1">
                    {[
                      <>Click <span className="font-semibold">Load unpacked</span></>,
                      <>Browse to the <code className="bg-muted px-1 rounded text-xs">dist/</code> folder</>,
                      <>SynthMon icon appears in your Chrome toolbar</>,
                    ].map((item, i) => (
                      <div key={i} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <ChevronRight className="h-3.5 w-3.5 text-primary shrink-0" />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                ),
              },
              {
                title: "Configure Backend URL in extension Options",
                content: (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <ChevronRight className="h-3.5 w-3.5 text-primary shrink-0" />
                      Right-click the SynthMon icon → <span className="font-semibold text-foreground ml-1">Options</span>
                    </div>
                    <pre className="bg-muted rounded px-3 py-1.5 text-xs font-mono border">http://localhost:5000</pre>
                  </div>
                ),
              },
            ].map(({ title, content }, i) => (
              <div key={i} className="flex gap-3 pb-5 last:pb-0">
                <div className="flex flex-col items-center gap-1 shrink-0">
                  <div className="w-6 h-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-xs font-bold">{i + 1}</div>
                  {i < 3 && <div className="flex-1 w-px bg-border min-h-[1rem]" />}
                </div>
                <div className="flex-1 min-w-0 pb-1">
                  <p className="text-xs font-semibold text-foreground mb-2">{title}</p>
                  {content}
                </div>
              </div>
            ))}
          </div>
          <div className="border-t px-4 py-3 space-y-2">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Recording bar preview</p>
            <div className="rounded-lg overflow-hidden border shadow">
              <div className="bg-[#0d0d1a] flex items-center gap-2.5 px-4 py-2.5">
                <div className="flex items-center justify-center w-4 h-4 rounded-full bg-red-500/20">
                  <div className="w-1.5 h-1.5 rounded-full bg-red-500" />
                </div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-red-500">SynthMon</span>
                <div className="w-px h-3 bg-white/10" />
                <span className="text-[11px] font-semibold text-white/55 font-mono">01:24</span>
                <div className="w-px h-3 bg-white/10" />
                <span className="flex items-center gap-1 text-[11px] font-semibold text-white/85 bg-white/8 border border-white/10 rounded-full px-2.5 py-0.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-500 inline-block" />
                  8 steps
                </span>
                <div className="flex-1" />
                <button className="flex items-center gap-1 bg-red-500 text-white text-[10px] font-bold uppercase tracking-wide rounded px-2.5 py-1.5">
                  <span className="w-1.5 h-1.5 bg-white rounded-sm inline-block" />Stop
                </button>
              </div>
            </div>
          </div>
          <div className="border-t px-4 py-3 space-y-1.5">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Troubleshooting</p>
            {[
              { q: "Extension popup shows 'Cannot reach backend'", a: "Check the server is running and Backend URL in Options matches exactly (default: http://localhost:5000)." },
              { q: "Steps aren't being captured", a: "Click 'Start Recording' in this page first. The recording bar must be visible at the bottom of the target page." },
              { q: "Recording bar disappeared after login redirect", a: "This is normal. The bar re-injects automatically after navigation. If missing, refresh the page." },
            ].map(({ q, a }) => (
              <details key={q} className="group border rounded px-3 py-2 text-xs">
                <summary className="cursor-pointer font-medium list-none flex items-center justify-between gap-2">
                  <span>{q}</span>
                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-open:rotate-90 shrink-0" />
                </summary>
                <p className="text-muted-foreground mt-2 pt-2 border-t leading-relaxed">{a}</p>
              </details>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function FlowFormPage() {
  const { id } = useParams<{ id?: string }>();
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const isEditing = !!id;

  // Flow type selection
  const [flowType, setFlowType] = useState<FlowType | null>(null);
  const [showTypeSelector, setShowTypeSelector] = useState(!isEditing);

  // Section navigation
  const [activeSection, setActiveSection] = useState<ConfigSection>("identity");

  // Core flow fields
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [steps, setSteps] = useState<FlowStepDefinition[]>([]);
  const [apiConfig, setApiConfig] = useState<ApiFlowConfig | undefined>(undefined);
  const [isActive, setIsActive] = useState(true);
  const [browsers, setBrowsers] = useState<FlowBrowser[]>(["chromium"]);
  const [parallelEnabled, setParallelEnabled] = useState(false);
  const [scheduleIntervalMinutes, setScheduleIntervalMinutes] = useState<number | "">("");

  // Alert configuration
  const [alertEnabled, setAlertEnabled] = useState(false);
  const [alertType, setAlertType] = useState<AlertType>("email");
  const [alertRecipient, setAlertRecipient] = useState("");
  const [alertExecutionFailed, setAlertExecutionFailed] = useState(true);
  const [alertSlaBreach, setAlertSlaBreach] = useState(false);
  const [alertSlaBudgetMs, setAlertSlaBudgetMs] = useState<number | "">("");

  // Test alert state
  const [testAlertLoading, setTestAlertLoading] = useState(false);
  const [testAlertResult, setTestAlertResult] = useState<{
    success: boolean;
    method: string;
    error?: string;
    previewPayload?: { monitorName: string; event: string; detail: string; timestamp: string; webhookBody?: object };
  } | null>(null);

  // JSON editor
  const [jsonValue, setJsonValue] = useState("");
  const [jsonError, setJsonError] = useState<string | null>(null);

  // Organisation
  const [clientName, setClientName] = useState("Default Client");
  const [projectName, setProjectName] = useState("Default");
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [regions, setRegions] = useState<string[]>([]);
  const [multiRegionEnabled, setMultiRegionEnabled] = useState(false);

  // Recording state
  const [recordStartUrl, setRecordStartUrl] = useState("");
  const [recordingSessionId, setRecordingSessionId] = useState<string | null>(null);
  const [recordedStepsCount, setRecordedStepsCount] = useState(0);
  const [isStartingRecording, setIsStartingRecording] = useState(false);
  const [isLoadingRecording, setIsLoadingRecording] = useState(false);

  const { data: clients = [] } = useQuery<{ id: string; name: string }[]>({
    queryKey: ["/api/clients"],
    staleTime: 30_000,
  });

  const { data: flow, isLoading } = useQuery<Flow>({
    queryKey: ["/api/flows", id],
    enabled: isEditing,
  });

  useEffect(() => {
    if (flow) {
      setFlowType(flow.type || "application");
      setShowTypeSelector(false);
      setName(flow.name);
      setDescription(flow.description || "");
      setSteps(flow.steps as FlowStepDefinition[]);
      setApiConfig(flow.apiConfig || undefined);
      setIsActive(flow.isActive);
      setBrowsers(flow.browsers as FlowBrowser[]);
      setParallelEnabled(flow.parallelEnabled);
      setScheduleIntervalMinutes(flow.scheduleIntervalMinutes ?? "");
      setJsonValue(JSON.stringify(flow.steps, null, 2));
      setClientName((flow as any).clientName ?? "Default Client");
      setProjectName((flow as any).projectName ?? "Default");
      setTags((flow as any).tags ?? []);
      setRegions((flow as any).regions ?? []);
      setMultiRegionEnabled((flow as any).multiRegionEnabled ?? false);
    }
  }, [flow]);

  useEffect(() => { setJsonValue(JSON.stringify(steps, null, 2)); }, [steps]);

  const handleJsonChange = (value: string) => {
    setJsonValue(value);
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) { setSteps(parsed); setJsonError(null); }
      else setJsonError("JSON must be an array of steps");
    } catch { setJsonError("Invalid JSON"); }
  };

  // ── Test alert handler ─────────────────────────────────────────────────────

  const handleTestAlert = async () => {
    if (!id || !alertRecipient.trim()) return;
    setTestAlertLoading(true);
    setTestAlertResult(null);
    try {
      const resp = await apiRequest("POST", `/api/flows/${id}/alerts/test`, {
        type: alertType,
        recipient: alertRecipient.trim(),
      });
      const data = await resp.json();
      setTestAlertResult(data);
    } catch (err) {
      setTestAlertResult({
        success: false,
        method: "error",
        error: err instanceof Error ? err.message : "Network error",
      });
    } finally {
      setTestAlertLoading(false);
    }
  };

  // ── Mutations ──────────────────────────────────────────────────────────────

  const createFlowMutation = useMutation({
    mutationFn: async (data: InsertFlow) => {
      const response = await apiRequest("POST", "/api/flows", data);
      return response.json();
    },
    onSuccess: async (data) => {
      if (alertEnabled && alertRecipient.trim()) {
        try {
          const triggers: AlertTrigger[] = [];
          if (alertExecutionFailed) triggers.push("execution_failed");
          if (alertSlaBreach) triggers.push("sla_breach");
          await apiRequest("POST", `/api/flows/${data.id}/alerts`, {
            name: `${data.name} alerts`,
            enabled: true,
            triggers,
            type: alertType,
            recipient: alertRecipient.trim(),
            slaBudgetMs:
              alertSlaBreach && typeof alertSlaBudgetMs === "number" && alertSlaBudgetMs > 0
                ? alertSlaBudgetMs
                : undefined,
          });
        } catch (err) {
          console.error("Failed to create alert config", err);
          toast({ title: "Flow created, but alert setup failed", description: err instanceof Error ? err.message : "Unknown error.", variant: "destructive" });
        }
      }
      toast({ title: "Flow created", description: `Flow "${data.name}" has been created successfully.` });
      queryClient.invalidateQueries({ queryKey: ["/api/flows"] });
      navigate(`/flows/${data.id}`);
    },
    onError: (error: Error) => {
      toast({ title: "Failed to create flow", description: error.message, variant: "destructive" });
    },
  });

  const updateFlowMutation = useMutation({
    mutationFn: async (data: Partial<InsertFlow>) => {
      const response = await apiRequest("PATCH", `/api/flows/${id}`, data);
      return response.json();
    },
    onSuccess: (data) => {
      toast({ title: "Flow updated", description: `Flow "${data.name}" has been updated successfully.` });
      queryClient.invalidateQueries({ queryKey: ["/api/flows"] });
      queryClient.invalidateQueries({ queryKey: ["/api/flows", id] });
      navigate(`/flows/${id}`);
    },
    onError: (error: Error) => {
      toast({ title: "Failed to update flow", description: error.message, variant: "destructive" });
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast({ title: "Validation error", description: "Flow name is required.", variant: "destructive" });
      return;
    }
    if (flowType === "application") {
      if (steps.length === 0) {
        toast({ title: "Validation error", description: "At least one step is required for application flows.", variant: "destructive" });
        return;
      }
      for (const [index, step] of Array.from(steps.entries())) {
        if (step.action === "goto" && (!step.url || step.url.trim() === "")) {
          toast({ title: "Validation error", description: `Step ${index + 1}: URL is required for "goto" action.`, variant: "destructive" });
          return;
        }
        if (["click", "fill", "waitForSelector", "hover", "select", "uploadFile", "type"].includes(step.action)) {
          if (!step.selector || step.selector.trim() === "") {
            toast({ title: "Validation error", description: `Step ${index + 1}: Selector is required for "${step.action}" action.`, variant: "destructive" });
            return;
          }
        }
        if (["select", "press", "uploadFile"].includes(step.action) && (step.value === undefined || step.value === null)) {
          toast({ title: "Validation error", description: `Step ${index + 1}: Value is required for "${step.action}" action.`, variant: "destructive" });
          return;
        }
        if (step.action === "use_credentials" && (!step.credentialId || !step.usernameSelector || !step.passwordSelector)) {
          toast({ title: "Validation error", description: `Step ${index + 1}: Credential step is incomplete.`, variant: "destructive" });
          return;
        }
      }
    } else if (flowType === "api") {
      if (!apiConfig?.url?.trim()) {
        toast({ title: "Validation error", description: "API URL is required.", variant: "destructive" });
        return;
      }
      try { new URL(apiConfig.url); } catch {
        toast({ title: "Validation error", description: "Please enter a valid URL.", variant: "destructive" });
        return;
      }
    }

    const normalizedSchedule =
      typeof scheduleIntervalMinutes === "number" && scheduleIntervalMinutes > 0
        ? scheduleIntervalMinutes
        : undefined;

    const data = {
      type: flowType!,
      name: name.trim(),
      description: description.trim() || null,
      steps: flowType === "application" ? steps : [],
      apiConfig: flowType === "api" ? apiConfig : undefined,
      isActive,
      browsers,
      parallelEnabled,
      scheduleIntervalMinutes: normalizedSchedule as any,
      clientName,
      projectName,
      tags,
      regions,
      multiRegionEnabled,
    } as InsertFlow;

    if (isEditing) updateFlowMutation.mutate(data);
    else createFlowMutation.mutate(data);
  };

  const isPending = createFlowMutation.isPending || updateFlowMutation.isPending;

  // ── Loading state ──────────────────────────────────────────────────────────

  if (isEditing && isLoading) {
    return (
      <div className="p-6 max-w-5xl mx-auto space-y-6">
        <div className="flex items-center gap-4">
          <Skeleton className="h-9 w-9" />
          <Skeleton className="h-8 w-48" />
        </div>
        <div className="flex gap-1 border-b border-border pb-2">
          {CONFIG_SECTIONS.map((s) => <Skeleton key={s.id} className="h-9 w-28" />)}
        </div>
        <Skeleton className="h-72" />
      </div>
    );
  }

  // ── Flow type selector (new flows) ─────────────────────────────────────────

  if (showTypeSelector && !isEditing) {
    return (
      <div className="p-6 max-w-6xl mx-auto space-y-6">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/flows" data-testid="button-back"><ArrowLeft className="h-4 w-4" /></Link>
          </Button>
          <div>
            <h1 className="text-2xl font-semibold" data-testid="text-page-title">Create New Flow</h1>
            <p className="text-sm text-muted-foreground mt-1">Choose the type of synthetic monitoring flow to create</p>
          </div>
        </div>
        <FlowTypeSelector selectedType={flowType} onSelect={setFlowType} onContinue={() => setShowTypeSelector(false)} />
      </div>
    );
  }

  // ── Main configure layout ──────────────────────────────────────────────────

  return (
    <div className="p-6 max-w-5xl mx-auto">

      {/* Header */}
      <div className="flex items-center gap-4 mb-6">
        <Button variant="ghost" size="icon" asChild>
          <Link href={isEditing ? `/flows/${id}` : "/flows"} data-testid="button-back">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-semibold" data-testid="text-page-title">
            {isEditing ? "Configure Flow" : "Create New Flow"}
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5 truncate">
            {isEditing ? (flow?.name ?? "") : "Define a new synthetic user flow to monitor"}
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit}>

        {/* Section navigation */}
        <div className="flex gap-0.5 border-b border-border mb-6 overflow-x-auto">
          {CONFIG_SECTIONS.map(({ id: sid, label, icon: Icon }) => (
            <button
              key={sid}
              type="button"
              onClick={() => setActiveSection(sid)}
              className={cn(
                "flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap transition-colors -mb-px",
                activeSection === sid
                  ? "border-primary text-primary bg-primary/5"
                  : "border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/40"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* ── IDENTITY ─────────────────────────────────────────────────────── */}
        {activeSection === "identity" && (
          <div className="space-y-5">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Name & Description</CardTitle>
                <CardDescription>Basic information about this monitor</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label htmlFor="name">Flow Name *</Label>
                  <Input
                    id="name" value={name} onChange={(e) => setName(e.target.value)}
                    required className="mt-1.5" data-testid="input-flow-name"
                  />
                </div>
                <div>
                  <Label htmlFor="description">Description</Label>
                  <Textarea
                    id="description" value={description} onChange={(e) => setDescription(e.target.value)}
                    rows={3} className="mt-1.5" data-testid="input-flow-description"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <Switch id="isActive" checked={isActive} onCheckedChange={setIsActive} data-testid="switch-is-active" />
                  <Label htmlFor="isActive" className="cursor-pointer">Active (include in scheduled runs)</Label>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Schedule & Browser</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="scheduleInterval">Execution interval (minutes)</Label>
                    <Input
                      id="scheduleInterval" type="number" min={0}
                      placeholder="0 (manual only)"
                      value={scheduleIntervalMinutes === "" ? "" : scheduleIntervalMinutes}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === "") setScheduleIntervalMinutes("");
                        else { const n = parseInt(v, 10); setScheduleIntervalMinutes(Number.isNaN(n) ? "" : n); }
                      }}
                      className="font-mono mt-1.5" data-testid="input-schedule-interval"
                    />
                    <p className="text-xs text-muted-foreground mt-1">0 or blank = manual-only runs.</p>
                  </div>
                  {flowType === "application" && (
                    <div>
                      <Label htmlFor="browsers">Browser</Label>
                      <Select value={browsers[0]} onValueChange={(v: FlowBrowser) => setBrowsers([v])}>
                        <SelectTrigger id="browsers" className="mt-1.5" data-testid="select-browser">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="chromium">Chromium</SelectItem>
                          <SelectItem value="firefox">Firefox</SelectItem>
                          <SelectItem value="webkit">WebKit</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>
                {flowType === "application" && (
                  <div className="flex items-center gap-3">
                    <Switch id="parallelEnabled" checked={parallelEnabled} onCheckedChange={setParallelEnabled} data-testid="switch-parallel-enabled" />
                    <Label htmlFor="parallelEnabled" className="cursor-pointer">Allow parallel executions</Label>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Organisation</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label htmlFor="clientName">Client</Label>
                  {clients.length > 0 ? (
                    <Select value={clientName} onValueChange={setClientName}>
                      <SelectTrigger id="clientName" className="mt-1.5">
                        <SelectValue placeholder="Select a client…" />
                      </SelectTrigger>
                      <SelectContent>
                        {clients.map((c) => <SelectItem key={c.id} value={c.name}>{c.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  ) : (
                    <p className="mt-1.5 text-xs text-muted-foreground border rounded-md px-3 py-2 bg-muted/40">
                      No clients configured — go to <strong>Settings → Clients</strong> to add one.
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground mt-1">The client or business unit this monitor belongs to.</p>
                </div>
                <div>
                  <Label htmlFor="projectName">Project</Label>
                  <Input id="projectName" value={projectName} onChange={(e) => setProjectName(e.target.value)} className="mt-1.5" />
                  <p className="text-xs text-muted-foreground mt-1">Group this flow under a project for analytics.</p>
                </div>
                <div>
                  <Label htmlFor="tags">Tags</Label>
                  <div className="flex gap-2 mt-1.5">
                    <Input
                      id="tags" placeholder="Add tag, press Enter"
                      value={tagInput} onChange={(e) => setTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.key === "Enter" || e.key === ",") && tagInput.trim()) {
                          e.preventDefault();
                          const t = tagInput.trim().replace(/,$/, "");
                          if (t && !tags.includes(t)) setTags((prev) => [...prev, t]);
                          setTagInput("");
                        }
                      }}
                      className="text-sm"
                    />
                  </div>
                  {tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {tags.map((tag) => (
                        <TagBadge key={tag} tag={tag} onRemove={() => setTags((prev) => prev.filter((x) => x !== tag))} />
                      ))}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground mt-1">Tags help filter and categorize flows globally.</p>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* ── ALERTS ───────────────────────────────────────────────────────── */}
        {activeSection === "alerts" && (
          <div className="space-y-5">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Alert Configuration</CardTitle>
                <CardDescription>Get notified when this flow fails or breaches SLA thresholds</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="flex items-center gap-3">
                  <Switch id="alertEnabled" checked={alertEnabled} onCheckedChange={setAlertEnabled} data-testid="switch-alert-enabled" />
                  <Label htmlFor="alertEnabled" className="cursor-pointer">Enable alerts for this flow</Label>
                </div>

                {alertEnabled && (
                  <div className="space-y-5 pt-1">
                    {/* Channel + recipient */}
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <Label htmlFor="alertType">Channel</Label>
                        <Select value={alertType} onValueChange={(v: AlertType) => setAlertType(v)}>
                          <SelectTrigger id="alertType" className="mt-1.5" data-testid="select-alert-type">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="email">Email</SelectItem>
                            <SelectItem value="webhook">Webhook</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label htmlFor="alertRecipient">
                          {alertType === "email" ? "Email address" : "Webhook URL"}
                        </Label>
                        <Input
                          id="alertRecipient"
                          placeholder={alertType === "email" ? "you@example.com" : "https://hooks.example.com/..."}
                          value={alertRecipient} onChange={(e) => setAlertRecipient(e.target.value)}
                          className="mt-1.5" data-testid="input-alert-recipient"
                        />
                      </div>
                    </div>

                    {/* Triggers */}
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Notify on</p>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex items-center gap-2">
                          <Switch id="alertExecutionFailed" checked={alertExecutionFailed} onCheckedChange={setAlertExecutionFailed} data-testid="switch-alert-execution-failed" />
                          <Label htmlFor="alertExecutionFailed" className="cursor-pointer text-sm">Execution failure</Label>
                        </div>
                        <div className="flex items-center gap-2">
                          <Switch id="alertSlaBreach" checked={alertSlaBreach} onCheckedChange={setAlertSlaBreach} data-testid="switch-alert-sla-breach" />
                          <Label htmlFor="alertSlaBreach" className="cursor-pointer text-sm">SLA breach (slow steps)</Label>
                        </div>
                      </div>
                    </div>

                    {alertSlaBreach && (
                      <div className="sm:w-1/2">
                        <Label htmlFor="alertSlaBudgetMs">SLA budget per step (ms)</Label>
                        <Input
                          id="alertSlaBudgetMs" type="number" min={0}
                          value={alertSlaBudgetMs === "" ? "" : alertSlaBudgetMs}
                          onChange={(e) => {
                            const v = e.target.value;
                            if (v === "") setAlertSlaBudgetMs("");
                            else { const n = parseInt(v, 10); setAlertSlaBudgetMs(Number.isNaN(n) ? "" : n); }
                          }}
                          className="font-mono mt-1.5" data-testid="input-alert-sla-budget"
                        />
                      </div>
                    )}

                    {/* ── Test Alert ──────────────────────────────────────── */}
                    <Separator />
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold">Test Alert</p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {isEditing && alertRecipient.trim()
                              ? `Send a sample failure alert to verify your ${alertType === "email" ? "email" : "webhook"} setup.`
                              : !isEditing
                                ? "Save the flow first to enable alert testing."
                                : "Enter a recipient above to enable testing."}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleTestAlert}
                          disabled={testAlertLoading || !isEditing || !alertRecipient.trim()}
                          className="shrink-0"
                          data-testid="button-test-alert"
                        >
                          {testAlertLoading
                            ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />Sending…</>
                            : <><Send className="h-3.5 w-3.5 mr-1.5" />Send Test Alert</>}
                        </Button>
                      </div>

                      {/* Result */}
                      {testAlertResult && (
                        <div className="space-y-4">
                          {/* Status banner */}
                          <div className={cn(
                            "flex items-start gap-3 rounded-lg border px-4 py-3",
                            testAlertResult.success
                              ? "bg-emerald-500/5 border-emerald-500/20"
                              : "bg-destructive/5 border-destructive/20"
                          )}>
                            {testAlertResult.success
                              ? <CheckCircle2 className="h-4 w-4 text-emerald-500 mt-0.5 shrink-0" />
                              : <AlertTriangle className="h-4 w-4 text-destructive mt-0.5 shrink-0" />}
                            <div className="flex-1 min-w-0">
                              <p className={cn(
                                "text-sm font-semibold",
                                testAlertResult.success ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"
                              )}>
                                {testAlertResult.success ? "Test alert sent successfully" : "Alert delivery failed"}
                              </p>
                              <p className="text-xs text-muted-foreground mt-0.5 break-all">
                                {testAlertResult.success
                                  ? `Delivered via ${testAlertResult.method.toUpperCase()} → ${alertRecipient}`
                                  : testAlertResult.error ?? "Unknown error"}
                              </p>
                            </div>
                          </div>

                          {/* Email preview */}
                          {alertType === "email" && testAlertResult.previewPayload && (
                            <div className="space-y-2">
                              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                                Preview — exactly how the alert looks
                              </p>
                              <AlertEmailPreviewCard data={testAlertResult.previewPayload} />
                            </div>
                          )}

                          {/* Webhook preview */}
                          {alertType === "webhook" && testAlertResult.previewPayload?.webhookBody && (
                            <div className="space-y-2">
                              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                                Preview — webhook payload sent
                              </p>
                              <div className="bg-muted rounded-lg border border-border overflow-auto max-h-52">
                                <pre className="p-4 text-xs font-mono text-foreground whitespace-pre-wrap">
                                  {JSON.stringify(testAlertResult.previewPayload.webhookBody, null, 2)}
                                </pre>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* ── Log Alert Rules card (edit mode only) ────────────────────── */}
            {isEditing && id && <LogAlertRulesCard flowId={id} />}
          </div>
        )}

        {/* ── MULTI-REGION ─────────────────────────────────────────────────── */}
        {activeSection === "regions" && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Globe className="h-4 w-4 text-primary" />
                Multi-Region Execution
              </CardTitle>
              <CardDescription>
                Select regions where this flow should run in parallel. Workers in each region
                will independently execute the flow and report results back.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-3">
                <Switch id="multiRegionEnabled" checked={multiRegionEnabled} onCheckedChange={setMultiRegionEnabled} />
                <Label htmlFor="multiRegionEnabled" className="cursor-pointer">Enable multi-region execution</Label>
              </div>
              {multiRegionEnabled && (
                <>
                  <RegionSelector selectedRegions={regions} onChange={setRegions} />
                  {regions.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Selected: <span className="font-mono font-medium text-foreground">{regions.join(", ")}</span>
                    </p>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        )}

        {/* ── EDIT FLOW ────────────────────────────────────────────────────── */}
        {activeSection === "flow" && (
          flowType === "application" ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Flow Steps</CardTitle>
                <CardDescription>Define the steps that make up this user flow</CardDescription>
              </CardHeader>
              <CardContent>
                <Tabs defaultValue="builder" className="w-full">
                  <TabsList className="mb-4">
                    <TabsTrigger value="builder" data-testid="tab-builder">Visual Builder</TabsTrigger>
                    <TabsTrigger value="json" data-testid="tab-json">JSON Editor</TabsTrigger>
                    <TabsTrigger value="record" data-testid="tab-record">Record in Browser</TabsTrigger>
                  </TabsList>
                  <TabsContent value="builder">
                    <StepBuilder steps={steps} onChange={setSteps} />
                  </TabsContent>
                  <TabsContent value="json">
                    <div className="space-y-2">
                      <Textarea
                        value={jsonValue} onChange={(e) => handleJsonChange(e.target.value)}
                        className="font-mono text-sm min-h-96"
                        placeholder='[{"id": "step_1", "action": "goto", "url": "https://example.com"}]'
                        data-testid="textarea-json-editor"
                      />
                      {jsonError && <p className="text-sm text-destructive">{jsonError}</p>}
                    </div>
                  </TabsContent>
                  <TabsContent value="record">
                    <div className="space-y-5">
                      <ExtensionRecorderPanel />
                      <Separator />
                      <div className="space-y-4">
                        <div>
                          <Label htmlFor="recordStartUrl">Start URL *</Label>
                          <Input
                            id="recordStartUrl" type="url"
                            value={recordStartUrl} onChange={(e) => setRecordStartUrl(e.target.value)}
                            className="font-mono text-sm mt-1.5" data-testid="input-record-start-url"
                          />
                          <p className="text-xs text-muted-foreground mt-1">
                            The extension will begin recording from this URL. You can navigate anywhere from there.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <Button
                            type="button"
                            onClick={async () => {
                              try {
                                if (!recordStartUrl.trim()) {
                                  toast({ title: "Start URL required", description: "Please enter a valid URL to start recording.", variant: "destructive" });
                                  return;
                                }
                                setIsStartingRecording(true);
                                setRecordingSessionId(null);
                                setRecordedStepsCount(0);
                                const res = await apiRequest("POST", "/api/flows/record/start", { startUrl: recordStartUrl.trim() });
                                const data = await res.json();
                                setRecordingSessionId(data.sessionId);
                                setRecordedStepsCount(data.stepsRecorded ?? 0);
                                toast({ title: "Recording started", description: "A browser window should now be open. Interact with it to record steps." });
                              } catch (err) {
                                toast({ title: "Failed to start recording", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" });
                              } finally { setIsStartingRecording(false); }
                            }}
                            disabled={isStartingRecording}
                            data-testid="button-start-recording"
                          >
                            {isStartingRecording ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Starting…</> : <><Play className="h-4 w-4 mr-2" />Start Recording</>}
                          </Button>

                          <Button
                            type="button" variant="outline"
                            onClick={async () => {
                              try {
                                setIsLoadingRecording(true);
                                const res = await apiRequest("GET", "/api/flows/record/session");
                                const data = await res.json();
                                setRecordingSessionId(data.sessionId);
                                setRecordedStepsCount(data.stepsRecorded);
                                toast({ title: "Recording status updated", description: `${data.stepsRecorded} step(s) recorded so far.` });
                              } catch (err) {
                                toast({ title: "No active recording", description: err instanceof Error ? err.message : "Start a recording to see its status.", variant: "destructive" });
                              } finally { setIsLoadingRecording(false); }
                            }}
                            disabled={isStartingRecording}
                            data-testid="button-refresh-recording"
                          >
                            {isLoadingRecording ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Refreshing…</> : "Refresh Recording"}
                          </Button>

                          <Button
                            type="button" variant="secondary"
                            onClick={async () => {
                              try {
                                setIsLoadingRecording(true);
                                const res = await apiRequest("GET", "/api/flows/record/session");
                                const data = await res.json();
                                const recorded = (data.steps || []) as FlowStepDefinition[];
                                if (!recorded.length) {
                                  toast({ title: "No steps recorded yet", description: "Interact with the browser window and refresh before importing.", variant: "destructive" });
                                  return;
                                }
                                const cleanedSteps: FlowStepDefinition[] = [];
                                for (const step of recorded) {
                                  if (step.action === "waitForNavigation") continue;
                                  if (step.action === "goto" && (!step.url || step.url.trim() === "")) continue;
                                  if (["click", "fill", "waitForSelector", "hover", "select", "uploadFile", "type"].includes(step.action) && (!step.selector || step.selector.trim() === "")) continue;
                                  if (["select", "press", "uploadFile"].includes(step.action) && (step.value === undefined || step.value === null)) continue;
                                  if (step.action === "use_credentials" && (!step.credentialId || !step.usernameSelector || !step.passwordSelector)) continue;
                                  cleanedSteps.push({ ...step, timeout: step.timeout || 30000 });
                                }
                                if (cleanedSteps.length === 0) {
                                  toast({ title: "No valid steps to import", description: "Recorded steps were invalid. Please try recording again.", variant: "destructive" });
                                  return;
                                }
                                setSteps(cleanedSteps);
                                setRecordedStepsCount(cleanedSteps.length);
                                toast({ title: "Steps imported", description: `${cleanedSteps.length} recorded step(s) loaded into the builder.` });
                              } catch (err) {
                                toast({ title: "Failed to import recorded steps", description: err instanceof Error ? err.message : "Start a recording and try again.", variant: "destructive" });
                              } finally { setIsLoadingRecording(false); }
                            }}
                            data-testid="button-import-recorded-steps"
                          >
                            Use Recorded Steps
                          </Button>

                          <Button
                            type="button" variant="ghost"
                            onClick={async () => {
                              try {
                                await apiRequest("POST", "/api/flows/record/cancel");
                                setRecordingSessionId(null);
                                setRecordedStepsCount(0);
                                toast({ title: "Recording cancelled", description: "The recorder has been stopped and the browser will close." });
                              } catch (err) {
                                toast({ title: "Failed to cancel recording", description: err instanceof Error ? err.message : "No active recording was found.", variant: "destructive" });
                              }
                            }}
                            data-testid="button-cancel-recording"
                          >
                            <Square className="h-4 w-4 mr-2" />Cancel Recording
                          </Button>
                        </div>

                        <Separator />

                        <div className="text-sm text-muted-foreground space-y-1">
                          <p><span className="font-medium text-foreground">Session:</span>{" "}{recordingSessionId ?? "Not started"}</p>
                          <p><span className="font-medium text-foreground">Steps recorded:</span>{" "}<span className="font-mono">{recordedStepsCount}</span></p>
                          <p className="text-xs">
                            Tip: perform your usual journey in the opened browser (clicks, fills, navigation) then
                            refresh and import the steps. You can still edit them in the Visual Builder afterward.
                          </p>
                        </div>
                      </div>
                    </div>
                  </TabsContent>
                </Tabs>
              </CardContent>
            </Card>
          ) : (
            <ApiFlowEditor config={apiConfig} onChange={setApiConfig} />
          )
        )}

        {/* ── Save / Cancel ─────────────────────────────────────────────────── */}
        <div className="flex items-center justify-end gap-3 pt-6 mt-6 border-t border-border">
          <Button type="button" variant="outline" asChild>
            <Link href={isEditing ? `/flows/${id}` : "/flows"} data-testid="button-cancel">Cancel</Link>
          </Button>
          <Button type="submit" disabled={isPending || !!jsonError} data-testid="button-save-flow">
            {isPending
              ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Saving…</>
              : <><Save className="h-4 w-4 mr-2" />{isEditing ? "Save Changes" : "Create Flow"}</>}
          </Button>
        </div>

      </form>
    </div>
  );
}
