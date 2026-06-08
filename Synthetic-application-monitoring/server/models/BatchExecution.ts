import mongoose, { Schema, Document } from "mongoose";

export type BatchExecutionStatus = "running" | "success" | "failed" | "missed" | "timeout" | "delayed";

export interface IBatchExecution extends Document<string> {
  id: string;
  monitorId: string;
  status: BatchExecutionStatus;
  startedAt: Date | null;
  completedAt: Date | null;
  durationMs: number | null;
  errorMessage: string | null;
  alertSentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const BatchExecutionSchema = new Schema<IBatchExecution>(
  {
        _id: {
      type: Schema.Types.String as any,
      default: () => `be_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    },
    monitorId: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: ["running", "success", "failed", "missed", "timeout", "delayed"],
      required: true,
    },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    durationMs: { type: Number, default: null },
    errorMessage: { type: String, default: null },
    alertSentAt: { type: Date, default: null },
  },
  { timestamps: true, _id: false }
);

BatchExecutionSchema.index({ monitorId: 1, startedAt: -1 });
// Compound index for watchdog queries: find running executions by monitor
BatchExecutionSchema.index({ monitorId: 1, status: 1 });
// Index for missed-run dedup check (status + startedAt range)
BatchExecutionSchema.index({ monitorId: 1, status: 1, startedAt: -1 });

BatchExecutionSchema.virtual("id").get(function () {
  return this._id;
});

BatchExecutionSchema.set("toJSON", {
  virtuals: true,
  transform: function (_doc, ret) {
        ret.id = ret._id;
    delete (ret as any)._id;
    delete (ret as any).__v;
    return ret;
  },
});

export const BatchExecution = mongoose.model<IBatchExecution>(
  "BatchExecution",
  BatchExecutionSchema
);
