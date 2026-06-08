import mongoose, { Schema, Document } from "mongoose";

export interface IExecution extends Document<string> {
  id: string;
  flowId: string;
  flowVersion: number;
  status: "pending" | "running" | "success" | "failed";
  startedAt: Date;
  completedAt: Date | null;
  totalDuration: number | null;
  error: string | null;
  /** Region this execution was dispatched to (null = local/main engine) */
  region: string | null;
  /** Source of execution: 'local' | 'worker' */
  source: string;
}

const ExecutionSchema = new Schema<IExecution>(
  {
        _id: {
      type: Schema.Types.String as any,
      default: () => {
        return `exec_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      },
    },
    flowId: { type: String, required: true, index: true },
    flowVersion: { type: Number, default: 1 },
    status: {
      type: String,
      enum: ["pending", "running", "success", "failed"],
      default: "pending",
    },
    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },
    totalDuration: { type: Number, default: null },
    error: { type: String, default: null },
    region: { type: String, default: null },
    source: { type: String, default: 'local' },
  },
  {
    timestamps: false,
    _id: false,
  }
);

ExecutionSchema.index({ flowId: 1, startedAt: -1 });
ExecutionSchema.index({ status: 1 });
// Supports region filter on per-flow execution history (RegionView, executions-by-region)
ExecutionSchema.index({ flowId: 1, region: 1, startedAt: -1 });
// Supports global region filter (executions/by-region endpoint)
ExecutionSchema.index({ region: 1, startedAt: -1 });

ExecutionSchema.virtual("id").get(function () {
  return this._id;
});

ExecutionSchema.set("toJSON", {
  virtuals: true,
  transform: function (_doc, ret) {
        ret.id = ret._id;
    delete (ret as any)._id;
    delete (ret as any).__v;
    return ret;
  },
});

export const ExecutionModel = mongoose.model<IExecution>("Execution", ExecutionSchema);

