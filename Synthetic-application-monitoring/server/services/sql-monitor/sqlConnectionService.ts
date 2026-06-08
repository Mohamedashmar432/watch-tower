import mssql from "mssql";
import type { ISqlJobMonitor } from "../../models/SqlJobMonitor.js";
import { vault } from "../../vault.js";

export interface SqlJobResult {
  jobName: string;
  status: "success" | "failed" | "cancelled" | "retry";
  runDate: Date;
  durationMs: number;
  rawStatus: number;
}

/**
 * Query the SQL Server agent job history for the most recent completed run
 * of the job specified in the monitor.
 *
 * NEVER logs passwords or connection strings.
 */
export async function querySqlJobHistory(
  monitor: ISqlJobMonitor
): Promise<SqlJobResult | null> {
  const loginPair = await vault.getLoginPair(monitor.credentialId);
  if (!loginPair) {
    throw new Error(
      `Credential ${monitor.credentialId} not found or is not a login_pair`
    );
  }

  // Strip "tcp:" prefix and any embedded ",port" suffix that may have been stored
  // from an SSMS-style connection string (e.g. "tcp:host.windows.net,3342")
  const cleanHost = monitor.host
    .replace(/^tcp:/i, "")
    .replace(/,\d+$/, "")
    .trim();

  const config: any = {
    server: cleanHost,
    port: monitor.port,
    database: monitor.database,
    user: loginPair.username,
    password: loginPair.password,
    options: {
      // Azure SQL MI: encrypt=true required; trustServerCertificate=true because
      // Node.js TLS cannot validate Microsoft's Azure cert chain the same way SSMS/Windows
      // does. The connection is still fully encrypted — only CA-chain pinning is skipped.
      encrypt: monitor.databaseType === "azure_sql",
      trustServerCertificate: true,
      connectTimeout: 15000,
      requestTimeout: 30000,
    },
  };

  const pool = new mssql.ConnectionPool(config);

  try {
    await pool.connect();

    const request = pool.request() as any;
    request.input("jobName", mssql.VarChar(256), monitor.jobName);

        const result: any = await request.query(`
      SELECT TOP 1
        j.name AS job_name,
        h.run_status,
        h.run_date,
        h.run_time,
        h.run_duration
      FROM msdb.dbo.sysjobs j
      JOIN msdb.dbo.sysjobhistory h ON j.job_id = h.job_id
      WHERE j.name = @jobName
        AND h.step_id = 0
      ORDER BY h.run_date DESC, h.run_time DESC
    `);

    if (!result.recordset || result.recordset.length === 0) {
      return null;
    }

    const row = result.recordset[0];

    // Parse run_date (YYYYMMDD int) + run_time (HHMMSS int) into a Date
    const dateStr = String(row.run_date).padStart(8, "0");
    const timeStr = String(row.run_time).padStart(6, "0");

    const year  = parseInt(dateStr.substring(0, 4), 10);
    const month = parseInt(dateStr.substring(4, 6), 10) - 1; // zero-indexed
    const day   = parseInt(dateStr.substring(6, 8), 10);
    const hour  = parseInt(timeStr.substring(0, 2), 10);
    const min   = parseInt(timeStr.substring(2, 4), 10);
    const sec   = parseInt(timeStr.substring(4, 6), 10);

    const runDate = new Date(Date.UTC(year, month, day, hour, min, sec));

    // Parse run_duration (HHMMSS int) into milliseconds
    const durStr = String(row.run_duration).padStart(6, "0");
    const durHH  = parseInt(durStr.substring(0, 2), 10);
    const durMM  = parseInt(durStr.substring(2, 4), 10);
    const durSS  = parseInt(durStr.substring(4, 6), 10);
    const durationMs = (durHH * 3600 + durMM * 60 + durSS) * 1000;

    // Map run_status: 0=failed, 1=success, 2=retry, 3=cancelled
    const statusMap: Record<number, "failed" | "success" | "retry" | "cancelled"> = {
      0: "failed",
      1: "success",
      2: "retry",
      3: "cancelled",
    };
    const status = statusMap[row.run_status] ?? "failed";

    return {
      jobName: row.job_name,
      status,
      runDate,
      durationMs,
      rawStatus: row.run_status,
    };
  } finally {
    pool.close().catch(() => {});
  }
}
