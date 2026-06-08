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
import { FlowModel } from "./models/Flow";
import { ExecutionModel } from "./models/Execution";
import { StepResultModel } from "./models/StepResult";
import { AlertConfigModel } from "./models/AlertConfig";
import { AlertHistoryModel } from "./models/AlertHistory";
import { IStorage } from "./storage";

export class MongoStorage implements IStorage {
  // Flow operations
  async getFlows(): Promise<FlowWithStatus[]> {
    // Fetch all flows and last execution per flow in 2 queries (was N+1)
    const [flows, lastExecutionPerFlow] = await Promise.all([
      FlowModel.find().sort({ updatedAt: -1 }).lean(),
      ExecutionModel.aggregate([
        { $sort: { startedAt: -1 } },
        { $group: { _id: "$flowId", lastExecution: { $first: "$$ROOT" } } },
      ]),
    ]);

    const lastExecMap = new Map<string, any>(
      lastExecutionPerFlow.map((e: any) => [e._id, e.lastExecution])
    );

    return flows.map((flow) => {
      const lastExecution = lastExecMap.get(flow._id) ?? null;
      return {
        id: flow._id,
        name: flow.name,
        description: flow.description,
        type: flow.type as any,
        steps: flow.steps as FlowStepDefinition[],
        apiConfig: flow.apiConfig as any,
        isActive: flow.isActive,
        currentVersion: flow.currentVersion,
        browsers: flow.browsers as any,
        parallelEnabled: flow.parallelEnabled,
        scheduleIntervalMinutes: flow.scheduleIntervalMinutes,
                projectName: (flow as any).projectName || "Default",
        clientName: (flow as any).clientName || "Default Client",
        tags: (flow as any).tags || [],
        regions: (flow as any).regions || [],
        multiRegionEnabled: (flow as any).multiRegionEnabled ?? false,
        createdAt: flow.createdAt,
        updatedAt: flow.updatedAt,
        lastExecution: lastExecution
          ? {
              id: lastExecution._id,
              status: lastExecution.status as any,
              startedAt: lastExecution.startedAt,
              completedAt: lastExecution.completedAt,
              totalDuration: lastExecution.totalDuration,
            }
          : null,
      };
    });
  }

    async getFlow(id: string): Promise<Flow | undefined> {
    const flow = await FlowModel.findById(id).lean();
    if (!flow) return undefined;

    return {
      id: flow._id,
      name: flow.name,
      description: flow.description,
      type: flow.type as any,
      steps: flow.steps as FlowStepDefinition[],
      apiConfig: flow.apiConfig as any,
      isActive: flow.isActive,
      currentVersion: flow.currentVersion,
      browsers: flow.browsers as any,
      parallelEnabled: flow.parallelEnabled,
      scheduleIntervalMinutes: flow.scheduleIntervalMinutes,
      projectName: (flow as any).projectName || "Default",
      clientName: (flow as any).clientName || "Default Client",
      tags: (flow as any).tags || [],
      regions: (flow as any).regions || [],
      multiRegionEnabled: (flow as any).multiRegionEnabled ?? false,
      createdAt: flow.createdAt,
      updatedAt: flow.updatedAt,
    } as any;
  }

  async createFlow(insertFlow: InsertFlow): Promise<Flow> {
    const id = `flow_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const now = new Date();
    const browserList = insertFlow.browsers || (["chromium"] as const);
    const scheduleInterval =
      insertFlow.scheduleIntervalMinutes && insertFlow.scheduleIntervalMinutes > 0
        ? insertFlow.scheduleIntervalMinutes
        : null;

    const flow = new FlowModel({
      _id: id,
      name: insertFlow.name,
      description: insertFlow.description || null,
      type: insertFlow.type || "application",
      steps: insertFlow.steps || [],
      apiConfig: insertFlow.apiConfig || null,
      isActive: insertFlow.isActive ?? true,
      currentVersion: 1,
      browsers: browserList,
      parallelEnabled: insertFlow.parallelEnabled ?? false,
      scheduleIntervalMinutes: scheduleInterval,
            projectName: (insertFlow as any).projectName || "Default",
      clientName: (insertFlow as any).clientName || "Default Client",
      tags: (insertFlow as any).tags || [],
      regions: (insertFlow as any).regions || [],
      multiRegionEnabled: (insertFlow as any).multiRegionEnabled ?? false,
      createdAt: now,
      updatedAt: now,
    });

    await flow.save();

        return {
      id: flow._id,
      name: flow.name,
      description: flow.description,
      type: flow.type as any,
      steps: flow.steps as FlowStepDefinition[],
      apiConfig: flow.apiConfig as any,
      isActive: flow.isActive,
      currentVersion: flow.currentVersion,
      browsers: flow.browsers as any,
      parallelEnabled: flow.parallelEnabled,
      scheduleIntervalMinutes: flow.scheduleIntervalMinutes,
      projectName: flow.projectName,
      clientName: (flow as any).clientName,
      tags: flow.tags,
      regions: (flow as any).regions || [],
      multiRegionEnabled: (flow as any).multiRegionEnabled ?? false,
      createdAt: flow.createdAt,
      updatedAt: flow.updatedAt,
    } as any;
  }

  async updateFlow(id: string, updates: Partial<InsertFlow>): Promise<Flow | undefined> {
    const flow = await FlowModel.findById(id);
    if (!flow) return undefined;

    if (updates.name !== undefined) flow.name = updates.name;
    if (updates.description !== undefined) flow.description = updates.description;
    if (updates.steps !== undefined) flow.steps = updates.steps as any;
    if (updates.isActive !== undefined) flow.isActive = updates.isActive;
    if (updates.browsers !== undefined) flow.browsers = updates.browsers as any;
    if (updates.parallelEnabled !== undefined) flow.parallelEnabled = updates.parallelEnabled;
    if (updates.scheduleIntervalMinutes !== undefined) {
      flow.scheduleIntervalMinutes =
        updates.scheduleIntervalMinutes && updates.scheduleIntervalMinutes > 0
          ? updates.scheduleIntervalMinutes
          : null;
    }
        if ((updates as any).projectName !== undefined) (flow as any).projectName = (updates as any).projectName || "Default";
    if ((updates as any).tags !== undefined) (flow as any).tags = Array.isArray((updates as any).tags) ? (updates as any).tags : [];
    if ((updates as any).clientName !== undefined) (flow as any).clientName = (updates as any).clientName || "Default Client";
    if ((updates as any).regions !== undefined) (flow as any).regions = Array.isArray((updates as any).regions) ? (updates as any).regions : [];
    if ((updates as any).multiRegionEnabled !== undefined) (flow as any).multiRegionEnabled = (updates as any).multiRegionEnabled ?? false;
    flow.updatedAt = new Date();

    await flow.save();

        return {
      id: flow._id,
      name: flow.name,
      description: flow.description,
      type: flow.type as any,
      steps: flow.steps as FlowStepDefinition[],
      apiConfig: flow.apiConfig as any,
      isActive: flow.isActive,
      currentVersion: flow.currentVersion,
      browsers: flow.browsers as any,
      parallelEnabled: flow.parallelEnabled,
      scheduleIntervalMinutes: flow.scheduleIntervalMinutes,
      projectName: (flow as any).projectName || "Default",
      clientName: (flow as any).clientName || "Default Client",
      tags: (flow as any).tags || [],
      regions: (flow as any).regions || [],
      multiRegionEnabled: (flow as any).multiRegionEnabled ?? false,
      createdAt: flow.createdAt,
      updatedAt: flow.updatedAt,
    } as any;
  }

  async deleteFlow(id: string): Promise<boolean> {
    const result = await FlowModel.deleteOne({ _id: id });
    return result.deletedCount > 0;
  }

  async deleteFlowData(flowId: string): Promise<{ screenshotPaths: string[]; screenshotMetadata: any[] }> {
    const executions = await ExecutionModel.find({ flowId }).lean();
    const executionIds = executions.map(e => e._id);
    const screenshotPaths: string[] = [];
    const screenshotMetadata: any[] = [];

    if (executionIds.length > 0) {
      const stepResults = await StepResultModel.find({ executionId: { $in: executionIds } }).lean();
      for (const sr of stepResults) {
        if ((sr as any).screenshotPath) screenshotPaths.push((sr as any).screenshotPath);
        if ((sr as any).screenshotMetadata) screenshotMetadata.push((sr as any).screenshotMetadata);
      }
      await StepResultModel.deleteMany({ executionId: { $in: executionIds } });
      await ExecutionModel.deleteMany({ flowId });
    }

    return { screenshotPaths, screenshotMetadata };
  }

  async getActiveFlows(): Promise<Flow[]> {
    const flows = await FlowModel.find({ isActive: true }).lean();
    return flows.map((flow) => ({
      id: flow._id,
      name: flow.name,
      description: flow.description,
      type: flow.type as any,
      steps: flow.steps as FlowStepDefinition[],
      apiConfig: flow.apiConfig as any,
      isActive: flow.isActive,
      currentVersion: flow.currentVersion,
      browsers: flow.browsers as any,
      parallelEnabled: flow.parallelEnabled,
      scheduleIntervalMinutes: flow.scheduleIntervalMinutes,
            projectName: (flow as any).projectName || "Default",
      clientName: (flow as any).clientName || "Default Client",
      tags: (flow as any).tags || [],
      regions: (flow as any).regions || [],
      multiRegionEnabled: (flow as any).multiRegionEnabled ?? false,
      createdAt: flow.createdAt,
      updatedAt: flow.updatedAt,
    })) as any[];
  }

  // Execution operations
  async getExecutions(flowId?: string): Promise<Execution[]> {
    const query = flowId ? { flowId } : {};
    const executions = await ExecutionModel.find(query)
      .sort({ startedAt: -1 })
      .limit(200)   // safety cap — callers only ever need recent records
      .lean();

    return executions.map((exec) => ({
      id: exec._id,
      flowId: exec.flowId,
      flowVersion: exec.flowVersion,
      status: exec.status as any,
      startedAt: exec.startedAt,
      completedAt: exec.completedAt,
      totalDuration: exec.totalDuration,
      error: exec.error,
    }));
  }

  async getExecution(id: string): Promise<Execution | undefined> {
    const execution = await ExecutionModel.findById(id).lean();
    if (!execution) return undefined;

    return {
      id: execution._id,
      flowId: execution.flowId,
      flowVersion: execution.flowVersion,
      status: execution.status as any,
      startedAt: execution.startedAt,
      completedAt: execution.completedAt,
      totalDuration: execution.totalDuration,
      error: execution.error,
    };
  }

  async createExecution(insertExecution: InsertExecution): Promise<Execution> {
    const id = `exec_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const execution = new ExecutionModel({
      _id: id,
      flowId: insertExecution.flowId,
      flowVersion: 1,
      status: insertExecution.status || "pending",
      startedAt: new Date(),
      completedAt: insertExecution.completedAt || null,
      totalDuration: insertExecution.totalDuration || null,
      error: insertExecution.error || null,
    });

    await execution.save();

    return {
      id: execution._id,
      flowId: execution.flowId,
      flowVersion: execution.flowVersion,
      status: execution.status as any,
      startedAt: execution.startedAt,
      completedAt: execution.completedAt,
      totalDuration: execution.totalDuration,
      error: execution.error,
    };
  }

  async updateExecution(id: string, updates: Partial<Execution>): Promise<Execution | undefined> {
    const execution = await ExecutionModel.findById(id);
    if (!execution) return undefined;

    if (updates.status !== undefined) execution.status = updates.status as any;
    if (updates.completedAt !== undefined) execution.completedAt = updates.completedAt;
    if (updates.totalDuration !== undefined) execution.totalDuration = updates.totalDuration;
    if (updates.error !== undefined) execution.error = updates.error;

    await execution.save();

    return {
      id: execution._id,
      flowId: execution.flowId,
      flowVersion: execution.flowVersion,
      status: execution.status as any,
      startedAt: execution.startedAt,
      completedAt: execution.completedAt,
      totalDuration: execution.totalDuration,
      error: execution.error,
    };
  }

  async deleteExecution(id: string): Promise<{ screenshotPaths: string[]; screenshotMetadata: any[] }> {
    const screenshotPaths: string[] = [];
    const screenshotMetadata: any[] = [];
    const stepResults = await StepResultModel.find(
      { executionId: id },
      { screenshotPath: 1, screenshotMetadata: 1 }
    ).lean();
    for (const sr of stepResults) {
      if ((sr as any).screenshotPath) screenshotPaths.push((sr as any).screenshotPath);
      if ((sr as any).screenshotMetadata) screenshotMetadata.push((sr as any).screenshotMetadata);
    }
    await StepResultModel.deleteMany({ executionId: id });
    await ExecutionModel.deleteOne({ _id: id });
    return { screenshotPaths, screenshotMetadata };
  }

  async cleanupOldExecutions(cutoffDate: Date): Promise<{ executionsDeleted: number; screenshotPaths: string[]; screenshotMetadata: any[] }> {
    const oldExecutions = await ExecutionModel.find(
      { startedAt: { $lt: cutoffDate } },
      { _id: 1 }
    ).lean();

    if (oldExecutions.length === 0) {
      return { executionsDeleted: 0, screenshotPaths: [], screenshotMetadata: [] };
    }

    const oldExecutionIds = oldExecutions.map(e => e._id);
    const screenshotPaths: string[] = [];
    const screenshotMetadata: any[] = [];

    // Single batch query for all step results — no N+1
    const stepResults = await StepResultModel.find(
      { executionId: { $in: oldExecutionIds } },
      { screenshotPath: 1, screenshotMetadata: 1 }
    ).lean();

    for (const sr of stepResults) {
      if ((sr as any).screenshotPath) screenshotPaths.push((sr as any).screenshotPath);
      if ((sr as any).screenshotMetadata) screenshotMetadata.push((sr as any).screenshotMetadata);
    }

    // Bulk delete from MongoDB
    await StepResultModel.deleteMany({ executionId: { $in: oldExecutionIds } });
    await ExecutionModel.deleteMany({ _id: { $in: oldExecutionIds } });

    return { executionsDeleted: oldExecutionIds.length, screenshotPaths, screenshotMetadata };
  }

  async getExecutionsWithResultsPaged(
    flowId: string,
    page: number,
    pageSize: number
  ): Promise<{ data: ExecutionWithMetadata[]; total: number; page: number; pageSize: number }> {
    // Run flow lookup, total count, and paginated executions in parallel
    const [flow, total, executions] = await Promise.all([
      FlowModel.findOne({ _id: flowId }, { type: 1 }).lean(),
      ExecutionModel.countDocuments({ flowId }),
      ExecutionModel.find(
        { flowId },
        {
          _id: 1, flowId: 1, flowVersion: 1, status: 1, startedAt: 1,
          completedAt: 1, totalDuration: 1, error: 1, region: 1, source: 1,
        }
      )
        .sort({ startedAt: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean(),
    ]);

    const flowType = (flow as any)?.type || "application";
    const executionIds = executions.map((e) => e._id);

    // Fetch step results for the page in one query — project only fields the UI needs
    const allStepResults = await StepResultModel.find(
      { executionId: { $in: executionIds } },
      {
        _id: 1, executionId: 1, stepId: 1, stepIndex: 1, action: 1, status: 1,
        startedAt: 1, completedAt: 1, responseTime: 1, httpStatus: 1,
        pageUrl: 1, screenshotPath: 1, screenshotMetadata: 1, error: 1,
        selector: 1, value: 1, url: 1, requestMethod: 1, requestHeaders: 1,
        requestBody: 1, responseHeaders: 1, responseBody: 1, responseSize: 1,
        assertionResults: 1, assetTimings: 1, consoleLogs: 1, failedRequests: 1,
      }
    )
      .sort({ stepIndex: 1 })
      .lean();

    const stepResultsByExec = new Map<string, typeof allStepResults>();
    for (const sr of allStepResults) {
      const arr = stepResultsByExec.get(sr.executionId) ?? [];
      arr.push(sr);
      stepResultsByExec.set(sr.executionId, arr);
    }

    const executionsWithResults = executions.map((execution) => {
      const stepResults = stepResultsByExec.get(execution._id) ?? [];
      return {
        id: execution._id, flowId: execution.flowId, flowVersion: execution.flowVersion,
        status: execution.status as any, startedAt: execution.startedAt,
        completedAt: execution.completedAt, totalDuration: execution.totalDuration,
        error: execution.error, flowType,
        region: (execution as any).region ?? null,
        source: (execution as any).source ?? "local",
        stepResults: stepResults.map((sr) => ({
          id: sr._id, executionId: sr.executionId, stepId: sr.stepId, stepIndex: sr.stepIndex,
          action: sr.action, status: sr.status as any, startedAt: sr.startedAt,
          completedAt: sr.completedAt, responseTime: sr.responseTime, httpStatus: sr.httpStatus,
          pageUrl: sr.pageUrl, screenshotPath: sr.screenshotPath,
          screenshotMetadata: sr.screenshotMetadata as any, error: sr.error,
          selector: sr.selector, value: sr.value, url: sr.url,
          requestMethod: sr.requestMethod, requestHeaders: sr.requestHeaders as any,
          requestBody: sr.requestBody, responseHeaders: sr.responseHeaders as any,
          responseBody: sr.responseBody, responseSize: sr.responseSize,
          assertionResults: sr.assertionResults as any,
          assets: sr.assetTimings as any, consoleLogs: sr.consoleLogs as any,
          failedAssets: sr.failedRequests as any,
        })),
      };
    });

    return { data: executionsWithResults as any, total, page, pageSize };
  }

  async getExecutionsWithResults(flowId: string): Promise<ExecutionWithMetadata[]> {
    // First get the flow to get its type
    const flow = await FlowModel.findOne({ _id: flowId }).lean();
    const flowType = flow?.type || "application";

    const executions = await ExecutionModel.find({ flowId })
      .sort({ startedAt: -1 })
      .limit(20)
      .lean();

    // Fetch all step results for all executions in a single query (was N+1)
    const executionIds = executions.map((e) => e._id);
    const allStepResults = await StepResultModel.find({ executionId: { $in: executionIds } })
      .sort({ stepIndex: 1 })
      .lean();
    const stepResultsByExec = new Map<string, typeof allStepResults>();
    for (const sr of allStepResults) {
      const arr = stepResultsByExec.get(sr.executionId) ?? [];
      arr.push(sr);
      stepResultsByExec.set(sr.executionId, arr);
    }

    const executionsWithResults = [];

    for (const execution of executions) {
      const stepResults = stepResultsByExec.get(execution._id) ?? [];

            executionsWithResults.push({
        id: execution._id,
        flowId: execution.flowId,
        flowVersion: execution.flowVersion,
        status: execution.status as any,
        startedAt: execution.startedAt,
        completedAt: execution.completedAt,
        totalDuration: execution.totalDuration,
        error: execution.error,
        flowType,
        region: (execution as any).region ?? null,
        source: (execution as any).source ?? 'local',
        stepResults: stepResults.map((sr) => ({
          id: sr._id,
          executionId: sr.executionId,
          stepId: sr.stepId,
          stepIndex: sr.stepIndex,
          action: sr.action,
          status: sr.status as any,
          startedAt: sr.startedAt,
          completedAt: sr.completedAt,
          responseTime: sr.responseTime,
          httpStatus: sr.httpStatus,
          pageUrl: sr.pageUrl,
          screenshotPath: sr.screenshotPath,
          screenshotMetadata: sr.screenshotMetadata as any,
          error: sr.error,
          selector: sr.selector,
          value: sr.value,
          url: sr.url,
          // API flow specific fields
          requestMethod: sr.requestMethod,
          requestHeaders: sr.requestHeaders as any,
          requestBody: sr.requestBody,
          responseHeaders: sr.responseHeaders as any,
          responseBody: sr.responseBody,
          responseSize: sr.responseSize,
          assertionResults: sr.assertionResults as any,
          // Application flow specific fields
          assets: sr.assetTimings as any,
          consoleLogs: sr.consoleLogs as any,
          failedAssets: sr.failedRequests as any,
        })),
      });
    }

    return executionsWithResults as any;
  }

  // Step result operations
  async getStepResults(executionId: string): Promise<StepResult[]> {
    const results = await StepResultModel.find({ executionId })
      .sort({ stepIndex: 1 })
      .lean();

    return results.map((result) => ({
      id: result._id,
      executionId: result.executionId,
      stepId: result.stepId,
      stepIndex: result.stepIndex,
      action: result.action,
      status: result.status as any,
      startedAt: result.startedAt,
      completedAt: result.completedAt,
      responseTime: result.responseTime,
      httpStatus: result.httpStatus,
      error: result.error,
      // Application flow fields
      pageUrl: result.pageUrl,
      screenshotPath: result.screenshotPath,
      screenshotMetadata: result.screenshotMetadata as any,
      selector: result.selector,
      value: result.value,
      url: result.url,
      assets: result.assetTimings as any,
      failedAssets: result.failedRequests as any,
      consoleLogs: result.consoleLogs as any,
      // API flow fields
      requestMethod: result.requestMethod,
      requestHeaders: result.requestHeaders as any,
      requestBody: result.requestBody,
      responseHeaders: result.responseHeaders as any,
      responseBody: result.responseBody,
      responseSize: result.responseSize,
      assertionResults: result.assertionResults as any,
    }));
  }

  async createStepResult(insertResult: InsertStepResult): Promise<StepResult> {
    const id = `step_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const result = new StepResultModel({
      _id: id,
      executionId: insertResult.executionId,
      stepId: insertResult.stepId,
      stepIndex: insertResult.stepIndex,
      action: insertResult.action,
      status: insertResult.status || "pending",
      startedAt: new Date(),
      completedAt: insertResult.completedAt || null,
      responseTime: insertResult.responseTime || null,
      httpStatus: insertResult.httpStatus || null,
      error: insertResult.error || null,
      // Application flow fields
      pageUrl: insertResult.pageUrl || null,
      screenshotPath: insertResult.screenshotPath || null,
      screenshotMetadata: (insertResult as any).screenshotMetadata || null,
      selector: insertResult.selector || null,
      value: insertResult.value || null,
      url: insertResult.url || null,
      assetTimings: (insertResult as any).assets ?? null,
      consoleLogs: (insertResult as any).consoleLogs ?? null,
      failedRequests: (insertResult as any).failedAssets ?? null,
      // API flow fields
      requestMethod: (insertResult as any).requestMethod || null,
      requestHeaders: (insertResult as any).requestHeaders || null,
      requestBody: (insertResult as any).requestBody || null,
      responseHeaders: (insertResult as any).responseHeaders || null,
      responseBody: (insertResult as any).responseBody || null,
      responseSize: (insertResult as any).responseSize || null,
      assertionResults: (insertResult as any).assertionResults || [],
    });

    await result.save();

    return {
      id: result._id,
      executionId: result.executionId,
      stepId: result.stepId,
      stepIndex: result.stepIndex,
      action: result.action,
      status: result.status as any,
      startedAt: result.startedAt,
      completedAt: result.completedAt,
      responseTime: result.responseTime,
      httpStatus: result.httpStatus,
      error: result.error,
      // Application flow fields
      pageUrl: result.pageUrl,
      screenshotPath: result.screenshotPath,
      screenshotMetadata: result.screenshotMetadata as any,
      selector: result.selector,
      value: result.value,
      url: result.url,
      assets: result.assetTimings as any,
      failedAssets: result.failedRequests as any,
      consoleLogs: result.consoleLogs as any,
      // API flow fields
      requestMethod: result.requestMethod,
      requestHeaders: result.requestHeaders as any,
      requestBody: result.requestBody,
      responseHeaders: result.responseHeaders as any,
      responseBody: result.responseBody,
      responseSize: result.responseSize,
      assertionResults: result.assertionResults as any,
    };
  }

  async updateStepResult(id: string, updates: Partial<StepResult>): Promise<StepResult | undefined> {
    const result = await StepResultModel.findById(id);
    if (!result) return undefined;

    Object.assign(result, updates);
    await result.save();

    return {
      id: result._id,
      executionId: result.executionId,
      stepId: result.stepId,
      stepIndex: result.stepIndex,
      action: result.action,
      status: result.status as any,
      startedAt: result.startedAt,
      completedAt: result.completedAt,
      responseTime: result.responseTime,
      httpStatus: result.httpStatus,
      pageUrl: result.pageUrl,
      screenshotPath: result.screenshotPath,
      error: result.error,
      selector: result.selector,
      value: result.value,
      url: result.url,
            assets: result.assetTimings as any,
      failedAssets: result.failedRequests as any,
      consoleLogs: result.consoleLogs as any,
      requestMethod: result.requestMethod,
      requestHeaders: result.requestHeaders as any,
      requestBody: result.requestBody,
      responseHeaders: result.responseHeaders as any,
      responseBody: result.responseBody,
      responseSize: result.responseSize,
            assertionResults: result.assertionResults as any,
      screenshotMetadata: result.screenshotMetadata as any,
    };
  }

  // Analytics
  async getDashboardSummary(): Promise<DashboardSummary> {
    // All aggregations run in parallel — no full collection scans in JS
    const [flowCountStats, execStatusStats, avgDurationResult, lastExecution, recentFailedExecs] =
      await Promise.all([
        FlowModel.aggregate([{ $group: { _id: "$isActive", count: { $sum: 1 } } }]),
        ExecutionModel.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
        ExecutionModel.aggregate([
          { $match: { totalDuration: { $ne: null } } },
          { $group: { _id: null, avg: { $avg: "$totalDuration" } } },
        ]),
        ExecutionModel.findOne().sort({ startedAt: -1 }).lean(),
        ExecutionModel.find({ status: "failed" }).sort({ startedAt: -1 }).limit(5).lean(),
      ]);

    let totalFlows = 0, activeFlows = 0;
    for (const g of flowCountStats) {
      totalFlows += g.count;
      if (g._id === true) activeFlows = g.count;
    }

    let totalExecutions = 0, successCount = 0, failedCount = 0;
    for (const g of execStatusStats) {
      totalExecutions += g.count;
      if (g._id === "success") successCount = g.count;
      if (g._id === "failed") failedCount = g.count;
    }

    const successRate = totalExecutions > 0 ? (successCount / totalExecutions) * 100 : 0;
    const failureRate = totalExecutions > 0 ? (failedCount / totalExecutions) * 100 : 0;
    const averageResponseTime = avgDurationResult[0]?.avg ?? 0;

    // Look up flow names only for the 5 recent failures (targeted query)
    const failedFlowIds = [...new Set(recentFailedExecs.map((e) => e.flowId))];
    const failedFlows = await FlowModel.find({ _id: { $in: failedFlowIds } })
      .select("name")
      .lean();
    const flowNameMap = new Map(failedFlows.map((f) => [f._id, f.name]));

    const recentErrors = recentFailedExecs.map((e) => ({
      flowName: flowNameMap.get(e.flowId) || "Unknown Flow",
      error: e.error || "Unknown error",
      timestamp: e.startedAt,
    }));

    return {
      totalFlows,
      activeFlows,
      totalExecutions,
      successRate,
      failureRate,
      averageResponseTime,
      lastExecutionTime: lastExecution?.startedAt || null,
      recentErrors,
    };
  }

  async getFlowAnalytics(flowId: string): Promise<FlowAnalytics | undefined> {
    const flow = await FlowModel.findById(flowId).lean();
    if (!flow) return undefined;

    // Cap at 100 most recent executions — prevents unbounded scans as data grows
    const executions = await ExecutionModel.find({ flowId })
      .sort({ startedAt: -1 })
      .limit(100)
      .lean();

    const total = executions.length;
    const successCount = executions.filter((e) => e.status === "success").length;
    const failedCount = executions.filter((e) => e.status === "failed").length;
    const successRate = total > 0 ? (successCount / total) * 100 : 0;
    const failureRate = total > 0 ? (failedCount / total) * 100 : 0;

    const durations = executions.filter((e) => e.totalDuration).map((e) => e.totalDuration as number);
    const averageDuration =
      durations.length > 0 ? durations.reduce((a, b) => a + b, 0) / durations.length : 0;

    const executionIds = executions.map((e) => e._id);

    // Run step stats + trend + recent-failure queries in parallel via aggregation pipelines
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [slowestStepResult, errorStats, trendStats, failedStepResults] = await Promise.all([
      // Slowest step by average response time — server-side aggregation, no JS loops
      StepResultModel.aggregate([
        { $match: { executionId: { $in: executionIds }, responseTime: { $ne: null } } },
        {
          $group: {
            _id: "$stepId",
            avgResponseTime: { $avg: "$responseTime" },
            action: { $first: "$action" },
          },
        },
        { $sort: { avgResponseTime: -1 } },
        { $limit: 1 },
      ]),
      // Top 5 most common errors — server-side aggregation
      StepResultModel.aggregate([
        { $match: { executionId: { $in: executionIds }, error: { $nin: [null, ""] } } },
        {
          $group: {
            _id: "$error",
            count: { $sum: 1 },
            lastOccurred: { $max: "$startedAt" },
          },
        },
        { $sort: { count: -1 } },
        { $limit: 5 },
      ]),
      // Response time trend (last 7 days) — server-side group by date
      ExecutionModel.aggregate([
        { $match: { flowId, startedAt: { $gte: sevenDaysAgo }, totalDuration: { $ne: null } } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$startedAt" } },
            total: { $sum: "$totalDuration" },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      // Failed steps for most recent 10 executions only — targeted query
      StepResultModel.find({
        executionId: { $in: executions.slice(0, 10).map((e) => e._id) },
        error: { $nin: [null, ""] },
      })
        .select("executionId stepId action error")
        .lean(),
    ]);

    const slowestStep =
      slowestStepResult.length > 0
        ? {
            stepId: slowestStepResult[0]._id,
            action: slowestStepResult[0].action,
            averageResponseTime: slowestStepResult[0].avgResponseTime,
          }
        : null;

    const commonErrors = errorStats.map((e: any) => ({
      error: e._id,
      count: e.count,
      lastOccurred: e.lastOccurred,
    }));

    const responseTimeTrends = trendStats.map((t: any) => ({
      date: t._id,
      averageDuration: t.total / t.count,
    }));

    // Group failed steps by executionId in memory (small set — max 10 executions)
    const failedByExec = new Map<string, { stepId: string; action: string; error: string }[]>();
    for (const sr of failedStepResults) {
      const arr = failedByExec.get(sr.executionId) ?? [];
      arr.push({ stepId: sr.stepId, action: sr.action, error: sr.error as string });
      failedByExec.set(sr.executionId, arr);
    }

    const recentExecutionsWithFailures = executions.slice(0, 10).map((e) => ({
      id: e._id,
      status: e.status as any,
      startedAt: e.startedAt,
      completedAt: e.completedAt,
      totalDuration: e.totalDuration,
      failedSteps: failedByExec.get(e._id) || undefined,
    }));

    return {
      flowId,
      flowName: flow.name,
      totalExecutions: total,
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
    const flows = await FlowModel.find().lean();
    // Run all flow analytics in parallel instead of sequentially
    const results = await Promise.all(flows.map((flow) => this.getFlowAnalytics(flow._id)));
    return results.filter(Boolean) as FlowAnalytics[];
  }

  // Alert config operations
  async getAlertConfigs(flowId: string): Promise<any[]> {
    const configs = await AlertConfigModel.find({ flowId }).lean();
    return configs.map((c) => ({
      id: c._id,
      flowId: c.flowId,
      enabled: c.enabled,
      type: c.type,
      recipient: c.recipient,
      executionFailed: c.executionFailed,
      slaBreach: c.slaBreach,
      slaBudgetMs: c.slaBudgetMs,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }));
  }

  async createAlertConfig(config: any): Promise<any> {
    const id = `alert_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const now = new Date();
    const record = new AlertConfigModel({
      _id: id,
      flowId: config.flowId,
      enabled: config.enabled ?? true,
      type: config.type,
      recipient: config.recipient,
      executionFailed: config.executionFailed ?? false,
      slaBreach: config.slaBreach ?? false,
      slaBudgetMs: config.slaBudgetMs ?? null,
      createdAt: now,
      updatedAt: now,
    });

    await record.save();

    return {
      id: record._id,
      flowId: record.flowId,
      enabled: record.enabled,
      type: record.type,
      recipient: record.recipient,
      executionFailed: record.executionFailed,
      slaBreach: record.slaBreach,
      slaBudgetMs: record.slaBudgetMs,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  async updateAlertConfig(id: string, updates: any): Promise<any | undefined> {
    const existing = await AlertConfigModel.findById(id);
    if (!existing) return undefined;

    Object.assign(existing, updates);
    existing.updatedAt = new Date();
    await existing.save();

    return {
      id: existing._id,
      flowId: existing.flowId,
      enabled: existing.enabled,
      type: existing.type,
      recipient: existing.recipient,
      executionFailed: existing.executionFailed,
      slaBreach: existing.slaBreach,
      slaBudgetMs: existing.slaBudgetMs,
      createdAt: existing.createdAt,
      updatedAt: existing.updatedAt,
    };
  }

  async deleteAlertConfig(id: string): Promise<boolean> {
    const result = await AlertConfigModel.deleteOne({ _id: id });
    return result.deletedCount > 0;
  }

  async getAlertHistory(configId?: string, limit?: number): Promise<any[]> {
    const query = configId ? { configId } : {};
    let queryBuilder = AlertHistoryModel.find(query).sort({ sentAt: -1 });
    if (limit !== undefined) {
      queryBuilder = queryBuilder.limit(limit);
    }
    const entries = await queryBuilder.lean();

    return entries.map((e) => ({
      id: e._id,
      configId: e.configId,
      executionId: e.executionId,
      alertType: e.alertType,
      sentAt: e.sentAt,
      recipient: e.recipient,
      message: e.message,
    }));
  }

  async createAlertHistory(history: any): Promise<any> {
    const id = `hist_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const record = new AlertHistoryModel({
      _id: id,
      configId: history.configId,
      executionId: history.executionId,
      alertType: history.alertType,
      sentAt: new Date(),
      recipient: history.recipient,
      message: history.message,
    });

    await record.save();

    return {
      id: record._id,
      configId: record.configId,
      executionId: record.executionId,
      alertType: record.alertType,
      sentAt: record.sentAt,
      recipient: record.recipient,
      message: record.message,
    };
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

