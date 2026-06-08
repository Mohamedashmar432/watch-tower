import type { Express } from "express";
import { AppSettingsModel } from "./models/AppSettings.js";

export const DEFAULT_SETTINGS = {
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
    projectOverrides: {} as Record<string, number>,
  },
  alerts: {
    globalChannels: [] as { type: "email" | "webhook"; recipient: string }[],
  },
};

async function getOrCreateSettings() {
  let doc = await AppSettingsModel.findById("app_settings").lean();
  if (!doc) {
    doc = await AppSettingsModel.create({ _id: "app_settings", ...DEFAULT_SETTINGS });
    return (doc as any).toObject?.() ?? doc;
  }
  return doc;
}

export function registerSettingsRoutes(app: Express) {
  // GET /api/settings
  app.get("/api/settings", async (_req, res) => {
    try {
      const settings = await getOrCreateSettings();
      res.json(settings);
    } catch (err) {
      console.error("[Settings] GET failed:", err);
      res.json(DEFAULT_SETTINGS);
    }
  });

  // PATCH /api/settings — deep-merge update
  app.patch("/api/settings", async (req, res) => {
    try {
      // Build $set paths for nested keys to avoid overwriting sibling keys
            const updates: Record<string, any> = {};
      const flatten = (obj: Record<string, any>, prefix = "") => {
        for (const [k, v] of Object.entries(obj)) {
          const key = prefix ? `${prefix}.${k}` : k;
          if (v !== null && typeof v === "object" && !Array.isArray(v)) {
            flatten(v, key);
          } else {
            updates[key] = v;
          }
        }
      }
      flatten(req.body);

      const updated = await AppSettingsModel.findByIdAndUpdate(
        "app_settings",
        { $set: updates },
        { upsert: true, new: true }
      ).lean();
      res.json(updated);
    } catch (err) {
      console.error("[Settings] PATCH failed:", err);
      res.status(500).json({ error: "Failed to update settings" });
    }
  });
}
