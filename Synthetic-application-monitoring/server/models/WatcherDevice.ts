import mongoose, { Schema, Document } from "mongoose";
import { randomUUID } from "crypto";

export interface IWatcherDevice extends Document<string> {
  id: string;
  deviceId: string;
  deviceSecret: string;
  hostname: string;
  os: string;         // "linux" | "win32" | "darwin"
  platform: string;
  arch: string;
  agentVersion: string;
  lastSeenAt: Date;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const WatcherDeviceSchema = new Schema<IWatcherDevice>(
  {
        _id: {
      type: Schema.Types.String as any,
      default: () => `dev_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    },
    deviceId: { type: String, required: true, unique: true, index: true },
    deviceSecret: { type: String, required: true },
    hostname: { type: String, required: true },
    os: { type: String, required: true },
    platform: { type: String, required: true },
    arch: { type: String, default: "x64" },
    agentVersion: { type: String, required: true },
    lastSeenAt: { type: Date, default: () => new Date() },
    enabled: { type: Boolean, default: true },
  },
  { timestamps: true, _id: false }
);

WatcherDeviceSchema.virtual("id").get(function () {
  return this._id;
});

WatcherDeviceSchema.set("toJSON", {
  virtuals: true,
  transform: function (_doc, ret) {
        ret.id = ret._id;
    delete (ret as any)._id;
    delete (ret as any).__v;
    delete (ret as any).deviceSecret; // never expose secret in API responses
    return ret;
  },
});

export const WatcherDevice = mongoose.model<IWatcherDevice>("WatcherDevice", WatcherDeviceSchema);
