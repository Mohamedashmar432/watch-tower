/**
 * Seed demo monitors for all existing clients.
 *
 * For each client in the Client collection that has no monitors, this script
 * creates a realistic mix of Synthetic, API, Batch, and SQL monitors across
 * two projects, so the Overview dashboard is populated.
 *
 * Usage:
 *   cd <project root>
 *   npx tsx scripts/seed-demo-monitors.ts
 *
 * Idempotent: skips clients that already have monitors.
 */

import "dotenv/config";
import mongoose from "mongoose";
import { randomUUID } from "crypto";

// ── Connect ────────────────────────────────────────────────────────────────────

const MONGODB_URI =
  process.env.MONGODB_URI || "mongodb://localhost:27017/synthmon";

await mongoose.connect(MONGODB_URI);
console.log("✓ Connected to MongoDB");

// ── Inline schemas (avoids importing compiled TS) ──────────────────────────────

const FlowSchema = new mongoose.Schema(
  {
    _id: { type: String },
    name: String,
    description: { type: String, default: null },
    type: { type: String, enum: ["application", "api"], default: "application" },
    steps: { type: mongoose.Schema.Types.Mixed, default: [] },
    apiConfig: { type: mongoose.Schema.Types.Mixed, default: null },
    isActive: { type: Boolean, default: true },
    currentVersion: { type: Number, default: 1 },
    browsers: { type: [String], default: ["chromium"] },
    parallelEnabled: { type: Boolean, default: false },
    scheduleIntervalMinutes: { type: Number, default: null },
    projectName: { type: String, default: "Default" },
    clientName: { type: String, default: "Default Client" },
    tags: { type: [String], default: [] },
  },
  { timestamps: true, _id: false }
);

const BatchMonitorSchema = new mongoose.Schema(
  {
    _id: { type: String },
    name: String,
    slug: { type: String, unique: true },
    cronExpression: String,
    timezone: { type: String, default: "UTC" },
    expectedDurationSec: { type: Number, default: 3600 },
    gracePeriodSec: { type: Number, default: 300 },
    heartbeatSecret: { type: String, default: () => randomUUID() },
    enabled: { type: Boolean, default: true },
    alertChannels: { type: [], default: [] },
    projectName: { type: String, default: "Default" },
    tags: { type: [String], default: [] },
    clientName: { type: String, default: "Default Client" },
  },
  { timestamps: true, _id: false }
);

const SqlJobMonitorSchema = new mongoose.Schema(
  {
    _id: { type: String },
    name: String,
    databaseType: { type: String, enum: ["mssql", "azure_sql"], default: "mssql" },
    connectionMode: { type: String, enum: ["direct", "azure_monitor"], default: "direct" },
    host: String,
    port: { type: Number, default: 1433 },
    database: String,
    credentialId: { type: String, default: "placeholder" },
    jobName: String,
    expectedSchedule: String,
    timeoutSeconds: { type: Number, default: 3600 },
    checkIntervalSeconds: { type: Number, default: 300 },
    enabled: { type: Boolean, default: true },
    alertChannels: { type: [], default: [] },
    azureSubscriptionId: { type: String, default: null },
    azureResourceGroup: { type: String, default: null },
    azureSqlServerName: { type: String, default: null },
    lastCheckedAt: { type: Date, default: null },
    clientName: { type: String, default: "Default Client" },
    projectName: { type: String, default: "Default" },
    tags: { type: [String], default: [] },
  },
  { timestamps: true, _id: false }
);

const ClientSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    name: { type: String, required: true, unique: true, trim: true },
    logoUrl: { type: String },
    createdAt: { type: Date, default: Date.now },
  },
  { toJSON: { virtuals: false }, toObject: { virtuals: false } }
);

// Get or create models (handles "already registered" in watch mode)
function getModel<T>(name: string, schema: mongoose.Schema): mongoose.Model<T> {
  return (mongoose.models[name] ||
    mongoose.model<T>(name, schema)) as mongoose.Model<T>;
}

const FlowModel = getModel<any>("Flow", FlowSchema);
const BatchMonitor = getModel<any>("BatchMonitor", BatchMonitorSchema);
const SqlJobMonitor = getModel<any>("SqlJobMonitor", SqlJobMonitorSchema);
const Client = getModel<any>("Client", ClientSchema);

// ── Helpers ────────────────────────────────────────────────────────────────────

function uid(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
}

function slug(clientName: string, suffix: string) {
  return `${clientName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${suffix}-${Math.random().toString(36).substring(2, 5)}`;
}

// ── Demo data templates ────────────────────────────────────────────────────────

interface ProjectDef {
  projectName: string;
  synthetic: { name: string; isActive: boolean }[];
  api: { name: string; url: string; method: string; isActive: boolean }[];
  batch: { name: string; cron: string; isActive: boolean }[];
  sql: { name: string; jobName: string; isActive: boolean }[];
}

function buildProjects(clientName: string): ProjectDef[] {
  return [
    {
      projectName: "Web Platform",
      synthetic: [
        { name: "Login & Dashboard Flow", isActive: true },
        { name: "Checkout Journey", isActive: true },
        { name: "User Registration Flow", isActive: true },
        { name: "Password Reset Flow", isActive: false },
        { name: "Mobile Responsive Check", isActive: true },
      ],
      api: [
        { name: "Auth API Health", url: "https://api.example.com/auth/health", method: "GET", isActive: true },
        { name: "Payment Gateway Ping", url: "https://api.example.com/payments/status", method: "GET", isActive: true },
        { name: "User Profile API", url: "https://api.example.com/users/me", method: "GET", isActive: false },
      ],
      batch: [
        { name: "Nightly ETL Pipeline", cron: "0 2 * * *", isActive: true },
        { name: "Invoice Generation", cron: "0 6 1 * *", isActive: true },
      ],
      sql: [
        { name: "Order Processing Job", jobName: "OrderProcessor", isActive: true },
        { name: "Customer Sync Job", jobName: "CustomerSync", isActive: true },
      ],
    },
    {
      projectName: "Data & Analytics",
      synthetic: [
        { name: "BI Dashboard Load Test", isActive: true },
        { name: "Report Export Flow", isActive: true },
        { name: "Data Warehouse Login", isActive: false },
      ],
      api: [
        { name: "Analytics API Endpoint", url: "https://analytics.example.com/api/health", method: "GET", isActive: true },
        { name: "Reporting Service Status", url: "https://reports.example.com/status", method: "GET", isActive: true },
        { name: "Data Export API", url: "https://api.example.com/exports/trigger", method: "POST", isActive: false },
      ],
      batch: [
        { name: "Daily Data Aggregation", cron: "0 3 * * *", isActive: true },
        { name: "Weekly Summary Report", cron: "0 8 * * 1", isActive: true },
        { name: "Monthly Archive Job", cron: "0 0 1 * *", isActive: false },
      ],
      sql: [
        { name: "Analytics Roll-up Job", jobName: "AnalyticsRollup", isActive: true },
      ],
    },
  ];
}

// ── Seed one client ────────────────────────────────────────────────────────────

async function seedClient(clientName: string) {
  // Check if any monitors already exist for this client
  const [flowCount, batchCount, sqlCount] = await Promise.all([
    FlowModel.countDocuments({ clientName }),
    BatchMonitor.countDocuments({ clientName }),
    SqlJobMonitor.countDocuments({ clientName }),
  ]);

  if (flowCount + batchCount + sqlCount > 0) {
    console.log(`  ↳ "${clientName}" already has monitors — skipping`);
    return;
  }

  const projects = buildProjects(clientName);
  let created = { synthetic: 0, api: 0, batch: 0, sql: 0 };

  for (const proj of projects) {
    const { projectName, synthetic, api, batch, sql } = proj;

    // Synthetic flows
    for (const s of synthetic) {
      await FlowModel.create({
        _id: uid("flow"),
        name: s.name,
        description: `Demo synthetic monitor for ${clientName} — ${projectName}`,
        type: "application",
        steps: [
          { action: "goto", selector: "", value: null, url: "https://example.com", key: null },
          { action: "click", selector: "button[type=submit]", value: null, url: null, key: null },
        ],
        isActive: s.isActive,
        clientName,
        projectName,
        tags: ["demo"],
        scheduleIntervalMinutes: 30,
      });
      created.synthetic++;
    }

    // API flows
    for (const a of api) {
      await FlowModel.create({
        _id: uid("flow"),
        name: a.name,
        description: `Demo API monitor for ${clientName} — ${projectName}`,
        type: "api",
        steps: [],
        apiConfig: {
          url: a.url,
          method: a.method,
          headers: {},
          body: null,
          expectedStatus: 200,
          assertions: [],
        },
        isActive: a.isActive,
        clientName,
        projectName,
        tags: ["demo", "api"],
        scheduleIntervalMinutes: 5,
      });
      created.api++;
    }

    // Batch monitors
    for (const b of batch) {
      await BatchMonitor.create({
        _id: uid("bm"),
        name: b.name,
        slug: slug(clientName, b.name.toLowerCase().replace(/\s+/g, "-").slice(0, 20)),
        cronExpression: b.cron,
        timezone: "UTC",
        expectedDurationSec: 1800,
        gracePeriodSec: 300,
        enabled: b.isActive,
        clientName,
        projectName,
        tags: ["demo"],
      });
      created.batch++;
    }

    // SQL job monitors
    for (const s of sql) {
      await SqlJobMonitor.create({
        _id: uid("sqjm"),
        name: s.name,
        databaseType: "mssql",
        connectionMode: "direct",
        host: "sql-server.example.com",
        port: 1433,
        database: "AppDatabase",
        credentialId: "demo-placeholder",
        jobName: s.jobName,
        expectedSchedule: "0 2 * * *",
        timeoutSeconds: 3600,
        checkIntervalSeconds: 300,
        enabled: s.isActive,
        clientName,
        projectName,
        tags: ["demo"],
      });
      created.sql++;
    }
  }

  console.log(
    `  ✓ "${clientName}": +${created.synthetic} synthetic, +${created.api} API, +${created.batch} batch, +${created.sql} SQL`
  );
}

// ── Main ───────────────────────────────────────────────────────────────────────

const clients = await Client.find().lean();

if (clients.length === 0) {
  console.log("⚠  No clients found in the Client collection.");
  console.log("   Go to Settings → Clients and add at least one client first.");
  console.log("   Then re-run this script.");
} else {
  console.log(`\nFound ${clients.length} client(s): ${clients.map((c: any) => c.name).join(", ")}\n`);
  for (const client of clients) {
    await seedClient((client as any).name);
  }
  console.log("\n✓ Seeding complete. Refresh the Overview page to see results.");
}

await mongoose.disconnect();
