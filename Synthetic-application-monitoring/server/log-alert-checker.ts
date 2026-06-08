/**
 * Log Alert Checker
 *
 * After each flow execution, scans all step results for patterns that match
 * user-defined LogAlertRules and dispatches email / webhook notifications.
 */

import { LogAlertRuleModel, type ILogAlertRule } from "./models/LogAlertRule.js";
import type { StepResult } from "@shared/schema";
import { isSendGridConfigured, sendSendGridAlert } from "./services/sendgrid.js";
import nodemailer from "nodemailer";

// ─── Public entry point ───────────────────────────────────────────────────────

export async function checkLogAlerts(
  flowId: string,
  flowName: string,
  stepResults: StepResult[]
): Promise<void> {
  let rules: ILogAlertRule[];
  try {
    rules = await LogAlertRuleModel.find({ flowId, enabled: true }).lean() as ILogAlertRule[];
  } catch (err) {
    console.error("[LogAlert] Failed to load rules:", err);
    return;
  }

  if (!rules.length) return;

  for (const rule of rules) {
    const match = findMatch(rule, stepResults);
    if (!match) continue;

    // Update bookkeeping (fire-and-forget)
    LogAlertRuleModel.updateOne(
      { _id: rule._id },
      { $inc: { triggerCount: 1 }, $set: { lastTriggeredAt: new Date() } }
    ).catch((e) => console.error("[LogAlert] Failed to update rule stats:", e));

    // Dispatch alerts (fire-and-forget; errors logged, never thrown)
    fireLogAlert(rule, flowName, match).catch((e) =>
      console.error("[LogAlert] Dispatch error:", e)
    );
  }
}

// ─── Pattern matching ─────────────────────────────────────────────────────────

interface MatchResult {
  stepIndex: number | null;
  description: string;
}

function patternMatches(text: string, pattern: string, matchType: string): boolean {
  if (!text) return false;
  if (matchType === "exact") return text.trim() === pattern.trim();
  return text.toLowerCase().includes(pattern.toLowerCase());
}

function findMatch(
  rule: ILogAlertRule,
  stepResults: StepResult[]
): MatchResult | null {
  for (const step of stepResults) {
    const idx = (step as any).stepIndex ?? null;

    if (rule.source === "console") {
      const logs: Array<{ type: string; text?: string; message?: string }> =
        (step as any).consoleLogs ?? [];
      for (const log of logs) {
        const text = log.text ?? log.message ?? "";
        if (patternMatches(text, rule.pattern, rule.matchType)) {
          return {
            stepIndex: idx,
            description:
              `Console [${log.type.toUpperCase()}] at step ${idx ?? "?"}: "${text}"`,
          };
        }
      }
    }

    if (rule.source === "failed_request") {
      const assets: Array<{ url: string; status?: number | null }> =
        (step as any).failedAssets ?? [];
      for (const asset of assets) {
        if (patternMatches(asset.url, rule.pattern, rule.matchType)) {
          const statusStr = asset.status != null ? ` (HTTP ${asset.status})` : "";
          return {
            stepIndex: idx,
            description:
              `Failed request at step ${idx ?? "?"}: ${asset.url}${statusStr}`,
          };
        }
      }
    }

    if (rule.source === "error") {
      const error: string = (step as any).error ?? "";
      if (patternMatches(error, rule.pattern, rule.matchType)) {
        return {
          stepIndex: idx,
          description: `Step error at step ${idx ?? "?"}: "${error}"`,
        };
      }
    }
  }
  return null;
}

// ─── Alert dispatch ───────────────────────────────────────────────────────────

async function fireLogAlert(
  rule: ILogAlertRule,
  flowName: string,
  match: MatchResult
): Promise<void> {
  const timestamp = new Date().toISOString();
  const alertLabel = rule.description || `pattern: "${rule.pattern}"`;
  const detail =
    `Log alert triggered — ${alertLabel}\n` +
    `Matched: ${match.description}\n` +
    `Flow: ${flowName}`;

  // ── Email ─────────────────────────────────────────────────────────────────
  if (rule.recipients.length > 0) {
    if (isSendGridConfigured()) {
      await sendSendGridAlert(rule.recipients, {
        monitorName: flowName,
        slug: rule.flowId,
        event: "failed",
        detail,
        timestamp,
      });
    } else {
      await sendSmtpAlert(rule.recipients, flowName, alertLabel, detail);
    }
  }

  // ── Webhooks ──────────────────────────────────────────────────────────────
  for (const url of rule.webhooks) {
    await sendWebhook(url, {
      flow: flowName,
      alert: alertLabel,
      pattern: rule.pattern,
      source: rule.source,
      matched: match.description,
      timestamp,
    }).catch((e) => console.error(`[LogAlert] Webhook error for ${url}:`, e));
  }
}

// ─── SMTP helper ──────────────────────────────────────────────────────────────

async function sendSmtpAlert(
  recipients: string[],
  flowName: string,
  alertLabel: string,
  body: string
): Promise<void> {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    console.warn("[LogAlert] No email transport configured (SendGrid or SMTP).");
    return;
  }
  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: parseInt(SMTP_PORT ?? "587"),
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });
  const subject = `[SynthMon] Log Alert: ${alertLabel} in "${flowName}"`;
  for (const to of recipients) {
    await transporter
      .sendMail({ from: SMTP_FROM ?? SMTP_USER, to, subject, text: body })
      .catch((e) => console.error(`[LogAlert] SMTP error for ${to}:`, e));
  }
}

// ─── Webhook helper ───────────────────────────────────────────────────────────

async function sendWebhook(url: string, payload: object): Promise<void> {
  const body = JSON.stringify(payload);
  const u = new URL(url);
  const mod = u.protocol === "https:"
    ? await import("https")
    : await import("http");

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
        res.on("data", () => {});
        res.on("end", () => {
          if (res.statusCode >= 200 && res.statusCode < 300) resolve();
          else reject(new Error(`HTTP ${res.statusCode}`));
        });
      }
    );
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}
