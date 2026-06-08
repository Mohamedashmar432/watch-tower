import type { Express } from "express";
import mssql from "mssql";
import { SqlJobMonitor } from "./models/SqlJobMonitor.js";
import { SqlJobExecution } from "./models/SqlJobExecution.js";
import { vault } from "./vault.js";

export function registerSqlJobRoutes(app: Express) {
  // ── POST /api/sql-job-monitors/test-connection ──────────────────────────────
  app.post("/api/sql-job-monitors/test-connection", async (req, res) => {
    const { host, port, database, username, password, databaseType } = req.body;
    if (!host || !database || !username || !password) {
      return res.status(400).json({ error: "host, database, username, password are required" });
    }
    const isAzure = databaseType === "azure_sql";
    const defaultPort = isAzure ? 3342 : 1433;
    const resolvedPort = Number(port ?? defaultPort);

    // Strip "tcp:" prefix and any embedded ",port" suffix copied from an SSMS connection string
    // e.g. "tcp:host.windows.net,3342" → "host.windows.net"
    const cleanHost = String(host)
      .replace(/^tcp:/i, "")
      .replace(/,\d+$/, "")
      .trim();

    try {
      const config: any = {
        server: cleanHost,
        port: resolvedPort,
        database,
        user: username,
        password,
        options: {
          // encrypt=true required for Azure SQL MI; trustServerCertificate=true because
          // Node.js TLS cannot validate Microsoft's Azure cert chain the same way SSMS/Windows
          // does — connection is still fully encrypted, CA-chain pinning is skipped.
          encrypt: isAzure,
          trustServerCertificate: true,
          connectTimeout: 15_000,
          requestTimeout: 15_000,
        },
      };
      const pool = new mssql.ConnectionPool(config);
      await pool.connect();
      await pool.request().query("SELECT 1 AS test");
      await pool.close();
      res.json({ success: true, message: `Connected to ${cleanHost}:${resolvedPort} — database "${database}" is reachable.` });
    } catch (err: any) {
      const rawMessage: string = err?.message || "Connection failed";
      const errorCode: string = err?.code || err?.name || "";

      // Mask the password in case it leaked into the error text
      let safeRaw = rawMessage;
      if (password) {
        safeRaw = safeRaw.replace(
          new RegExp(password.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"),
          "***"
        );
      }

      let friendlyMessage: string;
      if (safeRaw.includes("ECONNREFUSED") || safeRaw.includes("ETIMEDOUT") || safeRaw.includes("ESOCKET") || safeRaw.includes("ENOTFOUND")) {
        friendlyMessage = `Cannot reach ${cleanHost}:${resolvedPort} — check host/port and NSG/firewall rules.${isAzure ? " Ensure public endpoint is enabled and NSG allows inbound TCP 3342." : ""}`;
      } else if (safeRaw.includes("Login failed") || safeRaw.includes("18456")) {
        friendlyMessage = "Login failed — check username and password.";
      } else if (safeRaw.includes("Cannot open database") || safeRaw.includes("4060")) {
        friendlyMessage = `Database "${database}" does not exist or the login lacks access.`;
      } else if (safeRaw.includes("certificate") || safeRaw.includes("SSL") || safeRaw.includes("TLS")) {
        friendlyMessage = "TLS/SSL handshake failed — the server certificate could not be validated.";
      } else {
        friendlyMessage = safeRaw;
      }

      // Always include the raw error and code so the client can show full details for diagnosis
      res.json({ success: false, message: friendlyMessage, rawError: safeRaw, errorCode });
    }
  });

  // ── GET /api/sql-job-monitors ───────────────────────────────────────────────
  app.get("/api/sql-job-monitors", async (_req, res) => {
    try {
      const monitors = await SqlJobMonitor.find().sort({ createdAt: -1 });

      const result = await Promise.all(
        monitors.map(async (m) => {
          const lastExecution = await SqlJobExecution.findOne({
            monitorId: m.id,
          })
            .sort({ checkedAt: -1 })
            .lean();

          let username = "***";
          try {
            const loginPair = await vault.getLoginPair(m.credentialId);
            if (loginPair) username = loginPair.username;
          } catch {
            // credential not found — return masked
          }

          return {
            ...m.toJSON(),
            username,
            password: "***",
            lastExecution: lastExecution ?? null,
          };
        })
      );

      res.json(result);
    } catch {
      res.status(500).json({ error: "Failed to fetch SQL job monitors" });
    }
  });

  // ── POST /api/sql-job-monitors ─────────────────────────────────────────────
  app.post("/api/sql-job-monitors", async (req, res) => {
    try {
      const {
        name,
        host,
        database,
        databaseType,
        jobName,
        expectedSchedule,
        username,
        password,
        port,
        timeoutSeconds,
        checkIntervalSeconds,
        enabled,
        alertChannels,
        projectName,
        tags,
        clientName,
      } = req.body;

      if (!name || !host || !database || !databaseType || !jobName || !expectedSchedule) {
        return res.status(400).json({ error: "Required fields: name, host, database, databaseType, jobName, expectedSchedule" });
      }
      if (!username || !password) {
        return res.status(400).json({ error: "username and password are required" });
      }

      // Store credentials in vault — never raw
      const credential = await vault.createCredential({
        type: "login_pair",
        name: `sql-${name}`,
        value: "",
        usernameValue: username,
        passwordValue: password,
      });

      // Auto-resolve port: Azure MI public endpoint = 3342, SQL Server = 1433
      const isAzure = databaseType === "azure_sql";
      const resolvedPort = port ?? (isAzure ? 3342 : 1433);

      const monitor = await SqlJobMonitor.create({
        name,
        databaseType,
        connectionMode: "direct",
        host,
        port: resolvedPort,
        database,
        credentialId: credential.id,
        jobName,
        expectedSchedule,
        timeoutSeconds: timeoutSeconds ?? 3600,
        checkIntervalSeconds: checkIntervalSeconds ?? 300,
        enabled: enabled !== undefined ? enabled : true,
        alertChannels: alertChannels ?? [],
        clientName: clientName || "Default Client",
        projectName: projectName || "Default",
        tags: Array.isArray(tags) ? tags : [],
      });

      res.status(201).json({
        ...monitor.toJSON(),
        username,
        password: "***",
      });
    } catch (err: any) {
      console.error("[SqlJobRoutes] POST error:", err?.message);
      res.status(500).json({ error: "Failed to create SQL job monitor" });
    }
  });

  // ── GET /api/sql-job-monitors/:id ──────────────────────────────────────────
  app.get("/api/sql-job-monitors/:id", async (req, res) => {
    try {
      const monitor = await SqlJobMonitor.findById(req.params.id);
      if (!monitor) return res.status(404).json({ error: "Not found" });

      const executions = await SqlJobExecution.find({
        monitorId: monitor.id,
      })
        .sort({ checkedAt: -1 })
        .limit(20)
        .lean();

      let username = "***";
      try {
        const loginPair = await vault.getLoginPair(monitor.credentialId);
        if (loginPair) username = loginPair.username;
      } catch {
        // credential not found — return masked
      }

      res.json({
        ...monitor.toJSON(),
        username,
        password: "***",
        executions,
      });
    } catch {
      res.status(500).json({ error: "Failed to fetch SQL job monitor" });
    }
  });

  // ── PATCH /api/sql-job-monitors/:id ───────────────────────────────────────
  app.patch("/api/sql-job-monitors/:id", async (req, res) => {
    try {
      const monitor = await SqlJobMonitor.findById(req.params.id);
      if (!monitor) return res.status(404).json({ error: "Not found" });

      const allowed = [
        "name",
        "host",
        "port",
        "database",
        "jobName",
        "expectedSchedule",
        "timeoutSeconds",
        "checkIntervalSeconds",
        "enabled",
        "alertChannels",
        "clientName",
        "projectName",
        "tags",
      ];

      const patch: Record<string, any> = {};
      for (const k of allowed) {
        if (req.body[k] !== undefined) patch[k] = req.body[k];
      }

      // Rotate vault credential when new creds are supplied
      if (req.body.username && req.body.password) {
        const credential = await vault.createCredential({
          type: "login_pair",
          name: `sql-${req.body.name ?? monitor.name}`,
          value: "",
          usernameValue: req.body.username,
          passwordValue: req.body.password,
        });
        patch.credentialId = credential.id;
      }

      const updated = await SqlJobMonitor.findByIdAndUpdate(
        req.params.id,
        { $set: patch },
        { new: true }
      );

      if (!updated) return res.status(404).json({ error: "Not found" });

      let username = "***";
      try {
        const loginPair = await vault.getLoginPair(updated.credentialId);
        if (loginPair) username = loginPair.username;
      } catch {
        // credential not found — return masked
      }

      res.json({
        ...updated.toJSON(),
        username,
        password: "***",
      });
    } catch (err: any) {
      console.error("[SqlJobRoutes] PATCH error:", err?.message);
      res.status(500).json({ error: "Failed to update SQL job monitor" });
    }
  });

  // ── DELETE /api/sql-job-monitors/:id ──────────────────────────────────────
  app.delete("/api/sql-job-monitors/:id", async (req, res) => {
    try {
      const monitor = await SqlJobMonitor.findById(req.params.id);
      if (!monitor) return res.status(404).json({ error: "Not found" });

      await SqlJobMonitor.findByIdAndDelete(req.params.id);
      await SqlJobExecution.deleteMany({ monitorId: req.params.id });

      res.json({ success: true });
    } catch {
      res.status(500).json({ error: "Failed to delete SQL job monitor" });
    }
  });

  // ── GET /api/sql-job-monitors/:id/executions ───────────────────────────────
  app.get("/api/sql-job-monitors/:id/executions", async (req, res) => {
    try {
      const monitor = await SqlJobMonitor.findById(req.params.id);
      if (!monitor) return res.status(404).json({ error: "Not found" });

      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize as string) || 25));

      const total = await SqlJobExecution.countDocuments({ monitorId: req.params.id });
      const data = await SqlJobExecution.find({ monitorId: req.params.id })
        .sort({ checkedAt: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean();

      res.json({ data, total, page, pageSize });
    } catch {
      res.status(500).json({ error: "Failed to fetch executions" });
    }
  });
}
