import mongoose, { Schema, Document } from "mongoose";

export interface IAlertHistory extends Document<string> {
  id: string;
  configId: string;
  executionId: string;
  alertType: "execution_failed" | "sla_breach";
  sentAt: Date;
  recipient: string;
  message: string;
}

const AlertHistorySchema = new Schema<IAlertHistory>(
  {
        _id: {
      type: Schema.Types.String as any,
      default: () => {
        return `hist_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      },
    },
    configId: { type: String, required: true, index: true },
    executionId: { type: String, required: true },
    alertType: {
      type: String,
      enum: ["execution_failed", "sla_breach"],
      required: true,
    },
    sentAt: { type: Date, default: Date.now },
    recipient: { type: String, required: true },
    message: { type: String, required: true },
  },
  {
    timestamps: false,
    _id: false,
  }
);

AlertHistorySchema.index({ configId: 1, sentAt: -1 });

AlertHistorySchema.virtual("id").get(function () {
  return this._id;
});

AlertHistorySchema.set("toJSON", {
  virtuals: true,
  transform: function (_doc, ret) {
        ret.id = ret._id;
    delete (ret as any)._id;
    delete (ret as any).__v;
    return ret;
  },
});

export const AlertHistoryModel = mongoose.model<IAlertHistory>("AlertHistory", AlertHistorySchema);

