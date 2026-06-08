import sgMail from "@sendgrid/mail";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface AlertEmailPayload {
  monitorName: string;
  slug: string;
  event: "failed" | "missed" | "timeout" | "delayed";
  detail?: string;
  timestamp: string;
}

// ── Config check ──────────────────────────────────────────────────────────────

export function isSendGridConfigured(): boolean {
  return !!(process.env.SENDGRID_API_KEY && process.env.SENDGRID_FROM_EMAIL);
}

/** Global recipients from env (comma-separated). Merged with per-monitor channels. */
export function getGlobalRecipients(): string[] {
  const raw = process.env.SENDGRID_ALERT_RECIPIENTS || "";
  return raw
    .split(",")
    .map((r) => r.trim())
    .filter(Boolean);
}

// ── HTML template ─────────────────────────────────────────────────────────────

const EVENT_COLOR: Record<AlertEmailPayload["event"], string> = {
  failed:  "#ef4444",
  missed:  "#f59e0b",
  timeout: "#f97316",
  delayed: "#d97706",
};

const EVENT_ICON: Record<AlertEmailPayload["event"], string> = {
  failed:  "🔴",
  missed:  "⚠️",
  timeout: "⏱️",
  delayed: "🐢",
};

function buildHtml(payload: AlertEmailPayload): string {
  const color   = EVENT_COLOR[payload.event];
  const label   = payload.event.toUpperCase();
  const dashUrl = process.env.DASHBOARD_URL || "";
  const env     = process.env.NODE_ENV || "production";

  const detailRow = payload.detail
    ? `<tr>
        <td class="label">Detail</td>
        <td class="value">
          <div style="background:#fef2f2;border-left:3px solid #ef4444;padding:10px 14px;
               border-radius:4px;font-family:monospace;font-size:13px;color:#7f1d1d;
               word-break:break-all">${escapeHtml(payload.detail)}</div>
        </td>
      </tr>`
    : "";

  const dashBtn = dashUrl
    ? `<a href="${dashUrl}/batch-monitors"
          style="display:inline-block;background:#3b82f6;color:#fff;text-decoration:none;
                 padding:10px 24px;border-radius:6px;font-size:14px;font-weight:500">
         View Dashboard
       </a>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>SynthMon Alert</title>
</head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
    <tr>
      <td align="center" style="padding:40px 16px">
        <table width="560" cellpadding="0" cellspacing="0" role="presentation"
               style="background:#fff;border-radius:8px;overflow:hidden;
                      box-shadow:0 1px 3px rgba(0,0,0,.1)">

          <!-- Header -->
          <tr>
            <td style="background:${color};padding:24px 32px">
              <p style="margin:0;color:rgba(255,255,255,.75);font-size:12px;
                        font-weight:600;letter-spacing:.08em;text-transform:uppercase">
                SynthMon Alert
              </p>
              <h1 style="margin:6px 0 0;color:#fff;font-size:22px;font-weight:700">
                ${EVENT_ICON[payload.event]} ${escapeHtml(payload.monitorName)} — ${label}
              </h1>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:28px 32px">
              <table width="100%" cellpadding="0" cellspacing="0" role="presentation"
                     style="border-collapse:collapse">
                <style>
                  .label { width:130px;padding:8px 0;color:#6b7280;font-size:13px;
                           font-weight:500;vertical-align:top }
                  .value { padding:8px 0;color:#111827;font-size:14px;vertical-align:top }
                  tr + tr td { border-top:1px solid #f1f5f9 }
                </style>
                <tr>
                  <td class="label">Status</td>
                  <td class="value">
                    <span style="display:inline-block;padding:2px 10px;border-radius:999px;
                                 font-size:12px;font-weight:600;color:#fff;
                                 background:${color}">${label}</span>
                  </td>
                </tr>
                <tr>
                  <td class="label">Monitor</td>
                  <td class="value">${escapeHtml(payload.monitorName)}</td>
                </tr>
                <tr>
                  <td class="label">Slug</td>
                  <td class="value" style="font-family:monospace;font-size:13px">${escapeHtml(payload.slug)}</td>
                </tr>
                <tr>
                  <td class="label">Environment</td>
                  <td class="value">${escapeHtml(env)}</td>
                </tr>
                <tr>
                  <td class="label">Time</td>
                  <td class="value">${new Date(payload.timestamp).toUTCString()}</td>
                </tr>
                ${detailRow}
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="border-top:1px solid #f1f5f9;padding:20px 32px;text-align:center">
              ${dashBtn}
              <p style="margin:${dashUrl ? "14px" : "0"} 0 0;color:#9ca3af;font-size:12px">
                Sent by SynthMon Watchdog · ${new Date(payload.timestamp).toISOString()}
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildSubject(payload: AlertEmailPayload): string {
  return `${EVENT_ICON[payload.event]} [SynthMon] ${payload.monitorName} — ${payload.event.toUpperCase()}`;
}

function buildText(payload: AlertEmailPayload): string {
  return [
    `SynthMon Alert`,
    ``,
    `Monitor: ${payload.monitorName} (${payload.slug})`,
    `Status:  ${payload.event.toUpperCase()}`,
    `Env:     ${process.env.NODE_ENV || "production"}`,
    `Time:    ${new Date(payload.timestamp).toUTCString()}`,
    payload.detail ? `Detail:  ${payload.detail}` : null,
    ``,
    process.env.DASHBOARD_URL
      ? `Dashboard: ${process.env.DASHBOARD_URL}/batch-monitors`
      : null,
  ]
    .filter((l) => l !== null)
    .join("\n");
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ── Send with retry ───────────────────────────────────────────────────────────

/**
 * Send alert emails via SendGrid.
 * Retries up to `maxRetries` times with linear back-off (1 s × attempt).
 * Never throws — failures are logged so the alert pipeline is never blocked.
 */
export async function sendSendGridAlert(
  recipients: string[],
  payload: AlertEmailPayload,
  maxRetries = 3
): Promise<void> {
  if (!isSendGridConfigured()) return;

  const unique = [...new Set(recipients.filter(Boolean))];
  if (unique.length === 0) return;

  const apiKey  = process.env.SENDGRID_API_KEY!;
  const from    = process.env.SENDGRID_FROM_EMAIL!;
  sgMail.setApiKey(apiKey);

  const msg = {
    to:      unique,
    from,
    subject: buildSubject(payload),
    text:    buildText(payload),
    html:    buildHtml(payload),
  };

  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      // sendMultiple sends individual copies — recipients never see each other
      await sgMail.sendMultiple(msg);
      console.log(
        `[SendGrid] Alert sent to [${unique.join(", ")}] ` +
        `event=${payload.event} monitor=${payload.monitorName} (attempt ${attempt})`
      );
      return;
    } catch (err: any) {
      lastErr = err;
      const detail = err?.response?.body?.errors?.[0]?.message ?? err?.message ?? String(err);
      console.warn(`[SendGrid] Attempt ${attempt}/${maxRetries} failed: ${detail}`);
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, attempt * 1_000));
      }
    }
  }
  console.error("[SendGrid] All retries exhausted. Last error:", lastErr);
}
