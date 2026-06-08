import mongoose, { Schema, Document } from "mongoose";

export interface IAlertConfig extends Document<string> {
  id: string;
  flowId: string;
  enabled: boolean;
  type: "email" | "webhook";
  recipient: string;
  executionFailed: boolean;
  slaBreach: boolean;
  slaBudgetMs: number | null;
  createdAt: Date;
  updatedAt: Date;
}

const AlertConfigSchema = new Schema<IAlertConfig>(
  {
        _id: {
      type: Schema.Types.String as any,
      default: () => {
        return `alert_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      },
    },
    flowId: { type: String, required: true, index: true },
    enabled: { type: Boolean, default: true },
    type: { type: String, enum: ["email", "webhook"], required: true },
    recipient: { type: String, required: true },
    executionFailed: { type: Boolean, default: false },
    slaBreach: { type: Boolean, default: false },
    slaBudgetMs: { type: Number, default: null },
  },
  {
    timestamps: true,
    _id: false,
  }
);

AlertConfigSchema.index({ flowId: 1 });

AlertConfigSchema.virtual("id").get(function () {
  return this._id;
});

AlertConfigSchema.set("toJSON", {
  virtuals: true,
  transform: function (_doc, ret) {
        ret.id = ret._id;
    delete (ret as any)._id;
    delete (ret as any).__v;
    return ret;
  },
});

export const AlertConfigModel = mongoose.model<IAlertConfig>("AlertConfig", AlertConfigSchema);

