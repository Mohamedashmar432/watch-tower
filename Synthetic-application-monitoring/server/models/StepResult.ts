import mongoose, { Schema, Document } from "mongoose";

export interface IStepResult extends Document<string> {
  id: string;
  executionId: string;
  stepId: string;
  stepIndex: number;
  action: string;
  status: "pending" | "success" | "failed";
  startedAt: Date;
  completedAt: Date | null;
  responseTime: number | null;
  httpStatus: number | null;
  // Application flow fields
  pageUrl: string | null;
  screenshotPath: string | null;
  screenshotMetadata: {
    provider: "azure" | "minio";
    bucket: string;
    key: string;
    contentType: string;
    size: number;
    createdAt: Date;
  } | null;
  selector: string | null;
  value: string | null;
  url: string | null;
  assetTimings: Array<{ url: string; duration: number }> | null;
  failedRequests: Array<{ url: string; status: number }> | null;
  consoleLogs: Array<{ type: "log" | "warn" | "error"; message: string }> | null;
  // API flow fields
  requestMethod: string | null;
  requestHeaders: Record<string, string> | null;
  requestBody: string | null;
  responseHeaders: Record<string, string> | null;
  responseBody: string | null;
  responseSize: number | null;
  assertionResults: Array<{
    assertionId: string;
    type: string;
    passed: boolean;
    expected: any;
    actual: any;
    error?: string;
  }> | null;
  error: string | null;
}

const StepResultSchema = new Schema<IStepResult>(
  {
        _id: {
      type: Schema.Types.String as any,
      default: () => {
        return `step_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      },
    },
    executionId: { type: String, required: true, index: true },
    stepId: { type: String, required: true },
    stepIndex: { type: Number, required: true },
    action: { type: String, required: true },
    status: {
      type: String,
      enum: ["pending", "success", "failed"],
      default: "pending",
    },
    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },
    responseTime: { type: Number, default: null },
    httpStatus: { type: Number, default: null },
    error: { type: String, default: null },
    // Application flow fields
    pageUrl: { type: String, default: null },
    screenshotPath: { type: String, default: null },
    screenshotMetadata: { type: Schema.Types.Mixed, default: null },
    selector: { type: String, default: null },
    value: { type: String, default: null },
    url: { type: String, default: null },
    assetTimings: { type: Schema.Types.Mixed, default: null },
    failedRequests: { type: Schema.Types.Mixed, default: null },
    consoleLogs: { type: Schema.Types.Mixed, default: null },
    // API flow fields
    requestMethod: { type: String, default: null },
    requestHeaders: { type: Schema.Types.Mixed, default: null },
    requestBody: { type: String, default: null },
    responseHeaders: { type: Schema.Types.Mixed, default: null },
    responseBody: { type: String, default: null },
    responseSize: { type: Number, default: null },
    assertionResults: { type: Schema.Types.Mixed, default: [] },
  },
  {
    timestamps: false,
    _id: false,
  }
);

StepResultSchema.index({ executionId: 1, stepIndex: 1 });

StepResultSchema.virtual("id").get(function () {
  return this._id;
});

StepResultSchema.set("toJSON", {
  virtuals: true,
  transform: function (_doc, ret) {
        ret.id = ret._id;
    delete (ret as any)._id;
    delete (ret as any).__v;
    return ret;
  },
});

export const StepResultModel = mongoose.model<IStepResult>("StepResult", StepResultSchema);

