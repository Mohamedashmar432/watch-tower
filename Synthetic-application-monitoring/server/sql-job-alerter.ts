import type { ISqlJobMonitor } from "./models/SqlJobMonitor.js";
import type { ISqlJobExecution } from "./models/SqlJobExecution.js";
import nodemailer from "nodemailer";
import {
  isSendGridConfigured,
  getGlobalRecipients,
  sendSendGridAlert,
  type AlertEmailPayload,
} from "./services/sendgrid.js";

/**
 * Dispatch an alert for a SQL job monitor execution.
 * Runs fire-and-forget; errors are logged but never re-thrown.
 *
 * Email delivery priority:
 *   1. SendGrid  — when SENDGRID_API_KEY + SENDGRID_FROM_EMAIL are set
 *   2. SMTP      — when SMTP_HOST + SMTP_USER + SMTP_PASS are set (nodemailer)
 *
 * Recipients = per-monitor alertChannels (type:"email") UNION SENDGRID_ALERT_RECIPIENTS env var.
 */
export async function dispatchSqlJobAlert(
  monitor: ISqlJobMonitor,
  execution: ISqlJobExecution
): Promise<void> {
  const perMonitorEmailRecipients = (monitor.alertChannels ?? [])
    .filter((ch) => ch.type === "email")
    .map((ch) => ch.recipient);

  const perMonitorWebhooks = (monitor.alertChannels ?? [])
    .filter((ch) => ch.type === "webhook")
    .map((ch) => ch.recipient);

  const globalRecipients = getGlobalRecipients();

  const allEmailRecipients = [...perMonitorEmailRecipients, ...globalRecipients];

  const hasEmailWork   = allEmailRecipients.length > 0;
  const hasWebhookWork = perMonitorWebhooks.length > 0;

  if (!hasEmailWork && !hasWebhookWork) return;

  const timestamp = execution.checkedAt.toISOString();

  // Map SQL job execution status to AlertEmailPayload event
  const eventMap: Record<string, AlertEmailPayload["event"]> = {
    failed:  "failed",
    missed:  "missed",
    timeout: "timeout",
    cancelled: "failed",
    success: "failed", // shouldn't happen but safe fallback
  };
  const event: AlertEmailPayload["event"] = eventMap[execution.status] ?? "failed";

  const detail = `Job: ${monitor.jobName} on ${monitor.host}. ${execution.errorMessage || ""}`.trim();

  // ── Email dispatch ─────────────────────────────────────────────────────────
  if (hasEmailWork) {
    const alertPayload: AlertEmailPayload = {
      monitorName: monitor.name,
      slug: (monitor as any).id ?? (monitor as any)._id,
      event,
      detail,
      timestamp,
    };

    if (isSendGridConfigured()) {
      sendSendGridAlert(allEmailRecipients, alertPayload).catch((err) =>
        console.error("[SqlJobAlert] SendGrid dispatch error:", err)
      );
    } else {
      const subject = `[SynthMon] SQL Job "${monitor.name}" ${execution.status}`;
      const body = [
        `Monitor: ${monitor.name}`,
        `Job:     ${monitor.jobName}`,
        `Host:    ${monitor.host}`,
        `Status:  ${execution.status.toUpperCase()}`,
        `Time:    ${timestamp}`,
        execution.errorMessage ? `Error:   ${execution.errorMessage}` : null,
      ]
        .filter(Boolean)
        .join("\n");

      for (const recipient of allEmailRecipients) {
        sendEmail(recipient, subject, body).catch((err) =>
          console.error(`[SqlJobAlert] SMTP failed for ${recipient}:`, err)
        );
      }
    }
  }

  // ── Webhook dispatch ───────────────────────────────────────────────────────
  const webhookPayload = {
    monitorName: monitor.name,
    jobName: monitor.jobName,
    host: monitor.host,
    status: execution.status,
    errorMessage: execution.errorMessage,
    durationMs: execution.durationMs,
    checkedAt: timestamp,
  };

  for (const url of perMonitorWebhooks) {
    sendWebhook(url, webhookPayload).catch((err) =>
      console.error(`[SqlJobAlert] Webhook failed for ${url}:`, err)
    );
  }
}

// ── SMTP (nodemailer) — used as fallback when SendGrid is not configured ──────

async function sendEmail(to: string, subject: string, text: string) {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    console.warn(
      "[SqlJobAlert] Email not delivered — neither SendGrid nor SMTP is configured."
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

async function sendWebhook(url: string, payload: Record<string, unknown>) {
  const body = JSON.stringify(payload);
  const u = new URL(url);
  const mod = u.protocol === "https:" ? await import("https") : await import("http");
  await new Promise<void>((resolve, reject) => {
    const req = (mod as any).default.request(
      url,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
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
            const responseBody = Buffer.concat(chunks).toString("utf8").slice(0, 200);
            reject(new Error(`HTTP ${res.statusCode}: ${responseBody}`));
          }
        });
      }
    );
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}
