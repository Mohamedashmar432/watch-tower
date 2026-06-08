import { sql } from "drizzle-orm";
import { pgTable, text, varchar, integer, timestamp, jsonb, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Flow type enum
export const flowTypeSchema = z.enum(["application", "api"]);
export type FlowType = z.infer<typeof flowTypeSchema>;

// Alert configuration types
export const alertTypeSchema = z.enum(["email", "webhook"]);
export const alertTriggerSchema = z.enum(["execution_failed", "sla_breach", "api_validation_failed", "api_status_error"]);

export type AlertType = z.infer<typeof alertTypeSchema>;
export type AlertTrigger = z.infer<typeof alertTriggerSchema>;

export const alertConfigSchema = z.object({
  id: z.string(),
  flowId: z.string(),
  name: z.string(),
  enabled: z.boolean().default(true),
  triggers: z.array(alertTriggerSchema),
  type: alertTypeSchema,
  recipient: z.string(), // email address or webhook URL
  slaBudgetMs: z.number().optional(), // max response time per step in ms
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type AlertConfig = z.infer<typeof alertConfigSchema>;

export const insertAlertConfigSchema = alertConfigSchema.omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertAlertConfig = z.infer<typeof insertAlertConfigSchema>;

// Flow step action types for application flows
export const flowStepActionSchema = z.enum([
  "goto",
  "fill",
  "click",
  "waitForSelector",
  "hover",
  "select",
  "press",
  "type",
  "uploadFile",
  "screenshot",
  "waitForNavigation",
  "use_credentials", // New action for credential-based login
]);
export type FlowStepAction = z.infer<typeof flowStepActionSchema>;

// API HTTP methods
export const apiMethodSchema = z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
export type ApiMethod = z.infer<typeof apiMethodSchema>;

// API authentication types
export const apiAuthTypeSchema = z.enum(["none", "api_key", "bearer", "basic", "oauth2"]);
export type ApiAuthType = z.infer<typeof apiAuthTypeSchema>;

// API assertion types
export const apiAssertionTypeSchema = z.enum([
  "status_code",
  "response_time",
  "json_path",
  "text_contains",
  "header_exists",
  "header_value"
]);
export type ApiAssertionType = z.infer<typeof apiAssertionTypeSchema>;

// API assertion operators
export const apiAssertionOperatorSchema = z.enum([
  "equals",
  "not_equals",
  "less_than",
  "greater_than",
  "contains",
  "not_contains",
  "exists",
  "not_exists"
]);
export type ApiAssertionOperator = z.infer<typeof apiAssertionOperatorSchema>;

// API assertion definition
export const apiAssertionSchema = z.object({
  id: z.string(),
  type: apiAssertionTypeSchema,
  operator: apiAssertionOperatorSchema,
  value: z.union([z.string(), z.number(), z.boolean()]).optional(),
  path: z.string().optional(), // For json_path and header assertions
  description: z.string().optional(),
});
export type ApiAssertion = z.infer<typeof apiAssertionSchema>;

// API authentication configuration
export const apiAuthConfigSchema = z.object({
  type: apiAuthTypeSchema,
  // API Key auth
  apiKey: z.string().optional(),
  apiKeyLocation: z.enum(["header", "query"]).optional(),
  apiKeyName: z.string().optional(),
  // Bearer token auth
  bearerToken: z.string().optional(),
  // Basic auth
  username: z.string().optional(),
  password: z.string().optional(),
  // OAuth2 client credentials
  clientId: z.string().optional(),
  clientSecret: z.string().optional(),
  tokenUrl: z.string().optional(),
  scope: z.string().optional(),
  // Credential vault reference
  credentialId: z.string().optional(),
});
export type ApiAuthConfig = z.infer<typeof apiAuthConfigSchema>;

// API flow configuration
export const apiFlowConfigSchema = z.object({
  method: apiMethodSchema,
  url: z.string().url(),
  headers: z.record(z.string()).optional(),
  queryParams: z.record(z.string()).optional(),
  body: z.string().optional(),
  timeout: z.number().int().positive().default(30000),
  retries: z.number().int().min(0).max(5).default(0),
  followRedirects: z.boolean().default(true),
  validateSsl: z.boolean().default(true),
  auth: apiAuthConfigSchema.optional(),
  assertions: z.array(apiAssertionSchema).default([]),
});
export type ApiFlowConfig = z.infer<typeof apiFlowConfigSchema>;

// Flow step definition for JSON storage
export const flowStepDefinitionSchema = z.object({
  id: z.string(),
  action: flowStepActionSchema,
  selector: z.string().optional(),
  value: z.string().optional(),
  url: z.string().optional(),
  timeout: z.number().optional(),
  credentialId: z.string().optional(), // Reference to encrypted credential in vault
  // For use_credentials action
  usernameSelector: z.string().optional(),
  passwordSelector: z.string().optional(),
  credentialName: z.string().optional(), // Human-readable name for the credential pair
});
export type FlowStepDefinition = z.infer<typeof flowStepDefinitionSchema>;

// Flow browser configuration
export const flowBrowserSchema = z.enum(["chromium", "firefox", "webkit"]);
export type FlowBrowser = z.infer<typeof flowBrowserSchema>;

// Flows table - stores user flow definitions
export const flows = pgTable("flows", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  type: text("type").$type<FlowType>().notNull().default("application"),
  // Application flow configuration
  steps: jsonb("steps").$type<FlowStepDefinition[]>().notNull().default([]),
  browsers: jsonb("browsers").$type<FlowBrowser[]>().notNull().default(["chromium"]),
  parallelEnabled: boolean("parallel_enabled").notNull().default(false),
  // API flow configuration
  apiConfig: jsonb("api_config").$type<ApiFlowConfig>(),
  // Common configuration
  isActive: boolean("is_active").notNull().default(true),
  currentVersion: integer("current_version").notNull().default(1),
  /**
   * How often to automatically execute this flow (in minutes).
   * If null, the flow will never be executed by the scheduler and can only be run manually.
   */
  scheduleIntervalMinutes: integer("schedule_interval_minutes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertFlowSchema = createInsertSchema(flows)
  .omit({
    id: true,
    currentVersion: true,
    createdAt: true,
    updatedAt: true,
  })
  .extend({
    type: flowTypeSchema.default("application"),
    steps: z.array(flowStepDefinitionSchema).optional().default([]),
    apiConfig: apiFlowConfigSchema.optional(),
    // Treat undefined and <= 0 as "no schedule"
    scheduleIntervalMinutes: z
      .number()
      .int()
      .positive()
      .optional()
      .nullable(),
        projectName: z.string().optional().default("Default"),
    clientName: z.string().optional().default("Default Client"),
    tags: z.array(z.string()).optional().default([]),
    // Multi-region fields — stored in MongoDB only (not in Drizzle pg schema)
    regions: z.array(z.string()).optional().default([]),
    multiRegionEnabled: z.boolean().optional().default(false),
  })
  .refine((data) => {
    // Application flows must have steps
    if (data.type === "application" && (!data.steps || data.steps.length === 0)) {
      return false;
    }
    // API flows must have apiConfig
    if (data.type === "api" && !data.apiConfig) {
      return false;
    }
    return true;
  }, {
    message: "Application flows must have steps, API flows must have apiConfig",
    path: ["type"] // Show error on the type field
  });

export type InsertFlow = z.infer<typeof insertFlowSchema>;
export type Flow = typeof flows.$inferSelect;

// Executions table - stores execution runs of flows
export const executions = pgTable("executions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  flowId: varchar("flow_id").notNull().references(() => flows.id),
  flowVersion: integer("flow_version").notNull().default(1),
  status: text("status").notNull().default("pending"), // pending, running, success, failed
  startedAt: timestamp("started_at").notNull().defaultNow(),
  completedAt: timestamp("completed_at"),
  totalDuration: integer("total_duration"), // in milliseconds
  error: text("error"),
});

export const insertExecutionSchema = createInsertSchema(executions).omit({
  id: true,
  startedAt: true,
  flowVersion: true,
});

export type InsertExecution = z.infer<typeof insertExecutionSchema>;
export type Execution = typeof executions.$inferSelect;

// Execution with additional metadata for frontend
export type ExecutionWithMetadata = Execution & { 
  stepResults?: StepResult[]; 
  flowType?: string; 
};

// Flow versions table - stores version history of flows
export const flowVersions = pgTable("flow_versions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  flowId: varchar("flow_id").notNull().references(() => flows.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  steps: jsonb("steps").$type<FlowStepDefinition[]>().notNull().default([]),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  createdBy: text("created_by"), // username who created the version
});

// Ensure unique version per flow
export const flowVersionUniqueIndex = sql`CREATE UNIQUE INDEX IF NOT EXISTS flow_version_unique ON flow_versions(flow_id, version)`;

export const insertFlowVersionSchema = createInsertSchema(flowVersions).omit({
  id: true,
  createdAt: true,
});

export type InsertFlowVersion = z.infer<typeof insertFlowVersionSchema>;
export type FlowVersion = typeof flowVersions.$inferSelect;

// Flow version comparison result
export type FlowVersionComparison = {
  v1: FlowVersion;
  v2: FlowVersion;
  differences: {
    stepAdded: FlowStepDefinition[];
    stepRemoved: FlowStepDefinition[];
    stepModified: Array<{
      index: number;
      before: FlowStepDefinition;
      after: FlowStepDefinition;
      changes: string[];
    }>;
    nameChanged: boolean;
    descriptionChanged: boolean;
  };
};

// Step results table - stores individual step execution results
export const stepResults = pgTable("step_results", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  executionId: varchar("execution_id").notNull().references(() => executions.id),
  stepId: text("step_id").notNull(),
  stepIndex: integer("step_index").notNull(),
  action: text("action").notNull(),
  // Application flow fields
  selector: text("selector"),
  value: text("value"),
  url: text("url"),
  pageUrl: text("page_url"),
  screenshotPath: text("screenshot_path"), // Legacy field for backward compatibility
  // MinIO screenshot metadata
  screenshotMetadata: jsonb("screenshot_metadata").$type<{
    provider: "minio";
    bucket: string;
    key: string;
    contentType: string;
    size: number;
    createdAt: Date;
  } | null>().default(null),
  // API flow fields
  requestMethod: text("request_method"),
  requestHeaders: jsonb("request_headers").$type<Record<string, string>>(),
  requestBody: text("request_body"),
  responseHeaders: jsonb("response_headers").$type<Record<string, string>>(),
  responseBody: text("response_body"),
  responseSize: integer("response_size"), // in bytes
  // Common fields
  status: text("status").notNull().default("pending"), // pending, success, failed
  responseTime: integer("response_time"), // in milliseconds
  httpStatus: integer("http_status"),
  error: text("error"),
  startedAt: timestamp("started_at").notNull().defaultNow(),
  completedAt: timestamp("completed_at"),
  // API assertion results
  assertionResults: jsonb("assertion_results").$type<{
    assertionId: string;
    type: ApiAssertionType;
    passed: boolean;
    expected: any;
    actual: any;
    error?: string;
  }[]>().default([]),
  // Optional per-step asset timing details (e.g., scripts, images, XHRs) - for application flows
  assets: jsonb("assets").$type<
    { url: string; durationMs: number }[] | null
  >().default(null),
  // Optional console output captured during this step (errors/warnings) - for application flows
  consoleLogs: jsonb("console_logs").$type<
    { type: "error" | "warning" | "log"; text: string }[] | null
  >().default(null),
  // Optional list of failed network requests during this step - for application flows
  failedAssets: jsonb("failed_assets").$type<
    { url: string; status: number | null }[] | null
  >().default(null),
});

export const insertStepResultSchema = createInsertSchema(stepResults).omit({
  id: true,
  startedAt: true,
});

export type InsertStepResult = z.infer<typeof insertStepResultSchema>;
export type StepResult = typeof stepResults.$inferSelect;

// API execution result type
export type ApiExecutionResult = {
  status: "success" | "failed";
  responseTime: number;
  httpStatus: number;
  responseHeaders: Record<string, string>;
  responseBody?: string;
  responseSize: number;
  assertionResults: {
    assertionId: string;
    type: ApiAssertionType;
    passed: boolean;
    expected: any;
    actual: any;
    error?: string;
  }[];
  error?: string;
};

// Analytics response types
export type FlowAnalytics = {
  flowId: string;
  flowName: string;
  totalExecutions: number;
  successRate: number;
  failureRate: number;
  averageDuration: number;
  slowestStep: {
    stepId: string;
    action: string;
    averageResponseTime: number;
  } | null;
  recentExecutions: Array<{
    id: string;
    status: string;
    startedAt: Date;
    completedAt: Date | null;
    totalDuration: number | null;
    error?: string | null;
    failedSteps?: Array<{
      stepId: string;
      action: string;
      error: string;
    }>;
  }>;
  responseTimeTrends: Array<{
    date: string;
    averageDuration: number;
  }>;
  commonErrors: Array<{
    error: string;
    count: number;
    lastOccurred: Date;
  }>;
};

// Dashboard summary types
export type DashboardSummary = {
  totalFlows: number;
  activeFlows: number;
  totalExecutions: number;
  successRate: number;
  failureRate: number;
  averageResponseTime: number;
  lastExecutionTime: Date | null;
  recentErrors?: Array<{
    flowName: string;
    error: string;
    timestamp: Date;
  }>;
};

// Flow with last execution info
export type FlowWithStatus = Flow & {
  projectName?: string;
  clientName?: string;
  tags?: string[];
  lastExecution?: {
    id: string;
    status: string;
    startedAt: Date;
    completedAt: Date | null;
    totalDuration: number | null;
  } | null;
};

// Alert configurations table - stores alert settings per flow
export const alertConfigs = pgTable("alert_configs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  flowId: varchar("flow_id").notNull().references(() => flows.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  triggers: jsonb("triggers").$type<string[]>().notNull().default([]),
  type: text("type").notNull(), // "email" or "webhook"
  recipient: text("recipient").notNull(), // email address or webhook URL
  slaBudgetMs: integer("sla_budget_ms"), // max response time per step
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertAlertConfigTableSchema = createInsertSchema(alertConfigs).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertAlertConfigTable = z.infer<typeof insertAlertConfigTableSchema>;
export type AlertConfigTable = typeof alertConfigs.$inferSelect;

// Alert history table - logs all triggered alerts
export const alertHistory = pgTable("alert_history", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  configId: varchar("config_id").notNull().references(() => alertConfigs.id, { onDelete: "cascade" }),
  executionId: varchar("execution_id").notNull().references(() => executions.id, { onDelete: "cascade" }),
  flowId: varchar("flow_id").notNull().references(() => flows.id, { onDelete: "cascade" }),
  trigger: text("trigger").notNull(), // "execution_failed" or "sla_breach"
  failedStepId: text("failed_step_id"),
  failedStepIndex: integer("failed_step_index"),
  message: text("message").notNull(),
  slaBreach: jsonb("sla_breach").$type<{ stepId: string; duration: number; limit: number } | null>().default(null),
  sentAt: timestamp("sent_at").notNull().defaultNow(),
  success: boolean("success").notNull().default(false),
  error: text("error"),
});

export const insertAlertHistorySchema = createInsertSchema(alertHistory).omit({
  id: true,
  sentAt: true,
});

export type InsertAlertHistory = z.infer<typeof insertAlertHistorySchema>;
export type AlertHistoryEntry = typeof alertHistory.$inferSelect;

// User types (placeholder for future authentication)
export type InsertUser = Record<string, never>;
export type User = Record<string, never>;
