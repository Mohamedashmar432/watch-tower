import mongoose, { Schema, Document } from "mongoose";
import { randomUUID } from "crypto";

export interface IAlertChannel {
  type: "email" | "webhook";
  recipient: string;
}

export interface IBatchMonitor extends Document<string> {
  id: string;
  name: string;
  slug: string;
  cronExpression: string;
  timezone: string;
  expectedDurationSec: number;
  gracePeriodSec: number;
  heartbeatSecret: string;
  enabled: boolean;
  alertChannels: IAlertChannel[];
  projectName: string;
  tags: string[];
  clientName: string;
  createdAt: Date;
  updatedAt: Date;
}

const BatchMonitorSchema = new Schema<IBatchMonitor>(
  {
        _id: {
      type: Schema.Types.String as any,
      default: () => `bm_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    },
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true },
    cronExpression: { type: String, required: true },
    timezone: { type: String, default: "UTC" },
    expectedDurationSec: { type: Number, default: 3600 },
    gracePeriodSec: { type: Number, default: 300 },
    heartbeatSecret: { type: String, default: () => randomUUID() },
    enabled: { type: Boolean, default: true },
    alertChannels: {
      type: [{ type: { type: String }, recipient: String }],
      default: [],
    },
    projectName: { type: String, default: "Default" },
    tags: { type: [String], default: [] },
    clientName: { type: String, default: "Default Client" },
  },
  { timestamps: true, _id: false }
);

BatchMonitorSchema.index({ clientName: 1 });

BatchMonitorSchema.virtual("id").get(function () {
  return this._id;
});

BatchMonitorSchema.set("toJSON", {
  virtuals: true,
  transform: function (_doc, ret) {
        ret.id = ret._id;
    delete (ret as any)._id;
    delete (ret as any).__v;
    return ret;
  },
});

export const BatchMonitor = mongoose.model<IBatchMonitor>("BatchMonitor", BatchMonitorSchema);
