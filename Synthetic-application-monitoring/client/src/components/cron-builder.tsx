import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

// ─── Types ────────────────────────────────────────────────────────────────────

type ScheduleType =
  | "every-n-minutes"
  | "hourly"
  | "daily"
  | "weekdays"
  | "weekly"
  | "monthly"
  | "custom";

interface CronConfig {
  type: ScheduleType;
  minuteInterval?: number;   // every-n-minutes
  atHour?: number;           // daily/weekdays/weekly/monthly
  atMinute?: number;         // daily/weekdays/weekly/monthly/hourly
  weekDay?: number;          // weekly (0=Sun…6=Sat)
  monthDay?: number;         // monthly (1-28)
  customExpr?: string;       // custom
}

// ─── Build / Describe ────────────────────────────────────────────────────────

function buildCron(cfg: CronConfig): string {
  const h = cfg.atHour ?? 0;
  const m = cfg.atMinute ?? 0;
  switch (cfg.type) {
    case "every-n-minutes": return `*/${cfg.minuteInterval ?? 5} * * * *`;
    case "hourly":          return `${m} * * * *`;
    case "daily":           return `${m} ${h} * * *`;
    case "weekdays":        return `${m} ${h} * * 1-5`;
    case "weekly":          return `${m} ${h} * * ${cfg.weekDay ?? 1}`;
    case "monthly":         return `${m} ${h} ${cfg.monthDay ?? 1} * *`;
    case "custom":          return cfg.customExpr || "0 * * * *";
  }
}

const DAY_NAMES = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];

export function describeCron(cron: string): string {
  if (!cron) return "";
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return "";
  const [min, hr, dom, , dow] = parts;

  // Every N minutes
  const everyMin = min.match(/^\*\/(\d+)$/);
  if (everyMin && hr === "*") return `Every ${everyMin[1]} minutes`;

  // At minute X of every hour
  if (hr === "*" && dom === "*" && dow === "*") {
    return `Every hour at :${min.padStart(2,"0")}`;
  }

  // Weekdays
  if (dow === "1-5" && dom === "*") {
    return `Weekdays at ${fmtTime(hr, min)}`;
  }

  // Weekly
  const dowNum = parseInt(dow, 10);
  if (!isNaN(dowNum) && dom === "*") {
    return `Every ${DAY_NAMES[dowNum] ?? "?"} at ${fmtTime(hr, min)}`;
  }

  // Monthly
  const domNum = parseInt(dom, 10);
  if (!isNaN(domNum) && dow === "*") {
    return `Monthly on day ${domNum} at ${fmtTime(hr, min)}`;
  }

  // Daily fallback
  if (dom === "*" && dow === "*") {
    return `Daily at ${fmtTime(hr, min)}`;
  }

  return "";
}

function fmtTime(hr: string, min: string): string {
  const h = parseInt(hr, 10);
  const m = parseInt(min, 10);
  const ampm = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2,"0")} ${ampm}`;
}

// ─── Detect type from expression ─────────────────────────────────────────────

function detectType(cron: string): ScheduleType {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return "custom";
  const [min, hr, dom, , dow] = parts;
  if (/^\*\/\d+$/.test(min) && hr === "*") return "every-n-minutes";
  if (hr === "*" && dom === "*" && dow === "*") return "hourly";
  if (dom === "*" && dow === "1-5") return "weekdays";
  if (dom === "*" && /^\d$/.test(dow)) return "weekly";
  if (/^\d+$/.test(dom) && dow === "*") return "monthly";
  if (dom === "*" && dow === "*") return "daily";
  return "custom";
}

function parseCron(cron: string): CronConfig {
  const type = detectType(cron);
  const parts = cron.trim().split(/\s+/);
  const [min, hr, dom, , dow] = parts.length === 5 ? parts : ["0","*","*","*","*"];

  const cfg: CronConfig = { type };
  if (type === "every-n-minutes") {
    cfg.minuteInterval = parseInt(min.replace("*/", ""), 10);
  } else if (type === "custom") {
    cfg.customExpr = cron;
  } else {
    cfg.atMinute = parseInt(min, 10) || 0;
    if (type !== "hourly") cfg.atHour = parseInt(hr, 10) || 0;
    if (type === "weekly") cfg.weekDay = parseInt(dow, 10) || 1;
    if (type === "monthly") cfg.monthDay = parseInt(dom, 10) || 1;
  }
  return cfg;
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function TimePicker({ hour, minute, onChangeHour, onChangeMinute }: {
  hour: number; minute: number;
  onChangeHour: (v: number) => void;
  onChangeMinute: (v: number) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Select value={String(hour)} onValueChange={(v) => onChangeHour(parseInt(v, 10))}>
        <SelectTrigger className="w-20">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Array.from({ length: 24 }, (_, i) => (
            <SelectItem key={i} value={String(i)}>
              {String(i).padStart(2,"0")}h
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span className="text-muted-foreground">:</span>
      <Select value={String(minute)} onValueChange={(v) => onChangeMinute(parseInt(v, 10))}>
        <SelectTrigger className="w-20">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {[0,5,10,15,20,25,30,35,40,45,50,55].map((m) => (
            <SelectItem key={m} value={String(m)}>
              {String(m).padStart(2,"0")}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

const TYPES: { id: ScheduleType; label: string }[] = [
  { id: "every-n-minutes", label: "Every N min" },
  { id: "hourly",          label: "Hourly" },
  { id: "daily",           label: "Daily" },
  { id: "weekdays",        label: "Weekdays" },
  { id: "weekly",          label: "Weekly" },
  { id: "monthly",         label: "Monthly" },
  { id: "custom",          label: "Custom" },
];

interface Props {
  value: string;
  onChange: (cron: string) => void;
}

export function CronBuilder({ value, onChange }: Props) {
  const [cfg, setCfg] = useState<CronConfig>(() => parseCron(value || "0 * * * *"));

  // Sync external value changes (e.g. reset form)
  useEffect(() => {
    if (value) setCfg(parseCron(value));
  }, [value]);

  function update(patch: Partial<CronConfig>) {
    const next = { ...cfg, ...patch };
    setCfg(next);
    onChange(buildCron(next));
  }

  function switchType(type: ScheduleType) {
    const next: CronConfig = {
      type,
      minuteInterval: cfg.minuteInterval ?? 5,
      atHour: cfg.atHour ?? 9,
      atMinute: cfg.atMinute ?? 0,
      weekDay: cfg.weekDay ?? 1,
      monthDay: cfg.monthDay ?? 1,
      customExpr: cfg.customExpr ?? "0 9 * * *",
    };
    setCfg(next);
    onChange(buildCron(next));
  }

  const preview = buildCron(cfg);
  const description = describeCron(preview);

  return (
    <div className="space-y-3">
      {/* Type pill buttons */}
      <div className="flex flex-wrap gap-1.5">
        {TYPES.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => switchType(t.id)}
            className={cn(
              "rounded-full px-3 py-1 text-xs font-medium transition-colors",
              cfg.type === t.id
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:bg-muted/80"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Options panel */}
      <div className="rounded-lg border bg-muted/30 p-3 space-y-3">
        {cfg.type === "every-n-minutes" && (
          <div className="flex items-center gap-3">
            <Label className="w-16 shrink-0 text-sm">Every</Label>
            <Select
              value={String(cfg.minuteInterval ?? 5)}
              onValueChange={(v) => update({ minuteInterval: parseInt(v, 10) })}
            >
              <SelectTrigger className="w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[1,2,5,10,15,20,30].map((n) => (
                  <SelectItem key={n} value={String(n)}>{n} minutes</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {cfg.type === "hourly" && (
          <div className="flex items-center gap-3">
            <Label className="w-16 shrink-0 text-sm">At minute</Label>
            <Select
              value={String(cfg.atMinute ?? 0)}
              onValueChange={(v) => update({ atMinute: parseInt(v, 10) })}
            >
              <SelectTrigger className="w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[0,5,10,15,20,25,30,35,40,45,50,55].map((m) => (
                  <SelectItem key={m} value={String(m)}>:{String(m).padStart(2,"0")}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {(cfg.type === "daily" || cfg.type === "weekdays") && (
          <div className="flex items-center gap-3">
            <Label className="w-16 shrink-0 text-sm">At</Label>
            <TimePicker
              hour={cfg.atHour ?? 9}
              minute={cfg.atMinute ?? 0}
              onChangeHour={(v) => update({ atHour: v })}
              onChangeMinute={(v) => update({ atMinute: v })}
            />
          </div>
        )}

        {cfg.type === "weekly" && (
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <Label className="w-16 shrink-0 text-sm">Day</Label>
              <Select
                value={String(cfg.weekDay ?? 1)}
                onValueChange={(v) => update({ weekDay: parseInt(v, 10) })}
              >
                <SelectTrigger className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DAY_NAMES.map((d, i) => (
                    <SelectItem key={i} value={String(i)}>{d}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-3">
              <Label className="w-16 shrink-0 text-sm">At</Label>
              <TimePicker
                hour={cfg.atHour ?? 9}
                minute={cfg.atMinute ?? 0}
                onChangeHour={(v) => update({ atHour: v })}
                onChangeMinute={(v) => update({ atMinute: v })}
              />
            </div>
          </div>
        )}

        {cfg.type === "monthly" && (
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <Label className="w-16 shrink-0 text-sm">Day</Label>
              <Select
                value={String(cfg.monthDay ?? 1)}
                onValueChange={(v) => update({ monthDay: parseInt(v, 10) })}
              >
                <SelectTrigger className="w-28">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                    <SelectItem key={d} value={String(d)}>{d}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-3">
              <Label className="w-16 shrink-0 text-sm">At</Label>
              <TimePicker
                hour={cfg.atHour ?? 9}
                minute={cfg.atMinute ?? 0}
                onChangeHour={(v) => update({ atHour: v })}
                onChangeMinute={(v) => update({ atMinute: v })}
              />
            </div>
          </div>
        )}

        {cfg.type === "custom" && (
          <div className="flex items-center gap-3">
            <Label className="w-16 shrink-0 text-sm">Expression</Label>
            <Input
              className="font-mono text-sm"
              placeholder="0 9 * * 1"
              value={cfg.customExpr ?? ""}
              onChange={(e) => update({ customExpr: e.target.value })}
            />
          </div>
        )}
      </div>

      {/* Live preview */}
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <code className="rounded bg-muted px-1.5 py-0.5 font-mono">{preview}</code>
        {description && <span>— {description}</span>}
      </div>
    </div>
  );
}
