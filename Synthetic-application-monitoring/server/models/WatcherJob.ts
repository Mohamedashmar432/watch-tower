import mongoose, { Schema, Document } from "mongoose";

export type JobSource = "crontab" | "cron.d" | "cron.hourly" | "cron.daily" | "cron.weekly" | "cron.monthly" | "systemd" | "windows-task-scheduler";

export interface IWatcherJob extends Document<string> {
  id: string;
  jobId: string;          // stable client-generated ID: sha256(deviceId+name)[0:16]
  deviceId: string;       // FK to WatcherDevice.deviceId
  name: string;
  schedule: string;       // cron expression or description
  command: string;
  source: JobSource;
  user: string | null;
  sourceFile: string | null;
  detectedAt: Date;
  lastSyncAt: Date;
  removedAt: Date | null; // soft delete
  batchMonitorId: string | null;  // slug of linked BatchMonitor
  createdAt: Date;
  updatedAt: Date;
}

const WatcherJobSchema = new Schema<IWatcherJob>(
  {
        _id: {
      type: Schema.Types.String as any,
      default: () => `wjob_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    },
    jobId: { type: String, required: true },
    deviceId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    schedule: { type: String, required: true },
    command: { type: String, required: true },
    source: { type: String, required: true },
    user: { type: String, default: null },
    sourceFile: { type: String, default: null },
    detectedAt: { type: Date, required: true },
    lastSyncAt: { type: Date, default: () => new Date() },
    removedAt: { type: Date, default: null },
    batchMonitorId: { type: String, default: null },
  },
  { timestamps: true, _id: false }
);

WatcherJobSchema.index({ jobId: 1, deviceId: 1 }, { unique: true });

WatcherJobSchema.virtual("id").get(function () {
  return this._id;
});

WatcherJobSchema.set("toJSON", {
  virtuals: true,
  transform: function (_doc, ret) {
        ret.id = ret._id;
    delete (ret as any)._id;
    delete (ret as any).__v;
    return ret;
  },
});

export const WatcherJob = mongoose.model<IWatcherJob>("WatcherJob", WatcherJobSchema);
