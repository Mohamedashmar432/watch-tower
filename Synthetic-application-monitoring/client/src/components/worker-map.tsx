/**
 * WorkerMap — Global map visualization for Worker Management.
 *
 * Renders a world map (react-leaflet + OpenStreetMap tiles) with one pin per
 * region. Pin colour reflects the aggregate online/offline status of all
 * workers in that region.
 *
 * Clicking a pin opens a popup with:
 *   • Worker IDs + names
 *   • Status badge
 *   • Load % progress bar (colour-coded)
 *   • Last heartbeat
 *
 * This component is intentionally self-contained so it can be dropped into any
 * page without extra providers.
 */

import { useEffect, useRef } from "react";
import { MapContainer, TileLayer, CircleMarker, Popup, useMap } from "react-leaflet";
import { formatDistanceToNow } from "date-fns";
import { cn } from "@/lib/utils";
import "leaflet/dist/leaflet.css";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface WorkerRecord {
  id: string;
  workerId: string;
  workerName: string;
  region: string;
  status: "online" | "offline" | "busy";
  currentLoad: number;          // 0.0 – 1.0
  capabilities: {
    browser: boolean;
    api: boolean;
    maxConcurrency: number;
  };
  lastSeen: string;
  registeredAt: string;
  pollInterval: number;
}

interface RegionPin {
  region: string;
  label: string;
  lat: number;
  lng: number;
  workers: WorkerRecord[];
  onlineCount: number;
  aggStatus: "online" | "busy" | "offline";
}

// ── Region coordinates ────────────────────────────────────────────────────────

const REGION_COORDS: Record<string, { label: string; lat: number; lng: number; flag: string }> = {
  "ap-south-1":     { label: "India (Mumbai)",           lat: 19.076,   lng: 72.878,  flag: "🇮🇳" },
  "ap-southeast-1": { label: "Singapore",                lat: 1.352,    lng: 103.820, flag: "🇸🇬" },
  "ap-southeast-2": { label: "Australia (Sydney)",       lat: -33.868,  lng: 151.209, flag: "🇦🇺" },
  "ap-northeast-1": { label: "Japan (Tokyo)",            lat: 35.652,   lng: 139.839, flag: "🇯🇵" },
  "ap-northeast-2": { label: "South Korea (Seoul)",      lat: 37.532,   lng: 127.024, flag: "🇰🇷" },
  "us-east-1":      { label: "US East (N. Virginia)",   lat: 38.946,   lng: -77.444, flag: "🇺🇸" },
  "us-east-2":      { label: "US East (Ohio)",          lat: 39.961,   lng: -82.999, flag: "🇺🇸" },
  "us-west-1":      { label: "US West (California)",    lat: 37.383,   lng: -121.972,flag: "🇺🇸" },
  "us-west-2":      { label: "US West (Oregon)",        lat: 45.523,   lng: -122.676,flag: "🇺🇸" },
  "ca-central-1":   { label: "Canada (Central)",        lat: 45.506,   lng: -73.557, flag: "🇨🇦" },
  "sa-east-1":      { label: "Brazil (São Paulo)",      lat: -23.546,  lng: -46.634, flag: "🇧🇷" },
  "eu-west-1":      { label: "Europe (Ireland)",        lat: 53.350,   lng: -6.266,  flag: "🇮🇪" },
  "eu-west-2":      { label: "Europe (London)",         lat: 51.507,   lng: -0.127,  flag: "🇬🇧" },
  "eu-west-3":      { label: "Europe (Paris)",          lat: 48.857,   lng: 2.351,   flag: "🇫🇷" },
  "eu-central-1":   { label: "Europe (Frankfurt)",      lat: 50.109,   lng: 8.682,   flag: "🇩🇪" },
  "eu-north-1":     { label: "Europe (Stockholm)",      lat: 59.332,   lng: 18.065,  flag: "🇸🇪" },
  "me-south-1":     { label: "Middle East (Bahrain)",   lat: 26.200,   lng: 50.586,  flag: "🇧🇭" },
  "af-south-1":     { label: "Africa (Cape Town)",      lat: -33.918,  lng: 18.423,  flag: "🇿🇦" },
};

function getRegionCoords(region: string) {
  return (
    REGION_COORDS[region] ?? {
      label: region,
      lat: 0,
      lng: 0,
      flag: "🌐",
    }
  );
}

// ── Load bar helpers ──────────────────────────────────────────────────────────

function loadColor(load: number): string {
  if (load > 0.8) return "#ef4444"; // red-500
  if (load > 0.5) return "#f59e0b"; // amber-500
  return "#22c55e";                  // green-500
}

function loadLabel(load: number): string {
  const pct = Math.round(load * 100);
  if (pct > 80) return "High";
  if (pct > 50) return "Medium";
  return "Low";
}

// ── Map auto-fit ─────────────────────────────────────────────────────────────

function MapFitBounds({ pins }: { pins: RegionPin[] }) {
  const map = useMap();
  const fitted = useRef(false);

  useEffect(() => {
    if (fitted.current || pins.length === 0) return;
    const bounds = pins.map((p) => [p.lat, p.lng] as [number, number]);
    if (bounds.length === 1) {
      map.setView(bounds[0], 4);
    } else {
      map.fitBounds(bounds, { padding: [40, 40] });
    }
    fitted.current = true;
  }, [pins, map]);

  return null;
}

// ── Pin colour ────────────────────────────────────────────────────────────────

function pinColor(status: "online" | "busy" | "offline"): string {
  if (status === "online") return "#22c55e";  // emerald-500
  if (status === "busy")   return "#f59e0b";  // amber-500
  return "#ef4444";                           // red-500
}

// ── WorkerMap component ───────────────────────────────────────────────────────

interface WorkerMapProps {
  workers: WorkerRecord[];
}

export function WorkerMap({ workers }: WorkerMapProps) {
  // Build region pins by grouping workers
  const pinMap = new Map<string, RegionPin>();

  for (const w of workers) {
    if (!pinMap.has(w.region)) {
      const coords = getRegionCoords(w.region);
      pinMap.set(w.region, {
        region: w.region,
        label: coords.label,
        lat: coords.lat,
        lng: coords.lng,
        workers: [],
        onlineCount: 0,
        aggStatus: "offline",
      });
    }
    const pin = pinMap.get(w.region)!;
    pin.workers.push(w);
    if (w.status !== "offline") pin.onlineCount++;
  }

  // Aggregate status: online > busy > offline
  for (const pin of pinMap.values()) {
    const anyBusy   = pin.workers.some((w) => w.status === "busy");
    const anyOnline = pin.workers.some((w) => w.status === "online");
    pin.aggStatus = anyOnline ? "online" : anyBusy ? "busy" : "offline";
  }

  const pins = Array.from(pinMap.values());

  if (pins.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center gap-2 text-muted-foreground">
        <svg viewBox="0 0 24 24" className="h-10 w-10 opacity-30" fill="none" stroke="currentColor" strokeWidth={1.5}>
          <circle cx="12" cy="12" r="10" />
          <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
        </svg>
        <p className="text-sm font-medium">No workers to show on map</p>
        <p className="text-xs">Register a worker to see it appear here.</p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border overflow-hidden" style={{ height: 420 }}>
      <MapContainer
        center={[20, 0]}
        zoom={2}
        scrollWheelZoom={false}
        style={{ height: "100%", width: "100%" }}
        className="z-0"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <MapFitBounds pins={pins} />

        {pins.map((pin) => {
          const color = pinColor(pin.aggStatus);
          const avgLoad =
            pin.workers.reduce((s, w) => s + w.currentLoad, 0) / pin.workers.length;
          const loadPct = Math.round(avgLoad * 100);

          return (
            <CircleMarker
              key={pin.region}
              center={[pin.lat, pin.lng]}
              radius={pin.onlineCount > 0 ? 10 : 7}
              color={color}
              fillColor={color}
              fillOpacity={0.85}
              weight={2}
            >
              <Popup
                minWidth={260}
                maxWidth={320}
                className="worker-map-popup"
              >
                {/* Popup header */}
                <div className="font-semibold text-sm mb-2 flex items-center gap-2">
                  <span>{getRegionCoords(pin.region).flag}</span>
                  <span>{pin.label}</span>
                  <span
                    className="ml-auto text-xs px-1.5 py-0.5 rounded font-medium"
                    style={{
                      background:
                        pin.aggStatus === "online" ? "#dcfce7" :
                        pin.aggStatus === "busy"   ? "#fef9c3" : "#fee2e2",
                      color:
                        pin.aggStatus === "online" ? "#15803d" :
                        pin.aggStatus === "busy"   ? "#92400e" : "#b91c1c",
                    }}
                  >
                    {pin.aggStatus}
                  </span>
                </div>

                {/* Region avg load bar */}
                <div className="mb-3">
                  <div className="flex justify-between text-xs text-gray-500 mb-1">
                    <span>Avg Load</span>
                    <span style={{ color: loadColor(avgLoad) }}>
                      {loadPct}% — {loadLabel(avgLoad)}
                    </span>
                  </div>
                  <div
                    style={{
                      height: 6,
                      background: "#e5e7eb",
                      borderRadius: 4,
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        height: "100%",
                        width: `${loadPct}%`,
                        background: loadColor(avgLoad),
                        borderRadius: 4,
                        transition: "width 0.3s ease",
                      }}
                    />
                  </div>
                </div>

                {/* Per-worker rows */}
                <div className="space-y-2">
                  {pin.workers.map((w) => {
                    const wLoad = Math.round(w.currentLoad * 100);
                    const wColor = loadColor(w.currentLoad);
                    const isOnline = w.status !== "offline";
                    return (
                      <div
                        key={w.workerId}
                        style={{
                          border: "1px solid #e5e7eb",
                          borderRadius: 8,
                          padding: "8px 10px",
                          background: "#f9fafb",
                        }}
                      >
                        {/* Worker name + status */}
                        <div className="flex items-center gap-2 mb-1.5">
                          <span
                            style={{
                              width: 8,
                              height: 8,
                              borderRadius: "50%",
                              background: pinColor(w.status as any),
                              flexShrink: 0,
                              display: "inline-block",
                            }}
                          />
                          <span className="text-xs font-semibold truncate flex-1">
                            {w.workerName}
                          </span>
                          <span
                            className="text-[10px] px-1 py-0.5 rounded"
                            style={{
                              background:
                                w.status === "online" ? "#dcfce7" :
                                w.status === "busy"   ? "#fef9c3" : "#fee2e2",
                              color:
                                w.status === "online" ? "#15803d" :
                                w.status === "busy"   ? "#92400e" : "#b91c1c",
                            }}
                          >
                            {w.status}
                          </span>
                        </div>

                        {/* Worker details grid */}
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "1fr 1fr",
                            gap: "2px 8px",
                            fontSize: 11,
                            color: "#6b7280",
                            marginBottom: 6,
                          }}
                        >
                          <span>Worker ID</span>
                          <span
                            style={{ fontFamily: "monospace", fontSize: 10, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                            title={w.workerId}
                          >
                            {w.workerId.slice(0, 14)}…
                          </span>

                          <span>Last heartbeat</span>
                          <span style={{ fontFamily: "monospace", fontSize: 10 }}>
                            {formatDistanceToNow(new Date(w.lastSeen), { addSuffix: true })}
                          </span>

                          <span>Concurrency</span>
                          <span style={{ fontFamily: "monospace", fontSize: 10 }}>
                            {Math.round(w.currentLoad * w.capabilities.maxConcurrency)} / {w.capabilities.maxConcurrency}
                          </span>
                        </div>

                        {/* Per-worker load bar */}
                        <div>
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              fontSize: 10,
                              color: "#9ca3af",
                              marginBottom: 2,
                            }}
                          >
                            <span>Load</span>
                            <span style={{ color: wColor, fontWeight: 600 }}>{wLoad}%</span>
                          </div>
                          <div
                            style={{
                              height: 5,
                              background: "#e5e7eb",
                              borderRadius: 4,
                              overflow: "hidden",
                            }}
                          >
                            <div
                              style={{
                                height: "100%",
                                width: `${wLoad}%`,
                                background: wColor,
                                borderRadius: 4,
                                transition: "width 0.3s ease",
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Footer */}
                <div style={{ marginTop: 8, fontSize: 10, color: "#9ca3af", textAlign: "right" }}>
                  {pin.onlineCount}/{pin.workers.length} worker{pin.workers.length !== 1 ? "s" : ""} online
                </div>
              </Popup>
            </CircleMarker>
          );
        })}
      </MapContainer>
    </div>
  );
}
