import express, { type Request, Response, NextFunction } from "express";
import "dotenv/config";
import { registerRoutes } from "./routes";
import { serveStatic } from "./static";
import { createServer } from "http";
import { startScheduler } from "./scheduler";
import { retentionPolicy } from "./retention";
import { connectToDatabase } from "./db";
import { initializeMinIO } from "./minio-init";
import { registerBatchRoutes } from "./batch-routes.js";
import { startBatchWatchdog } from "./batch-watchdog.js";
import { registerWatcherRoutes } from "./watcher-routes.js";
import { registerSqlJobRoutes } from "./sql-job-routes.js";
import { startSqlJobWorker } from "./services/sql-monitor/sqlJobWorker.js";
import { registerSettingsRoutes } from "./settings-routes.js";
import { registerClientRoutes } from "./client-routes.js";
import { registerWorkerRoutes } from "./worker-routes.js";
import { startWorkerWatchdog } from "./worker-watchdog.js";

const app = express();
const httpServer = createServer(app);

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

// ── CORS ─────────────────────────────────────────────────────────────────────
// Allow requests from the configured frontend origin (defaults to same-origin in production).
// The Chrome extension uses its own origin, so we include it when the
// EXTENSION_ORIGIN env var is set.
const ALLOWED_ORIGINS = new Set<string>(
  [
    process.env.CORS_ORIGIN,              // e.g. https://my-dashboard.example.com
    process.env.EXTENSION_ORIGIN,         // e.g. chrome-extension://<id>
  ].filter(Boolean) as string[]
);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Vary", "Origin");
  }
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,X-Device-Id,X-Device-Secret,X-Heartbeat-Secret,X-Worker-Id");
    return res.sendStatus(204);
  }
  next();
});

app.use(
  express.json({
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false }));

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  // Connect to MongoDB only if MONGODB_URI is set
  if (process.env.MONGODB_URI) {
    try {
      await connectToDatabase();
      console.log("[Server] MongoDB connected successfully");
    } catch (error) {
      console.error("[Server] Failed to connect to MongoDB:", error);
      console.error("[Server] Please check your MONGODB_URI environment variable");
      process.exit(1);
    }
  } else {
    console.log("[Server] No MONGODB_URI found, using in-memory storage");
  }

  // Initialize Azure Blob Storage if configured
  const storageReady = await initializeMinIO();
  if (!storageReady) {
    console.error("[Azure Storage] ERROR: Azure Blob Storage is NOT connected — screenshot uploads are disabled. Set AZURE_STORAGE_ACCOUNT, AZURE_STORAGE_KEY, and optionally AZURE_STORAGE_CONTAINER to enable.");
  }

  await registerRoutes(httpServer, app);
  registerBatchRoutes(app);
  registerWatcherRoutes(app);
  registerSqlJobRoutes(app);
  registerSettingsRoutes(app);
  registerWorkerRoutes(app);
  registerClientRoutes(app);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    // Log the full error server-side but only send a safe message to the client
    console.error("[Express] Unhandled error:", err);
    if (!res.headersSent) {
      res.status(status).json({ message });
    }
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || "5000", 10);
  const host = process.env.NODE_ENV === "production" ? "0.0.0.0" : "localhost";
  
  httpServer.listen(
    {
      port,
      host,
    },
    () => {
      log(`serving on http://${host}:${port}`);
      
      // Start the scheduler for automated flow execution
      startScheduler();

      // Start the retention policy cleanup scheduler
      retentionPolicy.start();

      // Start batch job watchdog (detects missed/timed-out cron jobs)
      startBatchWatchdog();

            // Start SQL job monitor worker
      startSqlJobWorker();

      // Start worker watchdog (stale job recovery + offline detection)
      startWorkerWatchdog();
    },
  );
})();
