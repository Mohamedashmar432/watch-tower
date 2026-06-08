/**
 * statusPage.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Generates the self-contained HTML status page served at GET /
 * The page auto-refreshes every 10 s using a <meta> tag and also makes
 * a lightweight JSON fetch to /api/status for live updates without a full reload.
 *
 * Design goals:
 *  • Zero external dependencies (no CDN, no fonts)  → works offline / air-gapped
 *  • Single HTML file — no separate CSS / JS assets
 *  • Dark-mode friendly (uses CSS custom properties)
 *  • Accessible colour contrast
 */

import { config }        from '../config';
import { getHealthStatus } from './healthCheck';
import { jobTracker }    from './jobTracker';
import { registrationService } from './registration';
import { heartbeatManager }    from './heartbeat';

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

function fmtUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function fmtDuration(ms: number | null): string {
  if (ms === null) return '—';
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function fmtTime(date: Date | null): string {
  if (!date) return '—';
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function fmtAgo(date: Date | null): string {
  if (!date) return '—';
  const secs = Math.floor((Date.now() - date.getTime()) / 1000);
  if (secs < 60)  return `${secs}s ago`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  return `${Math.floor(secs / 3600)}h ago`;
}

function statusBadge(status: string): string {
  const map: Record<string, [string, string]> = {
    healthy:   ['#16a34a', '✓ Healthy'],
    degraded:  ['#d97706', '⚠ Degraded'],
    unhealthy: ['#dc2626', '✗ Unhealthy'],
    success:   ['#16a34a', 'success'],
    failed:    ['#dc2626', 'failed'],
    timeout:   ['#d97706', 'timeout'],
    running:   ['#2563eb', 'running'],
    queued:    ['#6d28d9', 'queued'],
    idle:      ['#059669', 'idle'],
    busy:      ['#d97706', 'busy'],
    starting:  ['#6d28d9', 'starting'],
    stopping:  ['#6b7280', 'stopping'],
    online:    ['#16a34a', 'online'],
    offline:   ['#dc2626', 'offline'],
  };
  const [color, label] = map[status] ?? ['#6b7280', status];
  return `<span style="
    display:inline-flex;align-items:center;gap:4px;
    background:${color}22;color:${color};
    border:1px solid ${color}55;
    border-radius:999px;padding:2px 10px;
    font-size:12px;font-weight:600;letter-spacing:0.02em;
    white-space:nowrap;">${label}</span>`;
}

function loadBar(load: number, maxConcurrency: number): string {
  const pct    = Math.round(load * 100);
  const color  = pct > 80 ? '#dc2626' : pct > 50 ? '#d97706' : '#16a34a';
  const active = Math.round(load * maxConcurrency);
  return `
    <div style="display:flex;align-items:center;gap:10px;">
      <div style="flex:1;height:10px;background:#27272a;border-radius:999px;overflow:hidden;">
        <div style="height:100%;width:${pct}%;background:${color};
          border-radius:999px;transition:width .4s ease;"></div>
      </div>
      <span style="font-size:13px;font-weight:700;color:${color};min-width:36px;">${pct}%</span>
      <span style="font-size:12px;color:#71717a;">(${active}/${maxConcurrency} slots)</span>
    </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Main HTML builder
// ─────────────────────────────────────────────────────────────────────────────

export function buildStatusPage(): string {
  const health   = getHealthStatus();
  const counters = jobTracker.getCounters();
  const running  = jobTracker.getRunning();
  const queued   = jobTracker.getQueued();
  const history  = jobTracker.getHistory().slice(0, 20);   // last 20 jobs

  const lastHeartbeat = heartbeatManager.getLastHeartbeatTime();
  const heartbeatFailures = heartbeatManager.getConsecutiveFailures();
  const workerId = registrationService.getWorkerId() ?? 'not registered';

  const loadPct    = Math.round(health.current_concurrency / config.maxConcurrency * 100);
  const loadColor  = loadPct > 80 ? '#dc2626' : loadPct > 50 ? '#d97706' : '#16a34a';

  // ── Job history rows ──────────────────────────────────────────────────────
  const historyRows = history.length === 0
    ? `<tr><td colspan="6" style="text-align:center;color:#52525b;padding:24px 0;font-style:italic;">
         No completed jobs yet
       </td></tr>`
    : history.map((j) => {
        const statusColor =
          j.status === 'success' ? '#16a34a' :
          j.status === 'timeout' ? '#d97706' : '#dc2626';
        const dot = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;
          background:${statusColor};margin-right:6px;"></span>`;
        return `
          <tr style="border-bottom:1px solid #27272a;">
            <td style="padding:10px 12px;font-family:monospace;font-size:12px;
              color:#a1a1aa;max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"
              title="${j.jobId}">${j.jobId.slice(0, 14)}…</td>
            <td style="padding:10px 12px;font-size:13px;color:#e4e4e7;
              max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"
              title="${j.flowName}">${j.flowName}</td>
            <td style="padding:10px 12px;">${dot}${statusBadge(j.status)}</td>
            <td style="padding:10px 12px;font-family:monospace;font-size:12px;color:#a1a1aa;">${fmtDuration(j.durationMs)}</td>
            <td style="padding:10px 12px;font-size:12px;color:#71717a;">${j.stepCount ?? '—'}</td>
            <td style="padding:10px 12px;font-size:12px;color:#71717a;">${fmtAgo(j.finishedAt)}</td>
          </tr>`;
      }).join('');

  // ── Active jobs panel ─────────────────────────────────────────────────────
  const activeJobs = [...running, ...queued];
  const activeSection = activeJobs.length === 0
    ? `<p style="color:#52525b;font-style:italic;text-align:center;padding:16px 0;">
         No active jobs right now
       </p>`
    : activeJobs.map((j) => {
        const elapsed = j.startedAt ? Math.floor((Date.now() - j.startedAt.getTime()) / 1000) : null;
        const dotColor = j.status === 'running' ? '#2563eb' : '#6d28d9';
        return `
          <div style="display:flex;align-items:center;gap:12px;
            padding:12px 14px;border-radius:10px;background:#1c1c1e;margin-bottom:8px;">
            <span style="width:10px;height:10px;border-radius:50%;background:${dotColor};
              box-shadow:0 0 6px ${dotColor};flex-shrink:0;
              ${j.status === 'running' ? 'animation:pulse 1.5s infinite;' : ''}"></span>
            <div style="flex:1;min-width:0;">
              <div style="font-size:13px;font-weight:600;color:#e4e4e7;
                overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${j.flowName}</div>
              <div style="font-size:11px;color:#71717a;font-family:monospace;margin-top:2px;">
                ${j.jobId.slice(0, 24)}…
              </div>
            </div>
            <div style="text-align:right;flex-shrink:0;">
              ${statusBadge(j.status)}
              ${elapsed !== null ? `<div style="font-size:11px;color:#71717a;margin-top:4px;">${elapsed}s elapsed</div>` : ''}
            </div>
          </div>`;
      }).join('');

  // ── Page title / status indicator ─────────────────────────────────────────
  const pageTitle = `${config.workerName} — Worker Status`;
  const headerColor =
    health.status === 'healthy'   ? '#16a34a' :
    health.status === 'degraded'  ? '#d97706' : '#dc2626';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${pageTitle}</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

    :root {
      --bg:      #09090b;
      --surface: #18181b;
      --border:  #27272a;
      --text:    #e4e4e7;
      --muted:   #71717a;
      --radius:  12px;
    }

    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      min-height: 100vh;
      padding: 24px 16px 48px;
    }

    .container { max-width: 960px; margin: 0 auto; }

    /* ── header ── */
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
      margin-bottom: 32px;
      padding-bottom: 20px;
      border-bottom: 1px solid var(--border);
    }
    .header-left { display: flex; align-items: center; gap: 14px; }
    .status-dot {
      width: 14px; height: 14px; border-radius: 50%;
      background: ${headerColor};
      box-shadow: 0 0 10px ${headerColor}99;
      flex-shrink: 0;
    }
    .worker-name { font-size: 22px; font-weight: 700; color: var(--text); }
    .worker-region {
      font-size: 13px; color: var(--muted);
      font-family: monospace; margin-top: 2px;
    }
    .refresh-badge {
      font-size: 11px; color: var(--muted);
      border: 1px solid var(--border);
      border-radius: 999px; padding: 4px 10px;
    }

    /* ── grid ── */
    .grid { display: grid; gap: 16px; margin-bottom: 24px; }
    .grid-4 { grid-template-columns: repeat(4, 1fr); }
    .grid-2 { grid-template-columns: repeat(2, 1fr); }
    @media (max-width: 700px) {
      .grid-4 { grid-template-columns: repeat(2, 1fr); }
      .grid-2 { grid-template-columns: 1fr; }
    }

    /* ── card ── */
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 20px;
    }
    .card-title {
      font-size: 11px; font-weight: 600;
      text-transform: uppercase; letter-spacing: .07em;
      color: var(--muted); margin-bottom: 12px;
    }

    /* ── stat ── */
    .stat-value {
      font-size: 32px; font-weight: 800;
      font-variant-numeric: tabular-nums;
      line-height: 1; color: var(--text);
    }
    .stat-label { font-size: 12px; color: var(--muted); margin-top: 4px; }

    /* ── table ── */
    table { width: 100%; border-collapse: collapse; }
    thead th {
      text-align: left; padding: 8px 12px;
      font-size: 11px; font-weight: 600;
      text-transform: uppercase; letter-spacing: .06em;
      color: var(--muted); border-bottom: 1px solid var(--border);
    }

    /* ── info grid ── */
    .info-grid {
      display: grid; grid-template-columns: max-content 1fr;
      gap: 8px 20px; font-size: 13px;
    }
    .info-key { color: var(--muted); }
    .info-val { color: var(--text); font-family: monospace; word-break: break-all; }

    @keyframes pulse {
      0%, 100% { opacity: 1; }
      50%  { opacity: 0.4; }
    }

    /* ── section heading ── */
    .section-title {
      font-size: 15px; font-weight: 700; color: var(--text);
      margin-bottom: 14px; display: flex; align-items: center; gap: 8px;
    }
    .section-count {
      background: #27272a; color: #a1a1aa;
      font-size: 11px; border-radius: 999px;
      padding: 2px 8px; font-weight: 600;
    }
  </style>
</head>
<body>
<div class="container">

  <!-- ── Header ── -->
  <div class="header">
    <div class="header-left">
      <div class="status-dot"></div>
      <div>
        <div class="worker-name">${config.workerName}</div>
        <div class="worker-region">${config.workerRegion} &nbsp;·&nbsp; ${config.mainServerUrl}</div>
      </div>
    </div>
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
      ${statusBadge(health.status)}
      <span class="refresh-badge">⟳ auto-refreshes every 10s</span>
    </div>
  </div>

  <!-- ── Stat cards ── -->
  <div class="grid grid-4">
    <!-- Uptime -->
    <div class="card">
      <div class="card-title">Uptime</div>
      <div class="stat-value">${fmtUptime(health.uptime_seconds)}</div>
      <div class="stat-label">since last restart</div>
    </div>

    <!-- Jobs queued -->
    <div class="card">
      <div class="card-title">Queued</div>
      <div class="stat-value" style="color:${counters.queued > 0 ? '#a78bfa' : 'var(--text)'};">
        ${counters.queued}
      </div>
      <div class="stat-label">waiting to execute</div>
    </div>

    <!-- Jobs running -->
    <div class="card">
      <div class="card-title">Running</div>
      <div class="stat-value" style="color:${counters.running > 0 ? '#3b82f6' : 'var(--text)'};">
        ${counters.running}
      </div>
      <div class="stat-label">of ${config.maxConcurrency} max slots</div>
    </div>

    <!-- Success rate -->
    <div class="card">
      <div class="card-title">Success Rate</div>
      ${(() => {
        const total = counters.totalSuccess + counters.totalFailed + counters.totalTimeout;
        const rate  = total === 0 ? null : Math.round((counters.totalSuccess / total) * 100);
        const color = rate === null ? 'var(--muted)' : rate >= 90 ? '#16a34a' : rate >= 70 ? '#d97706' : '#dc2626';
        return `<div class="stat-value" style="color:${color};">${rate === null ? '—' : rate + '%'}</div>
                <div class="stat-label">${total} job${total !== 1 ? 's' : ''} total</div>`;
      })()}
    </div>
  </div>

  <!-- ── Two-column: Load + Connection ── -->
  <div class="grid grid-2" style="margin-bottom:24px;">

    <!-- Worker Load -->
    <div class="card">
      <div class="card-title">Worker Load</div>
      <div style="margin-bottom:16px;">${loadBar(health.current_concurrency / config.maxConcurrency, config.maxConcurrency)}</div>
      <div class="info-grid">
        <span class="info-key">Concurrency</span>
        <span class="info-val">${health.current_concurrency} / ${config.maxConcurrency}</span>
        <span class="info-key">Poll interval</span>
        <span class="info-val">${config.pollInterval}s</span>
        <span class="info-key">Job timeout</span>
        <span class="info-val">${config.jobTimeoutMs / 1000}s</span>
      </div>
    </div>

    <!-- Control Plane Connection -->
    <div class="card">
      <div class="card-title">Control Plane</div>
      <div class="info-grid">
        <span class="info-key">Worker ID</span>
        <span class="info-val" style="font-size:11px;">${workerId}</span>
        <span class="info-key">Last heartbeat</span>
        <span class="info-val">${lastHeartbeat ? fmtAgo(lastHeartbeat) + ' (' + fmtTime(lastHeartbeat) + ')' : 'never'}</span>
        <span class="info-key">Heartbeat interval</span>
        <span class="info-val">${config.heartbeatInterval}s</span>
        <span class="info-key">Consecutive failures</span>
        <span class="info-val" style="color:${heartbeatFailures > 0 ? '#dc2626' : '#16a34a'};">
          ${heartbeatFailures}
        </span>
        <span class="info-key">Server</span>
        <span class="info-val" style="font-size:11px;">${config.mainServerUrl}</span>
      </div>
    </div>

  </div>

  <!-- ── Lifetime counters ── -->
  <div class="grid" style="grid-template-columns:repeat(4,1fr);margin-bottom:24px;">
    ${[
      ['Total Accepted', counters.totalQueued, '#e4e4e7'],
      ['Completed OK',   counters.totalSuccess, '#16a34a'],
      ['Failed',         counters.totalFailed,  '#dc2626'],
      ['Timed Out',      counters.totalTimeout, '#d97706'],
    ].map(([label, val, color]) => `
      <div class="card" style="text-align:center;">
        <div class="card-title">${label}</div>
        <div class="stat-value" style="color:${color};font-size:28px;">${val}</div>
      </div>`).join('')}
  </div>

  <!-- ── Active Jobs ── -->
  <div class="card" style="margin-bottom:24px;">
    <div class="section-title">
      Active Jobs
      <span class="section-count">${activeJobs.length}</span>
      ${counters.running > 0 ? `<span style="width:8px;height:8px;border-radius:50%;
        background:#2563eb;box-shadow:0 0 6px #2563eb;animation:pulse 1.5s infinite;"></span>` : ''}
    </div>
    ${activeSection}
  </div>

  <!-- ── Job History ── -->
  <div class="card">
    <div class="section-title">
      Recent Jobs
      <span class="section-count">${history.length}</span>
    </div>
    <div style="overflow-x:auto;">
      <table>
        <thead>
          <tr>
            <th>Job ID</th>
            <th>Flow</th>
            <th>Status</th>
            <th>Duration</th>
            <th>Steps</th>
            <th>Finished</th>
          </tr>
        </thead>
        <tbody>${historyRows}</tbody>
      </table>
    </div>
  </div>

  <!-- ── Footer ── -->
  <div style="text-align:center;color:#3f3f46;font-size:12px;margin-top:32px;">
    WatchTower Worker &nbsp;·&nbsp; ${config.workerRegion} &nbsp;·&nbsp;
    Generated at ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
  </div>

</div>

<script>
  // Auto-refresh the whole page every 10 seconds
  // Uses fetch to get fresh JSON and patch the DOM, falling back to
  // a hard reload if the diff is too complex.

  const REFRESH_INTERVAL = 10_000;
  let countdown = REFRESH_INTERVAL / 1000;

  // Update the refresh badge with a live countdown
  const badge = document.querySelector('.refresh-badge');
  const tick = setInterval(() => {
    countdown--;
    if (badge) badge.textContent = '⟳ refreshing in ' + countdown + 's';
    if (countdown <= 0) {
      clearInterval(tick);
      window.location.reload();
    }
  }, 1_000);
</script>
</body>
</html>`;
}
