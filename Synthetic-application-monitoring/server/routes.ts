import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { runFlow, runAllActiveFlows } from "./runner";
import { isSchedulerPaused, pauseScheduler, resumeScheduler } from "./scheduler";
import { flowRecorder } from "./recorder";
import { extensionRecorder, type ExtensionStep, type ExtensionCredentialMapping } from "./extension-recorder";
import { vault, type InsertCredential } from "./vault";
import { FlowModel } from "./models/Flow";
import { Client } from "./models/Client";
import { BatchMonitor } from "./models/BatchMonitor";
import { SqlJobMonitor } from "./models/SqlJobMonitor";
import { getMinIOClient, isMinIOConfigured } from "./storage/minio-client";
import { retentionPolicy } from "./retention";
import { generateRecommendations } from "./recommendations";
import { executionProgressEmitter, getProgressHistory } from "./execution-events";
import { insertFlowSchema, insertAlertConfigSchema } from "@shared/schema";
import { sendTestFlowAlert } from "./batch-alerter.js";
import { LogAlertRuleModel } from "./models/LogAlertRule.js";
import * as path from "path";
import * as fs from "fs";

const SCREENSHOTS_DIR = path.join(process.cwd(), "screenshots");

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  
  // ============ Flow Routes ============
  
  // Get all flows with status
  app.get("/api/flows", async (req, res) => {
    try {
      const flows = await storage.getFlows();
      res.json(flows);
    } catch (error) {
      console.error("Error fetching flows:", error);
      res.status(500).json({ error: "Failed to fetch flows" });
    }
  });

  // Get single flow
  app.get("/api/flows/:id", async (req, res) => {
    try {
      const flow = await storage.getFlow(req.params.id);
      if (!flow) {
        return res.status(404).json({ error: "Flow not found" });
      }
      res.json(flow);
    } catch (error) {
      console.error("Error fetching flow:", error);
      res.status(500).json({ error: "Failed to fetch flow" });
    }
  });

  // Create flow
  app.post("/api/flows", async (req, res) => {
    try {
      const parsed = insertFlowSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ 
          error: "Invalid flow data", 
          details: parsed.error.errors 
        });
      }

      const flow = await storage.createFlow(parsed.data);
      res.status(201).json(flow);
    } catch (error) {
      console.error("Error creating flow:", error);
      res.status(500).json({ error: "Failed to create flow" });
    }
  });

  // Update flow
  app.patch("/api/flows/:id", async (req, res) => {
    try {
      // Validate update data - allow partial updates
      const allowedFields = ["name", "description", "steps", "apiConfig", "isActive", "type", "browsers", "parallelEnabled", "scheduleIntervalMinutes", "projectName", "clientName", "tags", "regions", "multiRegionEnabled"];
      const updates: Record<string, unknown> = {};
      
      for (const field of allowedFields) {
        if (field in req.body) {
          updates[field] = req.body[field];
        }
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: "No valid fields to update" });
      }

      // Validate flow type consistency
      if (updates.type) {
        const existingFlow = await storage.getFlow(req.params.id);
        if (existingFlow && existingFlow.type !== updates.type) {
          return res.status(400).json({ 
            error: "Cannot change flow type after creation" 
          });
        }
      }

      const flow = await storage.updateFlow(req.params.id, updates);
      if (!flow) {
        return res.status(404).json({ error: "Flow not found" });
      }
      res.json(flow);
    } catch (error) {
      console.error("Error updating flow:", error);
      res.status(500).json({ error: "Failed to update flow" });
    }
  });

  // Delete flow (optionally with all screenshots and execution history)
  app.delete("/api/flows/:id", async (req, res) => {
    try {
      const flowId = req.params.id;
      const deleteData = req.query.deleteData === "true";

      if (deleteData) {
        const { screenshotPaths, screenshotMetadata } = await storage.deleteFlowData(flowId);

        // Delete local screenshot files
        for (const screenshotPath of screenshotPaths) {
          const filepath = path.join(SCREENSHOTS_DIR, screenshotPath);
          try {
            if (fs.existsSync(filepath)) {
              fs.unlinkSync(filepath);
              console.log(`[Routes] Deleted local screenshot: ${filepath}`);
            }
          } catch (err) {
            console.error(`[Routes] Failed to delete local screenshot: ${filepath}`, err);
          }
        }

        // Delete MinIO screenshots
        if (isMinIOConfigured() && screenshotMetadata.length > 0) {
          const minioClient = getMinIOClient();
          for (const meta of screenshotMetadata) {
            try {
              await minioClient.deleteScreenshot(meta.key);
              console.log(`[Routes] Deleted MinIO screenshot: ${meta.key}`);
            } catch (err) {
              console.error(`[Routes] Failed to delete MinIO screenshot: ${meta.key}`, err);
            }
          }
        }

        console.log(
          `[Routes] Flow ${flowId} data deleted: ${screenshotPaths.length} local + ${screenshotMetadata.length} MinIO screenshots`
        );
      }

      const deleted = await storage.deleteFlow(flowId);
      if (!deleted) {
        return res.status(404).json({ error: "Flow not found" });
      }
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting flow:", error);
      res.status(500).json({ error: "Failed to delete flow" });
    }
  });

  // Get executions for a flow (supports ?page=N&pageSize=N for pagination)
  app.get("/api/flows/:id/executions", async (req, res) => {
    try {
      const pageParam = req.query.page;
      const pageSizeParam = req.query.pageSize;
      if (pageParam !== undefined || pageSizeParam !== undefined) {
        // Paginated mode
        const page = Math.max(1, parseInt(pageParam as string) || 1);
        const pageSize = Math.min(100, Math.max(1, parseInt(pageSizeParam as string) || 25));
        const result = await (storage as any).getExecutionsWithResultsPaged(req.params.id, page, pageSize);
        return res.json(result);
      }
      // Legacy: return flat array (keeps existing callers working)
      const executions = await storage.getExecutionsWithResults(req.params.id);
      res.json(executions);
    } catch (error) {
      console.error("Error fetching executions:", error);
      res.status(500).json({ error: "Failed to fetch executions" });
    }
  });

  // Get step results for an execution
  app.get("/api/executions/:id/steps", async (req, res) => {
    try {
      const stepResults = await storage.getStepResults(req.params.id);
      res.json(stepResults);
    } catch (error) {
      console.error("Error fetching step results:", error);
      res.status(500).json({ error: "Failed to fetch step results" });
    }
  });

  // Debug endpoint to check step result data
  app.get("/api/debug/executions/:id/steps", async (req, res) => {
    try {
      const stepResults = await storage.getStepResults(req.params.id);
      // Return full data including metadata for debugging
      const debugData = stepResults.map(sr => ({
        id: sr.id,
        stepIndex: sr.stepIndex,
        action: sr.action,
        hasScreenshotPath: !!sr.screenshotPath,
        screenshotPath: sr.screenshotPath,
        hasScreenshotMetadata: !!sr.screenshotMetadata,
        screenshotMetadata: sr.screenshotMetadata,
      }));
      res.json(debugData);
    } catch (error) {
      console.error("Error fetching step results:", error);
      res.status(500).json({ error: "Failed to fetch step results" });
    }
  });

  // Delete a single execution and its screenshots
  app.delete("/api/executions/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const execution = await storage.getExecution(id);
      if (!execution) {
        return res.status(404).json({ error: "Execution not found" });
      }

      const { screenshotPaths, screenshotMetadata } = await storage.deleteExecution(id);

      // Delete local screenshot files
      for (const screenshotPath of screenshotPaths) {
        const filepath = path.join(SCREENSHOTS_DIR, screenshotPath);
        try {
          if (fs.existsSync(filepath)) {
            fs.unlinkSync(filepath);
          }
        } catch (err) {
          console.error(`[Routes] Failed to delete local screenshot: ${filepath}`, err);
        }
      }

      // Delete Azure Blob screenshots
      if (isMinIOConfigured() && screenshotMetadata.length > 0) {
        const azureClient = getMinIOClient();
        for (const meta of screenshotMetadata) {
          try {
            await azureClient.deleteScreenshot(meta.key);
          } catch (err) {
            console.error(`[Azure Storage] Failed to delete screenshot: ${meta.key}`, err);
          }
        }
      }

      console.log(
        `[Routes] Execution ${id} deleted: ${screenshotPaths.length} local + ${screenshotMetadata.length} Azure Blob screenshots removed`
      );
      res.json({ success: true, screenshotsDeleted: screenshotPaths.length + screenshotMetadata.length });
    } catch (error) {
      console.error("Error deleting execution:", error);
      res.status(500).json({ error: "Failed to delete execution" });
    }
  });

  // ============ Flow Recording Routes ============

  // ============ Extension Ping ============

  // Health-check endpoint used by the Chrome extension popup
  app.get("/api/extension/ping", (_req, res) => {
    res.json({ ok: true, version: "1.0.0", timestamp: Date.now() });
  });

  // ============ Recording Routes (dual-mode: Playwright + Chrome Extension) ============

  // Start recording a new flow
  app.post("/api/flows/record/start", async (req, res) => {
    try {
      const { startUrl, name, clientName, projectName } = req.body;

      // ── Extension mode: no startUrl provided, just a flow name ──────────
      if (!startUrl && name) {
        const extSession = extensionRecorder.startSession(
          name as string,
          clientName as string | undefined,
          projectName as string | undefined
        );
        return res.json({
          message: "Recording started",
          sessionId: extSession.id,
          startedAt: extSession.startedAt,
          stepsRecorded: 0,
        });
      }

      // ── Playwright mode: requires startUrl ───────────────────────────────
      if (!startUrl || typeof startUrl !== "string" || !startUrl.trim()) {
        return res.status(400).json({ error: "startUrl is required to start recording" });
      }

      // Check if already recording
      const session = flowRecorder.getRecordingSession();
      if (session && session.isRecording) {
        return res.status(400).json({
          error: "Already recording",
          sessionId: session.id
        });
      }

      const recordingSession = await flowRecorder.startRecording(startUrl);
      res.json({
        message: "Recording started",
        sessionId: recordingSession.id,
        startedAt: recordingSession.startTime,
        stepsRecorded: recordingSession.recordedSteps.length,
      });
    } catch (error) {
      console.error("Error starting recording:", error);
      res.status(500).json({ error: "Failed to start recording" });
    }
  });

  // Get current recording session
  app.get("/api/flows/record/session", async (req, res) => {
    try {
      // Extension session takes priority if active
      const extSession = extensionRecorder.getSession();
      if (extSession) {
        return res.json({
          sessionId: extSession.id,
          isRecording: extSession.isRecording,
          stepsRecorded: extSession.steps.length,
          steps: extSession.steps,
        });
      }

      const session = flowRecorder.getRecordingSession();
      if (!session) {
        return res.status(404).json({ error: "No active recording session" });
      }

      res.json({
        sessionId: session.id,
        isRecording: session.isRecording,
        stepsRecorded: session.recordedSteps.length,
        steps: session.recordedSteps,
      });
    } catch (error) {
      console.error("Error fetching recording session:", error);
      res.status(500).json({ error: "Failed to fetch recording session" });
    }
  });

  // Record a user action during flow recording
  app.post("/api/flows/record/action", async (req, res) => {
    try {
      // ── Extension mode ────────────────────────────────────────────────────
      const extSession = extensionRecorder.getSession();
      if (extSession && extSession.isRecording) {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { sessionId: _sid, ...step } = req.body as { sessionId?: string } & ExtensionStep;

        // Duplicate detection: skip identical action+selector arriving within 100ms
        const lastStep = extSession.steps.length > 0
          ? extSession.steps[extSession.steps.length - 1]
          : null;
        if (
          lastStep &&
          lastStep.action === step.action &&
          lastStep.selector === step.selector &&
          step.selector && // only deduplicate selector-based steps
          step.timestamp - lastStep.timestamp < 100
        ) {
          console.log(
            `[Routes] Duplicate step skipped: ${step.action} ${step.selector} ` +
              `(${step.timestamp - lastStep.timestamp}ms after previous)`
          );
          return res.json({
            success: true,
            stepId: `dup_skip_${extSession.steps.length}`,
            totalSteps: extSession.steps.length,
            duplicate: true,
          });
        }

        extensionRecorder.addStep(step);
        return res.json({
          success: true,
          stepId: `ext_step_${extSession.steps.length - 1}`,
          totalSteps: extSession.steps.length,
        });
      }

      // ── Playwright mode ───────────────────────────────────────────────────
      const { action, selector, value, url } = req.body;
      const session = flowRecorder.getRecordingSession();

      if (!session || !session.isRecording) {
        return res.status(400).json({ error: "No active recording session" });
      }

      switch (action) {
        case "click":
          await flowRecorder.recordClick(selector);
          break;
        case "fill":
          await flowRecorder.recordFill(selector, value);
          break;
        case "type":
          await flowRecorder.recordType(selector, value);
          break;
        case "goto":
          await flowRecorder.recordGoto(url);
          break;
        case "waitForSelector":
          await flowRecorder.recordWaitForSelector(selector);
          break;
        case "screenshot":
          await flowRecorder.recordScreenshot();
          break;
        default:
          return res.status(400).json({ error: "Unknown action" });
      }

      res.json({
        message: "Action recorded",
        stepsRecorded: session.recordedSteps.length,
      });
    } catch (error) {
      console.error("Error recording action:", error);
      res.status(500).json({ error: "Failed to record action" });
    }
  });

  // Stop recording and save flow
  app.post("/api/flows/record/save", async (req, res) => {
    try {
      // ── Extension mode ────────────────────────────────────────────────────
      const extSession = extensionRecorder.getSession();
      if (extSession) {
        const { name, credentialMappings = [] } = req.body as {
          name?: string;
          credentialMappings?: ExtensionCredentialMapping[];
        };
        const flowName = name || extSession.name;

        if (!flowName) {
          return res.status(400).json({ error: "Flow name is required" });
        }

        const recordedSteps = extensionRecorder.convertToFlowSteps(credentialMappings);

        if (recordedSteps.length === 0) {
          return res.status(400).json({ error: "No steps recorded" });
        }

                const flow = await storage.createFlow({
          name: flowName,
          type: "application" as const,
          description: "Recorded via SynthMon Extension",
          steps: recordedSteps,
          isActive: true,
          clientName: extSession.clientName ?? "Default Client",
          projectName: extSession.projectName ?? "Default",
          tags: [],
          regions: [],
          multiRegionEnabled: false,
        });

        extensionRecorder.cancelSession();

        return res.status(201).json({
          message: "Flow saved successfully",
          flow,
          flowId: flow.id,
          name: flow.name,
          stepCount: recordedSteps.length,
          stepsCount: recordedSteps.length,
        });
      }

      // ── Playwright mode ───────────────────────────────────────────────────
      const { flowName, flowDescription } = req.body;

      if (!flowName) {
        return res.status(400).json({ error: "Flow name is required" });
      }

      const recordedSteps = await flowRecorder.stopRecording();

      if (recordedSteps.length === 0) {
        return res.status(400).json({ error: "No steps recorded" });
      }

      // Create the flow with recorded steps
            const flow = await storage.createFlow({
        name: flowName,
        type: "application" as const,
        description: flowDescription || "Recorded flow",
        steps: recordedSteps,
        isActive: true,
        clientName: "Default Client",
        projectName: "Default",
        tags: [],
        regions: [],
        multiRegionEnabled: false,
      });

      res.status(201).json({
        message: "Flow saved successfully",
        flow,
        stepsCount: recordedSteps.length,
      });
    } catch (error) {
      console.error("Error saving recorded flow:", error);

      // Ensure browser is closed even if save fails
      try {
        await flowRecorder.cancelRecording();
      } catch (cancelError) {
        console.error("Error cancelling recording after save failure:", cancelError);
      }

      res.status(500).json({ error: "Failed to save recorded flow" });
    }
  });

  // Cancel recording without saving
  app.post("/api/flows/record/cancel", async (req, res) => {
    try {
      // ── Extension mode ────────────────────────────────────────────────────
      const extSession = extensionRecorder.getSession();
      if (extSession) {
        extensionRecorder.cancelSession();
        return res.json({ message: "Recording cancelled" });
      }

      // ── Playwright mode ───────────────────────────────────────────────────
      const session = flowRecorder.getRecordingSession();

      if (!session) {
        return res.status(404).json({ error: "No active recording session" });
      }

      await flowRecorder.cancelRecording();

      res.json({ message: "Recording cancelled" });
    } catch (error) {
      console.error("Error cancelling recording:", error);
      res.status(500).json({ error: "Failed to cancel recording" });
    }
  });

  // ============ Execution Routes ============

  // Run all active flows (MUST be before /api/run/:flowId to avoid route conflict)
  app.post("/api/run/all", async (req, res) => {
    try {
      console.log("[Routes] /api/run/all called");
      const activeFlows = await storage.getActiveFlows();
      console.log(`[Routes] Found ${activeFlows.length} active flows`);
      
      if (activeFlows.length === 0) {
        return res.json({ message: "No active flows to run", count: 0 });
      }

      console.log("[Routes] Starting runAllActiveFlows()");
      // Start executions asynchronously
      runAllActiveFlows().catch(err => {
        console.error("Error running all flows:", err);
      });

      console.log("[Routes] Sending response");
      res.json({ 
        message: "All flows started",
        count: activeFlows.length 
      });
    } catch (error) {
      console.error("Error starting all flows:", error);
      res.status(500).json({ error: "Failed to start flows" });
    }
  });

  // Run a specific flow (fire-and-forget — responds as soon as execution ID is created)
  app.post("/api/run/:flowId", async (req, res) => {
    try {
      const flowId = req.params.flowId;
      const flow = await storage.getFlow(flowId);

      if (!flow) {
        return res.status(404).json({ error: "Flow not found" });
      }

      let responded = false;
      runFlow(flowId, undefined, (executionId) => {
        responded = true;
        res.json({ message: "Flow execution started", executionId });
      }).catch((err) => {
        if (!responded) {
          res.status(500).json({ error: "Failed to run flow" });
        }
        console.error("Error running flow:", err);
      });
    } catch (error) {
      console.error("Error running flow:", error);
      res.status(500).json({ error: "Failed to run flow" });
    }
  });

  // SSE: stream live execution progress to the client
  app.get("/api/executions/:id/progress", (req, res) => {
    const executionId = req.params.id;

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    const send = (event: object) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    // Replay all events emitted before this client connected
    const history = getProgressHistory(executionId);
    for (const evt of history) send(evt);

    // If already done, close immediately
    if (history.some((e) => e.type === "execution_done")) {
      res.end();
      return;
    }

    const onProgress = (event: object) => {
      send(event);
      if ((event as any).type === "execution_done") {
        cleanup();
        res.end();
      }
    };

    executionProgressEmitter.on(`progress:${executionId}`, onProgress);

    const cleanup = () => executionProgressEmitter.off(`progress:${executionId}`, onProgress);
    req.on("close", cleanup);
  });

  // Scheduler controls
  app.get("/api/scheduler/status", (_req, res) => {
    res.json({ paused: isSchedulerPaused() });
  });

  app.post("/api/scheduler/pause", (_req, res) => {
    pauseScheduler();
    res.json({ paused: true });
  });

  app.post("/api/scheduler/resume", (_req, res) => {
    resumeScheduler();
    res.json({ paused: false });
  });

  // Manually trigger the retention cleanup (runs the same logic as the scheduled job)
  app.post("/api/retention/run", async (_req, res) => {
    try {
      const result = await retentionPolicy.cleanup();
      res.json({
        success: true,
        executionsDeleted: result.executionsDeleted,
        screenshotsDeleted: result.screenshotsDeleted,
      });
    } catch (error) {
      console.error("[Retention] Manual cleanup failed:", error);
      res.status(500).json({ error: "Retention cleanup failed" });
    }
  });

  // Return current retention config so the UI can display it
  app.get("/api/retention/config", (_req, res) => {
    res.json({
      retentionDays: parseInt(process.env.RETENTION_DAYS || "30", 10),
      cleanupIntervalHours: parseInt(process.env.CLEANUP_INTERVAL_HOURS || "24", 10),
    });
  });

  // ============ Credential Vault Routes ============

  // Get all credentials
  app.get("/api/credentials", async (req, res) => {
    try {
      const clientName = req.query.clientName as string | undefined;
      const projectName = req.query.projectName as string | undefined;
      const credentials = await vault.getAllCredentials(
        (clientName || projectName) ? { clientName, projectName } : undefined
      );
      // Return credentials with masked values for security
      const safeCredentials = credentials.map(c => ({
        ...c,
        value: "***", // Never expose encrypted values
        usernameValue: c.usernameValue ? "***" : undefined,
        passwordValue: c.passwordValue ? "***" : undefined,
      }));
      res.json(safeCredentials);
    } catch (error) {
      console.error("Error fetching credentials:", error);
      res.status(500).json({ error: "Failed to fetch credentials" });
    }
  });

  // Get single credential (still masked)
  app.get("/api/credentials/:id", async (req, res) => {
    try {
      const cred = await vault.getCredential(req.params.id);
      if (!cred) {
        return res.status(404).json({ error: "Credential not found" });
      }
      res.json({
        ...cred,
        value: "***", // Never expose encrypted values
        usernameValue: cred.usernameValue ? "***" : undefined,
        passwordValue: cred.passwordValue ? "***" : undefined,
      });
    } catch (error) {
      console.error("Error fetching credential:", error);
      res.status(500).json({ error: "Failed to fetch credential" });
    }
  });

  // Create credential
  app.post("/api/credentials", async (req, res) => {
    try {
      const { name, value, description, usernameValue, passwordValue, clientName, projectName } = req.body;
      // Auto-detect type: if extension sends usernameValue+passwordValue without a type,
      // treat it as login_pair (the extension never sends plaintext secrets in 'value')
      const type: string = req.body.type || (usernameValue || passwordValue ? "login_pair" : undefined);

      if (!name) {
        return res.status(400).json({ error: "Name is required" });
      }

      if (!type) {
        return res.status(400).json({ error: "Type is required (or provide usernameValue/passwordValue)" });
      }

      // For login_pair type, require usernameValue and passwordValue
      if (type === "login_pair") {
        if (!usernameValue || !passwordValue) {
          return res.status(400).json({ error: "Username and password values are required for login_pair type" });
        }
      } else {
        // For other types, require value
        if (!value) {
          return res.status(400).json({ error: "Value is required" });
        }
      }

      const cred = await vault.createCredential({
        name,
        value: value || "", // Empty for login_pair
        type,
        description,
        usernameValue,
        passwordValue,
        clientName,
        projectName,
      } as InsertCredential);

      res.status(201).json({
        ...cred,
        value: "***", // Never expose encrypted values
        usernameValue: cred.usernameValue ? "***" : undefined,
        passwordValue: cred.passwordValue ? "***" : undefined,
      });
    } catch (error) {
      console.error("Error creating credential:", error);
      res.status(500).json({ error: "Failed to create credential" });
    }
  });

  // Update credential
  app.patch("/api/credentials/:id", async (req, res) => {
    try {
      const updates: Partial<InsertCredential> = {};
      if (req.body.name) updates.name = req.body.name;
      if (req.body.value) updates.value = req.body.value;
      if (req.body.type) updates.type = req.body.type;
      if (req.body.description !== undefined) updates.description = req.body.description;
      if (req.body.clientName !== undefined) updates.clientName = req.body.clientName;
      if (req.body.projectName !== undefined) updates.projectName = req.body.projectName;

      const cred = await vault.updateCredential(req.params.id, updates);
      if (!cred) {
        return res.status(404).json({ error: "Credential not found" });
      }

      res.json({
        ...cred,
        value: "***",
        usernameValue: cred.usernameValue ? "***" : undefined,
        passwordValue: cred.passwordValue ? "***" : undefined,
      });
    } catch (error) {
      console.error("Error updating credential:", error);
      res.status(500).json({ error: "Failed to update credential" });
    }
  });

  // Delete credential
  app.delete("/api/credentials/:id", async (req, res) => {
    try {
      const deleted = await vault.deleteCredential(req.params.id);
      if (!deleted) {
        return res.status(404).json({ error: "Credential not found" });
      }
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting credential:", error);
      res.status(500).json({ error: "Failed to delete credential" });
    }
  });

  // Get all distinct project names, optionally filtered by clientName
  app.get("/api/projects", async (req, res) => {
    try {
      const clientName = req.query.clientName as string | undefined;
      const query: Record<string, string> = {};
      if (clientName) query.clientName = clientName;
      const projects = await FlowModel.distinct("projectName", query);
      res.json(projects.filter(Boolean).sort());
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch projects" });
    }
  });

  // ============ Overview Aggregation Route ============

  // GET /api/overview — aggregated monitor counts per client/project
  app.get("/api/overview", async (req, res) => {
    try {
      const filterClient = req.query.clientName as string | undefined;

      // Parallel aggregations from all monitor collections
      const [flowAgg, batchAgg, sqlAgg, clientDocs] = await Promise.all([
        FlowModel.aggregate([
          ...(filterClient ? [{ $match: { clientName: filterClient } }] : []),
          {
            $group: {
              _id: { clientName: "$clientName", projectName: "$projectName", type: "$type" },
              total: { $sum: 1 },
              active: { $sum: { $cond: ["$isActive", 1, 0] } },
            },
          },
        ]),
        BatchMonitor.aggregate([
          ...(filterClient ? [{ $match: { clientName: filterClient } }] : []),
          {
            $group: {
              _id: { clientName: "$clientName", projectName: "$projectName" },
              total: { $sum: 1 },
              active: { $sum: { $cond: ["$enabled", 1, 0] } },
            },
          },
        ]),
        SqlJobMonitor.aggregate([
          ...(filterClient ? [{ $match: { clientName: filterClient } }] : []),
          {
            $group: {
              _id: { clientName: "$clientName", projectName: "$projectName" },
              total: { $sum: 1 },
              active: { $sum: { $cond: ["$enabled", 1, 0] } },
            },
          },
        ]),
        Client.find().lean(),
      ]);

      // Build logo lookup map
      const logoMap: Record<string, string> = {};
      for (const c of clientDocs) {
        if (c.logoUrl) logoMap[c.name] = c.logoUrl;
      }

      // Accumulate per client+project
      type ProjectKey = string; // "clientName::projectName"
      interface ProjectStats {
        clientName: string;
        projectName: string;
        clientLogoUrl?: string;
        monitors: { synthetic: number; api: number; batch: number; sql: number };
        status: { active: number; inactive: number };
      }
      const map = new Map<ProjectKey, ProjectStats>();

      const getOrCreate = (clientName: string, projectName: string): ProjectStats => {
        const key = `${clientName}::${projectName}`;
        if (!map.has(key)) {
          map.set(key, {
            clientName,
            projectName,
            clientLogoUrl: logoMap[clientName],
            monitors: { synthetic: 0, api: 0, batch: 0, sql: 0 },
            status: { active: 0, inactive: 0 },
          });
        }
        return map.get(key)!;
      }

      for (const row of flowAgg) {
        const stats = getOrCreate(row._id.clientName || "Unassigned", row._id.projectName || "Default");
        if (row._id.type === "api") {
          stats.monitors.api += row.total;
        } else {
          stats.monitors.synthetic += row.total;
        }
        stats.status.active += row.active;
        stats.status.inactive += row.total - row.active;
      }
      for (const row of batchAgg) {
        const stats = getOrCreate(row._id.clientName || "Unassigned", row._id.projectName || "Default");
        stats.monitors.batch += row.total;
        stats.status.active += row.active;
        stats.status.inactive += row.total - row.active;
      }
      for (const row of sqlAgg) {
        const stats = getOrCreate(row._id.clientName || "Unassigned", row._id.projectName || "Default");
        stats.monitors.sql += row.total;
        stats.status.active += row.active;
        stats.status.inactive += row.total - row.active;
      }

      const projects = Array.from(map.values()).sort((a, b) =>
        a.clientName.localeCompare(b.clientName) || a.projectName.localeCompare(b.projectName)
      );

      res.json({ projects });
    } catch (error) {
      console.error("Error fetching overview:", error);
      res.status(500).json({ error: "Failed to fetch overview" });
    }
  });

  // ============ Analytics Routes ============

  // Get dashboard summary
  app.get("/api/dashboard/summary", async (req, res) => {
    try {
      const summary = await storage.getDashboardSummary();
      res.json(summary);
    } catch (error) {
      console.error("Error fetching dashboard summary:", error);
      res.status(500).json({ error: "Failed to fetch dashboard summary" });
    }
  });

  // Get analytics for a specific flow
  app.get("/api/analytics/:flowId", async (req, res) => {
    try {
      const analytics = await storage.getFlowAnalytics(req.params.flowId);
      if (!analytics) {
        return res.status(404).json({ error: "Flow not found" });
      }
      res.json(analytics);
    } catch (error) {
      console.error("Error fetching flow analytics:", error);
      res.status(500).json({ error: "Failed to fetch analytics" });
    }
  });

  // Get analytics for all flows
  app.get("/api/analytics", async (req, res) => {
    try {
      const analytics = await storage.getAllFlowAnalytics();
      res.json(analytics);
    } catch (error) {
      console.error("Error fetching all analytics:", error);
      res.status(500).json({ error: "Failed to fetch analytics" });
    }
  });

  // Get actionable recommendations for a flow (5-min cached)
  app.get("/api/flows/:id/recommendations", async (req, res) => {
    try {
      const recs = await generateRecommendations(req.params.id);
      res.json(recs);
    } catch (error) {
      console.error("Error generating recommendations:", error);
      res.status(500).json({ error: "Failed to generate recommendations" });
    }
  });

  // ============ Alert Routes ============

  // Get alert configs for a flow
  app.get("/api/flows/:id/alerts", async (req, res) => {
    try {
      const configs = await storage.getAlertConfigs(req.params.id);
      res.json(configs);
    } catch (error) {
      console.error("Error fetching alert configs:", error);
      res.status(500).json({ error: "Failed to fetch alert configs" });
    }
  });

  // Create alert config
  app.post("/api/flows/:id/alerts", async (req, res) => {
    try {
      const flowId = req.params.id;
      const flow = await storage.getFlow(flowId);
      
      if (!flow) {
        return res.status(404).json({ error: "Flow not found" });
      }

      const parsed = insertAlertConfigSchema.safeParse({
        ...req.body,
        flowId,
      });

      if (!parsed.success) {
        return res.status(400).json({
          error: "Invalid alert configuration",
          details: parsed.error.errors,
        });
      }

      const config = await storage.createAlertConfig(parsed.data);
      res.status(201).json(config);
    } catch (error) {
      console.error("Error creating alert config:", error);
      res.status(500).json({ error: "Failed to create alert config" });
    }
  });

  // Update alert config
  app.patch("/api/alerts/:id", async (req, res) => {
    try {
      const allowedFields = ["name", "enabled", "triggers", "recipient", "slaBudgetMs"];
      const updates: Record<string, unknown> = {};

      for (const field of allowedFields) {
        if (field in req.body) {
          updates[field] = req.body[field];
        }
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: "No valid fields to update" });
      }

      const config = await storage.updateAlertConfig(req.params.id, updates as any);
      if (!config) {
        return res.status(404).json({ error: "Alert config not found" });
      }
      res.json(config);
    } catch (error) {
      console.error("Error updating alert config:", error);
      res.status(500).json({ error: "Failed to update alert config" });
    }
  });

  // Delete alert config
  app.delete("/api/alerts/:id", async (req, res) => {
    try {
      const deleted = await storage.deleteAlertConfig(req.params.id);
      if (!deleted) {
        return res.status(404).json({ error: "Alert config not found" });
      }
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting alert config:", error);
      res.status(500).json({ error: "Failed to delete alert config" });
    }
  });

  // Test alert delivery for a flow
  app.post("/api/flows/:id/alerts/test", async (req, res) => {
    try {
      const flow = await storage.getFlow(req.params.id);
      if (!flow) return res.status(404).json({ error: "Flow not found" });

      const { type, recipient } = req.body as { type: "email" | "webhook"; recipient: string };
      if (!type || !["email", "webhook"].includes(type)) {
        return res.status(400).json({ error: "type must be 'email' or 'webhook'" });
      }
      if (!recipient || !recipient.trim()) {
        return res.status(400).json({ error: "recipient is required" });
      }

      const result = await sendTestFlowAlert({
        type,
        recipient: recipient.trim(),
        flowName: flow.name,
        flowId: String(flow.id),
      });

      res.json(result);
    } catch (err: any) {
      console.error("Error testing alert:", err);
      res.status(500).json({ error: "Test failed", message: err.message });
    }
  });

  // Get alert history
  app.get("/api/alerts/history", async (req, res) => {
    try {
      const configId = req.query.configId as string | undefined;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 100;
      const history = await storage.getAlertHistory(configId, limit);
      res.json(history);
    } catch (error) {
      console.error("Error fetching alert history:", error);
      res.status(500).json({ error: "Failed to fetch alert history" });
    }
  });

  // ============ Log Alert Rule Routes ============

  // List log alert rules for a flow
  app.get("/api/flows/:id/log-alerts", async (req, res) => {
    try {
      const rules = await LogAlertRuleModel.find({ flowId: req.params.id })
        .sort({ createdAt: -1 })
        .lean();
      res.json(rules.map((r: any) => ({ ...r, id: r._id })));
    } catch (err) {
      console.error("Error fetching log alert rules:", err);
      res.status(500).json({ error: "Failed to fetch log alert rules" });
    }
  });

  // Create a log alert rule
  app.post("/api/flows/:id/log-alerts", async (req, res) => {
    try {
      const { source, pattern, matchType, description, recipients, webhooks } = req.body as {
        source: string;
        pattern: string;
        matchType?: string;
        description?: string;
        recipients?: string[];
        webhooks?: string[];
      };

      if (!source || !["console", "failed_request", "error"].includes(source)) {
        return res.status(400).json({ error: "source must be console, failed_request, or error" });
      }
      if (!pattern || !pattern.trim()) {
        return res.status(400).json({ error: "pattern is required" });
      }

      const rule = await LogAlertRuleModel.create({
        flowId: req.params.id,
        source,
        pattern: pattern.trim(),
        matchType: matchType || "contains",
        description: description || "",
        recipients: Array.isArray(recipients) ? recipients.filter((r) => r.trim()) : [],
        webhooks: Array.isArray(webhooks) ? webhooks.filter((w) => w.trim()) : [],
        enabled: true,
      });

      res.status(201).json(rule.toJSON());
    } catch (err) {
      console.error("Error creating log alert rule:", err);
      res.status(500).json({ error: "Failed to create log alert rule" });
    }
  });

  // Update a log alert rule
  app.patch("/api/log-alerts/:ruleId", async (req, res) => {
    try {
      const allowed = ["description", "pattern", "matchType", "recipients", "webhooks", "enabled"];
      const updates: Record<string, unknown> = {};
      for (const field of allowed) {
        if (field in req.body) updates[field] = req.body[field];
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: "No valid fields to update" });
      }

      const rule = await LogAlertRuleModel.findByIdAndUpdate(
        req.params.ruleId,
        { $set: updates },
        { new: true }
      );
      if (!rule) return res.status(404).json({ error: "Log alert rule not found" });
      res.json(rule.toJSON());
    } catch (err) {
      console.error("Error updating log alert rule:", err);
      res.status(500).json({ error: "Failed to update log alert rule" });
    }
  });

  // Delete a log alert rule
  app.delete("/api/log-alerts/:ruleId", async (req, res) => {
    try {
      const result = await LogAlertRuleModel.findByIdAndDelete(req.params.ruleId);
      if (!result) return res.status(404).json({ error: "Log alert rule not found" });
      res.status(204).send();
    } catch (err) {
      console.error("Error deleting log alert rule:", err);
      res.status(500).json({ error: "Failed to delete log alert rule" });
    }
  });

  // ============ Flow Versioning Routes ============

  // Get all versions of a flow
  app.get("/api/flows/:id/versions", async (req, res) => {
    try {
      const versions = await storage.getFlowVersions(req.params.id);
      res.json(versions);
    } catch (error) {
      console.error("Error fetching flow versions:", error);
      res.status(500).json({ error: "Failed to fetch flow versions" });
    }
  });

  // Get specific version of a flow
  app.get("/api/flows/:id/versions/:version", async (req, res) => {
    try {
      const version = parseInt(req.params.version, 10);
      const flowVersion = await storage.getFlowVersion(req.params.id, version);
      if (!flowVersion) {
        return res.status(404).json({ error: "Flow version not found" });
      }
      res.json(flowVersion);
    } catch (error) {
      console.error("Error fetching flow version:", error);
      res.status(500).json({ error: "Failed to fetch flow version" });
    }
  });

  // Compare two flow versions
  app.get("/api/flows/:id/versions/:v1/compare/:v2", async (req, res) => {
    try {
      const v1 = parseInt(req.params.v1, 10);
      const v2 = parseInt(req.params.v2, 10);
      const comparison = await storage.compareFlowVersions(req.params.id, v1, v2);
      if (!comparison) {
        return res.status(404).json({ error: "One or both versions not found" });
      }
      res.json(comparison);
    } catch (error) {
      console.error("Error comparing flow versions:", error);
      res.status(500).json({ error: "Failed to compare versions" });
    }
  });

  // ============ MinIO Test Routes ============

  // Test MinIO connection
  app.get("/api/minio/test", async (req, res) => {
    try {
      if (!isMinIOConfigured()) {
        return res.json({
          configured: false,
          message: "MinIO not configured. Check environment variables.",
          requiredVars: ["MINIO_ENDPOINT", "MINIO_ACCESS_KEY", "MINIO_SECRET_KEY"]
        });
      }

      const minioClient = getMinIOClient();
      const isConnected = await minioClient.testConnection();
      
      res.json({
        configured: true,
        connected: isConnected,
        bucketName: minioClient.getBucketName(),
        message: isConnected ? "MinIO connection successful" : "MinIO connection failed"
      });
    } catch (error) {
      console.error("MinIO test error:", error);
      res.status(500).json({
        configured: isMinIOConfigured(),
        connected: false,
        error: error instanceof Error ? error.message : "Unknown error",
        message: "MinIO test failed"
      });
    }
  });

  // ============ Screenshot Routes ============

  // Serve screenshots with MinIO support
  app.get("/api/screenshots/:filename", async (req, res) => {
    try {
      const filename = decodeURIComponent(req.params.filename);
      // Sanitize filename to prevent path traversal
      const sanitizedFilename = path.basename(filename);
      const filepath = path.join(SCREENSHOTS_DIR, sanitizedFilename);
      
      // Check if file exists locally (backward compatibility)
      if (fs.existsSync(filepath)) {
        res.setHeader("Content-Type", "image/png");
        return res.sendFile(filepath);
      }
      
      return res.status(404).json({ error: "Screenshot not found" });
    } catch (error) {
      console.error("Error serving screenshot:", error);
      res.status(500).json({ error: "Failed to serve screenshot" });
    }
  });

  // Get signed URL for Azure Blob screenshot
  app.get("/api/screenshots/signed/:executionId/:stepIndex", async (req, res) => {
    try {
      const { executionId, stepIndex } = req.params;

      if (!isMinIOConfigured()) {
        return res.status(503).json({ error: "Azure Blob Storage not configured" });
      }

      // Get step result to find screenshot metadata
      const stepResults = await storage.getStepResults(executionId);
      const stepResult = stepResults.find(sr => sr.stepIndex === parseInt(stepIndex));

      if (!stepResult || !stepResult.screenshotMetadata) {
        return res.status(404).json({ error: "Screenshot not found in Azure Blob Storage" });
      }

      const azureClient = getMinIOClient();
      const signedUrl = await azureClient.getSignedUrl(
        stepResult.screenshotMetadata.key,
        parseInt(process.env.SCREENSHOT_URL_EXPIRY || "3600")
      );

      res.json({
        signedUrl,
        metadata: stepResult.screenshotMetadata,
        expiresIn: parseInt(process.env.SCREENSHOT_URL_EXPIRY || "3600")
      });
    } catch (error) {
      console.error("Error generating signed URL:", error);
      res.status(500).json({ error: "Failed to generate signed URL" });
    }
  });

  // Ensure screenshots directory exists
  if (!fs.existsSync(SCREENSHOTS_DIR)) {
    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  }

  return httpServer;
}
