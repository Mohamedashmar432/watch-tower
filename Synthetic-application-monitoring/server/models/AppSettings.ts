import mongoose, { Schema, Document } from "mongoose";

export interface IAlertChannel {
  type: "email" | "webhook";
  recipient: string;
}

export interface IAppSettings extends Document<string> {
  _id: string;
  dashboard: {
    autoRefreshInterval: number; // seconds — 0 means off
    defaultRowsPerPage: number;
  };
  syntheticMonitors: {
    defaultBrowser: string;
    defaultTimeout: number; // ms
    parallelEnabled: boolean;
    screenshotOnFailure: boolean;
  };
  retention: {
    defaultDays: number;
    projectOverrides: Record<string, number>;
  };
  alerts: {
    globalChannels: IAlertChannel[];
  };
  updatedAt: Date;
}

const AppSettingsSchema = new Schema<IAppSettings>(
  {
    _id: { type: Schema.Types.String as any, default: "app_settings" },
    dashboard: {
      autoRefreshInterval: { type: Number, default: 15 },
      defaultRowsPerPage: { type: Number, default: 25 },
    },
    syntheticMonitors: {
      defaultBrowser: { type: String, default: "chromium" },
      defaultTimeout: { type: Number, default: 30000 },
      parallelEnabled: { type: Boolean, default: false },
      screenshotOnFailure: { type: Boolean, default: true },
    },
    retention: {
      defaultDays: { type: Number, default: 30 },
      projectOverrides: { type: Schema.Types.Mixed, default: {} },
    },
    alerts: {
      globalChannels: {
        type: [{ type: { type: String }, recipient: String }],
        default: [],
      },
    },
  },
  { timestamps: true, _id: false }
);

export const AppSettingsModel = mongoose.model<IAppSettings>("AppSettings", AppSettingsSchema);
