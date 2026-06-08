import { useState, useEffect } from "react";
import { useRoute, useLocation } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Database,
  Server,
  Cloud,
  KeyRound,
  Settings2,
  Bell,
  Mail,
  Globe,
  Trash2,
  Info,
  ShieldCheck,
  Eye,
  EyeOff,
  Zap,
  CheckCircle2,
  Clock,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CronBuilder, describeCron } from "@/components/cron-builder";

// ── Types ─────────────────────────────────────────────────────────────────────

type DbType = "mssql" | "azure_sql";

interface AlertChannel {
  type: "email" | "webhook";
  recipient: string;
}

interface FormData {
  name: string;
  databaseType: DbType;
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  jobName: string;
  expectedSchedule: string;
  timeoutSeconds: number;
  checkIntervalSeconds: number;
  enabled: boolean;
  alertChannels: AlertChannel[];
  clientName: string;
  projectName: string;
  tags: string[];
}

const DEFAULT_FORM: FormData = {
  name: "",
  databaseType: "mssql",
  host: "",
  port: 1433,
  database: "",
  username: "",
  password: "",
  jobName: "",
  expectedSchedule: "0 9 * * *",
  timeoutSeconds: 3600,
  checkIntervalSeconds: 300,
  enabled: true,
  alertChannels: [],
  clientName: "Default Client",
  projectName: "Default",
  tags: [],
};

// ── Step config ────────────────────────────────────────────────────────────────

const STEP_KEYS = ["connection", "job", "alerts"] as const;
type StepKey = typeof STEP_KEYS[number];

const STEP_META: Record<StepKey, { label: string; icon: any }> = {
  connection: { label: "Connection",   icon: Database  },
  job:        { label: "Job Settings", icon: Settings2 },
  alerts:     { label: "Alerts",       icon: Bell      },
};

// ── Small helper components ────────────────────────────────────────────────────

function FieldHint({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[11px] text-muted-foreground flex items-start gap-1 mt-1">
      <Info className="h-3 w-3 shrink-0 mt-px" />
      {children}
    </p>
  );
}

function SecurityNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-2.5 p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-lg mt-1">
      <ShieldCheck className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
      <p className="text-xs text-amber-700 dark:text-amber-300">{children}</p>
    </div>
  );
}

function InfoNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-2.5 p-3.5 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 rounded-lg">
      <Info className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
      <div className="text-xs text-blue-700 dark:text-blue-300 space-y-0.5">{children}</div>
    </div>
  );
}

// Selectable "big card" for platform picking
interface SelectCardProps {
  selected: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  iconBg: string;
  title: string;
  description: string;
  tags?: string[];
  badge?: string;
  badgeColor?: string;
}

function SelectCard({
  selected,
  onClick,
  icon,
  iconBg,
  title,
  description,
  tags,
  badge,
  badgeColor = "bg-primary/10 text-primary",
}: SelectCardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "relative w-full text-left rounded-xl border-2 p-5 transition-all duration-150 focus:outline-none",
        selected
          ? "border-primary bg-primary/5 dark:bg-primary/10 shadow-sm"
          : "border-border hover:border-muted-foreground/40 hover:bg-muted/30"
      )}
    >
      {selected && (
        <span className="absolute top-3 right-3 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Check className="h-3 w-3" />
        </span>
      )}
      <div className="flex items-start gap-4">
        <div
          className={cn(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl",
            iconBg
          )}
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-semibold text-sm">{title}</p>
            {badge && (
              <span
                className={cn("text-[10px] font-medium px-2 py-0.5 rounded-full", badgeColor)}
              >
                {badge}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{description}</p>
          {tags && tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-3">
              {tags.map((t) => (
                <span
                  key={t}
                  className="text-[10px] bg-muted/70 text-muted-foreground px-2 py-0.5 rounded-full"
                >
                  {t}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </button>
  );
}

// Preset button for numeric fields
function Preset({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "text-[11px] px-2.5 py-1 rounded-md border transition-colors",
        active
          ? "border-primary bg-primary/10 text-primary font-medium"
          : "border-border text-muted-foreground hover:border-muted-foreground/50"
      )}
    >
      {label}
    </button>
  );
}

// ── Step Indicator ─────────────────────────────────────────────────────────────

function StepIndicator({
  steps,
  current,
  completed,
}: {
  steps: { key: string; label: string; icon: any }[];
  current: number;
  completed: Set<number>;
}) {
  return (
    <div className="flex items-center gap-0">
      {steps.map((s, i) => {
        const isDone = completed.has(i);
        const isActive = i === current;
        const Icon = s.icon;
        return (
          <div key={s.key} className="flex items-center">
            <div className="flex flex-col items-center gap-1">
              <div
                className={cn(
                  "flex h-8 w-8 items-center justify-center rounded-full border-2 transition-all duration-200",
                  isDone
                    ? "border-primary bg-primary text-primary-foreground"
                    : isActive
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-background text-muted-foreground"
                )}
              >
                {isDone ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Icon className="h-3.5 w-3.5" />
                )}
              </div>
              <span
                className={cn(
                  "text-[10px] font-medium whitespace-nowrap",
                  isActive ? "text-primary" : "text-muted-foreground"
                )}
              >
                {s.label}
              </span>
            </div>
            {i < steps.length - 1 && (
              <div
                className={cn(
                  "h-px w-8 sm:w-12 md:w-16 mx-1 mb-4 transition-colors duration-200",
                  isDone ? "bg-primary" : "bg-border"
                )}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Review Summary (step 4) ────────────────────────────────────────────────────

function ReviewRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-2 border-b border-border/50 last:border-0">
      <span className="text-xs text-muted-foreground shrink-0">{label}</span>
      <span className="text-xs font-medium text-right truncate">{value}</span>
    </div>
  );
}

function fmtSeconds(s: number) {
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  return `${Math.floor(s / 3600)}h`;
}

// ── Main Page ──────────────────────────────────────────────────────────────────

export default function SqlJobMonitorFormPage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const [matchEdit, paramsEdit] = useRoute("/sql-jobs/:id/edit");
  const editId = matchEdit ? paramsEdit?.id : null;
  const isEditing = !!editId;

  const [form, setForm] = useState<FormData>(DEFAULT_FORM);
  const [step, setStep] = useState(0);
  const [completed, setCompleted] = useState<Set<number>>(new Set());
  const [showPassword, setShowPassword] = useState(false);
  const [tagInput, setTagInput] = useState("");
  const [connTestState, setConnTestState] = useState<"idle" | "testing" | "success" | "error">("idle");
  const [connTestMsg, setConnTestMsg] = useState("");

  const steps = STEP_KEYS.map((k) => ({ key: k, ...STEP_META[k] }));
  const totalSteps = steps.length;
  const isLastStep = step === totalSteps - 1;

  // Load existing data on edit
  const { data: existing } = useQuery({
    queryKey: [`/api/sql-job-monitors/${editId}`],
    enabled: !!editId,
  }) as { data: any };

  const { data: clients = [] } = useQuery<{ id: string; name: string }[]>({
    queryKey: ["/api/clients"],
    staleTime: 30_000,
  });

  useEffect(() => {
    if (existing) {
      setForm({
        name: existing.name ?? "",
        databaseType: existing.databaseType ?? "mssql",
        host: existing.host ?? "",
        port: existing.port ?? 1433,
        database: existing.database ?? "",
        username: existing.username ?? "",
        password: "",
        jobName: existing.jobName ?? "",
        expectedSchedule: existing.expectedSchedule ?? "0 9 * * *",
        timeoutSeconds: existing.timeoutSeconds ?? 3600,
        checkIntervalSeconds: existing.checkIntervalSeconds ?? 300,
        enabled: existing.enabled !== undefined ? existing.enabled : true,
        alertChannels: existing.alertChannels ?? [],
        clientName: existing.clientName ?? "Default Client",
        projectName: existing.projectName ?? "Default",
        tags: existing.tags ?? [],
      });
      setCompleted(new Set(Array.from({ length: 3 }, (_, i) => i)));
    }
  }, [existing]);

  // When databaseType changes, auto-set port, reset test state
  function selectPlatform(db: DbType) {
    setConnTestState("idle");
    setConnTestMsg("");
    setForm((f) => ({
      ...f,
      databaseType: db,
      // Azure SQL MI public endpoint uses port 3342; SQL Server uses 1433
      port: db === "azure_sql" ? 3342 : 1433,
    }));
  }

  // ── Validation per step ──────────────────────────────────────────────────────

  function validateStep(idx: number): string | null {
    const key = steps[idx].key;

    if (key === "connection") {
      if (!form.name.trim()) return "Monitor name is required.";
      if (!form.host.trim()) return "Host / server is required.";
      if (form.databaseType === "azure_sql" && !form.host.includes(".public."))
        return "Azure SQL MI public endpoint hostname must include '.public.' — e.g. your-mi.public.xxxx.database.windows.net";
      if (!form.database.trim()) return "Database name is required.";
      if (!form.username.trim()) return "Username is required.";
      if (!isEditing && !form.password.trim()) return "Password is required.";
      if (connTestState !== "success") return "Run a successful connection test before continuing.";
      return null;
    }

    if (key === "job") {
      if (!form.jobName.trim()) return "SQL Agent job name is required.";
      if (!form.expectedSchedule.trim()) return "Expected schedule is required.";
      return null;
    }

    return null;
  }

  function handleNext() {
    const err = validateStep(step);
    if (err) {
      toast({ title: err, variant: "destructive" });
      return;
    }
    setCompleted((prev) => new Set([...prev, step]));
    setStep((s) => Math.min(s + 1, totalSteps - 1));
  }

  function handleBack() {
    setStep((s) => Math.max(s - 1, 0));
  }

  // ── Save ─────────────────────────────────────────────────────────────────────

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload: Record<string, any> = {
        name: form.name,
        databaseType: form.databaseType,
        connectionMode: "direct",
        jobName: form.jobName,
        expectedSchedule: form.expectedSchedule,
        timeoutSeconds: form.timeoutSeconds,
        checkIntervalSeconds: form.checkIntervalSeconds,
        enabled: form.enabled,
        alertChannels: form.alertChannels,
        host: form.host,
        port: form.port,
        database: form.database,
        username: form.username,
        clientName: form.clientName || "Default Client",
        projectName: form.projectName || "Default",
        tags: form.tags,
      };

      if (form.password) payload.password = form.password;
      if (!isEditing && !form.password) throw new Error("Password is required.");

      if (isEditing) {
        return apiRequest("PATCH", `/api/sql-job-monitors/${editId}`, payload).then((r) =>
          r.json()
        );
      }
      return apiRequest("POST", "/api/sql-job-monitors", payload).then((r) => r.json());
    },
    onSuccess: (data) => {
      toast({ title: isEditing ? "Monitor updated" : "Monitor created" });
      queryClient.invalidateQueries({ queryKey: ["/api/sql-job-monitors"] });
      setLocation(`/sql-jobs/${data.id}`);
    },
    onError: (err: Error) =>
      toast({ title: "Save failed", description: err.message, variant: "destructive" }),
  });

  function handleSubmit() {
    const err = validateStep(step);
    if (err) {
      toast({ title: err, variant: "destructive" });
      return;
    }
    saveMutation.mutate();
  }

  // ── Connection test ──────────────────────────────────────────────────────────

  async function handleTestConnection() {
    setConnTestState("testing");
    setConnTestMsg("");
    try {
      const res = await fetch("/api/sql-job-monitors/test-connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: form.host,
          port: form.port,
          database: form.database,
          username: form.username,
          password: form.password,
          databaseType: form.databaseType,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setConnTestState("success");
        setConnTestMsg(json.message || "Connection successful");
      } else {
        setConnTestState("error");
        // Show friendly message; if a raw error is available and differs, append it
        const friendly = json.message || json.error || "Connection failed";
        const raw = json.rawError && json.rawError !== friendly ? ` [${json.rawError}]` : "";
        setConnTestMsg(friendly + raw);
      }
    } catch {
      setConnTestState("error");
      setConnTestMsg("Network error — could not reach the server.");
    }
  }

  // ── Step renderers ────────────────────────────────────────────────────────────

  function renderConnectionStep() {
    return (
      <div className="space-y-5">
        <div>
          <h2 className="text-base font-semibold">Connection setup</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Choose your platform, then enter connection details. Watch Tower uses a read-only connection — it never modifies your database.
          </p>
        </div>

        {/* Platform selector */}
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectCard
            selected={form.databaseType === "mssql"}
            onClick={() => selectPlatform("mssql")}
            icon={<Database className="h-5 w-5 text-blue-600" />}
            iconBg="bg-blue-100 dark:bg-blue-950"
            title="SQL Server"
            description="On-premise or self-hosted Microsoft SQL Server. Connects on port 1433."
            tags={["SQL Agent", "TCP/IP", "Port 1433"]}
          />
          <SelectCard
            selected={form.databaseType === "azure_sql"}
            onClick={() => selectPlatform("azure_sql")}
            icon={<Cloud className="h-5 w-5 text-sky-500" />}
            iconBg="bg-sky-100 dark:bg-sky-950"
            title="Azure SQL Managed Instance"
            description="Azure SQL MI with public endpoint enabled. Connects on port 3342 (auto-set)."
            tags={["SQL Agent", "Port 3342", "Public Endpoint"]}
            badge="Cloud"
            badgeColor="bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300"
          />
        </div>

        {form.databaseType === "azure_sql" && (
          <InfoNote>
            <p className="font-medium">Azure SQL Managed Instance checklist</p>
            <ul className="mt-1 space-y-0.5 list-disc list-inside">
              <li>Public endpoint must be enabled on your MI</li>
              <li>NSG must allow inbound TCP on port <strong>3342</strong></li>
              <li>Host must include <code className="bg-blue-100 dark:bg-blue-900 px-1 rounded">.public.</code> — e.g. <code className="bg-blue-100 dark:bg-blue-900 px-1 rounded">your-mi.public.xxxx.database.windows.net</code> — no <code className="bg-blue-100 dark:bg-blue-900 px-1 rounded">tcp:</code> prefix, no <code className="bg-blue-100 dark:bg-blue-900 px-1 rounded">,3342</code></li>
              <li>Database: enter <code className="bg-blue-100 dark:bg-blue-900 px-1 rounded">msdb</code> to query SQL Agent job history</li>
              <li>Login needs <code className="bg-blue-100 dark:bg-blue-900 px-1 rounded">SQLAgentReaderRole</code> in the <code className="bg-blue-100 dark:bg-blue-900 px-1 rounded">msdb</code> database</li>
            </ul>
          </InfoNote>
        )}

        {/* Monitor name */}
        <div className="space-y-1.5">
          <Label htmlFor="name">Monitor Name <span className="text-destructive">*</span></Label>
          <Input
            id="name"
            placeholder=""
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            autoFocus
          />
          <FieldHint>A friendly label shown in the dashboard and alert emails.</FieldHint>
        </div>

        {/* Host + Port */}
        <div className="grid grid-cols-4 gap-3">
          <div className="col-span-3 space-y-1.5">
            <Label htmlFor="host">
              Host / Server <span className="text-destructive">*</span>
            </Label>
            <Input
              id="host"
              placeholder=""
              value={form.host}
              onChange={(e) => { setConnTestState("idle"); setForm((f) => ({ ...f, host: e.target.value })); }}
            />
            {form.databaseType === "azure_sql" && form.host && !form.host.includes(".public.") && (
              <p className="text-[11px] text-destructive flex items-start gap-1 mt-1 font-medium">
                <AlertTriangle className="h-3 w-3 shrink-0 mt-px" />
                Missing <code className="mx-0.5">.public.</code> — Azure SQL MI public endpoint hostname must be{" "}
                <code className="mx-0.5">your-mi.public.xxxxxxxxxxxxxxxx.database.windows.net</code>
              </p>
            )}
            {form.databaseType === "azure_sql" && (!form.host || form.host.includes(".public.")) && (
              <FieldHint>Hostname only — no <code>tcp:</code> prefix, no <code>,3342</code> suffix.</FieldHint>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="port">Port</Label>
            <Input
              id="port"
              type="number"
              min={1}
              max={65535}
              value={form.port}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                if (!isNaN(v)) { setConnTestState("idle"); setForm((f) => ({ ...f, port: v })); }
              }}
            />
            {form.databaseType === "azure_sql" && (
              <p className="text-[10px] text-sky-600 dark:text-sky-400 mt-1 leading-tight">
                Azure MI public endpoint
              </p>
            )}
          </div>
        </div>

        {/* Database */}
        <div className="space-y-1.5">
          <Label htmlFor="database">
            Database <span className="text-destructive">*</span>
          </Label>
          <Input
            id="database"
            placeholder=""
            value={form.database}
            onChange={(e) => { setConnTestState("idle"); setForm((f) => ({ ...f, database: e.target.value })); }}
          />
          <FieldHint>
            Enter <code>msdb</code> — Watch Tower queries SQL Agent job history from{" "}
            <code>msdb.dbo.sysjobhistory</code>.
          </FieldHint>
        </div>

        {/* Username + Password */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="username">
              Username <span className="text-destructive">*</span>
            </Label>
            <Input
              id="username"
              placeholder=""
              autoComplete="off"
              value={form.username}
              onChange={(e) => { setConnTestState("idle"); setForm((f) => ({ ...f, username: e.target.value })); }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">
              Password
              {!isEditing && <span className="text-destructive ml-1">*</span>}
              {isEditing && (
                <span className="text-muted-foreground text-[11px] font-normal ml-1.5">
                  leave blank to keep existing
                </span>
              )}
            </Label>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? "text" : "password"}
                placeholder="••••••••"
                autoComplete="new-password"
                value={form.password}
                onChange={(e) => { setConnTestState("idle"); setForm((f) => ({ ...f, password: e.target.value })); }}
                className="pr-9"
              />
              <button
                type="button"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                onClick={() => setShowPassword((v) => !v)}
                tabIndex={-1}
              >
                {showPassword ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>

        <SecurityNote>
          Credentials are encrypted with AES-256-GCM and stored in the vault — never in
          plain text. Use a dedicated read-only SQL login for best security.
        </SecurityNote>

        {/* Connection test — required before Next */}
        <div className={cn(
          "space-y-2 rounded-lg border p-3 transition-colors",
          connTestState === "success"
            ? "border-green-400 bg-green-50 dark:bg-green-950/30"
            : "border-dashed border-amber-400 bg-amber-50 dark:bg-amber-950/20"
        )}>
          <div className="flex items-center gap-2">
            {connTestState !== "success" && (
              <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            )}
            {connTestState === "success" && (
              <CheckCircle2 className="h-3.5 w-3.5 text-green-600 dark:text-green-400 shrink-0" />
            )}
            <p className={cn(
              "text-xs font-medium",
              connTestState === "success"
                ? "text-green-700 dark:text-green-400"
                : "text-amber-700 dark:text-amber-300"
            )}>
              {connTestState === "success"
                ? "Connection verified — you can proceed to the next step."
                : "A successful connection test is required before you can continue."}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant={connTestState === "success" ? "outline" : "default"}
              size="sm"
              className="h-8 text-xs gap-2"
              disabled={connTestState === "testing" || !form.host || !form.database || !form.username || (!isEditing && !form.password)}
              onClick={handleTestConnection}
            >
              {connTestState === "testing" ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : connTestState === "success" ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-green-600" />
              ) : connTestState === "error" ? (
                <AlertTriangle className="h-3.5 w-3.5" />
              ) : (
                <Zap className="h-3.5 w-3.5" />
              )}
              {connTestState === "testing" ? "Testing…" : connTestState === "success" ? "Re-test Connection" : "Test Connection"}
            </Button>
            {connTestState === "error" && (
              <p className="text-xs text-destructive flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {connTestMsg}
              </p>
            )}
          </div>
          {connTestState === "success" && (
            <p className="text-xs text-green-700 dark:text-green-400 flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              {connTestMsg}
            </p>
          )}
        </div>
      </div>
    );
  }

  function renderJobStep() {
    return (
      <div className="space-y-5">
        <div>
          <h2 className="text-base font-semibold">Job monitoring settings</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Configure which job to watch and when to raise an alert.
          </p>
        </div>

        {/* Job name */}
        <div className="space-y-1.5">
          <Label htmlFor="jobName">
            SQL Agent Job Name <span className="text-destructive">*</span>
          </Label>
          <Input
            id="jobName"
            placeholder=""
            value={form.jobName}
            onChange={(e) => setForm((f) => ({ ...f, jobName: e.target.value }))}
            autoFocus
          />
          <FieldHint>
            Must match exactly as shown in SQL Server Agent → Jobs. Case-sensitive on some servers.
          </FieldHint>
        </div>

        {/* Expected schedule */}
        <div className="space-y-1.5">
          <Label>
            Expected Schedule <span className="text-destructive">*</span>
          </Label>
          <CronBuilder
            value={form.expectedSchedule}
            onChange={(cron) => setForm((f) => ({ ...f, expectedSchedule: cron }))}
          />
          {form.expectedSchedule && (
            <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-1">
              <Clock className="h-3 w-3 shrink-0" />
              {describeCron(form.expectedSchedule) || form.expectedSchedule}
            </p>
          )}
          <FieldHint>
            Used for missed-run detection. Watch Tower alerts if the job doesn't run on this schedule.
          </FieldHint>
        </div>

        {/* Timeout */}
        <div className="space-y-2">
          <Label htmlFor="timeout">Job Timeout</Label>
          <p className="text-xs text-muted-foreground">
            Alert if the job runs longer than this threshold.
          </p>
          <div className="flex items-center gap-2">
            <Input
              id="timeout"
              type="number"
              min={1}
              className="w-28"
              value={form.timeoutSeconds}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                if (!isNaN(v) && v >= 1) setForm((f) => ({ ...f, timeoutSeconds: v }));
              }}
            />
            <span className="text-sm text-muted-foreground">seconds</span>
            <span className="text-xs text-muted-foreground font-mono">
              ({fmtSeconds(form.timeoutSeconds)})
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { label: "15 min", val: 900 },
              { label: "30 min", val: 1800 },
              { label: "1 hour", val: 3600 },
              { label: "2 hours", val: 7200 },
              { label: "4 hours", val: 14400 },
            ].map((p) => (
              <Preset
                key={p.val}
                label={p.label}
                active={form.timeoutSeconds === p.val}
                onClick={() => setForm((f) => ({ ...f, timeoutSeconds: p.val }))}
              />
            ))}
          </div>
        </div>

        {/* Check interval */}
        <div className="space-y-2">
          <Label htmlFor="interval">Check Interval</Label>
          <p className="text-xs text-muted-foreground">
            How often Watch Tower polls the job history.
          </p>
          <div className="flex items-center gap-2">
            <Input
              id="interval"
              type="number"
              min={60}
              className="w-28"
              value={form.checkIntervalSeconds}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                if (!isNaN(v) && v >= 60) setForm((f) => ({ ...f, checkIntervalSeconds: v }));
              }}
            />
            <span className="text-sm text-muted-foreground">seconds</span>
            <span className="text-xs text-muted-foreground font-mono">
              ({fmtSeconds(form.checkIntervalSeconds)})
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { label: "1 min", val: 60 },
              { label: "5 min", val: 300 },
              { label: "10 min", val: 600 },
              { label: "30 min", val: 1800 },
              { label: "1 hour", val: 3600 },
            ].map((p) => (
              <Preset
                key={p.val}
                label={p.label}
                active={form.checkIntervalSeconds === p.val}
                onClick={() => setForm((f) => ({ ...f, checkIntervalSeconds: p.val }))}
              />
            ))}
          </div>
        </div>

        {/* Client */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium">Client</label>
          {clients.length > 0 ? (
            <Select value={form.clientName} onValueChange={(v) => setForm((f) => ({ ...f, clientName: v }))}>
              <SelectTrigger>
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
          <FieldHint>The client or business unit this monitor belongs to.</FieldHint>
        </div>

        {/* Project */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium">Project</label>
          <input
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            placeholder=""
            value={form.projectName}
            onChange={(e) => setForm((f) => ({ ...f, projectName: e.target.value }))}
          />
          <FieldHint>Group this monitor under a project for dashboard filtering.</FieldHint>
        </div>

        {/* Tags */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium">Tags</label>
          <input
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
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
          />
          {form.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {form.tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 text-xs bg-muted px-2 py-0.5 rounded-full cursor-pointer hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => setForm((f) => ({ ...f, tags: f.tags.filter((t) => t !== tag) }))}
                >
                  {tag} ×
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Enabled toggle */}
        <div className="flex items-center justify-between p-4 rounded-lg border bg-muted/30">
          <div>
            <p className="text-sm font-medium">Enable this monitor</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              When disabled, Watch Tower will stop checking this job.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={form.enabled}
            onClick={() => setForm((f) => ({ ...f, enabled: !f.enabled }))}
            className={cn(
              "relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              form.enabled ? "bg-primary" : "bg-muted-foreground/30"
            )}
          >
            <span
              className={cn(
                "inline-block h-4 w-4 rounded-full bg-white shadow transition-transform",
                form.enabled ? "translate-x-6" : "translate-x-1"
              )}
            />
          </button>
        </div>
      </div>
    );
  }

  function renderAlertsStep() {
    return (
      <div className="space-y-5">
        <div>
          <h2 className="text-base font-semibold">Notifications & Review</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Configure who gets alerted, then review your settings before saving.
          </p>
        </div>

        {/* Alert channels */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">Alert Channels</p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs gap-1.5"
                onClick={() =>
                  setForm((f) => ({
                    ...f,
                    alertChannels: [...f.alertChannels, { type: "email", recipient: "" }],
                  }))
                }
              >
                <Mail className="h-3 w-3" /> Add Email
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs gap-1.5"
                onClick={() =>
                  setForm((f) => ({
                    ...f,
                    alertChannels: [...f.alertChannels, { type: "webhook", recipient: "" }],
                  }))
                }
              >
                <Globe className="h-3 w-3" /> Add Webhook
              </Button>
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            Alerts fire on job failure, missed run, or timeout. Leave empty to disable notifications.
          </p>

          {form.alertChannels.length === 0 && (
            <div className="flex items-center gap-2 p-3 rounded-lg border border-dashed text-muted-foreground">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <p className="text-xs">No alert channels — you won't receive notifications.</p>
            </div>
          )}

          {form.alertChannels.map((ch, i) => (
            <div key={i} className="flex items-center gap-2">
              <div
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
                  ch.type === "email"
                    ? "bg-blue-50 border-blue-200 dark:bg-blue-950 dark:border-blue-800"
                    : "bg-violet-50 border-violet-200 dark:bg-violet-950 dark:border-violet-800"
                )}
              >
                {ch.type === "email" ? (
                  <Mail className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                ) : (
                  <Globe className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                )}
              </div>
              <Input
                value={ch.recipient}
                onChange={(e) => {
                  const channels = [...form.alertChannels];
                  channels[i] = { ...channels[i], recipient: e.target.value };
                  setForm((f) => ({ ...f, alertChannels: channels }));
                }}
                placeholder={ch.type === "email" ? "" : ""}
                className="h-8 text-sm"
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
        </div>

        {/* Review summary */}
        <div className="rounded-xl border bg-muted/20 p-4 space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
            Configuration Summary
          </p>
          <ReviewRow
            label="Platform"
            value={
              <span className="flex items-center gap-1.5">
                {form.databaseType === "mssql" ? (
                  <Database className="h-3 w-3" />
                ) : (
                  <Cloud className="h-3 w-3" />
                )}
                {form.databaseType === "mssql" ? "SQL Server (MSSQL)" : "Azure SQL MI"}
              </span>
            }
          />
          <ReviewRow label="Method" value="Direct SQL connection" />
          <ReviewRow label="Monitor Name" value={form.name || "—"} />
          <ReviewRow
            label="Host"
            value={form.host ? `${form.host}:${form.port}` : "—"}
          />
          <ReviewRow label="Database" value={form.database || "—"} />
          <ReviewRow label="Username" value={form.username || "—"} />
          <ReviewRow label="Job Name" value={form.jobName || "—"} />
          <ReviewRow label="Schedule" value={form.expectedSchedule || "—"} />
          <ReviewRow
            label="Timeout"
            value={
              <span className="flex items-center gap-1">
                <Clock className="h-3 w-3" />
                {fmtSeconds(form.timeoutSeconds)}
              </span>
            }
          />
          <ReviewRow
            label="Check every"
            value={fmtSeconds(form.checkIntervalSeconds)}
          />
          <ReviewRow
            label="Status"
            value={
              <Badge
                variant="outline"
                className={cn(
                  "text-xs",
                  form.enabled
                    ? "text-emerald-600 border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30"
                    : "text-muted-foreground"
                )}
              >
                {form.enabled ? (
                  <><CheckCircle2 className="h-3 w-3 mr-1" />Enabled</>
                ) : (
                  "Paused"
                )}
              </Badge>
            }
          />
          <ReviewRow
            label="Alerts"
            value={
              form.alertChannels.length > 0
                ? `${form.alertChannels.length} channel${form.alertChannels.length > 1 ? "s" : ""}`
                : "None"
            }
          />
        </div>
      </div>
    );
  }

  function renderCurrentStep() {
    const key = steps[step].key;
    if (key === "connection") return renderConnectionStep();
    if (key === "job")        return renderJobStep();
    if (key === "alerts")     return renderAlertsStep();
    return null;
  }

  // ── Edit full-page view ───────────────────────────────────────────────────────

  function validateEdit(): string | null {
    if (!form.name.trim()) return "Monitor name is required.";
    if (!form.host.trim()) return "Host / server is required.";
    if (!form.database.trim()) return "Database name is required.";
    if (!form.username.trim()) return "Username is required.";
    if (!form.jobName.trim()) return "SQL Agent job name is required.";
    if (!form.expectedSchedule.trim()) return "Expected schedule is required.";
    return null;
  }

  function handleEditSubmit() {
    const err = validateEdit();
    if (err) {
      toast({ title: err, variant: "destructive" });
      return;
    }
    saveMutation.mutate();
  }

  function renderEditFullPage() {
    return (
      <div className="p-6 max-w-3xl mx-auto space-y-6 pb-12">
        {/* Header */}
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" className="shrink-0" onClick={() => setLocation(`/sql-jobs/${editId}`)}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-xl font-bold tracking-tight">Edit SQL Job Monitor</h1>
            <p className="text-sm text-muted-foreground mt-0.5">All settings on one page — update and save.</p>
          </div>
        </div>

        {/* Card: Identity & Status */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Database className="h-4 w-4 text-primary" />
              Monitor Identity
            </CardTitle>
            <CardDescription className="text-xs">Name and status of this monitor.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-4 items-end">
              <div className="space-y-1.5">
                <Label htmlFor="edit-name">Monitor Name <span className="text-destructive">*</span></Label>
                <Input
                  id="edit-name"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder=""
                />
              </div>
              <div className="flex flex-col items-center gap-1.5 pb-0.5">
                <span className="text-xs font-medium text-muted-foreground">Enabled</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={form.enabled}
                  onClick={() => setForm((f) => ({ ...f, enabled: !f.enabled }))}
                  className={cn(
                    "relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none",
                    form.enabled ? "bg-primary" : "bg-muted-foreground/30"
                  )}
                >
                  <span className={cn("inline-block h-4 w-4 rounded-full bg-white shadow transition-transform", form.enabled ? "translate-x-6" : "translate-x-1")} />
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap pt-1">
              <Badge variant="outline" className="gap-1.5 text-xs py-1">
                {form.databaseType === "mssql" ? <Database className="h-3 w-3" /> : <Cloud className="h-3 w-3" />}
                {form.databaseType === "mssql" ? "SQL Server (MSSQL)" : "Azure SQL MI"}
              </Badge>
              <Badge variant="outline" className="gap-1.5 text-xs py-1">
                <Server className="h-3 w-3" />
                Direct TCP connection
              </Badge>
            </div>
          </CardContent>
        </Card>

        {/* Card: Connection */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Server className="h-4 w-4 text-primary" />
              Database Connection
            </CardTitle>
            <CardDescription className="text-xs">
              SQL Server host and credentials. Password is AES-256-GCM encrypted at rest.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-4 gap-3">
              <div className="col-span-3 space-y-1.5">
                <Label htmlFor="edit-host">Host / Server <span className="text-destructive">*</span></Label>
                <Input
                  id="edit-host"
                  placeholder=""
                  value={form.host}
                  onChange={(e) => setForm((f) => ({ ...f, host: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-port">Port</Label>
                <Input
                  id="edit-port"
                  type="number"
                  min={1}
                  max={65535}
                  value={form.port}
                  onChange={(e) => { const v = parseInt(e.target.value, 10); if (!isNaN(v)) setForm((f) => ({ ...f, port: v })); }}
                />
                {form.databaseType === "azure_sql" && (
                  <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-1 leading-tight">
                    Azure MI: use port <strong>3342</strong>
                  </p>
                )}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-db">Database <span className="text-destructive">*</span></Label>
              <Input
                id="edit-db"
                placeholder=""
                value={form.database}
                onChange={(e) => setForm((f) => ({ ...f, database: e.target.value }))}
              />
              <FieldHint>The database to connect to — typically <code>msdb</code> for SQL Agent queries.</FieldHint>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit-user">Username <span className="text-destructive">*</span></Label>
                <Input
                  id="edit-user"
                  placeholder=""
                  autoComplete="off"
                  value={form.username}
                  onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-pw">
                  Password
                  <span className="text-muted-foreground text-[11px] font-normal ml-1.5">leave blank to keep existing</span>
                </Label>
                <div className="relative">
                  <Input
                    id="edit-pw"
                    type={showPassword ? "text" : "password"}
                    placeholder="••••••••"
                    autoComplete="new-password"
                    value={form.password}
                    onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                    className="pr-9"
                  />
                  <button
                    type="button"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                    onClick={() => setShowPassword((v) => !v)}
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            </div>
            <SecurityNote>
              Credentials are encrypted with AES-256-GCM and stored in the vault — never in plain text.
              Use a dedicated read-only SQL login for best security.
            </SecurityNote>
          </CardContent>
        </Card>

        {/* Card: Job Settings */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Settings2 className="h-4 w-4 text-primary" />
              Job Settings
            </CardTitle>
            <CardDescription className="text-xs">Configure which job to watch and when to raise an alert.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor="edit-jobName">SQL Agent Job Name <span className="text-destructive">*</span></Label>
              <Input
                id="edit-jobName"
                placeholder=""
                value={form.jobName}
                onChange={(e) => setForm((f) => ({ ...f, jobName: e.target.value }))}
              />
              <FieldHint>Must match exactly as shown in SQL Server Agent → Jobs. Case-sensitive on some servers.</FieldHint>
            </div>

            <div className="space-y-1.5">
              <Label>Expected Schedule <span className="text-destructive">*</span></Label>
              <CronBuilder
                value={form.expectedSchedule}
                onChange={(cron) => setForm((f) => ({ ...f, expectedSchedule: cron }))}
              />
              {form.expectedSchedule && (
                <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-1">
                  <Clock className="h-3 w-3 shrink-0" />
                  {describeCron(form.expectedSchedule) || form.expectedSchedule}
                </p>
              )}
              <FieldHint>Used for missed-run detection. Watch Tower alerts if the job doesn't run on this schedule.</FieldHint>
            </div>

            <div className="space-y-2">
              <Label>Job Timeout</Label>
              <p className="text-xs text-muted-foreground">Alert if the job runs longer than this threshold.</p>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={1}
                  className="w-28"
                  value={form.timeoutSeconds}
                  onChange={(e) => { const v = parseInt(e.target.value, 10); if (!isNaN(v) && v >= 1) setForm((f) => ({ ...f, timeoutSeconds: v })); }}
                />
                <span className="text-sm text-muted-foreground">seconds</span>
                <span className="text-xs text-muted-foreground font-mono">({fmtSeconds(form.timeoutSeconds)})</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[{ label: "15 min", val: 900 }, { label: "30 min", val: 1800 }, { label: "1 hour", val: 3600 }, { label: "2 hours", val: 7200 }, { label: "4 hours", val: 14400 }].map((p) => (
                  <Preset key={p.val} label={p.label} active={form.timeoutSeconds === p.val} onClick={() => setForm((f) => ({ ...f, timeoutSeconds: p.val }))} />
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Check Interval</Label>
              <p className="text-xs text-muted-foreground">How often Watch Tower polls the job history.</p>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={60}
                  className="w-28"
                  value={form.checkIntervalSeconds}
                  onChange={(e) => { const v = parseInt(e.target.value, 10); if (!isNaN(v) && v >= 60) setForm((f) => ({ ...f, checkIntervalSeconds: v })); }}
                />
                <span className="text-sm text-muted-foreground">seconds</span>
                <span className="text-xs text-muted-foreground font-mono">({fmtSeconds(form.checkIntervalSeconds)})</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[{ label: "1 min", val: 60 }, { label: "5 min", val: 300 }, { label: "10 min", val: 600 }, { label: "30 min", val: 1800 }, { label: "1 hour", val: 3600 }].map((p) => (
                  <Preset key={p.val} label={p.label} active={form.checkIntervalSeconds === p.val} onClick={() => setForm((f) => ({ ...f, checkIntervalSeconds: p.val }))} />
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Card: Alert Channels */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  <Bell className="h-4 w-4 text-primary" />
                  Alert Channels
                </CardTitle>
                <CardDescription className="text-xs mt-0.5">Notified on job failure, missed run, or timeout.</CardDescription>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs gap-1.5"
                  onClick={() => setForm((f) => ({ ...f, alertChannels: [...f.alertChannels, { type: "email", recipient: "" }] }))}
                >
                  <Mail className="h-3 w-3" /> Add Email
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs gap-1.5"
                  onClick={() => setForm((f) => ({ ...f, alertChannels: [...f.alertChannels, { type: "webhook", recipient: "" }] }))}
                >
                  <Globe className="h-3 w-3" /> Add Webhook
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {form.alertChannels.length === 0 && (
              <div className="flex items-center gap-2 p-3 rounded-lg border border-dashed text-muted-foreground">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <p className="text-xs">No alert channels configured — you won't receive notifications.</p>
              </div>
            )}
            {form.alertChannels.map((ch, i) => (
              <div key={i} className="flex items-center gap-2">
                <div className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
                  ch.type === "email"
                    ? "bg-blue-50 border-blue-200 dark:bg-blue-950 dark:border-blue-800"
                    : "bg-violet-50 border-violet-200 dark:bg-violet-950 dark:border-violet-800"
                )}>
                  {ch.type === "email"
                    ? <Mail className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                    : <Globe className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />}
                </div>
                <Input
                  value={ch.recipient}
                  onChange={(e) => {
                    const channels = [...form.alertChannels];
                    channels[i] = { ...channels[i], recipient: e.target.value };
                    setForm((f) => ({ ...f, alertChannels: channels }));
                  }}
                  placeholder={ch.type === "email" ? "" : ""}
                  className="h-8 text-sm"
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
            onClick={() => setLocation(`/sql-jobs/${editId}`)}
            disabled={saveMutation.isPending}
          >
            <ArrowLeft className="h-4 w-4 mr-1.5" /> Cancel
          </Button>
          <Button onClick={handleEditSubmit} disabled={saveMutation.isPending}>
            {saveMutation.isPending
              ? "Saving…"
              : <><Check className="h-4 w-4 mr-1.5" /> Save Changes</>}
          </Button>
        </div>
      </div>
    );
  }

  // ── Layout ────────────────────────────────────────────────────────────────────

  if (isEditing) return renderEditFullPage();

  return (
    <div className="p-6 max-w-2xl mx-auto space-y-6 pb-12">
      {/* Page header */}
      <div className="flex items-start gap-3">
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0 mt-0.5"
          onClick={() => (step > 0 ? handleBack() : setLocation("/sql-jobs"))}
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h1 className="text-xl font-bold tracking-tight">
            {isEditing ? "Edit SQL Job Monitor" : "New SQL Job Monitor"}
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {isEditing
              ? "Update monitor configuration."
              : "Monitor SQL Agent jobs for failures, missed runs, and slow execution."}
          </p>
        </div>
      </div>

      {/* Step indicator */}
      <div className="flex justify-center overflow-x-auto pb-1">
        <StepIndicator steps={steps} current={step} completed={completed} />
      </div>

      {/* Step content */}
      <Card>
        <CardContent className="pt-6 pb-6">
          <div key={`${step}-${form.databaseType}`}>
            {renderCurrentStep()}
          </div>
        </CardContent>
      </Card>

      {/* Navigation */}
      <div className="flex items-center justify-between">
        <Button
          type="button"
          variant="outline"
          onClick={step === 0 ? () => setLocation("/sql-jobs") : handleBack}
          disabled={saveMutation.isPending}
        >
          {step === 0 ? "Cancel" : (
            <><ArrowLeft className="h-4 w-4 mr-1.5" /> Back</>
          )}
        </Button>

        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">
            Step {step + 1} of {totalSteps}
          </span>
          {isLastStep ? (
            <Button
              onClick={handleSubmit}
              disabled={saveMutation.isPending}
            >
              {saveMutation.isPending
                ? "Saving…"
                : isEditing
                ? "Save Changes"
                : "Create Monitor"}
            </Button>
          ) : (
            <Button type="button" onClick={handleNext}>
              Next <ArrowRight className="h-4 w-4 ml-1.5" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
