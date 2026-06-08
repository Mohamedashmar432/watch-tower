import mongoose, { Schema, Document } from "mongoose";
import type { FlowStepDefinition, FlowBrowser, FlowType, ApiFlowConfig } from "@shared/schema";

export interface IFlow extends Document<string> {
  id: string;
  name: string;
  description: string | null;
  type: FlowType;
  steps: FlowStepDefinition[];
  apiConfig?: ApiFlowConfig;
  isActive: boolean;
  currentVersion: number;
  browsers: FlowBrowser[];
  parallelEnabled: boolean;
  scheduleIntervalMinutes: number | null;
  projectName: string;
  clientName: string;
    tags: string[];
    /** Selected regions for multi-region execution (empty = local only) */
  regions: string[];
  /** Toggle to enable/disable multi-region execution without clearing regions */
  multiRegionEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const FlowSchema = new Schema<IFlow>(
  {
        _id: {
      type: Schema.Types.String as any,
      default: () => {
        return `flow_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      },
    },
    name: { type: String, required: true },
    description: { type: String, default: null },
    type: { type: String, enum: ["application", "api"], default: "application" },
    steps: { type: Schema.Types.Mixed, required: true, default: [] },
    apiConfig: { type: Schema.Types.Mixed, default: null },
    isActive: { type: Boolean, default: true },
    currentVersion: { type: Number, default: 1 },
    browsers: { type: [String], default: ["chromium"] },
    parallelEnabled: { type: Boolean, default: false },
    scheduleIntervalMinutes: { type: Number, default: null },
    projectName: { type: String, default: "Default" },
    clientName: { type: String, default: "Default Client" },
        tags: { type: [String], default: [] },
    regions: { type: [String], default: [] },
    multiRegionEnabled: { type: Boolean, default: false },
  },
  {
    timestamps: true,
    _id: false,
  }
);

FlowSchema.index({ isActive: 1 });
FlowSchema.index({ updatedAt: -1 });
FlowSchema.index({ projectName: 1 });
FlowSchema.index({ clientName: 1 });

// Use _id as id
FlowSchema.virtual("id").get(function () {
  return this._id;
});

FlowSchema.set("toJSON", {
  virtuals: true,
  transform: function (_doc, ret) {
        ret.id = ret._id;
    delete (ret as any)._id;
    delete (ret as any).__v;
    return ret;
  },
});

export const FlowModel = mongoose.model<IFlow>("Flow", FlowSchema);

