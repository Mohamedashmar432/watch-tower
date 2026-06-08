import type { ISqlJobMonitor } from "../../models/SqlJobMonitor.js";
import type { SqlJobResult } from "./sqlConnectionService.js";

/**
 * Query Azure Monitor Metrics to determine database health for an Azure SQL resource.
 *
 * IMPORTANT: Azure Monitor metrics (connection_failed, deadlock, cpu_percent …) reflect
 * *database-level health*, NOT SQL Agent job execution history. To check whether a
 * specific SQL Agent job ran successfully you MUST use direct SQL connection mode, which
 * queries msdb.dbo.sysjobhistory directly.  Azure Monitor mode is best used for Azure
 * SQL Database (logical server) health monitoring, not SQL Agent job tracking.
 *
 * Resource path differences:
 *   Logical server  → Microsoft.Sql/servers/{name}/databases/{db}
 *   Managed Instance → Microsoft.Sql/managedInstances/{name}/databases/{db}
 *
 * Uses OAuth2 client credentials flow to obtain a Bearer token.
 * NEVER logs secrets or connection strings.
 */
export async function queryAzureMonitorJobStatus(
  monitor: ISqlJobMonitor,
  perMonitorCreds?: { tenantId: string; clientId: string; clientSecret: string }
): Promise<SqlJobResult | null> {
  const { azureSubscriptionId, azureResourceGroup, azureSqlServerName } = monitor;

  if (!azureSubscriptionId || !azureResourceGroup || !azureSqlServerName) {
    throw new Error(
      "Azure Monitor mode requires azureSubscriptionId, azureResourceGroup, and azureSqlServerName"
    );
  }

  // Use per-monitor credentials first, then fall back to env vars
  const tenantId     = perMonitorCreds?.tenantId     ?? process.env.AZURE_TENANT_ID;
  const clientId     = perMonitorCreds?.clientId     ?? process.env.AZURE_CLIENT_ID;
  const clientSecret = perMonitorCreds?.clientSecret ?? process.env.AZURE_CLIENT_SECRET;

  if (!tenantId || !clientId || !clientSecret) {
    throw new Error(
      "Azure Monitor mode requires a Tenant ID, Client ID, and Client Secret — " +
      "enter them in the monitor's credentials step or set AZURE_TENANT_ID / AZURE_CLIENT_ID / AZURE_CLIENT_SECRET environment variables."
    );
  }

  // ── Step 1: obtain access token via client credentials ──────────────────────
  const tokenUrl = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;
  const tokenBody = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "client_credentials",
    scope: "https://management.azure.com/.default",
  });

  const tokenResponse = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: tokenBody.toString(),
  });

  if (!tokenResponse.ok) {
    throw new Error(`Failed to obtain Azure access token: HTTP ${tokenResponse.status}`);
  }

  const tokenData = (await tokenResponse.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    throw new Error("Azure token response did not include access_token");
  }

  const accessToken = tokenData.access_token;

  // ── Step 2: choose resource provider based on resource type ─────────────────
  // azureResourceType: "managed_instance" → Microsoft.Sql/managedInstances/{name}/databases/{db}
  //                    "logical_server"   → Microsoft.Sql/servers/{name}/databases/{db}  (default)
  const resourceType = (monitor as any).azureResourceType ?? "logical_server";
  const providerPath =
    resourceType === "managed_instance"
      ? `Microsoft.Sql/managedInstances/${azureSqlServerName}/databases/${monitor.database}`
      : `Microsoft.Sql/servers/${azureSqlServerName}/databases/${monitor.database}`;

  const resourceUri = `/subscriptions/${azureSubscriptionId}/resourceGroups/${azureResourceGroup}/providers/${providerPath}`;

  // ── Step 3: build metrics URL ────────────────────────────────────────────────
  const now = new Date();
  const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  const nowISO = now.toISOString();
  const lastHourISO = oneHourAgo.toISOString();

  // Metrics available on both SQL DB and SQL MI databases.
  // Note: these are database health metrics — they do NOT indicate whether a specific
  // SQL Agent job succeeded or failed. For SQL Agent job monitoring use direct connection.
  const metricsUrl =
    `https://management.azure.com${resourceUri}/providers/microsoft.insights/metrics` +
    `?api-version=2018-01-01` +
    `&metricnames=connection_failed,deadlock,cpu_percent` +
    `&timespan=${lastHourISO}/${nowISO}` +
    `&interval=PT1H` +
    `&aggregation=Total`;

  // ── Step 4: call Azure Monitor API ──────────────────────────────────────────
  const metricsResponse = await fetch(metricsUrl, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
  });

  if (!metricsResponse.ok) {
    const body = await metricsResponse.text().catch(() => "");
    // Provide a more actionable error message for 404
    if (metricsResponse.status === 404) {
      throw new Error(
        `Azure resource not found (404). ` +
        `Verify the Resource Group ("${azureResourceGroup}"), ` +
        `Server/Instance Name ("${azureSqlServerName}"), ` +
        `Database ("${monitor.database}"), ` +
        `and Resource Type (${resourceType === "managed_instance" ? "Managed Instance" : "Logical Server"}) are correct. ` +
        `If this is a SQL Managed Instance, make sure "Resource Type" is set to "Managed Instance" in the form.`
      );
    }
    if (metricsResponse.status === 403) {
      throw new Error(
        `Access denied (403). The service principal needs the "Monitoring Reader" role on the resource group or subscription.`
      );
    }
    throw new Error(`Azure Monitor API returned HTTP ${metricsResponse.status}: ${body.slice(0, 200)}`);
  }

  const metricsData = (await metricsResponse.json()) as {
    value?: Array<{
      name?: { value?: string };
      timeseries?: Array<{
        data?: Array<{ timeStamp?: string; total?: number }>;
      }>;
    }>;
  };

  // ── Step 5: parse response ───────────────────────────────────────────────────
  if (!metricsData.value || metricsData.value.length === 0) {
    return null;
  }

  let connectionFailedTotal = 0;
  let deadlockTotal = 0;
  let latestTimestamp: string | null = null;

  for (const metric of metricsData.value) {
    const metricName = metric.name?.value ?? "";
    const timeseries = metric.timeseries ?? [];
    const dataPoints = timeseries[0]?.data ?? [];

    if (dataPoints.length === 0) continue;

    const latestPoint = dataPoints[dataPoints.length - 1];
    if (!latestTimestamp && latestPoint.timeStamp) {
      latestTimestamp = latestPoint.timeStamp;
    }

    const total = latestPoint.total ?? 0;

    if (metricName === "connection_failed") connectionFailedTotal = total;
    else if (metricName === "deadlock") deadlockTotal = total;
  }

  if (!latestTimestamp) {
    return null;
  }

  // Database health: any connection failures or deadlocks = problem
  const hasProblem = connectionFailedTotal > 0 || deadlockTotal > 0;
  const status: "success" | "failed" = hasProblem ? "failed" : "success";

  return {
    jobName: monitor.jobName,
    status,
    runDate: new Date(latestTimestamp),
    durationMs: 0,
    rawStatus: hasProblem ? 0 : 1,
  };
}
