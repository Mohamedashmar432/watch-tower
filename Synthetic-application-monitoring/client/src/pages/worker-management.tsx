/**
 * Worker Management Page — Settings → Worker Management
 *
 * Layout:
 *  1. Summary stat cards
 *  2. Global Coverage Grid — static continent-grouped tiles showing
 *     every connected region's up/down status at a glance
 *  3. Region accordion panels — drill into per-worker detail
 */

import { useQuery, useMutation } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import {
  Globe, Wifi, WifiOff, RefreshCw, Activity,
  ChevronDown, ChevronRight, Loader2,
  Server, Trash2, AlertTriangle, Settings2, Save, Clock,
} from "lucide-react";
import { ComposableMap, Geographies, Geography, Marker } from "react-simple-maps";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { formatDistanceToNow } from "date-fns";

// ── Types ──────────────────────────────────────────────────────────────────────

interface WorkerRecord {
  id: string;
  workerId: string;
  workerName: string;
  region: string;
  status: "online" | "offline" | "busy";
  currentLoad: number;
  capabilities: { browser: boolean; api: boolean; maxConcurrency: number };
  lastSeen: string;
  registeredAt: string;
  pollInterval: number;
  /** IANA timezone reported by the worker host, e.g. "Asia/Kolkata" */
  timezone?: string | null;
  desiredConfig?: {
    maxConcurrency?: number | null;
    pollInterval?: number | null;
    jobTimeoutMs?: number | null;
    heartbeatInterval?: number | null;
  };
}

interface WorkersResponse {
  workers: WorkerRecord[];
  regions: { region: string; workerCount: number; onlineCount: number; status: string }[];
  totalWorkers: number;
  onlineWorkers: number;
}

// ── Region metadata ────────────────────────────────────────────────────────────

interface RegionMeta { label: string; flag: string; continent: string }

const REGION_META: Record<string, RegionMeta> = {
  "us-east-1":      { label: "US East (Virginia)",   flag: "🇺🇸", continent: "Americas"          },
  "us-east-2":      { label: "US East (Ohio)",        flag: "🇺🇸", continent: "Americas"          },
  "us-west-1":      { label: "US West (California)",  flag: "🇺🇸", continent: "Americas"          },
  "us-west-2":      { label: "US West (Oregon)",      flag: "🇺🇸", continent: "Americas"          },
  "ca-central-1":   { label: "Canada (Central)",      flag: "🇨🇦", continent: "Americas"          },
  "sa-east-1":      { label: "Brazil (São Paulo)",    flag: "🇧🇷", continent: "Americas"          },
  "eu-west-1":      { label: "Europe (Ireland)",      flag: "🇮🇪", continent: "Europe"            },
  "eu-west-2":      { label: "Europe (London)",       flag: "🇬🇧", continent: "Europe"            },
  "eu-west-3":      { label: "Europe (Paris)",        flag: "🇫🇷", continent: "Europe"            },
  "eu-central-1":   { label: "Europe (Frankfurt)",    flag: "🇩🇪", continent: "Europe"            },
  "eu-north-1":     { label: "Europe (Stockholm)",    flag: "🇸🇪", continent: "Europe"            },
  "ap-south-1":     { label: "India (Mumbai)",        flag: "🇮🇳", continent: "Asia Pacific"      },
  "ap-southeast-1": { label: "Singapore",             flag: "🇸🇬", continent: "Asia Pacific"      },
  "ap-southeast-2": { label: "Australia (Sydney)",    flag: "🇦🇺", continent: "Asia Pacific"      },
  "ap-northeast-1": { label: "Japan (Tokyo)",         flag: "🇯🇵", continent: "Asia Pacific"      },
  "ap-northeast-2": { label: "S. Korea (Seoul)",      flag: "🇰🇷", continent: "Asia Pacific"      },
  "me-south-1":     { label: "Middle East (Bahrain)", flag: "🇧🇭", continent: "Middle East & Africa" },
  "af-south-1":     { label: "Africa (Cape Town)",    flag: "🇿🇦", continent: "Middle East & Africa" },
};

const CONTINENT_ORDER = ["Americas", "Europe", "Asia Pacific", "Middle East & Africa"];

// [longitude, latitude] for every region name workers might register with.
// Covers: AWS-style slugs, short forms, Azure region names.
const REGION_COORDS: Record<string, [number, number]> = {
  // ── AWS long form ────────────────────────────────────────────────────────
  "us-east-1":        [ -77.0,  38.9],
  "us-east-2":        [ -82.9,  40.0],
  "us-west-1":        [-122.4,  37.8],
  "us-west-2":        [-122.7,  45.5],
  "ca-central-1":     [ -73.6,  45.5],
  "sa-east-1":        [ -46.6, -23.5],
  "eu-west-1":        [  -8.2,  53.3],
  "eu-west-2":        [  -0.1,  51.5],
  "eu-west-3":        [   2.3,  48.9],
  "eu-central-1":     [   8.7,  50.1],
  "eu-north-1":       [  18.1,  59.3],
  "ap-south-1":       [  72.9,  19.1],
  "ap-southeast-1":   [ 103.8,   1.4],
  "ap-southeast-2":   [ 151.2, -33.9],
  "ap-northeast-1":   [ 139.7,  35.7],
  "ap-northeast-2":   [ 127.0,  37.6],
  "me-south-1":       [  50.6,  26.0],
  "af-south-1":       [  18.4, -33.9],
  // ── Short / custom slugs workers commonly use ────────────────────────────
  "us-east":          [ -77.0,  38.9],
  "us-west":          [-122.7,  45.5],
  "us-central":       [ -97.0,  38.0],
  "eu-west":          [  -8.2,  53.3],
  "eu-central":       [   8.7,  50.1],
  "eu-north":         [  18.1,  59.3],
  "ap-south":         [  72.9,  19.1],
  "ap-southeast":     [ 103.8,   1.4],
  "ap-northeast":     [ 139.7,  35.7],
  "me-south":         [  50.6,  26.0],
  "af-south":         [  18.4, -33.9],
  "ca-central":       [ -73.6,  45.5],
  "sa-east":          [ -46.6, -23.5],
  // ── Azure region names ───────────────────────────────────────────────────
  "eastus":           [ -77.0,  38.9],
  "eastus2":          [ -78.6,  36.6],
  "westus":           [-122.4,  37.8],
  "westus2":          [-122.3,  47.6],
  "westus3":          [-112.1,  33.4],
  "centralus":        [ -93.6,  41.9],
  "northcentralus":   [ -87.6,  41.9],
  "southcentralus":   [ -98.5,  29.4],
  "westcentralus":    [-110.5,  41.2],
  "canadacentral":    [ -79.4,  43.7],
  "canadaeast":       [ -71.2,  46.8],
  "brazilsouth":      [ -46.6, -23.5],
  "northeurope":      [  -6.3,  53.3],
  "westeurope":       [   4.9,  52.4],
  "uksouth":          [  -0.1,  51.5],
  "ukwest":           [  -3.2,  51.5],
  "francecentral":    [   2.3,  48.9],
  "francesouth":      [   3.9,  43.6],
  "germanywestcentral":[  8.7,  50.1],
  "germanynorth":     [  10.0,  53.6],
  "norwayeast":       [  10.8,  59.9],
  "swedencentral":    [  17.1,  60.7],
  "switzerlandnorth": [   8.5,  47.4],
  "eastasia":         [ 114.2,  22.4],
  "southeastasia":    [ 103.8,   1.4],
  "australiaeast":    [ 151.2, -33.9],
  "australiasoutheast":[ 144.9,-37.8],
  "japaneast":        [ 139.7,  35.7],
  "japanwest":        [ 135.5,  34.7],
  "koreacentral":     [ 127.0,  37.6],
  "koreasouth":       [ 129.1,  35.2],
  "centralindia":     [  73.9,  18.5],
  "southindia":       [  80.2,  13.1],
  "westindia":        [  72.9,  19.1],
  "uaenorth":         [  55.3,  25.2],
  "uaecentral":       [  54.4,  24.5],
  "southafricanorth": [  28.0, -26.2],
  "southafricawest":  [  18.4, -33.9],
  "israelcentral":    [  34.8,  32.1],
  "qatarcentral":     [  51.5,  25.3],
};

// Resolve coordinates for any region slug — exact → prefix → Azure alias fallback
function resolveCoords(region: string): [number, number] | null {
  const r = region.toLowerCase();
  // 1. exact match
  if (REGION_COORDS[r]) return REGION_COORDS[r];
  // 2. prefix: "us-east" matches "us-east-1" etc.
  for (const key of Object.keys(REGION_COORDS)) {
    if (r.startsWith(key) || key.startsWith(r)) return REGION_COORDS[key];
  }
  return null;
}

const GEO_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json";

function getRegionMeta(region: string): RegionMeta {
  return REGION_META[region] ?? { label: region, flag: "🌐", continent: "Other" };
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function loadPercent(load: number)   { return Math.min(100, Math.round(load * 100)); }
function loadBarColor(load: number)  { return load > 0.8 ? "bg-red-500" : load > 0.5 ? "bg-amber-500" : "bg-emerald-500"; }
function loadTextColor(load: number) { return load > 0.8 ? "text-red-500 dark:text-red-400" : load > 0.5 ? "text-amber-500 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"; }

function StatusDot({ status }: { status: "online" | "offline" | "busy" }) {
  return (
    <span className={cn(
      "inline-block w-2 h-2 rounded-full shrink-0",
      status === "online"  && "bg-emerald-500",
      status === "busy"    && "bg-amber-500",
      status === "offline" && "bg-red-500"
    )} />
  );
}

// ── Region Clock ──────────────────────────────────────────────────────────────
// Shows the live local time for a worker's timezone, ticking every second.

function RegionClock({ timezone }: { timezone: string }) {
  const [time, setTime] = useState(() => getNow(timezone));

  useEffect(() => {
    // Sync to the next whole second boundary for a crisp tick
    const msUntilNextSecond = 1000 - (Date.now() % 1000);
    let interval: ReturnType<typeof setInterval>;
    const timeout = setTimeout(() => {
      setTime(getNow(timezone));
      interval = setInterval(() => setTime(getNow(timezone)), 1000);
    }, msUntilNextSecond);

    return () => {
      clearTimeout(timeout);
      clearInterval(interval);
    };
  }, [timezone]);

  return (
    <span className="font-mono tabular-nums">
      {time.time}
      <span className="text-muted-foreground/60 ml-1 text-[10px]">{time.offset}</span>
    </span>
  );
}

function getNow(timezone: string) {
  try {
    const now = new Date();
    const time = now.toLocaleTimeString("en-US", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    // Build a short UTC-offset label like "UTC+5:30"
    const offsetMin = -new Date(
      new Date().toLocaleString("en-US", { timeZone: timezone })
    ).getTimezoneOffset();
    // Intl-based approach for correct offset
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      timeZoneName: "shortOffset",
    }).formatToParts(now);
    const tzName = parts.find((p) => p.type === "timeZoneName")?.value ?? "";
    return { time, offset: tzName };
  } catch {
    return { time: "--:--:--", offset: "" };
  }
}

// ── Mutation hooks ─────────────────────────────────────────────────────────────

function useDeleteWorker() {
  const { toast } = useToast();
  return useMutation({
    mutationFn: async ({ workerId, force }: { workerId: string; force?: boolean }) => {
      const url = `/api/workers/${workerId}${force ? "?force=true" : ""}`;
      const res = await apiRequest("DELETE", url);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as any).error ?? `Delete failed (${res.status})`);
      }
      return res.json() as Promise<{ deleted: boolean; workerId: string; workerName: string; region: string }>;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/workers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/workers/regions"] });
      toast({ title: "Worker deleted", description: `"${data.workerName}" (${data.region}) has been removed.` });
    },
    onError: (err: Error) => {
      toast({ title: "Delete failed", description: err.message, variant: "destructive" });
    },
  });
}

function useDeleteOfflineWorkers() {
  const { toast } = useToast();
  return useMutation({
    mutationFn: async () => {
      const res = await apiRequest("DELETE", "/api/workers/offline");
      if (!res.ok) throw new Error("Failed to delete offline workers");
      return res.json() as Promise<{ deleted: number }>;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/workers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/workers/regions"] });
      toast({ title: `Cleared ${data.deleted} offline worker${data.deleted !== 1 ? "s" : ""}`, description: "All offline worker records have been removed." });
    },
    onError: () => {
      toast({ title: "Failed to clear offline workers", variant: "destructive" });
    },
  });
}

function useUpdateWorkerConfig() {
  const { toast } = useToast();
  return useMutation({
    mutationFn: async ({ workerId, config }: { workerId: string; config: { maxConcurrency?: number; pollInterval?: number; jobTimeoutMs?: number; heartbeatInterval?: number } }) => {
      const res = await apiRequest("PATCH", `/api/workers/${workerId}/config`, config);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as any).error ?? `Update failed (${res.status})`);
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/workers"] });
      toast({ title: "Config saved", description: "Worker will apply settings on next job poll." });
    },
    onError: (err: Error) => {
      toast({ title: "Save failed", description: err.message, variant: "destructive" });
    },
  });
}

// ── Worker Config Dialog ───────────────────────────────────────────────────────

function WorkerConfigDialog({ worker, open, onClose }: { worker: WorkerRecord; open: boolean; onClose: () => void }) {
  const dc = worker.desiredConfig ?? {};
  const [maxConcurrency,    setMaxConcurrency]    = useState(String(dc.maxConcurrency    ?? worker.capabilities.maxConcurrency));
  const [pollInterval,      setPollInterval]      = useState(String(dc.pollInterval      ?? worker.pollInterval));
  const [jobTimeoutSec,     setJobTimeoutSec]     = useState(String(Math.round((dc.jobTimeoutMs ?? 120_000) / 1000)));
  const [heartbeatInterval, setHeartbeatInterval] = useState(String(dc.heartbeatInterval ?? 30));
  const updateMutation = useUpdateWorkerConfig();

  function handleSave() {
    const mc = parseInt(maxConcurrency, 10);
    const pi = parseInt(pollInterval, 10);
    const jt = parseInt(jobTimeoutSec, 10) * 1000;
    const hb = parseInt(heartbeatInterval, 10);
    if (isNaN(mc) || isNaN(pi) || isNaN(jt) || isNaN(hb)) return;
    updateMutation.mutate({ workerId: worker.workerId, config: { maxConcurrency: mc, pollInterval: pi, jobTimeoutMs: jt, heartbeatInterval: hb } }, { onSuccess: onClose });
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings2 className="h-4 w-4 text-primary" />Configure Worker
          </DialogTitle>
          <p className="text-xs text-muted-foreground mt-0.5">
            <span className="font-semibold text-foreground">{worker.workerName}</span>{" · "}{worker.region}
            <br />Settings are pushed on the worker's next job poll — no restart needed.
          </p>
        </DialogHeader>

        <div className="space-y-4 py-1">
          {[
            { label: "Max Concurrency", hint: "jobs, 1–50",     value: maxConcurrency,    set: setMaxConcurrency,    min: 1,   max: 50,  desc: "How many jobs this worker runs in parallel."    },
            { label: "Poll Interval",   hint: "seconds, 1–60",  value: pollInterval,      set: setPollInterval,      min: 1,   max: 60,  desc: "How often the worker checks for new jobs."      },
            { label: "Job Timeout",     hint: "seconds, 30–600",value: jobTimeoutSec,     set: setJobTimeoutSec,     min: 30,  max: 600, desc: "Max time allowed per job before it's aborted."  },
            { label: "Heartbeat",       hint: "seconds, 5–120", value: heartbeatInterval, set: setHeartbeatInterval, min: 5,   max: 120, desc: "How often the worker sends a keep-alive ping."   },
          ].map(({ label, hint, value, set, min, max, desc }) => (
            <div key={label} className="space-y-1.5">
              <Label className="text-xs">{label} <span className="text-muted-foreground">({hint})</span></Label>
              <Input type="number" min={min} max={max} value={value} onChange={(e) => set(e.target.value)} className="h-8 text-sm font-mono" />
              <p className="text-[11px] text-muted-foreground">{desc}</p>
            </div>
          ))}

          <div className="rounded-lg border bg-muted/30 px-3 py-2.5 space-y-1.5 text-[11px]">
            <p className="font-semibold text-muted-foreground uppercase tracking-wide text-[10px]">Current live values</p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 font-mono text-foreground/70">
              <span>Max concurrency</span><span className="text-right">{worker.capabilities.maxConcurrency}</span>
              <span>Poll interval</span>  <span className="text-right">{worker.pollInterval}s</span>
              <span>Load</span>           <span className="text-right">{Math.round(worker.currentLoad * 100)}%</span>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} disabled={updateMutation.isPending}>Cancel</Button>
          <Button size="sm" onClick={handleSave} disabled={updateMutation.isPending} className="gap-1.5">
            {updateMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save Config
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── World Map ─────────────────────────────────────────────────────────────────
// Static SVG world map — blue circles for healthy regions, red triangles for offline.
// Matches the Azure Application Insights style reference.

function WorldMap({ byRegion }: { byRegion: Record<string, WorkerRecord[]> }) {
  const [hovered, setHovered] = useState<string | null>(null);

  if (Object.keys(byRegion).length === 0) return null;

  return (
    <div className="relative rounded-xl border bg-card overflow-visible">
      {/* Header + legend */}
      <div className="flex items-center justify-between px-5 pt-4 pb-1">
        <h2 className="text-sm font-semibold text-foreground">Global Coverage</h2>
        <div className="flex items-center gap-5 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: "#3b9ede" }} />
            Workers online
          </span>
          <span className="flex items-center gap-1.5">
            <svg width="10" height="9" viewBox="0 0 10 9" className="inline shrink-0">
              <polygon points="5,0.5 9.5,8.5 0.5,8.5" fill="#ef4444" />
            </svg>
            Workers offline
          </span>
        </div>
      </div>

      {/* Map */}
      <ComposableMap
        projection="geoNaturalEarth1"
        projectionConfig={{ scale: 145, center: [10, 5] }}
        width={900}
        height={430}
        style={{ width: "100%", height: "auto", display: "block" }}
      >
        <Geographies geography={GEO_URL}>
          {({ geographies }) =>
            geographies.map((geo) => (
              <Geography
                key={geo.rsmKey}
                geography={geo}
                style={{
                  default: { fill: "hsl(var(--muted))", stroke: "hsl(var(--background))", strokeWidth: 0.5, outline: "none" },
                  hover:   { fill: "hsl(var(--muted))", stroke: "hsl(var(--background))", strokeWidth: 0.5, outline: "none" },
                  pressed: { fill: "hsl(var(--muted))", stroke: "hsl(var(--background))", strokeWidth: 0.5, outline: "none" },
                }}
              />
            ))
          }
        </Geographies>

        {Object.entries(byRegion).map(([region, regionWorkers]) => {
          const coords = resolveCoords(region);
          if (!coords) return null;

          const meta        = getRegionMeta(region);
          const onlineCount = regionWorkers.filter((w) => w.status !== "offline").length;
          const isHealthy   = onlineCount > 0;
          const isHov       = hovered === region;

          return (
            <Marker
              key={region}
              coordinates={coords}
              onMouseEnter={() => setHovered(region)}
              onMouseLeave={() => setHovered(null)}
            >
              {isHealthy ? (
                <>
                  {/* Pulse ring on hover */}
                  {isHov && (
                    <circle r={10} fill="#3b9ede" fillOpacity={0.15} stroke="#3b9ede" strokeOpacity={0.3} strokeWidth={1} />
                  )}
                  <circle
                    r={isHov ? 6 : 5}
                    fill="#3b9ede"
                    fillOpacity={0.92}
                    stroke="white"
                    strokeWidth={1.2}
                    style={{ cursor: "pointer", transition: "r 0.15s" }}
                  />
                </>
              ) : (
                <>
                  {isHov && (
                    <circle r={10} fill="#ef4444" fillOpacity={0.12} stroke="#ef4444" strokeOpacity={0.3} strokeWidth={1} />
                  )}
                  <polygon
                    points="0,-7 6,4 -6,4"
                    fill="#ef4444"
                    fillOpacity={0.92}
                    stroke="white"
                    strokeWidth={1}
                    style={{ cursor: "pointer" }}
                  />
                </>
              )}

              {/* Tooltip shown above marker on hover */}
              {isHov && (() => {
                // Show local time from the first worker with a known timezone
                const tz = regionWorkers.find((w) => w.timezone)?.timezone ?? null;
                const localTime = tz ? getNow(tz) : null;
                const tooltipH = localTime ? 54 : 40;
                return (
                  <g transform="translate(0, -24)">
                    <rect
                      x={-66} y={-22} width={132} height={tooltipH}
                      rx={5} ry={5}
                      fill="hsl(var(--card))"
                      stroke="hsl(var(--border))"
                      strokeWidth={0.8}
                      filter="drop-shadow(0 2px 6px rgba(0,0,0,0.18))"
                    />
                    <text x={0} y={-6} textAnchor="middle" fontSize={9} fontWeight={600}
                      fill="hsl(var(--foreground))" fontFamily="inherit">
                      {meta.flag} {meta.label}
                    </text>
                    <text x={0} y={7} textAnchor="middle" fontSize={8}
                      fill={isHealthy ? "#3b9ede" : "#ef4444"} fontFamily="inherit">
                      {isHealthy ? `${onlineCount}/${regionWorkers.length} online` : "Offline"}
                    </text>
                    {localTime && (
                      <text x={0} y={21} textAnchor="middle" fontSize={8}
                        fill="hsl(var(--muted-foreground))" fontFamily="monospace">
                        🕐 {localTime.time} {localTime.offset}
                      </text>
                    )}
                    {/* Arrow */}
                    <polygon points={`0,${tooltipH - 4} -5,${tooltipH - 12} 5,${tooltipH - 12}`}
                      fill="hsl(var(--card))" stroke="hsl(var(--border))" strokeWidth={0.8} />
                    <polygon points={`0,${tooltipH - 5} -4,${tooltipH - 11} 4,${tooltipH - 11}`}
                      fill="hsl(var(--card))" />
                  </g>
                );
              })()}
            </Marker>
          );
        })}
      </ComposableMap>
    </div>
  );
}

// ── Worker Detail Card ─────────────────────────────────────────────────────────

function WorkerDetail({ worker }: { worker: WorkerRecord }) {
  const [forceOpen,  setForceOpen]  = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const deleteMutation = useDeleteWorker();
  const isActive = worker.status !== "offline";
  const loadPct  = loadPercent(worker.currentLoad);
  const runningJobs = Math.round(worker.currentLoad * worker.capabilities.maxConcurrency);

  return (
    <div className="rounded-lg border bg-card p-4 space-y-3 shadow-sm hover:shadow-md transition-shadow">
      {/* Header */}
      <div className="flex items-center gap-2">
        <StatusDot status={worker.status} />
        <span className="text-sm font-semibold truncate flex-1">{worker.workerName}</span>
        <Badge variant="outline" className={cn(
          "text-xs shrink-0",
          worker.status === "online"  && "border-emerald-500/50 text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/20",
          worker.status === "busy"    && "border-amber-500/50 text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/20",
          worker.status === "offline" && "border-red-500/50 text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/20"
        )}>{worker.status}</Badge>

        <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-muted-foreground hover:text-primary hover:bg-primary/10" title="Edit worker config" onClick={() => setConfigOpen(true)}>
          <Settings2 className="h-3.5 w-3.5" />
        </Button>

        {!isActive ? (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10" title="Delete worker" disabled={deleteMutation.isPending}>
                {deleteMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle className="flex items-center gap-2"><Trash2 className="h-4 w-4 text-destructive" />Delete Worker</AlertDialogTitle>
                <AlertDialogDescription asChild>
                  <div className="space-y-3">
                    <p>Permanently delete <strong className="text-foreground">{worker.workerName}</strong>?</p>
                    <div className="rounded-lg border bg-muted/40 px-3 py-2 text-xs space-y-1.5">
                      <div className="flex justify-between"><span className="text-muted-foreground">Region</span><span className="font-mono">{worker.region}</span></div>
                      <div className="flex justify-between"><span className="text-muted-foreground">Last seen</span><span className="font-mono">{formatDistanceToNow(new Date(worker.lastSeen), { addSuffix: true })}</span></div>
                    </div>
                    <p className="text-xs text-muted-foreground">This removes only the registration record. Jobs for this region will be reassigned to other workers.</p>
                  </div>
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => deleteMutation.mutate({ workerId: worker.workerId })}>Delete Worker</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : (
          <AlertDialog open={forceOpen} onOpenChange={setForceOpen}>
            <AlertDialogTrigger asChild>
              <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10" title="Force-delete active worker" disabled={deleteMutation.isPending}>
                {deleteMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle className="flex items-center gap-2 text-amber-600 dark:text-amber-400"><AlertTriangle className="h-4 w-4" />Force-Delete Active Worker?</AlertDialogTitle>
                <AlertDialogDescription asChild>
                  <div className="space-y-3">
                    <div className="rounded-lg border border-amber-300/60 bg-amber-50 dark:bg-amber-950/20 px-3 py-2.5 text-xs text-amber-700 dark:text-amber-400 flex gap-2">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span><strong>{worker.workerName}</strong> is currently <strong>{worker.status}</strong>. Only force-delete if the worker process is dead but still showing as active.</span>
                    </div>
                    <div className="rounded-lg border bg-muted/40 px-3 py-2 text-xs space-y-1.5">
                      <div className="flex justify-between"><span className="text-muted-foreground">Region</span><span className="font-mono">{worker.region}</span></div>
                      <div className="flex justify-between"><span className="text-muted-foreground">Status</span><span className={cn("font-mono", worker.status === "busy" ? "text-amber-500" : "text-emerald-500")}>{worker.status}</span></div>
                    </div>
                  </div>
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { deleteMutation.mutate({ workerId: worker.workerId, force: true }); setForceOpen(false); }}>Force Delete</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>

      {/* Detail grid */}
      <div className="grid gap-x-4 gap-y-1.5 text-xs" style={{ gridTemplateColumns: "max-content 1fr" }}>
        <span className="text-muted-foreground">Worker ID</span>
        <span className="font-mono text-[10px] truncate" title={worker.workerId}>{worker.workerId.slice(0, 20)}…</span>

        {/* Live region clock */}
        {worker.timezone ? (
          <>
            <span className="text-muted-foreground flex items-center gap-1">
              <Clock className="h-3 w-3 shrink-0" />Local time
            </span>
            <div className="flex flex-col gap-0.5">
              <RegionClock timezone={worker.timezone} />
              <span className="text-[10px] text-muted-foreground/60 font-mono">{worker.timezone}</span>
            </div>
          </>
        ) : null}

        <span className="text-muted-foreground">Last heartbeat</span>
        <span className="font-mono">{formatDistanceToNow(new Date(worker.lastSeen), { addSuffix: true })}</span>

        <span className="text-muted-foreground">Registered</span>
        <span className="font-mono">{formatDistanceToNow(new Date(worker.registeredAt), { addSuffix: true })}</span>

        <span className="text-muted-foreground">Running jobs</span>
        <span className="font-mono">{runningJobs} / {worker.capabilities.maxConcurrency}</span>

        <span className="text-muted-foreground">Poll interval</span>
        <span className="font-mono">{worker.pollInterval}s</span>

        {worker.desiredConfig && Object.values(worker.desiredConfig).some((v) => v != null) && (
          <>
            <span className="text-muted-foreground">Pending config</span>
            <span className="font-mono text-amber-500 dark:text-amber-400 text-[10px]">
              {[
                worker.desiredConfig.maxConcurrency  != null && `concurrency=${worker.desiredConfig.maxConcurrency}`,
                worker.desiredConfig.pollInterval    != null && `poll=${worker.desiredConfig.pollInterval}s`,
                worker.desiredConfig.jobTimeoutMs    != null && `timeout=${worker.desiredConfig.jobTimeoutMs / 1000}s`,
                worker.desiredConfig.heartbeatInterval != null && `hb=${worker.desiredConfig.heartbeatInterval}s`,
              ].filter(Boolean).join(" · ")}
            </span>
          </>
        )}

        <span className="text-muted-foreground">Capabilities</span>
        <span className="flex gap-1">
          {worker.capabilities.browser && <Badge variant="secondary" className="text-[10px] px-1 py-0 h-4">Browser</Badge>}
          {worker.capabilities.api     && <Badge variant="secondary" className="text-[10px] px-1 py-0 h-4">API</Badge>}
        </span>
      </div>

      {/* Load bar */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground font-medium">Worker Load</span>
          <span className={cn("font-bold font-mono tabular-nums", loadTextColor(worker.currentLoad))}>
            {loadPct}%
            <span className="ml-1 font-normal text-muted-foreground">({loadPct <= 50 ? "Low" : loadPct <= 80 ? "Medium" : "High"})</span>
          </span>
        </div>
        <div className="relative h-2 w-full bg-muted rounded-full overflow-hidden">
          <div className={cn("h-full rounded-full transition-all duration-500", loadBarColor(worker.currentLoad))} style={{ width: `${loadPct}%` }} />
        </div>
        <div className="flex justify-between text-[9px] text-muted-foreground/50 px-0.5">
          <span>0%</span><span>50%</span><span>80%</span><span>100%</span>
        </div>
      </div>

      <WorkerConfigDialog worker={worker} open={configOpen} onClose={() => setConfigOpen(false)} />
    </div>
  );
}

// ── Region Accordion Panel ─────────────────────────────────────────────────────

function RegionPanel({ region, workers }: { region: string; workers: WorkerRecord[] }) {
  const [expanded, setExpanded] = useState(false);
  const meta         = getRegionMeta(region);
  const onlineCount  = workers.filter((w) => w.status !== "offline").length;
  const offlineCount = workers.filter((w) => w.status === "offline").length;
  const isOnline     = onlineCount > 0;
  const deleteOfflineMutation = useDeleteOfflineWorkers();

  return (
    <div className="border rounded-xl overflow-hidden">
      <button
        type="button"
        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/40 transition-colors text-left"
        onClick={() => setExpanded((v) => !v)}
      >
        <span className="text-xl leading-none" aria-hidden="true">{meta.flag}</span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm">{meta.label}</span>
            {isOnline ? (
              <span className="flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />Online
              </span>
            ) : (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500" />Offline
              </span>
            )}
          </div>
          <div className="text-xs text-muted-foreground font-mono">{region}</div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Badge variant="secondary" className="text-xs">{onlineCount}/{workers.length} online</Badge>
          {expanded ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
        </div>
      </button>

      {expanded && (
        <div className="px-4 pb-4 space-y-2 border-t bg-muted/10">
          <div className="flex items-center justify-between pt-3 mb-2">
            <p className="text-xs text-muted-foreground font-semibold uppercase tracking-wide">
              {workers.length} worker{workers.length !== 1 ? "s" : ""} in this region
            </p>
            {offlineCount > 0 && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" size="sm" className="h-6 text-[11px] gap-1 text-muted-foreground hover:text-destructive hover:border-destructive/50" disabled={deleteOfflineMutation.isPending} onClick={(e) => e.stopPropagation()}>
                    {deleteOfflineMutation.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                    Clear {offlineCount} offline
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Clear all offline workers?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Permanently remove all <strong>{offlineCount} offline</strong> worker record{offlineCount !== 1 ? "s" : ""} across all regions.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => deleteOfflineMutation.mutate()}>Clear Offline Workers</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
          {workers.map((w) => <WorkerDetail key={w.id} worker={w} />)}
        </div>
      )}
    </div>
  );
}

// ── Clear All Offline button ───────────────────────────────────────────────────

function ClearAllOfflineButton({ offlineCount }: { offlineCount: number }) {
  const deleteOfflineMutation = useDeleteOfflineWorkers();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2 text-muted-foreground hover:text-destructive hover:border-destructive/50" disabled={deleteOfflineMutation.isPending}>
          {deleteOfflineMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
          Clear {offlineCount} offline
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Clear all offline workers?</AlertDialogTitle>
          <AlertDialogDescription>
            Permanently remove all <strong>{offlineCount} offline</strong> worker record{offlineCount !== 1 ? "s" : ""}.
            Online and busy workers are not affected.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => deleteOfflineMutation.mutate()}>Clear Offline Workers</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────────

export default function WorkerManagementPage() {
  const { data, isLoading, refetch, isFetching } = useQuery<WorkersResponse>({
    queryKey: ["/api/workers"],
    refetchInterval: 30_000,
  });

  const workers      = data?.workers ?? [];
  const totalWorkers = data?.totalWorkers ?? 0;
  const onlineWorkers = data?.onlineWorkers ?? 0;

  const byRegion = workers.reduce<Record<string, WorkerRecord[]>>((acc, w) => {
    if (!acc[w.region]) acc[w.region] = [];
    acc[w.region].push(w);
    return acc;
  }, {});
  const regions = Object.keys(byRegion).sort();

  const offlineCount = totalWorkers - onlineWorkers;

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">

      {/* Page header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10">
            <Globe className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Worker Management</h1>
            <p className="text-sm text-muted-foreground">Global view of all regional execution workers</p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {offlineCount > 0 && <ClearAllOfflineButton offlineCount={offlineCount} />}
          <Button variant="outline" size="sm" className="gap-2" onClick={() => refetch()} disabled={isFetching}>
            {isFetching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Refresh
          </Button>
        </div>
      </div>

      {/* Summary stat cards */}
      <div className="grid gap-4 grid-cols-2 sm:grid-cols-4">
        {[
          { label: "Total Workers", value: isLoading ? "…" : totalWorkers,               icon: Server, color: "text-primary"       },
          { label: "Online",        value: isLoading ? "…" : onlineWorkers,              icon: Wifi,   color: "text-emerald-500"   },
          { label: "Offline",       value: isLoading ? "…" : offlineCount,               icon: WifiOff,color: "text-red-500"       },
          { label: "Regions",       value: isLoading ? "…" : regions.length,             icon: Globe,  color: "text-blue-500"      },
        ].map(({ label, value, icon: Icon, color }) => (
          <Card key={label}>
            <CardContent className="pt-4 pb-3 flex items-center gap-3">
              <div className={cn("rounded-lg p-2 bg-muted", color)}><Icon className="h-4 w-4" /></div>
              <div>
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="text-2xl font-bold font-mono leading-tight">{value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* World Map */}
      {isLoading ? (
        <Skeleton className="h-64 w-full rounded-xl" />
      ) : regions.length > 0 ? (
        <WorldMap byRegion={byRegion} />
      ) : null}

      {/* Region accordion — drill-down detail */}
      {isLoading ? (
        <div className="space-y-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}</div>
      ) : regions.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center gap-3">
            <Globe className="h-12 w-12 text-muted-foreground/30" />
            <div>
              <p className="font-semibold text-lg">No workers registered</p>
              <p className="text-sm text-muted-foreground max-w-sm mt-1">
                Start a regional worker using <code className="bg-muted px-1 rounded text-xs">npm run dev</code> in the{" "}
                <code className="bg-muted px-1 rounded text-xs">worker/</code> directory.
              </p>
            </div>
            <div className="mt-2 rounded-lg border bg-muted/30 px-4 py-3 text-left text-xs space-y-1 font-mono max-w-sm w-full">
              <p className="text-muted-foreground font-sans font-semibold text-xs mb-1">Quick start:</p>
              <p>MAIN_SERVER_URL=http://localhost:5000</p>
              <p>WORKER_REGION=ap-south-1</p>
              <p>WORKER_NAME=my-worker-1</p>
              <p className="text-primary">npm run dev</p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground font-medium">
            {regions.length} region{regions.length !== 1 ? "s" : ""} — click to expand worker details
          </p>
          {regions.map((region) => (
            <RegionPanel key={region} region={region} workers={byRegion[region]} />
          ))}
        </div>
      )}

      {/* Info footer */}
      <Card className="border-dashed bg-muted/20">
        <CardContent className="py-4 flex items-start gap-3">
          <Activity className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
          <div className="text-xs text-muted-foreground space-y-1">
            <p><strong>Auto-refresh:</strong> Worker status refreshes every 30 seconds. Workers not seen for 90+ seconds are automatically marked offline.</p>
            <p><strong>Job reliability:</strong> Jobs stuck in-progress for 5+ minutes are automatically reset by the watchdog and retried up to 3 times.</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
