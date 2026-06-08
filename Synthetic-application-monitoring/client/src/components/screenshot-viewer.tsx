import { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ChevronLeft, ChevronRight, X, ExternalLink, Clock, Globe,
  ChevronDown, AlertTriangle, Zap, CheckCircle2, Circle, Image as ImageIcon,
  Bell, BellPlus, Plus, Trash2, Loader2,
} from "lucide-react";
import type { StepResult } from "@shared/schema";
import { cn } from "@/lib/utils";
import { ScreenshotImage } from "@/components/screenshot-image";
import { apiRequest } from "@/lib/queryClient";

function getSpeedTier(ms: number) {
  if (ms < 1000) return { label: "fast",      color: "text-emerald-500" };
  if (ms < 3000) return { label: "normal",    color: "text-amber-500"   };
  if (ms < 8000) return { label: "slow",      color: "text-orange-500"  };
  return           { label: "very slow", color: "text-red-500"     };
}

const ACTION_COLORS: Record<string, string> = {
  goto:              "text-blue-500",
  click:             "text-violet-500",
  fill:              "text-emerald-500",
  waitForSelector:   "text-amber-500",
  wait_for_selector: "text-amber-500",
  use_credentials:   "text-rose-500",
  screenshot:        "text-cyan-500",
  evaluate:          "text-orange-500",
};

// ── Alert setup state ─────────────────────────────────────────────────────────

interface AlertSetup {
  source: "console" | "failed_request" | "error";
  pattern: string;
}

// ── Set Alert mini-form component ─────────────────────────────────────────────

function SetAlertForm({
  setup,
  flowId,
  onDone,
  onCancel,
}: {
  setup: AlertSetup;
  flowId: string;
  onDone: (msg: string) => void;
  onCancel: () => void;
}) {
  const [description, setDescription]   = useState("");
  const [matchType, setMatchType]        = useState<"contains" | "exact">("contains");
  const [emailInput, setEmailInput]      = useState("");
  const [recipients, setRecipients]      = useState<string[]>([]);
  const [saving, setSaving]              = useState(false);
  const [error, setError]                = useState<string | null>(null);

  const addEmail = () => {
    const e = emailInput.trim();
    if (!e || recipients.includes(e)) return;
    setRecipients((prev) => [...prev, e]);
    setEmailInput("");
  };

  const removeEmail = (email: string) =>
    setRecipients((prev) => prev.filter((r) => r !== email));

  const handleSave = async () => {
    if (recipients.length === 0) {
      setError("Add at least one email recipient.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiRequest("POST", `/api/flows/${flowId}/log-alerts`, {
        source: setup.source,
        pattern: setup.pattern,
        matchType,
        description: description.trim() || undefined,
        recipients,
      });
      onDone(`Alert created — you'll be notified when "${setup.pattern}" appears again.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save alert");
    } finally {
      setSaving(false);
    }
  };

  const sourceLabel =
    setup.source === "console"         ? "Console log"
    : setup.source === "failed_request" ? "Failed request"
    :                                      "Step error";

  return (
    <div className="border border-primary/30 bg-primary/5 rounded-lg p-3 space-y-3 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-primary">
          <BellPlus className="h-3.5 w-3.5" />
          Set Log Alert
        </div>
        <button type="button" onClick={onCancel} className="text-muted-foreground hover:text-foreground">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Source + pattern (read-only preview) */}
      <div className="space-y-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-muted-foreground">Source:</span>
          <span className="bg-muted px-1.5 py-0.5 rounded font-mono text-[10px]">{sourceLabel}</span>
        </div>
        <div className="bg-muted rounded px-2 py-1 font-mono text-[10px] break-all text-foreground border border-border">
          {setup.pattern}
        </div>
      </div>

      {/* Match type */}
      <div className="flex items-center gap-3">
        <span className="text-muted-foreground shrink-0">Match:</span>
        {(["contains", "exact"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setMatchType(t)}
            className={cn(
              "px-2 py-0.5 rounded text-[10px] font-medium border transition-colors",
              matchType === t
                ? "bg-primary text-primary-foreground border-primary"
                : "border-border text-muted-foreground hover:text-foreground"
            )}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Description */}
      <div>
        <Label className="text-[10px] text-muted-foreground uppercase tracking-wide">Label (optional)</Label>
        <Input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="e.g. API 500 error in checkout"
          className="mt-1 h-7 text-xs"
        />
      </div>

      {/* Email recipients */}
      <div className="space-y-1.5">
        <Label className="text-[10px] text-muted-foreground uppercase tracking-wide">Alert recipients *</Label>
        <div className="flex gap-1.5">
          <Input
            type="email"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addEmail(); }}}
            placeholder="you@example.com"
            className="h-7 text-xs flex-1"
          />
          <Button type="button" size="sm" variant="outline" onClick={addEmail} className="h-7 px-2">
            <Plus className="h-3 w-3" />
          </Button>
        </div>
        {recipients.length > 0 && (
          <div className="flex flex-col gap-1 mt-1">
            {recipients.map((r) => (
              <div key={r} className="flex items-center justify-between bg-muted rounded px-2 py-0.5 font-mono text-[10px]">
                <span className="truncate">{r}</span>
                <button type="button" onClick={() => removeEmail(r)} className="text-muted-foreground hover:text-destructive ml-1">
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {error && <p className="text-destructive text-[10px]">{error}</p>}

      <div className="flex gap-2 pt-1">
        <Button type="button" size="sm" onClick={handleSave} disabled={saving} className="h-7 text-xs flex-1">
          {saving
            ? <><Loader2 className="h-3 w-3 mr-1.5 animate-spin" />Saving…</>
            : <><Bell className="h-3 w-3 mr-1.5" />Create Alert</>}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel} className="h-7 text-xs">
          Cancel
        </Button>
      </div>
    </div>
  );
}

// ── Props ─────────────────────────────────────────────────────────────────────

interface ScreenshotViewerProps {
  isOpen: boolean;
  onClose: () => void;
  steps: StepResult[];
  initialStepIndex?: number;
  executionError?: string;
  /** Flow ID — required to enable "Set Alert" on log entries */
  flowId?: string;
}

// ── Main component ────────────────────────────────────────────────────────────

export function ScreenshotViewer({
  isOpen, onClose, steps, initialStepIndex = 0, executionError, flowId,
}: ScreenshotViewerProps) {
  const [currentIndex, setCurrentIndex] = useState(initialStepIndex);
  const [assetsOpen, setAssetsOpen]           = useState(false);
  const [failedAssetsOpen, setFailedAssetsOpen] = useState(false);
  const [logsOpen, setLogsOpen]               = useState(false);

  // Alert setup state
  const [alertSetup, setAlertSetup]     = useState<AlertSetup | null>(null);
  const [alertSuccessMsg, setAlertSuccessMsg] = useState<string | null>(null);

  const hasSteps = steps.length > 0;
  const currentStep = hasSteps ? steps[currentIndex] : undefined;

  useEffect(() => {
    if (isOpen) {
      setCurrentIndex(initialStepIndex);
      setAssetsOpen(false);
      setLogsOpen(false);
      setAlertSetup(null);
      setAlertSuccessMsg(null);
    }
  }, [isOpen, initialStepIndex]);

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (!isOpen) return;
    if (e.key === "ArrowLeft")  setCurrentIndex(p => Math.max(0, p - 1));
    if (e.key === "ArrowRight") setCurrentIndex(p => Math.min(steps.length - 1, p + 1));
    if (e.key === "Escape")     onClose();
  }, [isOpen, steps.length, onClose]);

  useEffect(() => {
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  useEffect(() => {
    setAssetsOpen(false);
    setFailedAssetsOpen(false);
    setLogsOpen(false);
    setAlertSetup(null);
    setAlertSuccessMsg(null);
  }, [currentIndex]);

  // Helper: open alert setup panel
  const openAlert = (source: AlertSetup["source"], pattern: string) => {
    setAlertSetup({ source, pattern });
    setAlertSuccessMsg(null);
    // Expand the relevant section so user sees context
    if (source === "console") setLogsOpen(true);
    if (source === "failed_request") setFailedAssetsOpen(true);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      role="dialog"
      aria-modal="true"
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />

      {/* Modal shell */}
      <div className="relative w-full max-w-6xl mx-4 max-h-[95vh] flex flex-col rounded-xl overflow-hidden border border-border shadow-2xl bg-card">

        {/* ── Top bar ──────────────────────────────────────────────────────────── */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-border bg-muted/40 shrink-0">
          <div className="flex items-center gap-3">
            {hasSteps ? (
              <>
                <div className={cn(
                  "flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold",
                  currentStep?.status === "success"
                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                    : "bg-destructive/10 text-destructive border border-destructive/20"
                )}>
                  {currentStep?.status === "success"
                    ? <CheckCircle2 className="h-3 w-3" />
                    : <AlertTriangle className="h-3 w-3" />}
                  {currentStep?.status?.toUpperCase()}
                </div>

                <div className="text-sm font-medium text-foreground">
                  Step <span className="font-semibold tabular-nums">{currentIndex + 1}</span>
                  <span className="text-muted-foreground mx-1">/</span>
                  <span className="text-muted-foreground">{steps.length}</span>
                </div>

                {currentStep?.action && (
                  <span className={cn("text-xs font-mono font-medium", ACTION_COLORS[currentStep.action] ?? "text-muted-foreground")}>
                    {currentStep.action}
                  </span>
                )}
              </>
            ) : (
              <div className="flex items-center gap-2 text-sm font-medium text-destructive">
                <AlertTriangle className="h-4 w-4" />
                Execution failed — no steps recorded
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden sm:block text-[11px] text-muted-foreground font-mono">
              ← → navigate · esc close
            </span>
            <Button variant="ghost" size="icon" onClick={onClose} className="h-7 w-7 rounded-md">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {hasSteps ? (
          <div className="flex flex-1 min-h-0 overflow-hidden">

            {/* ── Left: screenshot + filmstrip ─────────────────────────────────── */}
            <div className="flex flex-col flex-1 min-w-0 overflow-hidden">

              {/* Screenshot area */}
              <div className="flex-1 min-h-0 relative flex items-center justify-center bg-muted/20 overflow-hidden">
                {currentStep?.screenshotPath || currentStep?.screenshotMetadata ? (
                  <ScreenshotImage
                    stepResult={currentStep}
                    alt={`Step ${currentIndex + 1} screenshot`}
                    className="max-w-full max-h-full object-contain"
                    data-testid={`img-screenshot-${currentIndex}`}
                  />
                ) : (
                  <div className="flex flex-col items-center gap-3 text-muted-foreground">
                    <ImageIcon className="h-10 w-10 opacity-30" />
                    <span className="text-xs font-mono">No screenshot available</span>
                  </div>
                )}

                {/* Prev / next overlays */}
                <button
                  onClick={() => setCurrentIndex(p => Math.max(0, p - 1))}
                  disabled={currentIndex === 0}
                  className="absolute left-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-lg bg-background/80 border border-border flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-20 disabled:cursor-not-allowed transition-all backdrop-blur-sm"
                  aria-label="Previous step"
                  data-testid="button-previous-step"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  onClick={() => setCurrentIndex(p => Math.min(steps.length - 1, p + 1))}
                  disabled={currentIndex === steps.length - 1}
                  className="absolute right-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-lg bg-background/80 border border-border flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-20 disabled:cursor-not-allowed transition-all backdrop-blur-sm"
                  aria-label="Next step"
                  data-testid="button-next-step"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </div>

              {/* Filmstrip */}
              <div className="flex gap-1.5 px-3 py-2.5 bg-muted/30 border-t border-border overflow-x-auto shrink-0">
                {steps.map((step, index) => (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => setCurrentIndex(index)}
                    className={cn(
                      "relative flex-shrink-0 w-16 h-11 rounded-md overflow-hidden border transition-all",
                      index === currentIndex
                        ? "ring-2 ring-primary border-primary/60 scale-105"
                        : "border-border opacity-60 hover:opacity-90 hover:border-border/80"
                    )}
                    data-testid={`thumb-step-${index}`}
                    aria-label={`Go to step ${index + 1}`}
                  >
                    {step.screenshotPath || step.screenshotMetadata ? (
                      <ScreenshotImage stepResult={step} alt={`Step ${index + 1}`} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-muted flex items-center justify-center">
                        <ImageIcon className="h-3 w-3 text-muted-foreground/40" />
                      </div>
                    )}
                    {/* Status dot */}
                    <div className={cn(
                      "absolute top-1 right-1 w-2 h-2 rounded-full border border-background",
                      step.status === "success" ? "bg-emerald-500" : step.status === "failed" ? "bg-destructive" : "bg-muted-foreground/40"
                    )} />
                    {/* Step number */}
                    <div className="absolute bottom-0 inset-x-0 h-4 bg-gradient-to-t from-black/60 to-transparent flex items-end justify-center pb-0.5">
                      <span className="text-[9px] text-white/80 font-mono">{index + 1}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* ── Right: step details panel ─────────────────────────────────────── */}
            <div className="w-80 shrink-0 border-l border-border bg-card flex flex-col overflow-hidden">
              <div className="px-4 py-3 border-b border-border">
                <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-semibold mb-0.5">Step Details</p>
                <p className="text-sm font-semibold text-foreground font-mono">
                  {currentStep?.action || "—"}
                </p>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">

                {/* Timing */}
                <div className="space-y-1.5">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-semibold">Timing</p>
                  {currentStep?.responseTime != null ? (
                    <div className="flex items-baseline gap-2">
                      <span className="text-xl font-bold text-foreground tabular-nums">
                        {currentStep.responseTime.toLocaleString()}
                      </span>
                      <span className="text-muted-foreground text-xs">ms</span>
                      <span className={cn("text-[11px] font-semibold ml-auto", getSpeedTier(currentStep.responseTime).color)}>
                        {getSpeedTier(currentStep.responseTime).label}
                      </span>
                    </div>
                  ) : (
                    <span className="text-muted-foreground">N/A</span>
                  )}
                  {(currentStep as any)?.smartTimeoutUsed && (
                    <div className="flex items-center gap-1 text-primary text-[11px] mt-1">
                      <Zap className="h-2.5 w-2.5" />smart timeout active
                    </div>
                  )}
                </div>

                {/* Selector */}
                {currentStep?.selector && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-semibold">Selector</p>
                    <div className="bg-muted rounded-md px-2.5 py-2 border border-border break-all text-[11px] text-foreground font-mono">
                      {currentStep.selector}
                    </div>
                  </div>
                )}

                {/* Value */}
                {currentStep?.value && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-semibold">Value</p>
                    <div className="bg-muted rounded-md px-2.5 py-2 border border-border break-all text-[11px] text-foreground font-mono">
                      "{currentStep.value}"
                    </div>
                  </div>
                )}

                {/* Page URL */}
                {currentStep?.pageUrl && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-semibold">Page URL</p>
                    <a
                      href={currentStep.pageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-start gap-1 text-primary hover:text-primary/80 text-[11px] break-all group font-mono"
                      data-testid="link-page-url"
                    >
                      <Globe className="h-2.5 w-2.5 mt-0.5 shrink-0" />
                      {currentStep.pageUrl}
                      <ExternalLink className="h-2.5 w-2.5 shrink-0 mt-0.5 opacity-50" />
                    </a>
                  </div>
                )}

                {/* HTTP status */}
                {currentStep?.httpStatus && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-semibold">HTTP Status</p>
                    <span className={cn(
                      "text-sm font-bold tabular-nums",
                      currentStep.httpStatus >= 200 && currentStep.httpStatus < 300
                        ? "text-emerald-600 dark:text-emerald-400"
                        : currentStep.httpStatus >= 400
                          ? "text-destructive"
                          : "text-foreground"
                    )}>
                      {currentStep.httpStatus}
                    </span>
                  </div>
                )}

                {/* Error */}
                {currentStep?.error && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] text-destructive uppercase tracking-widest font-semibold">Error</p>
                      {flowId && (
                        <button
                          type="button"
                          title="Set alert for this error pattern"
                          onClick={() => openAlert("error", currentStep.error!)}
                          className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-primary transition-colors"
                        >
                          <BellPlus className="h-3 w-3" />
                          Set Alert
                        </button>
                      )}
                    </div>
                    <div className="bg-destructive/8 border border-destructive/20 rounded-md p-2.5 text-destructive text-[11px] break-words font-mono">
                      {currentStep.error}
                    </div>
                  </div>
                )}

                {/* Health summary counts */}
                {(Array.isArray(currentStep?.assets) || Array.isArray(currentStep?.failedAssets) || Array.isArray(currentStep?.consoleLogs)) && (
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    {Array.isArray(currentStep?.assets) && (
                      <div className="bg-muted rounded-md p-2 text-center border border-border">
                        <div className="text-base font-bold text-foreground tabular-nums">{currentStep!.assets!.length}</div>
                        <div className="text-[9px] text-muted-foreground uppercase tracking-widest">assets</div>
                      </div>
                    )}
                    {Array.isArray(currentStep?.failedAssets) && (
                      <div className={cn("rounded-md p-2 text-center border", currentStep!.failedAssets!.length > 0 ? "bg-destructive/8 border-destructive/20" : "bg-muted border-border")}>
                        <div className={cn("text-base font-bold tabular-nums", currentStep!.failedAssets!.length > 0 ? "text-destructive" : "text-foreground")}>{currentStep!.failedAssets!.length}</div>
                        <div className="text-[9px] text-muted-foreground uppercase tracking-widest">failed</div>
                      </div>
                    )}
                    {Array.isArray(currentStep?.consoleLogs) && (
                      <div className="bg-muted rounded-md p-2 text-center border border-border">
                        <div className="text-base font-bold text-foreground tabular-nums">{currentStep!.consoleLogs!.length}</div>
                        <div className="text-[9px] text-muted-foreground uppercase tracking-widest">logs</div>
                      </div>
                    )}
                  </div>
                )}

                {/* Asset timings */}
                {Array.isArray(currentStep?.assets) && currentStep!.assets!.length > 0 && (
                  <div className="border border-border rounded-md overflow-hidden">
                    <button
                      type="button"
                      className="flex items-center justify-between w-full px-3 py-2.5 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
                      onClick={() => setAssetsOpen(p => !p)}
                      data-testid="button-toggle-assets"
                    >
                      <span>Assets ({currentStep!.assets!.length})</span>
                      <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", assetsOpen && "rotate-180")} />
                    </button>
                    {assetsOpen && (
                      <div className="border-t border-border max-h-36 overflow-auto divide-y divide-border">
                        {currentStep!.assets!.map((asset, idx) => (
                          <div key={`${asset.url}-${idx}`} className="flex items-start justify-between gap-2 px-3 py-1.5 text-[10px]" data-testid={`row-asset-${idx}`}>
                            <span className="text-muted-foreground break-all flex-1 font-mono">{asset.url}</span>
                            <span className={cn("shrink-0 tabular-nums font-semibold font-mono", (asset.durationMs ?? 0) < 1000 ? "text-emerald-600 dark:text-emerald-400" : (asset.durationMs ?? 0) < 3000 ? "text-amber-600 dark:text-amber-400" : "text-destructive")}>
                              {(asset.durationMs ?? 0).toFixed(0)}ms
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Failed assets detail */}
                {Array.isArray(currentStep?.failedAssets) && currentStep!.failedAssets!.length > 0 && (
                  <div className="border border-destructive/30 rounded-md overflow-hidden">
                    <button
                      type="button"
                      className="flex items-center justify-between w-full px-3 py-2.5 text-[11px] font-medium text-destructive hover:bg-destructive/5 transition-colors"
                      onClick={() => setFailedAssetsOpen(p => !p)}
                      data-testid="button-toggle-failed-assets"
                    >
                      <span>Failed Requests ({currentStep!.failedAssets!.length})</span>
                      <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", failedAssetsOpen && "rotate-180")} />
                    </button>
                    {failedAssetsOpen && (
                      <div className="border-t border-destructive/20 overflow-auto divide-y divide-destructive/10 bg-destructive/5">
                        {currentStep!.failedAssets!.map((asset, idx) => (
                          <div
                            key={`${asset.url}-${idx}`}
                            className="group flex items-start justify-between gap-2 px-3 py-1.5 text-[10px]"
                            data-testid={`row-failed-asset-${idx}`}
                          >
                            <span className="text-muted-foreground break-all flex-1 font-mono">{asset.url}</span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {asset.status != null && (
                                <span className={cn("tabular-nums font-bold font-mono", asset.status >= 500 ? "text-destructive" : asset.status >= 400 ? "text-orange-600 dark:text-orange-400" : "text-muted-foreground")}>
                                  {asset.status}
                                </span>
                              )}
                              {flowId && (
                                <button
                                  type="button"
                                  title="Set alert for this URL pattern"
                                  onClick={() => openAlert("failed_request", asset.url)}
                                  className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-primary transition-all"
                                >
                                  <BellPlus className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Console logs */}
                {Array.isArray(currentStep?.consoleLogs) && currentStep!.consoleLogs!.length > 0 && (
                  <div className="border border-border rounded-md overflow-hidden">
                    <button
                      type="button"
                      className="flex items-center justify-between w-full px-3 py-2.5 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
                      onClick={() => setLogsOpen(p => !p)}
                      data-testid="button-toggle-logs"
                    >
                      <span>Console ({currentStep!.consoleLogs!.length})</span>
                      <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", logsOpen && "rotate-180")} />
                    </button>
                    {logsOpen && (
                      <div className="border-t border-border overflow-auto">
                        {currentStep!.consoleLogs!.map((log, idx) => {
                          const text = (log as any).text ?? (log as any).message ?? "";
                          return (
                            <div
                              key={`${log.type}-${idx}`}
                              className={cn(
                                "group flex items-start gap-1.5 px-3 py-1 text-[10px] border-b border-border last:border-0 font-mono",
                                log.type === "error"   ? "text-destructive bg-destructive/5"
                              : log.type === "warning" ? "text-amber-600 dark:text-amber-400"
                              :                          "text-muted-foreground"
                              )}
                              data-testid={`row-log-${idx}`}
                            >
                              <span className="font-bold opacity-60 shrink-0">[{log.type.toUpperCase()}]</span>
                              <span className="flex-1 break-all">{text}</span>
                              {flowId && text && (
                                <button
                                  type="button"
                                  title="Set alert for this log pattern"
                                  onClick={() => openAlert("console", text)}
                                  className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-primary transition-all shrink-0 mt-0.5"
                                >
                                  <BellPlus className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* ── Alert setup form ─────────────────────────────────────────── */}
                {alertSetup && flowId && (
                  <SetAlertForm
                    setup={alertSetup}
                    flowId={flowId}
                    onDone={(msg) => { setAlertSetup(null); setAlertSuccessMsg(msg); }}
                    onCancel={() => setAlertSetup(null)}
                  />
                )}

                {/* ── Alert success banner ─────────────────────────────────────── */}
                {alertSuccessMsg && !alertSetup && (
                  <div className="flex items-start gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 mt-0.5 shrink-0" />
                    <p className="text-[10px] text-emerald-700 dark:text-emerald-400 leading-relaxed">{alertSuccessMsg}</p>
                  </div>
                )}

              </div>
            </div>
          </div>

        ) : (
          /* Empty state */
          <div className="flex-1 flex flex-col items-center justify-center p-10 text-center gap-4">
            <div className="h-14 w-14 rounded-xl bg-destructive/10 border border-destructive/20 flex items-center justify-center">
              <AlertTriangle className="h-7 w-7 text-destructive" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground mb-1">Execution failed before any steps ran</p>
              <p className="text-xs text-muted-foreground font-mono">No step results or screenshots were recorded.</p>
            </div>
            {executionError && (
              <div className="bg-destructive/8 border border-destructive/20 rounded-lg p-4 text-left max-w-xl w-full">
                <p className="text-[10px] font-bold text-destructive mb-2 uppercase tracking-widest font-mono">Execution Error</p>
                <p className="font-mono text-xs text-destructive/80 whitespace-pre-wrap">{executionError}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
