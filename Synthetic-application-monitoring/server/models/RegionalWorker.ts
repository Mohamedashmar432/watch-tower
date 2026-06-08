import mongoose, { Schema, Document } from "mongoose";

export type WorkerStatus = "online" | "offline" | "busy";

export interface IRegionalWorker extends Document {
  id: string;
  workerId: string;
  workerName: string;
  region: string;
  status: WorkerStatus;
  currentLoad: number;        // 0.0 – 1.0 fraction of maxConcurrency
  capabilities: {
    browser: boolean;
    api: boolean;
    maxConcurrency: number;
  };
  lastSeen: Date;
  registeredAt: Date;
  pollInterval: number;       // seconds, sent back on register
  /** IANA timezone of the worker host, e.g. "Asia/Kolkata" */
  timezone: string | null;
  /** Config overrides set from the dashboard — sent to worker on next job poll */
  desiredConfig: {
    maxConcurrency?: number;
    pollInterval?: number;
    jobTimeoutMs?: number;
    heartbeatInterval?: number;
  };
}

const RegionalWorkerSchema = new Schema<IRegionalWorker>(
  {
    // @ts-ignore — string _id is valid in mongoose but TS types enforce ObjectId
    _id: {
      type: String,
      default: () =>
        `worker_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    },
    workerId: { type: String, required: true, unique: true, index: true },
    workerName: { type: String, required: true },
    region: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: ["online", "offline", "busy"],
      default: "online",
    },
    currentLoad: { type: Number, default: 0 },
    capabilities: {
      browser: { type: Boolean, default: true },
      api: { type: Boolean, default: true },
      maxConcurrency: { type: Number, default: 5 },
    },
    lastSeen: { type: Date, default: () => new Date() },
    registeredAt: { type: Date, default: () => new Date() },
    pollInterval: { type: Number, default: 5 },
    timezone: { type: String, default: null },
    desiredConfig: {
      maxConcurrency: { type: Number, default: null },
      pollInterval: { type: Number, default: null },
      jobTimeoutMs: { type: Number, default: null },
      heartbeatInterval: { type: Number, default: null },
    },
  },
  { timestamps: false, _id: false }
);

RegionalWorkerSchema.virtual("id").get(function () {
  return this._id;
});

RegionalWorkerSchema.set("toJSON", {
  virtuals: true,
  transform: function (_doc, ret: Record<string, any>) {
    ret.id = ret._id;
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const RegionalWorker = mongoose.model<IRegionalWorker>(
  "RegionalWorker",
  RegionalWorkerSchema
);
