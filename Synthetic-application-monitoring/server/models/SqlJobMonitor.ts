import mongoose, { Schema, Document } from "mongoose";

export interface IAlertChannel {
  type: "email" | "webhook";
  recipient: string;
}

export interface ISqlJobMonitor extends Document<string> {
  id: string;
  name: string;
  databaseType: "mssql" | "azure_sql";
  connectionMode: "direct" | "azure_monitor";
  host: string;
  port: number;
  database: string;
  credentialId: string;
  jobName: string;
  expectedSchedule: string;
  timeoutSeconds: number;
  checkIntervalSeconds: number;
  enabled: boolean;
  alertChannels: IAlertChannel[];
  azureSubscriptionId: string | null;
  azureResourceGroup: string | null;
  azureSqlServerName: string | null;
  azureTenantId: string | null;
  // "logical_server" = Azure SQL Database; "managed_instance" = Azure SQL MI
  azureResourceType: "logical_server" | "managed_instance" | null;
  lastCheckedAt: Date | null;
  clientName: string;
  projectName: string;
  tags: string[];
  createdAt: Date;
  updatedAt: Date;
}

const SqlJobMonitorSchema = new Schema<ISqlJobMonitor>(
  {
        _id: {
      type: Schema.Types.String as any,
      default: () => `sqjm_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    },
    name: { type: String, required: true },
    databaseType: {
      type: String,
      enum: ["mssql", "azure_sql"],
      required: true,
    },
    connectionMode: {
      type: String,
      enum: ["direct", "azure_monitor"],
      required: true,
    },
    host: { type: String, required: true },
    port: { type: Number, default: 1433 },
    database: { type: String, required: true },
    credentialId: { type: String, required: true },
    jobName: { type: String, required: true },
    expectedSchedule: { type: String, required: true },
    timeoutSeconds: { type: Number, default: 3600 },
    checkIntervalSeconds: { type: Number, default: 300 },
    enabled: { type: Boolean, default: true },
    alertChannels: {
      type: [{ type: { type: String }, recipient: String }],
      default: [],
    },
    azureSubscriptionId: { type: String, default: null },
    azureResourceGroup: { type: String, default: null },
    azureSqlServerName: { type: String, default: null },
    azureTenantId: { type: String, default: null },
    azureResourceType: { type: String, enum: ["logical_server", "managed_instance"], default: null },
    lastCheckedAt: { type: Date, default: null },
    clientName: { type: String, default: "Default Client" },
    projectName: { type: String, default: "Default" },
    tags: { type: [String], default: [] },
  },
  { timestamps: true, _id: false }
);

SqlJobMonitorSchema.index({ enabled: 1 });
SqlJobMonitorSchema.index({ databaseType: 1 });
SqlJobMonitorSchema.index({ clientName: 1 });
SqlJobMonitorSchema.index({ projectName: 1 });

SqlJobMonitorSchema.virtual("id").get(function () {
  return this._id;
});

SqlJobMonitorSchema.set("toJSON", {
  virtuals: true,
  transform: function (_doc, ret) {
        ret.id = ret._id;
    delete (ret as any)._id;
    delete (ret as any).__v;
    return ret;
  },
});

export const SqlJobMonitor = mongoose.model<ISqlJobMonitor>("SqlJobMonitor", SqlJobMonitorSchema);
