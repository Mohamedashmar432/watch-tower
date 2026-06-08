/**
 * WorkerJob — represents a unit of work dispatched to a regional worker.
 *
 * Lifecycle:
 *   pending  → claimed by a worker (in_progress)
 *            → success | failed | timeout
 *
 * The control plane creates jobs; workers pull and lock them.
 */
import mongoose, { Schema, Document } from "mongoose";

export type WorkerJobStatus =
  | "pending"
  | "in_progress"
  | "success"
  | "failed"
  | "timeout";

export interface IWorkerJob extends Document {
  id: string;
  flowId: string;
  region: string;
  /** Worker that claimed this job (null until claimed) */
  workerId: string | null;
  status: WorkerJobStatus;
  /** ISO string – when the worker accepted the job */
  claimedAt: Date | null;
  /** ISO string – when the result arrived */
  completedAt: Date | null;
  /** Duration ms reported by the worker */
  durationMs: number | null;
  /** Full step-level metrics from the worker */
  stepResults: Array<{
    step_index: number;
    action: string;
    status: string;
    duration_ms: number;
    error_message?: string;
  }>;
  /** High-level error if the whole job failed */
  error: string | null;
  /** Region-tagged metric snapshot */
  metrics: {
    responseTime: number | null;
    loadTime: number | null;
  };
  /** How many times this job has been retried */
  retryCount: number;
  createdAt: Date;
}

const WorkerJobSchema = new Schema<IWorkerJob>(
  {
    // @ts-ignore — string _id is valid in mongoose but TS types enforce ObjectId
    _id: {
      type: String,
      default: () =>
        `wjob_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    },
    flowId: { type: String, required: true, index: true },
    region: { type: String, required: true, index: true },
    workerId: { type: String, default: null },
    status: {
      type: String,
      enum: ["pending", "in_progress", "success", "failed", "timeout"],
      default: "pending",
      index: true,
    },
    claimedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    durationMs: { type: Number, default: null },
    stepResults: { type: Schema.Types.Mixed, default: [] },
    error: { type: String, default: null },
    metrics: {
      responseTime: { type: Number, default: null },
      loadTime: { type: Number, default: null },
    },
    retryCount: { type: Number, default: 0 },
    createdAt: { type: Date, default: () => new Date() },
  },
  { timestamps: false, _id: false }
);

// Compound index for the "claim next pending job for this region" query
WorkerJobSchema.index({ region: 1, status: 1, createdAt: 1 });
WorkerJobSchema.index({ flowId: 1, status: 1 });
// Supports region-results and step-performance aggregations
WorkerJobSchema.index({ flowId: 1, region: 1, status: 1, completedAt: -1 });
// Supports stuck-job sweep and scheduler in-flight check
WorkerJobSchema.index({ status: 1, claimedAt: 1 });

WorkerJobSchema.virtual("id").get(function () {
  return this._id;
});

WorkerJobSchema.set("toJSON", {
  virtuals: true,
  transform: function (_doc, ret: Record<string, any>) {
    ret.id = ret._id;
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const WorkerJob = mongoose.model<IWorkerJob>(
  "WorkerJob",
  WorkerJobSchema
);
