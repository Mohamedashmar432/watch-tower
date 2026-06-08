import type { AlertConfig, Execution, Flow, StepResult } from "@shared/schema";
import { storage } from "./storage";

/**
 * Alert Payload sent to webhook or email
 */
export interface AlertPayload {
  timestamp: string;
  flowName: string;
  flowId: string;
  flowType: "application" | "api";
  executionId: string;
  trigger: "execution_failed" | "sla_breach" | "api_validation_failed" | "api_status_error";
  failedStep?: {
    stepId: string;
    stepIndex: number;
    action: string;
    error?: string;
  };
  slaBreach?: {
    stepId: string;
    action: string;
    duration: number;
    limit: number;
  };
  apiFailure?: {
    method: string;
    url: string;
    expectedStatus?: number;
    actualStatus: number;
    responseTime: number;
    validationError?: string;
    assertionFailures?: {
      type: string;
      expected: any;
      actual: any;
      error?: string;
    }[];
  };
  message: string;
}

/**
 * Alert dispatcher - handles email and webhook delivery
 */
export class AlertDispatcher {
  /**
   * Send alert via email using nodemailer
   * Configuration via environment variables:
   * - SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM
   */
  private static async sendEmailAlert(recipient: string, payload: AlertPayload): Promise<boolean> {
    const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;

    if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
      console.error("[Alert] Email alerting not configured. Set SMTP_HOST, SMTP_USER, SMTP_PASS");
      return false;
    }

    try {
      // Dynamic import of nodemailer - only required if using email alerts
      const nodemailerModule = await import("nodemailer").catch(() => null);

      if (!nodemailerModule) {
        console.error("[Alert] nodemailer not installed. Run: npm install nodemailer");
        return false;
      }

      const transporter = nodemailerModule.default.createTransport({
        host: SMTP_HOST,
        port: parseInt(SMTP_PORT || "587", 10),
        secure: SMTP_PORT === "465",
        auth: {
          user: SMTP_USER,
          pass: SMTP_PASS,
        },
      });

      const alertTypeTitle = payload.trigger === "execution_failed" ? "Flow Failed" : 
                           payload.trigger === "sla_breach" ? "SLA Breach" :
                           payload.trigger === "api_validation_failed" ? "API Validation Failed" :
                           payload.trigger === "api_status_error" ? "API Status Error" : "Alert";

      const htmlBody = `
        <h2>⚠️ SynthMon Alert: ${alertTypeTitle}</h2>
        <p><strong>Flow:</strong> ${payload.flowName} (${payload.flowType})</p>
        <p><strong>Execution ID:</strong> ${payload.executionId}</p>
        <p><strong>Timestamp:</strong> ${payload.timestamp}</p>
        <p><strong>Message:</strong> ${payload.message}</p>
        ${payload.failedStep ? `
          <h3>Failed Step</h3>
          <ul>
            <li><strong>Step ID:</strong> ${payload.failedStep.stepId}</li>
            <li><strong>Action:</strong> ${payload.failedStep.action}</li>
            <li><strong>Error:</strong> ${payload.failedStep.error || "N/A"}</li>
          </ul>
        ` : ""}
        ${payload.slaBreach ? `
          <h3>SLA Breach Details</h3>
          <ul>
            <li><strong>Step:</strong> ${payload.slaBreach.action}</li>
            <li><strong>Duration:</strong> ${payload.slaBreach.duration}ms</li>
            <li><strong>SLA Limit:</strong> ${payload.slaBreach.limit}ms</li>
          </ul>
        ` : ""}
        ${payload.apiFailure ? `
          <h3>API Details</h3>
          <ul>
            <li><strong>Method:</strong> ${payload.apiFailure.method}</li>
            <li><strong>URL:</strong> ${payload.apiFailure.url}</li>
            <li><strong>Status Code:</strong> ${payload.apiFailure.actualStatus}</li>
            <li><strong>Response Time:</strong> ${payload.apiFailure.responseTime}ms</li>
            ${payload.apiFailure.expectedStatus ? `<li><strong>Expected Status:</strong> ${payload.apiFailure.expectedStatus}</li>` : ""}
            ${payload.apiFailure.validationError ? `<li><strong>Validation Error:</strong> ${payload.apiFailure.validationError}</li>` : ""}
          </ul>
          ${payload.apiFailure.assertionFailures && payload.apiFailure.assertionFailures.length > 0 ? `
            <h4>Failed Assertions</h4>
            <ul>
              ${payload.apiFailure.assertionFailures.map(af => `
                <li><strong>${af.type}:</strong> Expected ${af.expected}, got ${af.actual}${af.error ? ` (${af.error})` : ""}</li>
              `).join("")}
            </ul>
          ` : ""}
        ` : ""}
      `;

      const info = await transporter.sendMail({
        from: SMTP_FROM || SMTP_USER,
        to: recipient,
        subject: `[SynthMon] ${alertTypeTitle}: ${payload.flowName}`,
        html: htmlBody,
      });

      console.log(`[Alert] Email sent to ${recipient}, messageId: ${info.messageId}`);
      return true;
    } catch (error) {
      console.error("[Alert] Failed to send email:", error);
      return false;
    }
  }

  /**
   * Send alert via webhook (POST JSON payload)
   */
  private static async sendWebhookAlert(webhookUrl: string, payload: AlertPayload): Promise<boolean> {
    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "SynthMon/1.0",
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        console.error(`[Alert] Webhook returned ${response.status}: ${response.statusText}`);
        return false;
      }

      console.log(`[Alert] Webhook delivered to ${webhookUrl}`);
      return true;
    } catch (error) {
      console.error("[Alert] Failed to send webhook:", error);
      return false;
    }
  }

  /**
   * Send alert based on configuration type
   */
  static async sendAlert(config: AlertConfig, payload: AlertPayload): Promise<boolean> {
    if (!config.enabled) {
      console.log(`[Alert] Alert "${config.name}" is disabled`);
      return false;
    }

    let success = false;
    let error: string | undefined;

    try {
      if (config.type === "email") {
        success = await this.sendEmailAlert(config.recipient, payload);
      } else if (config.type === "webhook") {
        success = await this.sendWebhookAlert(config.recipient, payload);
      } else {
        error = `Unknown alert type: ${config.type}`;
      }
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }

    // Log to alert history
    try {
      await storage.createAlertHistory({
        configId: config.id,
        executionId: payload.executionId,
        flowId: config.flowId,
        trigger: payload.trigger,
        failedStepId: payload.failedStep?.stepId,
        failedStepIndex: payload.failedStep?.stepIndex,
        message: payload.message,
        slaBreach: payload.slaBreach ? {
          stepId: payload.slaBreach.stepId,
          duration: payload.slaBreach.duration,
          limit: payload.slaBreach.limit,
        } : null,
        success,
        error,
      });
    } catch (err) {
      console.error("[Alert] Failed to log alert history:", err);
    }

    return success;
  }
}

/**
 * Evaluate execution against alert rules and dispatch alerts
 */
export async function evaluateAndDispatchAlerts(
  execution: Execution,
  flow: Flow,
  stepResults: StepResult[]
): Promise<void> {
  const configs = await storage.getAlertConfigs(flow.id);

  if (configs.length === 0) {
    return; // No alerts configured for this flow
  }

  // Check for execution failure
  if (execution.status === "failed") {
    for (const config of configs) {
      if (!config.triggers.includes("execution_failed")) {
        continue;
      }

      // Find failed step
      const failedStep = stepResults.find((sr) => sr.status === "failed");

      const payload: AlertPayload = {
        timestamp: new Date().toISOString(),
        flowName: flow.name,
        flowId: flow.id,
        flowType: flow.type || "application",
        executionId: execution.id,
        trigger: "execution_failed",
        message: `Flow "${flow.name}" failed during execution`,
        failedStep: failedStep
          ? {
              stepId: failedStep.stepId,
              stepIndex: failedStep.stepIndex,
              action: failedStep.action,
              error: failedStep.error || undefined,
            }
          : undefined,
      };

      // Add API-specific failure details
      if (flow.type === "api" && failedStep) {
        payload.apiFailure = {
          method: failedStep.requestMethod || "GET",
          url: failedStep.url || "",
          actualStatus: failedStep.httpStatus || 0,
          responseTime: failedStep.responseTime || 0,
          validationError: failedStep.error || undefined,
          assertionFailures: failedStep.assertionResults?.filter(ar => !ar.passed).map(ar => ({
            type: ar.type,
            expected: ar.expected,
            actual: ar.actual,
            error: ar.error,
          })),
        };
      }

      await AlertDispatcher.sendAlert(config, payload);
    }
  }

  // Check for API validation failures (even if execution didn't fail completely)
  if (flow.type === "api") {
    for (const config of configs) {
      if (!config.triggers.includes("api_validation_failed")) {
        continue;
      }

      for (const stepResult of stepResults) {
        const failedAssertions = stepResult.assertionResults?.filter(ar => !ar.passed) || [];
        
        if (failedAssertions.length > 0) {
          const payload: AlertPayload = {
            timestamp: new Date().toISOString(),
            flowName: flow.name,
            flowId: flow.id,
            flowType: "api",
            executionId: execution.id,
            trigger: "api_validation_failed",
            message: `API validation failed for "${flow.name}"`,
            apiFailure: {
              method: stepResult.requestMethod || "GET",
              url: stepResult.url || "",
              actualStatus: stepResult.httpStatus || 0,
              responseTime: stepResult.responseTime || 0,
              assertionFailures: failedAssertions.map(ar => ({
                type: ar.type,
                expected: ar.expected,
                actual: ar.actual,
                error: ar.error,
              })),
            },
          };

          await AlertDispatcher.sendAlert(config, payload);
        }
      }
    }

    // Check for API status errors (non-2xx responses)
    for (const config of configs) {
      if (!config.triggers.includes("api_status_error")) {
        continue;
      }

      for (const stepResult of stepResults) {
        const status = stepResult.httpStatus;
        if (status && (status < 200 || status >= 300)) {
          const payload: AlertPayload = {
            timestamp: new Date().toISOString(),
            flowName: flow.name,
            flowId: flow.id,
            flowType: "api",
            executionId: execution.id,
            trigger: "api_status_error",
            message: `API returned non-2xx status code: ${status}`,
            apiFailure: {
              method: stepResult.requestMethod || "GET",
              url: stepResult.url || "",
              actualStatus: status,
              responseTime: stepResult.responseTime || 0,
            },
          };

          await AlertDispatcher.sendAlert(config, payload);
        }
      }
    }
  }

  // Check for SLA breaches
  for (const config of configs) {
    if (!config.triggers.includes("sla_breach") || !config.slaBudgetMs) {
      continue;
    }

    const breachedSteps = stepResults.filter((sr) => sr.responseTime && sr.responseTime > config.slaBudgetMs!);

    for (const breachedStep of breachedSteps) {
      const payload: AlertPayload = {
        timestamp: new Date().toISOString(),
        flowName: flow.name,
        flowId: flow.id,
        flowType: flow.type || "application",
        executionId: execution.id,
        trigger: "sla_breach",
        message: `Step "${breachedStep.action}" exceeded SLA threshold`,
        slaBreach: {
          stepId: breachedStep.stepId,
          action: breachedStep.action,
          duration: breachedStep.responseTime!,
          limit: config.slaBudgetMs!,
        },
      };

      // Add API-specific SLA breach details
      if (flow.type === "api") {
        payload.apiFailure = {
          method: breachedStep.requestMethod || "GET",
          url: breachedStep.url || "",
          actualStatus: breachedStep.httpStatus || 0,
          responseTime: breachedStep.responseTime || 0,
        };
      }

      await AlertDispatcher.sendAlert(config, payload);
    }
  }
}
