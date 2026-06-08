import type { IBatchMonitor } from "./models/BatchMonitor.js";
import nodemailer from "nodemailer";
import {
  isSendGridConfigured,
  getGlobalRecipients,
  sendSendGridAlert,
  type AlertEmailPayload,
} from "./services/sendgrid.js";

/**
 * Dispatch an alert for a batch monitor event.
 * Runs fire-and-forget; errors are logged but never re-thrown.
 *
 * Email delivery priority:
 *   1. SendGrid  — when SENDGRID_API_KEY + SENDGRID_FROM_EMAIL are set
 *   2. SMTP      — when SMTP_HOST + SMTP_USER + SMTP_PASS are set (nodemailer)
 *
 * Recipients = per-monitor alertChannels (type:"email") UNION SENDGRID_ALERT_RECIPIENTS env var.
 */
export async function dispatchBatchAlert(
  monitor: IBatchMonitor,
  event: "failed" | "missed" | "timeout" | "delayed",
  detail?: string
): Promise<void> {
  const perMonitorEmailRecipients = (monitor.alertChannels ?? [])
    .filter((ch) => ch.type === "email")
    .map((ch) => ch.recipient);

  const perMonitorWebhooks = (monitor.alertChannels ?? [])
    .filter((ch) => ch.type === "webhook")
    .map((ch) => ch.recipient);

  const globalRecipients = getGlobalRecipients();

  // All email recipients = per-monitor + global (deduped inside sendSendGridAlert)
  const allEmailRecipients = [...perMonitorEmailRecipients, ...globalRecipients];

  const hasEmailWork    = allEmailRecipients.length > 0;
  const hasWebhookWork  = perMonitorWebhooks.length > 0;

  if (!hasEmailWork && !hasWebhookWork) return;

  const timestamp = new Date().toISOString();

  // ── Email dispatch ─────────────────────────────────────────────────────────
  if (hasEmailWork) {
    const alertPayload: AlertEmailPayload = {
      monitorName: monitor.name,
      slug:        monitor.slug,
      event: event as AlertEmailPayload["event"],
      detail,
      timestamp,
    };

    if (isSendGridConfigured()) {
      // Preferred: rich HTML via SendGrid (non-blocking, retries internally)
      sendSendGridAlert(allEmailRecipients, alertPayload).catch((err) =>
        console.error("[BatchAlert] SendGrid dispatch error:", err)
      );
    } else {
      // Fallback: plain-text via SMTP (nodemailer)
      const subject = `[SynthMon] Batch job "${monitor.name}" ${event}`;
      const body = [
        `Monitor: ${monitor.name} (${monitor.slug})`,
        `Event:   ${event.toUpperCase()}`,
        `Time:    ${timestamp}`,
        detail ? `Detail:  ${detail}` : null,
      ]
        .filter(Boolean)
        .join("\n");

      for (const recipient of allEmailRecipients) {
        sendEmail(recipient, subject, body).catch((err) =>
          console.error(`[BatchAlert] SMTP failed for ${recipient}:`, err)
        );
      }
    }
  }

  // ── Webhook dispatch ───────────────────────────────────────────────────────
  for (const url of perMonitorWebhooks) {
    sendWebhook(url, {
      monitor:   monitor.name,
      slug:      monitor.slug,
      event,
      detail,
      timestamp,
    }).catch((err) =>
      console.error(`[BatchAlert] Webhook failed for ${url}:`, err)
    );
  }
}

// ── SMTP (nodemailer) — used as fallback when SendGrid is not configured ──────

async function sendEmail(to: string, subject: string, text: string) {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    console.warn(
      "[BatchAlert] Email not delivered — neither SendGrid nor SMTP is configured. " +
      "Set SENDGRID_API_KEY + SENDGRID_FROM_EMAIL or SMTP_HOST + SMTP_USER + SMTP_PASS."
    );
    return;
  }
  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: parseInt(SMTP_PORT || "587"),
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });
  await transporter.sendMail({ from: SMTP_FROM || SMTP_USER, to, subject, text });
}

// ── Webhook ───────────────────────────────────────────────────────────────────

/** Returns true for Microsoft Teams / Power Automate webhook URLs */
function isTeamsWebhook(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    return (
      hostname.endsWith("webhook.office.com") ||
      hostname.endsWith("logic.azure.com") ||
      hostname.endsWith("prod-00.westus.logic.azure.com") ||
      /^[a-z0-9-]+\.logic\.azure\.com$/.test(hostname)
    );
  } catch {
    return false;
  }
}

/** Build a Teams-compatible Adaptive Card / MessageCard payload */
function buildTeamsPayload(
  payload: { monitor: string; slug: string; event: string; detail?: string; timestamp: string }
): object {
  const colorMap: Record<string, string> = {
    failed:  "FF0000",
    missed:  "FFA500",
    timeout: "FF4500",
    delayed: "FFBF00",
  };
  const themeColor = colorMap[payload.event] ?? "0078D4";

  return {
    "@type":      "MessageCard",
    "@context":   "https://schema.org/extensions",
    summary:      `Batch job "${payload.monitor}" ${payload.event}`,
    themeColor,
    title:        `⚠️ Batch job alert — ${payload.event.toUpperCase()}`,
    sections: [
      {
        facts: [
          { name: "Monitor", value: payload.monitor },
          { name: "Slug",    value: payload.slug },
          { name: "Event",   value: payload.event.toUpperCase() },
          { name: "Time",    value: payload.timestamp },
          ...(payload.detail ? [{ name: "Detail", value: payload.detail }] : []),
        ],
      },
    ],
  };
}

async function sendWebhook(url: string, payload: { monitor: string; slug: string; event: string; detail?: string; timestamp: string }) {
  const outgoing = isTeamsWebhook(url) ? buildTeamsPayload(payload) : payload;
  const body = JSON.stringify(outgoing);
  const u    = new URL(url);
  const mod  = u.protocol === "https:" ? await import("https") : await import("http");
  await new Promise<void>((resolve, reject) => {
    const req = (mod as any).default.request(
      url,
      {
        method: "POST",
        headers: {
          "Content-Type":   "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res: any) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve();
          } else {
            const body = Buffer.concat(chunks).toString("utf8").slice(0, 200);
            reject(new Error(`HTTP ${res.statusCode}: ${body}`));
          }
        });
      }
    );
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// ── Test Alert ────────────────────────────────────────────────────────────────

export interface TestAlertResult {
  success: boolean;
  method: "sendgrid" | "smtp" | "webhook" | "none";
  error?: string;
  statusCode?: number;
  previewPayload: {
    monitorName: string;
    event: string;
    detail: string;
    timestamp: string;
    webhookBody?: object;
  };
}

/**
 * Send a test alert for a synthetic flow to verify delivery configuration.
 * Always returns a preview payload regardless of send success.
 */
export async function sendTestFlowAlert(opts: {
  type: "email" | "webhook";
  recipient: string;
  flowName: string;
  flowId: string;
}): Promise<TestAlertResult> {
  const { type, recipient, flowName, flowId } = opts;
  const timestamp = new Date().toISOString();
  const testDetail =
    "Step 3 (click #submit-btn) timed out after 30 000ms. " +
    "Selector was not found within the timeout period. " +
    "[TEST ALERT — your actual flow is running fine]";

  const previewBase = { monitorName: flowName, event: "failed", detail: testDetail, timestamp };

  // ── Webhook ──────────────────────────────────────────────────────────────
  if (type === "webhook") {
    const webhookBody = {
      monitor: flowName,
      flowId,
      event: "failed",
      detail: testDetail,
      timestamp,
      isTest: true,
    };
    try {
      await sendWebhook(recipient, {
        monitor: flowName,
        slug: flowId,
        event: "failed",
        detail: testDetail,
        timestamp,
      });
      return { success: true, method: "webhook", previewPayload: { ...previewBase, webhookBody } };
    } catch (err: any) {
      return {
        success: false,
        method: "webhook",
        error: err.message,
        previewPayload: { ...previewBase, webhookBody },
      };
    }
  }

  // ── Email ─────────────────────────────────────────────────────────────────
  const emailPayload: AlertEmailPayload = {
    monitorName: flowName,
    slug: flowId,
    event: "failed",
    detail: testDetail,
    timestamp,
  };

  let method: TestAlertResult["method"] = "none";
  let error: string | undefined;

  if (isSendGridConfigured()) {
    try {
      await sendSendGridAlert([recipient], emailPayload);
      method = "sendgrid";
    } catch (err: any) {
      error = err.message;
    }
  } else {
    const subject = `[SynthMon TEST] Flow "${flowName}" failed`;
    const bodyText = [
      `Monitor: ${flowName}`,
      `Event:   FAILED (TEST ALERT)`,
      `Time:    ${timestamp}`,
      `Detail:  ${testDetail}`,
    ].join("\n");
    try {
      await sendEmail(recipient, subject, bodyText);
      method = "smtp";
    } catch (err: any) {
      error = err.message;
    }
  }

  return {
    success: method !== "none" && !error,
    method,
    error,
    previewPayload: previewBase,
  };
}
