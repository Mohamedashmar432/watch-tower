/**
 * RegionSelector — world-map inspired region picker for multi-region flow execution.
 *
 * Shows all available (online) worker regions as interactive cards.
 * Each card displays region name, worker count, and online/offline status.
 * The user can toggle individual regions on/off.
 */

import { useQuery } from "@tanstack/react-query";
import { Globe, Wifi, WifiOff, Loader2, AlertCircle, CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// ── Types ─────────────────────────────────────────────────────────────────────

interface RegionInfo {
  region: string;
  workerCount: number;
  onlineWorkerCount?: number;
  status: "online" | "offline";
}

interface RegionSelectorProps {
  /** Currently selected region slugs */
  selectedRegions: string[];
  /** Called whenever the selection changes */
  onChange: (regions: string[]) => void;
}

// ── Region display helpers ────────────────────────────────────────────────────

const REGION_LABELS: Record<string, { label: string; flag: string; continent: string }> = {
  "ap-south-1":     { label: "India (Mumbai)",      flag: "🇮🇳", continent: "Asia" },
  "ap-southeast-1": { label: "Singapore",            flag: "🇸🇬", continent: "Asia" },
  "ap-southeast-2": { label: "Australia (Sydney)",   flag: "🇦🇺", continent: "Asia Pacific" },
  "ap-northeast-1": { label: "Japan (Tokyo)",        flag: "🇯🇵", continent: "Asia" },
  "ap-northeast-2": { label: "South Korea (Seoul)",  flag: "🇰🇷", continent: "Asia" },
  "us-east-1":      { label: "US East (N. Virginia)", flag: "🇺🇸", continent: "Americas" },
  "us-east-2":      { label: "US East (Ohio)",       flag: "🇺🇸", continent: "Americas" },
  "us-west-1":      { label: "US West (N. California)", flag: "🇺🇸", continent: "Americas" },
  "us-west-2":      { label: "US West (Oregon)",     flag: "🇺🇸", continent: "Americas" },
  "ca-central-1":   { label: "Canada (Central)",     flag: "🇨🇦", continent: "Americas" },
  "sa-east-1":      { label: "South America (São Paulo)", flag: "🇧🇷", continent: "Americas" },
  "eu-west-1":      { label: "Europe (Ireland)",     flag: "🇮🇪", continent: "Europe" },
  "eu-west-2":      { label: "Europe (London)",      flag: "🇬🇧", continent: "Europe" },
  "eu-west-3":      { label: "Europe (Paris)",       flag: "🇫🇷", continent: "Europe" },
  "eu-central-1":   { label: "Europe (Frankfurt)",   flag: "🇩🇪", continent: "Europe" },
  "eu-north-1":     { label: "Europe (Stockholm)",   flag: "🇸🇪", continent: "Europe" },
  "me-south-1":     { label: "Middle East (Bahrain)", flag: "🇧🇭", continent: "Middle East" },
  "af-south-1":     { label: "Africa (Cape Town)",   flag: "🇿🇦", continent: "Africa" },
};

function getRegionMeta(region: string) {
  return (
    REGION_LABELS[region] ?? {
      label: region,
      flag: "🌐",
      continent: "Other",
    }
  );
}

// ── Component ─────────────────────────────────────────────────────────────────

export function RegionSelector({ selectedRegions, onChange }: RegionSelectorProps) {
  const { data, isLoading, isError, refetch } = useQuery<{
    regions: RegionInfo[];
  }>({
    queryKey: ["/api/workers/regions"],
    refetchInterval: 30_000, // keep region list fresh
  });

  const regions: RegionInfo[] = data?.regions ?? [];

  // Group by continent for a cleaner layout
  const byContinent = regions.reduce<Record<string, RegionInfo[]>>((acc, r) => {
    const { continent } = getRegionMeta(r.region);
    if (!acc[continent]) acc[continent] = [];
    acc[continent].push(r);
    return acc;
  }, {});

  const continents = Object.keys(byContinent).sort();

  function toggle(region: string) {
    if (selectedRegions.includes(region)) {
      onChange(selectedRegions.filter((r) => r !== region));
    } else {
      onChange([...selectedRegions, region]);
    }
  }

  const onlineRegions = regions.filter((r) => r.status === "online");

  function selectAll() {
    // Only auto-select online regions; user can manually toggle offline ones
    onChange(onlineRegions.map((r) => r.region));
  }

  function clearAll() {
    onChange([]);
  }

  // ── Loading / error states ─────────────────────────────────────────────────

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading available regions…
      </div>
    );
  }

  if (isError) {
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
          <AlertCircle className="h-4 w-4 text-destructive shrink-0" />
          <p className="text-sm text-destructive">Failed to load regions from control plane.</p>
          <Button variant="ghost" size="sm" className="ml-auto" onClick={() => refetch()}>
            Retry
          </Button>
        </div>
        {/* Still allow manual region entry if API is down */}
        {selectedRegions.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Previously saved regions:{" "}
            <span className="font-mono font-medium text-foreground">{selectedRegions.join(", ")}</span>
          </p>
        )}
      </div>
    );
  }

  if (regions.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground space-y-2">
        <Globe className="h-8 w-8 mx-auto text-muted-foreground/40" />
        <p className="font-medium">No workers registered yet</p>
        <p className="text-xs max-w-sm mx-auto">
          Start a regional worker and point it at this server. Workers appear here
          once they send their first heartbeat.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{onlineRegions.length}</span> online
          {" / "}
          <span className="font-medium text-foreground">{regions.length}</span> total ·{" "}
          <span className="font-medium text-foreground">{selectedRegions.length}</span> selected
        </p>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            onClick={selectAll}
            disabled={onlineRegions.length === 0 || onlineRegions.every((r) => selectedRegions.includes(r.region))}
          >
            Select all
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            onClick={clearAll}
            disabled={selectedRegions.length === 0}
          >
            Clear
          </Button>
        </div>
      </div>

      {/* Continent groups */}
      {continents.map((continent) => (
        <div key={continent}>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
            {continent}
          </p>
          <div className="grid gap-2 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
            {byContinent[continent].map((r) => {
              const meta = getRegionMeta(r.region);
              const isSelected = selectedRegions.includes(r.region);
              // Allow selecting any region that has workers (even if temporarily offline)
              const isOnline = r.status === "online";
              const hasWorkers = r.workerCount > 0;
              const canSelect = isOnline || isSelected; // keep already-selected regions enabled

              return (
                <button
                  key={r.region}
                  type="button"
                  onClick={() => canSelect && toggle(r.region)}
                  className={cn(
                    "relative flex items-start gap-3 rounded-lg border p-3 text-left transition-all",
                    canSelect && "hover:border-primary/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                    isSelected
                      ? "border-primary bg-primary/5 shadow-sm"
                      : "border-border bg-card",
                    !canSelect && "opacity-40 cursor-not-allowed"
                  )}
                  disabled={!canSelect}
                  title={!isOnline && !isSelected ? "Worker offline — start a worker in this region to enable" : undefined}
                >
                  {/* Selection checkmark */}
                  {isSelected && (
                    <span className="absolute top-2 right-2">
                      <CheckCircle2 className="h-4 w-4 text-primary" />
                    </span>
                  )}

                  {/* Flag */}
                  <span className="text-2xl leading-none mt-0.5" aria-hidden="true">
                    {meta.flag}
                  </span>

                  {/* Info */}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium leading-tight truncate">{meta.label}</p>
                    <p className="text-xs font-mono text-muted-foreground mt-0.5">{r.region}</p>

                    {/* Status row */}
                    <div className="flex items-center gap-2 mt-1.5">
                      {isOnline ? (
                        <span className="flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                          <Wifi className="h-3 w-3" />
                          Online
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                          <WifiOff className="h-3 w-3" />
                          Offline
                        </span>
                      )}
                      <Badge variant="secondary" className="text-xs h-4 px-1.5 py-0">
                        {r.workerCount} worker{r.workerCount !== 1 ? "s" : ""}
                      </Badge>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
