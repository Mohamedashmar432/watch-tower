/**
 * Seed script: insert realistic test SQL Job Monitors + execution history
 * Run: npx tsx script/seed-sql-monitors.ts
 */

import "dotenv/config";
import mongoose from "mongoose";

// ── Connection ─────────────────────────────────────────────────────────────
const MONGODB_URI =
  process.env.MONGODB_URI || "mongodb://localhost:27017/synthmon";

await mongoose.connect(MONGODB_URI);
console.log("[Seed] Connected to MongoDB");

// ── Inline minimal schemas (avoids circular import issues) ─────────────────

const CredentialSchema = new mongoose.Schema(
  {
    _id: { type: String },
    name: String,
    type: String,
    value: { type: String, default: "" },
    usernameValue: String,
    passwordValue: String,
    description: String,
  },
  { timestamps: true, _id: false }
);
const Credential =
  mongoose.models.Credential ||
  mongoose.model("Credential", CredentialSchema);

const SqlJobMonitorSchema = new mongoose.Schema(
  {
    _id: { type: String },
    name: { type: String, required: true },
    databaseType: { type: String, enum: ["mssql", "azure_sql"] },
    connectionMode: { type: String, enum: ["direct", "azure_monitor"] },
    host: String,
    port: { type: Number, default: 1433 },
    database: String,
    credentialId: String,
    jobName: String,
    expectedSchedule: String,
    timeoutSeconds: { type: Number, default: 3600 },
    checkIntervalSeconds: { type: Number, default: 300 },
    enabled: { type: Boolean, default: true },
    alertChannels: { type: Array, default: [] },
    azureSubscriptionId: { type: String, default: null },
    azureResourceGroup: { type: String, default: null },
    azureSqlServerName: { type: String, default: null },
    lastCheckedAt: { type: Date, default: null },
  },
  { timestamps: true, _id: false }
);
const SqlJobMonitor =
  mongoose.models.SqlJobMonitor ||
  mongoose.model("SqlJobMonitor", SqlJobMonitorSchema);

const SqlJobExecutionSchema = new mongoose.Schema(
  {
    _id: { type: String },
    monitorId: { type: String, required: true, index: true },
    status: { type: String, enum: ["success", "failed", "missed", "timeout", "cancelled"] },
    jobRunDate: { type: Date, default: null },
    durationMs: { type: Number, default: null },
    errorMessage: { type: String, default: null },
    rawStatus: { type: Number, default: null },
    checkedAt: { type: Date, default: Date.now },
    alertSentAt: { type: Date, default: null },
  },
  { _id: false }
);
const SqlJobExecution =
  mongoose.models.SqlJobExecution ||
  mongoose.model("SqlJobExecution", SqlJobExecutionSchema);

// ── Helpers ────────────────────────────────────────────────────────────────
function uid(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function hoursAgo(h: number) {
  return new Date(Date.now() - h * 60 * 60 * 1000);
}

function randomDuration(minMs: number, maxMs: number) {
  return Math.floor(Math.random() * (maxMs - minMs) + minMs);
}

// ── Clean up any previously seeded monitors ────────────────────────────────
await SqlJobMonitor.deleteMany({ name: /^\[QA\]/ });
console.log("[Seed] Cleared existing QA SQL monitors");

// ── Seed monitors ──────────────────────────────────────────────────────────

const monitors = [
  // 1. Healthy SQL Server — nightly ETL job, all recent runs succeeded
  {
    id: uid("sqjm"),
    name: "[QA] Nightly ETL Pipeline",
    databaseType: "mssql",
    connectionMode: "direct",
    host: "prod-sqlserver-01.database.windows.net",
    port: 1433,
    database: "DataWarehouse",
    jobName: "ETL_NightlyLoad_Prod",
    expectedSchedule: "0 2 * * *",
    timeoutSeconds: 7200,
    checkIntervalSeconds: 300,
    enabled: true,
    alertChannels: [{ type: "email", recipient: "dba-team@company.com" }],
    executions: [
      { status: "success", durationMs: randomDuration(180_000, 240_000), hoursBack: 2 },
      { status: "success", durationMs: randomDuration(170_000, 220_000), hoursBack: 26 },
      { status: "success", durationMs: randomDuration(190_000, 250_000), hoursBack: 50 },
      { status: "success", durationMs: randomDuration(165_000, 210_000), hoursBack: 74 },
      { status: "success", durationMs: randomDuration(200_000, 260_000), hoursBack: 98 },
      { status: "success", durationMs: randomDuration(175_000, 230_000), hoursBack: 122 },
      { status: "success", durationMs: randomDuration(185_000, 245_000), hoursBack: 146 },
    ],
  },
  // 2. Failing monitor — hourly cache refresh, recent failures
  {
    id: uid("sqjm"),
    name: "[QA] Hourly Cache Refresh",
    databaseType: "mssql",
    connectionMode: "direct",
    host: "analytics-sql-02.corp.internal",
    port: 1433,
    database: "AnalyticsDB",
    jobName: "CacheRefresh_Hourly",
    expectedSchedule: "0 * * * *",
    timeoutSeconds: 1800,
    checkIntervalSeconds: 60,
    enabled: true,
    alertChannels: [
      { type: "email", recipient: "analytics-team@company.com" },
      { type: "webhook", recipient: "https://hooks.slack.com/services/T000/B000/test" },
    ],
    executions: [
      {
        status: "failed",
        durationMs: 45_000,
        hoursBack: 0.5,
        error: "Msg 1205, Level 13: Transaction was deadlocked on lock resources with another process. Retry the transaction.",
      },
      {
        status: "failed",
        durationMs: 38_000,
        hoursBack: 1.5,
        error: "Login timeout expired. Cannot open server connection.",
      },
      { status: "success", durationMs: randomDuration(12_000, 20_000), hoursBack: 2.5 },
      { status: "success", durationMs: randomDuration(10_000, 18_000), hoursBack: 3.5 },
      { status: "success", durationMs: randomDuration(11_000, 19_000), hoursBack: 4.5 },
      {
        status: "timeout",
        durationMs: 1_800_000,
        hoursBack: 5.5,
        error: "Job exceeded timeout limit of 1800s",
      },
      { status: "success", durationMs: randomDuration(9_000, 17_000), hoursBack: 6.5 },
      { status: "success", durationMs: randomDuration(11_000, 16_000), hoursBack: 7.5 },
    ],
  },
  // 3. Azure SQL Monitor — weekly report, missed last run
  {
    id: uid("sqjm"),
    name: "[QA] Weekly Sales Report",
    databaseType: "azure_sql",
    connectionMode: "azure_monitor",
    host: "synthmon-azure-sql.database.windows.net",
    port: 1433,
    database: "SalesReportingDB",
    jobName: "GenerateWeeklySalesReport",
    expectedSchedule: "0 6 * * 1",
    timeoutSeconds: 3600,
    checkIntervalSeconds: 600,
    enabled: true,
    alertChannels: [{ type: "email", recipient: "finance@company.com" }],
    azureSubscriptionId: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
    azureResourceGroup: "rg-sales-prod",
    azureSqlServerName: "synthmon-azure-sql",
    executions: [
      {
        status: "missed",
        durationMs: null,
        hoursBack: 24,
        error: "No execution detected within grace window. Expected run at 06:00 UTC Monday.",
      },
      { status: "success", durationMs: randomDuration(60_000, 120_000), hoursBack: 168 },
      { status: "success", durationMs: randomDuration(55_000, 110_000), hoursBack: 336 },
      { status: "success", durationMs: randomDuration(65_000, 130_000), hoursBack: 504 },
    ],
  },
  // 4. Paused monitor — maintenance window
  {
    id: uid("sqjm"),
    name: "[QA] Index Rebuild Job",
    databaseType: "mssql",
    connectionMode: "direct",
    host: "prod-sqlserver-01.database.windows.net",
    port: 1433,
    database: "DataWarehouse",
    jobName: "IndexRebuild_Weekly",
    expectedSchedule: "0 3 * * 0",
    timeoutSeconds: 14400,
    checkIntervalSeconds: 300,
    enabled: false,
    alertChannels: [],
    executions: [
      { status: "success", durationMs: randomDuration(3_600_000, 7_200_000), hoursBack: 192 },
      { status: "success", durationMs: randomDuration(3_200_000, 6_800_000), hoursBack: 360 },
    ],
  },
];

// ── Insert each monitor and its executions ─────────────────────────────────
for (const m of monitors) {
  // Create a vault credential for this monitor
  const credId = uid("cred");
  await Credential.create({
    _id: credId,
    name: `sql-${m.name}`,
    type: "login_pair",
    value: "",
    usernameValue: "sa_monitor",           // placeholder encrypted value
    passwordValue: "PlaceholderEncrypted", // placeholder — not real
    description: `Auto-created by SQL monitor seed for: ${m.name}`,
  });

  // Create the monitor
  const { executions, id, ...monitorFields } = m;
  await SqlJobMonitor.create({
    _id: id,
    ...monitorFields,
    credentialId: credId,
    lastCheckedAt: hoursAgo(executions[0]?.hoursBack ?? 1),
  });

  // Create execution history (most recent first = smallest hoursBack)
  const execDocs = executions.map((e) => ({
    _id: uid("sqje"),
    monitorId: id,
    status: e.status,
    jobRunDate: hoursAgo(e.hoursBack + 0.05),
    durationMs: e.durationMs,
    errorMessage: (e as any).error ?? null,
    rawStatus: e.status === "success" ? 0 : e.status === "failed" ? 1 : null,
    checkedAt: hoursAgo(e.hoursBack),
    alertSentAt:
      e.status !== "success" ? hoursAgo(e.hoursBack - 0.01) : null,
  }));

  await SqlJobExecution.insertMany(execDocs);
  console.log(`[Seed] Created monitor: ${m.name} (${executions.length} executions)`);
}

await mongoose.disconnect();
console.log("\n[Seed] Done! Open /sql-jobs to see the monitors.");
