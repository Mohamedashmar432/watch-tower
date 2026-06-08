import mongoose, { Schema, Document } from "mongoose";

export interface ILogAlertRule extends Document<string> {
  _id: string;
  flowId: string;
  /** Where the pattern is matched */
  source: "console" | "failed_request" | "error";
  /** The text / URL pattern to watch for */
  pattern: string;
  matchType: "contains" | "exact";
  /** Human-friendly label shown in UI and alert emails */
  description: string;
  /** Email addresses to notify when pattern is detected */
  recipients: string[];
  /** Webhook URLs to POST to when pattern is detected */
  webhooks: string[];
  enabled: boolean;
  triggerCount: number;
  lastTriggeredAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const LogAlertRuleSchema = new Schema<ILogAlertRule>(
  {
    _id: {
      type: Schema.Types.String as any,
      default: () => `lar_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
    },
    flowId:      { type: String, required: true, index: true },
    source:      { type: String, enum: ["console", "failed_request", "error"], required: true },
    pattern:     { type: String, required: true },
    matchType:   { type: String, enum: ["contains", "exact"], default: "contains" },
    description: { type: String, default: "" },
    recipients:  { type: [String], default: [] },
    webhooks:    { type: [String], default: [] },
    enabled:     { type: Boolean, default: true },
    triggerCount:    { type: Number, default: 0 },
    lastTriggeredAt: { type: Date,   default: null },
  },
  { timestamps: true, _id: false }
);

LogAlertRuleSchema.virtual("id").get(function () {
  return this._id;
});

LogAlertRuleSchema.set("toJSON", {
  virtuals: true,
  transform(_doc: any, ret: any) {
    ret.id = ret._id;
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const LogAlertRuleModel = mongoose.model<ILogAlertRule>(
  "LogAlertRule",
  LogAlertRuleSchema
);
