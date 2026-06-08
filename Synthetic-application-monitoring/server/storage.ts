import { 
  type Flow, 
  type InsertFlow,
  type Execution,
  type InsertExecution,
  type StepResult,
  type InsertStepResult,
  type FlowWithStatus,
  type DashboardSummary,
  type FlowAnalytics,
  type ExecutionWithMetadata,
  type FlowStepDefinition,
  type AlertConfigTable,
  type AlertHistoryEntry,
} from "@shared/schema";
import { randomUUID } from "crypto";

export interface IStorage {
  // Flow operations
  getFlows(): Promise<FlowWithStatus[]>;
  getFlow(id: string): Promise<Flow | undefined>;
  createFlow(flow: InsertFlow): Promise<Flow>;
  updateFlow(id: string, flow: Partial<InsertFlow>): Promise<Flow | undefined>;
  deleteFlow(id: string): Promise<boolean>;
  deleteFlowData(flowId: string): Promise<{ screenshotPaths: string[]; screenshotMetadata: any[] }>;
  getActiveFlows(): Promise<Flow[]>;

  // Execution operations
  getExecutions(flowId?: string): Promise<Execution[]>;
  getExecution(id: string): Promise<Execution | undefined>;
  createExecution(execution: InsertExecution): Promise<Execution>;
  updateExecution(id: string, updates: Partial<Execution>): Promise<Execution | undefined>;
  deleteExecution(id: string): Promise<{ screenshotPaths: string[]; screenshotMetadata: any[] }>;
  cleanupOldExecutions(cutoffDate: Date): Promise<{ executionsDeleted: number; screenshotPaths: string[]; screenshotMetadata: any[] }>;
  getExecutionsWithResults(flowId: string): Promise<ExecutionWithMetadata[]>;

  // Step result operations
  getStepResults(executionId: string): Promise<StepResult[]>;
  createStepResult(result: InsertStepResult): Promise<StepResult>;
  updateStepResult(id: string, updates: Partial<StepResult>): Promise<StepResult | undefined>;

  // Analytics
  getDashboardSummary(): Promise<DashboardSummary>;
  getFlowAnalytics(flowId: string): Promise<FlowAnalytics | undefined>;
  getAllFlowAnalytics(): Promise<FlowAnalytics[]>;
}

export class MemStorage implements IStorage {
  private flows: Map<string, Flow>;
  private executions: Map<string, Execution>;
  private stepResults: Map<string, StepResult>;
  private alertConfigs: Map<string, AlertConfigTable>;
  private alertHistory: Map<string, AlertHistoryEntry>;

  constructor() {
    this.flows = new Map();
    this.executions = new Map();
    this.stepResults = new Map();
    this.alertConfigs = new Map();
    this.alertHistory = new Map();
    
    // Seed with sample flow
    this.seedSampleData();
  }

  private seedSampleData() {
        const sampleFlow: Flow = {
      id: randomUUID(),
      name: "Example.com Homepage Check",
      description: "Verifies that Example.com loads successfully and contains expected content",
      type: "application" as const,
      apiConfig: null as any,
      steps: [
        {
          id: "step_1",
          action: "goto",
          url: "https://example.com",
          timeout: 30000,
        },
        {
          id: "step_2",
          action: "waitForSelector",
          selector: "h1",
          timeout: 10000,
        },
      ] as FlowStepDefinition[],
      isActive: true,
      currentVersion: 1,
      browsers: ["chromium"],
      parallelEnabled: false,
      scheduleIntervalMinutes: 5,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.flows.set(sampleFlow.id, sampleFlow);
  }

  // Flow operations
  async getFlows(): Promise<FlowWithStatus[]> {
    const flows = Array.from(this.flows.values());
    const flowsWithStatus: FlowWithStatus[] = [];

    for (const flow of flows) {
      const lastExecution = await this.getLastExecution(flow.id);
      flowsWithStatus.push({
        ...flow,
        lastExecution: lastExecution ? {
          id: lastExecution.id,
          status: lastExecution.status,
          startedAt: lastExecution.startedAt,
          completedAt: lastExecution.completedAt,
          totalDuration: lastExecution.totalDuration,
        } : null,
      });
    }

    return flowsWithStatus.sort((a, b) => 
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }

  private async getLastExecution(flowId: string): Promise<Execution | undefined> {
    const executions = Array.from(this.executions.values())
      .filter(e => e.flowId === flowId)
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
    return executions[0];
  }

  async getFlow(id: string): Promise<Flow | undefined> {
    return this.flows.get(id);
  }

  async createFlow(insertFlow: InsertFlow): Promise<Flow> {
    const id = randomUUID();
    const now = new Date();
    const browserList = insertFlow.browsers || (["chromium"] as const);
    const scheduleInterval =
      insertFlow.scheduleIntervalMinutes && insertFlow.scheduleIntervalMinutes > 0
        ? insertFlow.scheduleIntervalMinutes
        : null;
        const flow: Flow = {
      ...insertFlow,
      id,
      type: insertFlow.type || "application",
      apiConfig: (insertFlow.apiConfig ?? null) as any,
      description: insertFlow.description || null,
      isActive: insertFlow.isActive ?? true,
      currentVersion: 1,
      browsers: browserList as any,
      parallelEnabled: insertFlow.parallelEnabled ?? false,
      scheduleIntervalMinutes: scheduleInterval as number | null,
      createdAt: now,
      updatedAt: now,
    };
    this.flows.set(id, flow);
    return flow;
  }

  async updateFlow(id: string, updates: Partial<InsertFlow>): Promise<Flow | undefined> {
    const flow = this.flows.get(id);
    if (!flow) return undefined;

    const scheduleInterval =
      updates.scheduleIntervalMinutes !== undefined && updates.scheduleIntervalMinutes !== null
        ? updates.scheduleIntervalMinutes > 0
          ? updates.scheduleIntervalMinutes
          : null
        : flow.scheduleIntervalMinutes ?? null;

        const updatedFlow: Flow = {
      id: flow.id,
      type: flow.type,
      apiConfig: flow.apiConfig as any,
      name: updates.name ?? flow.name,
      description: updates.description !== undefined ? updates.description : flow.description,
      steps: updates.steps ?? flow.steps,
      isActive: updates.isActive !== undefined ? updates.isActive : flow.isActive,
      currentVersion: flow.currentVersion,
      browsers: (updates.browsers ?? flow.browsers) as any,
      parallelEnabled: updates.parallelEnabled !== undefined ? updates.parallelEnabled : flow.parallelEnabled,
      scheduleIntervalMinutes: scheduleInterval,
      createdAt: flow.createdAt,
      updatedAt: new Date(),
    };
    this.flows.set(id, updatedFlow);
    return updatedFlow;
  }

  async deleteFlow(id: string): Promise<boolean> {
    return this.flows.delete(id);
  }

  async deleteFlowData(flowId: string): Promise<{ screenshotPaths: string[]; screenshotMetadata: any[] }> {
    const executions = Array.from(this.executions.values()).filter(e => e.flowId === flowId);
    const screenshotPaths: string[] = [];
    const screenshotMetadata: any[] = [];

    for (const execution of executions) {
      const results = Array.from(this.stepResults.values()).filter(r => r.executionId === execution.id);
      for (const result of results) {
        if (result.screenshotPath) screenshotPaths.push(result.screenshotPath);
        if ((result as any).screenshotMetadata) screenshotMetadata.push((result as any).screenshotMetadata);
        this.stepResults.delete(result.id);
      }
      this.executions.delete(execution.id);
    }

    return { screenshotPaths, screenshotMetadata };
  }

  async getActiveFlows(): Promise<Flow[]> {
    return Array.from(this.flows.values()).filter(f => f.isActive);
  }

  // Execution operations
  async getExecutions(flowId?: string): Promise<Execution[]> {
    let executions = Array.from(this.executions.values());
    if (flowId) {
      executions = executions.filter(e => e.flowId === flowId);
    }
    return executions.sort((a, b) => 
      new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
    );
  }

  async getExecution(id: string): Promise<Execution | undefined> {
    return this.executions.get(id);
  }

  async createExecution(insertExecution: InsertExecution): Promise<Execution> {
    const id = randomUUID();
    const execution: Execution = {
      ...insertExecution,
      id,
      flowVersion: 1,
      status: insertExecution.status || "pending",
      startedAt: new Date(),
      completedAt: insertExecution.completedAt || null,
      totalDuration: insertExecution.totalDuration || null,
      error: insertExecution.error || null,
    };
    this.executions.set(id, execution);
    return execution;
  }

  async updateExecution(id: string, updates: Partial<Execution>): Promise<Execution | undefined> {
    const execution = this.executions.get(id);
    if (!execution) return undefined;

    const updatedExecution: Execution = {
      ...execution,
      ...updates,
    };
    this.executions.set(id, updatedExecution);
    return updatedExecution;
  }

  async deleteExecution(id: string): Promise<{ screenshotPaths: string[]; screenshotMetadata: any[] }> {
    const screenshotPaths: string[] = [];
    const screenshotMetadata: any[] = [];
    const results = Array.from(this.stepResults.values()).filter(r => r.executionId === id);
    for (const result of results) {
      if (result.screenshotPath) screenshotPaths.push(result.screenshotPath);
      if ((result as any).screenshotMetadata) screenshotMetadata.push((result as any).screenshotMetadata);
      this.stepResults.delete(result.id);
    }
    this.executions.delete(id);
    return { screenshotPaths, screenshotMetadata };
  }

  async cleanupOldExecutions(cutoffDate: Date): Promise<{ executionsDeleted: number; screenshotPaths: string[]; screenshotMetadata: any[] }> {
    const oldExecutions = Array.from(this.executions.values()).filter(
      e => new Date(e.startedAt) < cutoffDate
    );
    const screenshotPaths: string[] = [];
    const screenshotMetadata: any[] = [];
    for (const execution of oldExecutions) {
      const results = Array.from(this.stepResults.values()).filter(r => r.executionId === execution.id);
      for (const result of results) {
        if (result.screenshotPath) screenshotPaths.push(result.screenshotPath);
        if ((result as any).screenshotMetadata) screenshotMetadata.push((result as any).screenshotMetadata);
        this.stepResults.delete(result.id);
      }
      this.executions.delete(execution.id);
    }
    return { executionsDeleted: oldExecutions.length, screenshotPaths, screenshotMetadata };
  }

  async getExecutionsWithResults(flowId: string): Promise<ExecutionWithMetadata[]> {
    const executions = await this.getExecutions(flowId);
    const flow = await this.getFlow(flowId);
    const flowType = flow?.type || "application";
    
    const executionsWithResults = [];

    for (const execution of executions.slice(0, 20)) {
      const stepResults = await this.getStepResults(execution.id);
      executionsWithResults.push({
        ...execution,
        stepResults,
        flowType,
      });
    }

    return executionsWithResults;
  }

  // Step result operations
  async getStepResults(executionId: string): Promise<StepResult[]> {
    return Array.from(this.stepResults.values())
      .filter(r => r.executionId === executionId)
      .sort((a, b) => a.stepIndex - b.stepIndex);
  }

  async createStepResult(insertResult: InsertStepResult): Promise<StepResult> {
    const id = randomUUID();
        const result: StepResult = {
      ...insertResult,
      id,
      status: insertResult.status || "pending",
      startedAt: new Date(),
      completedAt: insertResult.completedAt || null,
      responseTime: insertResult.responseTime || null,
      httpStatus: insertResult.httpStatus || null,
      pageUrl: insertResult.pageUrl || null,
      screenshotPath: insertResult.screenshotPath || null,
      screenshotMetadata: (insertResult as any).screenshotMetadata ?? null,
      error: insertResult.error || null,
      selector: insertResult.selector || null,
      value: insertResult.value || null,
      url: insertResult.url || null,
      requestMethod: (insertResult as any).requestMethod ?? null,
      requestHeaders: (insertResult as any).requestHeaders ?? null,
      requestBody: (insertResult as any).requestBody ?? null,
      responseHeaders: (insertResult as any).responseHeaders ?? null,
      responseBody: (insertResult as any).responseBody ?? null,
      responseSize: (insertResult as any).responseSize ?? null,
      assertionResults: (insertResult as any).assertionResults ?? [],
      assets: (insertResult as any).assets ?? null,
      consoleLogs: (insertResult as any).consoleLogs ?? null,
      failedAssets: (insertResult as any).failedAssets ?? null,
    };
    this.stepResults.set(id, result);
    return result;
  }

  async updateStepResult(id: string, updates: Partial<StepResult>): Promise<StepResult | undefined> {
    const result = this.stepResults.get(id);
    if (!result) return undefined;

    const updatedResult: StepResult = {
      ...result,
      ...updates,
    };
    this.stepResults.set(id, updatedResult);
    return updatedResult;
  }

  // Analytics
  async getDashboardSummary(): Promise<DashboardSummary> {
    const flows = Array.from(this.flows.values());
    const executions = Array.from(this.executions.values());
    
    const successfulExecutions = executions.filter(e => e.status === "success");
    const failedExecutions = executions.filter(e => e.status === "failed");
    const successRate = executions.length > 0 
      ? (successfulExecutions.length / executions.length) * 100 
      : 0;
    const failureRate = executions.length > 0
      ? (failedExecutions.length / executions.length) * 100
      : 0;

    const durations = executions
      .filter(e => e.totalDuration)
      .map(e => e.totalDuration as number);
    const averageResponseTime = durations.length > 0
      ? durations.reduce((a, b) => a + b, 0) / durations.length
      : 0;

    const lastExecution = executions.sort((a, b) => 
      new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
    )[0];

    // Collect recent errors
    const recentErrors = failedExecutions
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
      .slice(0, 5)
      .map(e => {
        const flow = flows.find(f => f.id === e.flowId);
        return {
          flowName: flow?.name || "Unknown Flow",
          error: e.error || "Unknown error",
          timestamp: e.startedAt,
        };
      });

    return {
      totalFlows: flows.length,
      activeFlows: flows.filter(f => f.isActive).length,
      totalExecutions: executions.length,
      successRate,
      failureRate,
      averageResponseTime,
      lastExecutionTime: lastExecution?.startedAt || null,
      recentErrors,
    };
  }

  async getFlowAnalytics(flowId: string): Promise<FlowAnalytics | undefined> {
    const flow = this.flows.get(flowId);
    if (!flow) return undefined;

    const executions = Array.from(this.executions.values())
      .filter(e => e.flowId === flowId)
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());

    const successfulExecutions = executions.filter(e => e.status === "success");
    const failedExecutions = executions.filter(e => e.status === "failed");
    const successRate = executions.length > 0 
      ? (successfulExecutions.length / executions.length) * 100 
      : 0;
    const failureRate = executions.length > 0
      ? (failedExecutions.length / executions.length) * 100
      : 0;

    const durations = executions
      .filter(e => e.totalDuration)
      .map(e => e.totalDuration as number);
    const averageDuration = durations.length > 0
      ? durations.reduce((a, b) => a + b, 0) / durations.length
      : 0;

    // Find slowest step
    const allStepResults = Array.from(this.stepResults.values())
      .filter(r => executions.some(e => e.id === r.executionId));
    
    const stepResponseTimes: Record<string, { total: number; count: number; action: string }> = {};
    for (const result of allStepResults) {
      if (result.responseTime) {
        if (!stepResponseTimes[result.stepId]) {
          stepResponseTimes[result.stepId] = { total: 0, count: 0, action: result.action };
        }
        stepResponseTimes[result.stepId].total += result.responseTime;
        stepResponseTimes[result.stepId].count += 1;
      }
    }

    let slowestStep = null;
    let maxAvgTime = 0;
    for (const [stepId, data] of Object.entries(stepResponseTimes)) {
      const avg = data.total / data.count;
      if (avg > maxAvgTime) {
        maxAvgTime = avg;
        slowestStep = { stepId, action: data.action, averageResponseTime: avg };
      }
    }

    // Response time trends (last 7 days)
    const dateMap: Record<string, { total: number; count: number }> = {};
    for (const execution of executions) {
      if (execution.totalDuration) {
        const date = new Date(execution.startedAt).toISOString().split("T")[0];
        if (!dateMap[date]) {
          dateMap[date] = { total: 0, count: 0 };
        }
        dateMap[date].total += execution.totalDuration;
        dateMap[date].count += 1;
      }
    }

    const responseTimeTrends = Object.entries(dateMap)
      .map(([date, data]) => ({
        date,
        averageDuration: data.total / data.count,
      }))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-7);

    // Collect common errors from failed step results
    const errorCounts: Record<string, { count: number; lastOccurred: Date }> = {};
    for (const result of allStepResults) {
      if (result.error) {
        if (!errorCounts[result.error]) {
          errorCounts[result.error] = { count: 0, lastOccurred: new Date(result.startedAt) };
        }
        errorCounts[result.error].count += 1;
        errorCounts[result.error].lastOccurred = new Date(result.startedAt);
      }
    }

    const commonErrors = Object.entries(errorCounts)
      .map(([error, data]) => ({
        error,
        count: data.count,
        lastOccurred: data.lastOccurred,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    // Get recent executions with failed steps
    const recentExecutionsWithFailures = executions.slice(0, 10).map(e => {
      const failedSteps = allStepResults
        .filter(r => r.executionId === e.id && r.error && r.error.trim().length > 0)
        .map(r => ({
          stepId: r.stepId,
          action: r.action,
          error: r.error as string,
        }));

      return {
        id: e.id,
        status: e.status,
        startedAt: e.startedAt,
        completedAt: e.completedAt,
        totalDuration: e.totalDuration,
        failedSteps: failedSteps.length > 0 ? failedSteps : undefined,
      };
    });

    return {
      flowId,
      flowName: flow.name,
      totalExecutions: executions.length,
      successRate,
      failureRate,
      averageDuration,
      slowestStep,
      commonErrors,
      recentExecutions: recentExecutionsWithFailures,
      responseTimeTrends,
    };
  }

  async getAllFlowAnalytics(): Promise<FlowAnalytics[]> {
    const flows = Array.from(this.flows.values());
    const analytics: FlowAnalytics[] = [];
    
    for (const flow of flows) {
      const flowAnalytics = await this.getFlowAnalytics(flow.id);
      if (flowAnalytics) {
        analytics.push(flowAnalytics);
      }
    }

    return analytics;
  }

  // Alert config operations (stub implementations)
  async getAlertConfigs(flowId: string): Promise<any[]> {
    return Array.from(this.alertConfigs.values()).filter((c) => c.flowId === flowId);
  }

  async createAlertConfig(config: any): Promise<any> {
    const id = randomUUID();
    const now = new Date();
    const record: AlertConfigTable = {
      ...config,
      id,
      createdAt: now,
      updatedAt: now,
    };
    this.alertConfigs.set(id, record);
    return record;
  }

  async updateAlertConfig(id: string, updates: any): Promise<any | undefined> {
    const existing = this.alertConfigs.get(id);
    if (!existing) return undefined;

    const updated: AlertConfigTable = {
      ...existing,
      ...updates,
      updatedAt: new Date(),
    };
    this.alertConfigs.set(id, updated);
    return updated;
  }

  async deleteAlertConfig(id: string): Promise<boolean> {
    return this.alertConfigs.delete(id);
  }

  async getAlertHistory(configId?: string, limit?: number): Promise<any[]> {
    let entries = Array.from(this.alertHistory.values());
    if (configId) {
      entries = entries.filter((e) => e.configId === configId);
    }
    entries = entries.sort(
      (a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime(),
    );
    if (limit !== undefined) {
      entries = entries.slice(0, limit);
    }
    return entries;
  }

  async createAlertHistory(history: any): Promise<any> {
    const id = randomUUID();
    const record: AlertHistoryEntry = {
      ...history,
      id,
      sentAt: new Date(),
    };
    this.alertHistory.set(id, record);
    return record;
  }

  // Flow version operations (stub implementations)
  async getFlowVersions(flowId: string): Promise<any[]> {
    return [];
  }

  async getFlowVersion(flowId: string, version: number): Promise<any | undefined> {
    return undefined;
  }

  async compareFlowVersions(flowId: string, v1: number, v2: number): Promise<any | undefined> {
    return undefined;
  }
}

import { MongoStorage } from "./storage-mongodb";

// Use MongoDB storage by default, fallback to MemStorage if MONGODB_URI is not set
const useMongoDB = !!process.env.MONGODB_URI;

export const storage = useMongoDB ? new MongoStorage() : new MemStorage();
