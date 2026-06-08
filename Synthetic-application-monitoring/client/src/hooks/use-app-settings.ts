import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";

// ── Types ──────────────────────────────────────────────────────────────────────

export interface AlertChannel {
  type: "email" | "webhook";
  recipient: string;
}

export interface AppSettings {
  dashboard: {
    autoRefreshInterval: number; // seconds — 0 = off
    defaultRowsPerPage: number;
  };
  syntheticMonitors: {
    defaultBrowser: "chromium" | "firefox" | "webkit";
    defaultTimeout: number; // ms
    parallelEnabled: boolean;
    screenshotOnFailure: boolean;
  };
  retention: {
    defaultDays: number;
    projectOverrides: Record<string, number>;
  };
  alerts: {
    globalChannels: AlertChannel[];
  };
}

// ── Defaults ───────────────────────────────────────────────────────────────────

export const DEFAULT_SETTINGS: AppSettings = {
  dashboard: {
    autoRefreshInterval: 15,
    defaultRowsPerPage: 25,
  },
  syntheticMonitors: {
    defaultBrowser: "chromium",
    defaultTimeout: 30000,
    parallelEnabled: false,
    screenshotOnFailure: true,
  },
  retention: {
    defaultDays: 30,
    projectOverrides: {},
  },
  alerts: {
    globalChannels: [],
  },
};

function deepMerge(defaults: AppSettings, overrides: Partial<AppSettings> | undefined): AppSettings {
  if (!overrides) return defaults;
  return {
    dashboard: { ...defaults.dashboard, ...(overrides.dashboard ?? {}) },
    syntheticMonitors: { ...defaults.syntheticMonitors, ...(overrides.syntheticMonitors ?? {}) },
    retention: {
      ...defaults.retention,
      ...(overrides.retention ?? {}),
      projectOverrides: {
        ...defaults.retention.projectOverrides,
        ...(overrides.retention?.projectOverrides ?? {}),
      },
    },
    alerts: { ...defaults.alerts, ...(overrides.alerts ?? {}) },
  };
}

// ── Hook ───────────────────────────────────────────────────────────────────────

export function useAppSettings() {
  const { data, isLoading } = useQuery<Partial<AppSettings>>({
    queryKey: ["/api/settings"],
    staleTime: 60_000,
  });

  const mutation = useMutation({
    mutationFn: (update: Partial<AppSettings> | Record<string, any>) =>
      apiRequest("PATCH", "/api/settings", update).then((r) => r.json()),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/settings"] }),
  });

  const settings = deepMerge(DEFAULT_SETTINGS, data);

  return {
    settings,
    isLoading,
    updateSettings: mutation.mutateAsync,
    isPending: mutation.isPending,
  };
}
