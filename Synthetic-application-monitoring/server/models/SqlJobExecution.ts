import mongoose, { Schema, Document } from "mongoose";

export type SqlJobExecutionStatus = "success" | "failed" | "missed" | "timeout" | "cancelled";

export interface ISqlJobExecution extends Document<string> {
  id: string;
  monitorId: string;
  status: SqlJobExecutionStatus;
  jobRunDate: Date | null;
  durationMs: number | null;
  errorMessage: string | null;
  rawStatus: number | null;
  checkedAt: Date;
  alertSentAt: Date | null;
}

const SqlJobExecutionSchema = new Schema<ISqlJobExecution>(
  {
        _id: {
      type: Schema.Types.String as any,
      default: () => `sqje_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    },
    monitorId: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: ["success", "failed", "missed", "timeout", "cancelled"],
      required: true,
    },
    jobRunDate: { type: Date, default: null },
    durationMs: { type: Number, default: null },
    errorMessage: { type: String, default: null },
    rawStatus: { type: Number, default: null },
    checkedAt: { type: Date, default: Date.now },
    alertSentAt: { type: Date, default: null },
  },
  { _id: false }
);

SqlJobExecutionSchema.index({ monitorId: 1, checkedAt: -1 });

SqlJobExecutionSchema.virtual("id").get(function () {
  return this._id;
});

SqlJobExecutionSchema.set("toJSON", {
  virtuals: true,
  transform: function (_doc, ret) {
        ret.id = ret._id;
    delete (ret as any)._id;
    delete (ret as any).__v;
    return ret;
  },
});

export const SqlJobExecution = mongoose.model<ISqlJobExecution>(
  "SqlJobExecution",
  SqlJobExecutionSchema
);
