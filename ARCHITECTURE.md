# SynthMon — Architecture Diagram

## System Overview

```
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│                                    CLIENT LAYER                                          │
│                                                                                         │
│  ┌──────────────────────┐   ┌──────────────────────┐   ┌──────────────────────────┐   │
│  │   React Dashboard    │   │  Chrome Extension    │   │   Watcher CLI Tool       │   │
│  │  (Vite + Tailwind)   │   │  (MV3 + TypeScript)  │   │  (Node.js + Commander)   │   │
│  │                      │   │                      │   │                          │   │
│  │  Pages:              │   │  • Background SW     │   │  Commands:               │   │
│  │  • Dashboard         │   │  • Content Script    │   │  • watcher init          │   │
│  │  • Flows             │   │  • Popup (React)     │   │  • watcher sync          │   │
│  │  • Flow Detail       │   │  • Options Page      │   │  • watcher apply         │   │
│  │  • Analytics         │   │                      │   │  • watcher wrap          │   │
│  │  • Credentials       │   │  Detects:            │   │  • watcher discover      │   │
│  │  • Batch Monitors    │   │  • Form fills        │   │  • watcher snippet       │   │
│  │  • Watcher Devices   │   │  • Clicks            │   │  • watcher doctor        │   │
│  │  • CLI Docs          │   │  • Navigation        │   │                          │   │
│  │                      │   │  • Credentials       │   │  Discovery:              │   │
│  │  Components:         │   │                      │   │  • crontab -l            │   │
│  │  • CronBuilder       │   │  Shadow DOM Overlay  │   │  • /etc/cron.d           │   │
│  │  • ScreenshotViewer  │   │  (recording bar)     │   │  • systemd timers        │   │
│  │  • ExecutionTimeline │   │                      │   │  • Windows Task Sched.   │   │
│  │  • AnalyticsChart    │   │                      │   │   (PowerShell)           │   │
│  └──────────┬───────────┘   └──────────┬───────────┘   └────────────┬─────────────┘   │
│             │  REST/HTTP               │  REST/HTTP                  │  REST/HTTP      │
└─────────────┼─────────────────────────┼─────────────────────────────┼─────────────────┘
              │                         │                             │
              ▼                         ▼                             ▼
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│                              SERVER LAYER  (Express.js · Port 5000)                     │
│                                                                                         │
│  ┌──────────────────────────────────────────────────────────────────────────────────┐  │
│  │                              Route Handlers                                       │  │
│  │                                                                                   │  │
│  │  ┌─────────────────────┐  ┌────────────────────┐  ┌──────────────────────────┐  │  │
│  │  │    routes.ts         │  │  batch-routes.ts   │  │   watcher-routes.ts      │  │  │
│  │  │                      │  │                    │  │                          │  │  │
│  │  │  Flow CRUD           │  │  Monitor CRUD      │  │  Device Registration     │  │  │
│  │  │  POST /flows/record  │  │  Heartbeat API:    │  │  POST /devices/init      │  │  │
│  │  │  POST /run/:flowId   │  │  POST /cron/:slug/ │  │  POST /devices/:id/sync  │  │  │
│  │  │  GET  /analytics     │  │    start           │  │  PATCH /jobs/:id/        │  │  │
│  │  │  GET  /credentials   │  │    success         │  │    monitoring            │  │  │
│  │  │  GET  /screenshots   │  │    fail            │  │  GET  /install/watcher   │  │  │
│  │  │  GET  /flows/:id/    │  │  Regenerate secret │  │  GET  /install.sh        │  │  │
│  │  │    recommendations   │  │  Stats & History   │  │  GET  /install.ps1       │  │  │
│  │  └──────────┬───────────┘  └─────────┬──────────┘  └────────────┬─────────────┘  │  │
│  └────────────┼────────────────────────┼───────────────────────────┼────────────────┘  │
│               │                        │                            │                   │
│  ┌────────────▼────────────────────────▼───────────────────────────▼────────────────┐  │
│  │                              Core Services                                         │  │
│  │                                                                                    │  │
│  │  ┌──────────────┐  ┌───────────────┐  ┌──────────────┐  ┌────────────────────┐  │  │
│  │  │  runner.ts   │  │ scheduler.ts  │  │batch-watchdog│  │extension-recorder  │  │  │
│  │  │              │  │               │  │    .ts       │  │       .ts          │  │  │
│  │  │ Playwright   │  │ Auto-runs     │  │              │  │                    │  │  │
│  │  │ execution    │  │ flows on      │  │ Every 60s:   │  │ In-memory session  │  │  │
│  │  │ engine       │  │ schedule      │  │ • Miss detect│  │ Dual-mode: ext /   │  │  │
│  │  │              │  │ (pauseable)   │  │ • Timeout    │  │ playwright         │  │  │
│  │  │ • Smart      │  │               │  │   detect     │  │ Deduplicates fills │  │  │
│  │  │   timeouts   │  │               │  │ • Dispatch   │  │                    │  │  │
│  │  │ • Selector   │  │               │  │   alerts     │  │                    │  │  │
│  │  │   normalize  │  │               │  │              │  │                    │  │  │
│  │  │ • Screenshots│  │               │  │              │  │                    │  │  │
│  │  │ • Browser    │  │               │  │              │  │                    │  │  │
│  │  │   pool mgmt  │  │               │  │              │  │                    │  │  │
│  │  └──────┬───────┘  └───────────────┘  └──────┬───────┘  └────────────────────┘  │  │
│  │         │                                     │                                    │  │
│  │  ┌──────▼───────┐  ┌───────────────┐  ┌──────▼───────┐  ┌────────────────────┐  │  │
│  │  │  vault.ts    │  │  alerter.ts   │  │batch-alerter │  │recommendations.ts  │  │  │
│  │  │              │  │               │  │    .ts       │  │                    │  │  │
│  │  │ AES-256-GCM  │  │ Flow alerts:  │  │              │  │ 5-pattern engine:  │  │  │
│  │  │ encryption   │  │ • SLA breach  │  │ Batch alerts:│  │ • slow_page        │  │  │
│  │  │              │  │ • Failure     │  │ • missed     │  │ • tight_timeout    │  │  │
│  │  │ Credentials  │  │ Email/Webhook │  │ • timeout    │  │ • heavy_page       │  │  │
│  │  │ encrypt/     │  │               │  │ • failed     │  │ • flaky_step       │  │  │
│  │  │ decrypt      │  │               │  │ Email/Webhook│  │ • improving_trend  │  │  │
│  │  └──────────────┘  └───────────────┘  └──────────────┘  │ 5-min cache/flow  │  │  │
│  │                                                           └────────────────────┘  │  │
│  │  ┌───────────────┐  ┌───────────────┐  ┌──────────────┐  ┌────────────────────┐  │  │
│  │  │  storage.ts   │  │  minio-init   │  │ retention.ts │  │  static.ts         │  │  │
│  │  │               │  │    .ts        │  │              │  │                    │  │  │
│  │  │ MongoDB CRUD  │  │ Bucket auto-  │  │ Auto-cleanup │  │ Serves built React │  │  │
│  │  │ (abstract)    │  │ create on     │  │ executions   │  │ SPA (production)   │  │  │
│  │  │               │  │ startup       │  │ + screenshots│  │ Vite HMR (dev)     │  │  │
│  │  └───────────────┘  └───────────────┘  └──────────────┘  └────────────────────┘  │  │
│  └────────────────────────────────────────────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────┬─────────────────────────────────────┘
                                                    │
              ┌─────────────────────────────────────┼──────────────────────┐
              │                                     │                      │
              ▼                                     ▼                      ▼
┌─────────────────────────┐           ┌─────────────────────┐  ┌──────────────────────┐
│      DATA LAYER          │           │   OBJECT STORAGE    │  │  EXTERNAL SERVICES   │
│                          │           │                     │  │                      │
│   MongoDB Atlas          │           │   MinIO             │  │  SMTP (Email)        │
│   (or any MongoDB)       │           │   (Docker Container)│  │  Gmail / SendGrid    │
│                          │           │                     │  │                      │
│   Collections:           │           │   Bucket:           │  │  Webhooks            │
│   • flows                │           │   synthetic-        │  │  Slack / Teams /     │
│   • executions           │           │   screenshots       │  │  Custom URLs         │
│   • stepresults          │           │                     │  │                      │
│   • credentials          │           │   Stores:           │  │                      │
│   • alertconfigs         │           │   • PNG screenshots │  │                      │
│   • alerthistories       │           │   • Signed URLs     │  │                      │
│   • batchmonitors        │           │   • 3600s expiry    │  │                      │
│   • batchexecutions      │           │                     │  │                      │
│   • watcherdevices       │           │   S3-compatible API │  │                      │
│   • watcherjobs          │           │                     │  │                      │
│                          │           │                     │  │                      │
│   Auto-created on        │           │   Port 9000 (API)   │  │                      │
│   first document write   │           │   Port 9001 (Console│  │                      │
└─────────────────────────┘           └─────────────────────┘  └──────────────────────┘
```

---

## Docker Compose Layout (Azure VM)

```
┌──────────────────────────────────────────────────────────────────┐
│                    Azure VM  (Ubuntu 22.04)                      │
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │                 Docker Compose Network                     │  │
│  │                 (synthmon-network)                         │  │
│  │                                                            │  │
│  │   ┌─────────────────────┐   ┌──────────────────────────┐  │  │
│  │   │   synthmon-app      │   │   synthmon-minio          │  │  │
│  │   │   (Node 20-slim)    │◄──│   (minio/minio:latest)   │  │  │
│  │   │                     │   │                           │  │  │
│  │   │   Port: 5000        │   │   Port: 9000 (API)        │  │  │
│  │   │                     │   │   Port: 9001 (Console)    │  │  │
│  │   │   Includes:         │   │                           │  │  │
│  │   │   • Express server  │   │   Volume: minio_data      │  │  │
│  │   │   • Playwright      │   │   (VM disk - persistent)  │  │  │
│  │   │   • watcher.cjs     │   │                           │  │  │
│  │   │     (CLI binary)    │   │   Healthcheck: 30s        │  │  │
│  │   │                     │   │                           │  │  │
│  │   │   Volume:           │   └──────────────────────────┘  │  │
│  │   │   screenshots_data  │                                  │  │
│  │   └─────────────────────┘                                  │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
│   NSG Rules: Port 5000 open (or 443 with Nginx + Certbot)       │
│   Public IP: 52.172.239.75                                       │
└──────────────────────────────────────────────────────────────────┘
                          │
                          │ MONGODB_URI
                          ▼
              ┌───────────────────────┐
              │   MongoDB Atlas       │
              │   (Cloud - M0 Free)  │
              │                       │
              │   Auto-creates all    │
              │   collections on      │
              │   first write         │
              └───────────────────────┘
```

---

## Data Flow — Flow Execution (Playwright)

```
User clicks "Run"
      │
      ▼
POST /api/run/:flowId
      │
      ▼
runner.ts
  ├── Load Flow + Steps from MongoDB
  ├── Get Credentials from vault.ts (AES-256-GCM decrypt)
  ├── Acquire browser from browser-pool.ts
  │
  ├── For each Step:
  │     ├── normalizeSelectorForPlaywright()  ← fix legacy selectors
  │     ├── Execute (click / fill / goto / select / assert)
  │     ├── Capture screenshot
  │     │     ├── Save to MinIO (if configured)
  │     │     └── Save to local FS (fallback)
  │     └── Store StepResult { durationMs, screenshotUrl, smartTimeoutUsed }
  │
  ├── Store Execution { status, totalDuration }
  ├── Run alerter.ts (SLA breach? email/webhook)
  └── Return ExecutionWithMetadata to client
```

---

## Data Flow — Batch Job Monitoring

```
Scheduled Job (cron / Task Scheduler)
      │
      │  watcher wrap --job-id <id> -- <original command>
      │  OR
      │  manual curl / snippet in script
      │
      ├──► POST /api/cron/:slug/start   ──► BatchExecution { status: running }
      │         X-Heartbeat-Secret: ***
      │
      │  [job runs...]
      │
      ├──► POST /api/cron/:slug/success ──► BatchExecution { status: success, durationMs }
      │    OR
      └──► POST /api/cron/:slug/fail    ──► BatchExecution { status: failed, errorMessage }
                                               └──► batch-alerter.ts ──► Email / Webhook

Meanwhile, every 60 seconds:
      batch-watchdog.ts
        ├── Find all enabled BatchMonitors
        ├── For each: calculate nextExpectedRun via cron-parser
        ├── If running > expectedDurationSec + gracePeriodSec → mark timeout + alert
        └── If no start ping after gracePeriodSec → mark missed + alert
```

---

## Data Flow — Watcher CLI Device Registration

```
Windows / Linux Machine
      │
      ├── watcher init --server http://52.172.239.75:5000
      │     └──► POST /api/watcher/devices/init
      │               └── Creates WatcherDevice { deviceId, deviceSecret, hostname, os }
      │               └── Saves ~/.watcher/config.json
      │
      ├── watcher sync --filter user
      │     ├── Discovers jobs:
      │     │     • Windows: PowerShell Get-ScheduledTask
      │     │     • Linux:   crontab -l, /etc/cron.d, systemd timers
      │     └──► POST /api/watcher/devices/:id/sync  (50 jobs/batch, chunked)
      │               └── Upserts WatcherJob[] { jobId (HMAC), name, schedule, command }
      │
      ├── watcher apply  (select jobs interactively)
      │     ├──► PATCH /api/watcher/jobs/:jobId/monitoring { enabled: true }
      │     │         └── Creates BatchMonitor { slug: watcher-{devId}-{jobId} }
      │     │         └── Returns { slug, secret }
      │     └── Windows: Set-ScheduledTask action →
      │               node watcher.cjs wrap --job-id <id> -- <original cmd>
      │
      └── [Task triggers]
            └──► watcher wrap fires start / success / fail heartbeats automatically
```

---

## Data Flow — Chrome Extension Recording

```
Chrome Browser
      │
      ├── User clicks "Start Recording" in popup
      │     └──► POST /api/flows/record/start
      │               └── Creates in-memory session (extension-recorder.ts)
      │               └── Records initial goto step
      │
      ├── Content Script (injected on every page)
      │     ├── Detects: clicks, form fills, navigations
      │     ├── isSensitiveField() → CREDENTIAL_DETECTED
      │     │     └──► Background SW stores {{credential:PENDING}} placeholder
      │     └──► POST /api/flows/record/action  (deduped: 100ms window)
      │               └── Appends step to session
      │
      ├── User clicks "Save"
      │     ├── If pendingCredentials → show CredentialDialog first
      │     │     └── User names credential → POST /api/credentials (encrypted)
      │     └──► POST /api/flows/record/save
      │               └── Persists Flow to MongoDB
      │               └── Replaces {{credential:PENDING}} with credentialId ref
      │
      └── Result: Flow ready for replay via Playwright runner
```

---

## Security Model

```
┌─────────────────────────────────────────────────────────────┐
│                    Authentication Layers                     │
│                                                             │
│  Credential Vault                                           │
│    VAULT_SECRET (env) ──► scrypt ──► 32-byte key           │
│    AES-256-GCM encrypt/decrypt per credential               │
│    Stored as: iv:authTag:ciphertext (hex)                   │
│                                                             │
│  Watcher Device Auth                                        │
│    X-Device-Id: <deviceId>                                  │
│    X-Device-Secret: <secret>  ──► bcrypt compare            │
│    Required for: /sync endpoint                             │
│                                                             │
│  Batch Heartbeat Auth                                       │
│    X-Heartbeat-Secret: <uuid>  ──► direct compare           │
│    Required for: /cron/:slug/start|success|fail             │
│                                                             │
│  Dashboard                                                  │
│    No auth (internal dev server — add Nginx Basic Auth      │
│    or OAuth proxy for production)                           │
└─────────────────────────────────────────────────────────────┘
```

---

## Technology Stack Summary

| Layer | Technology |
|-------|-----------|
| **Frontend** | React 18 + TypeScript + Vite + Tailwind CSS + Radix UI |
| **State / Data fetching** | TanStack Query (React Query) |
| **Routing** | Wouter |
| **Charts** | Recharts |
| **Backend** | Node.js + Express + TypeScript |
| **ORM** | Mongoose (schema-based, auto-creates collections) |
| **Database** | MongoDB Atlas |
| **Browser Automation** | Playwright (Chromium) |
| **Object Storage** | MinIO (S3-compatible, Docker container) |
| **Cron Parsing** | cron-parser (CronExpressionParser API) |
| **Job Scheduling** | node-cron (batch watchdog) |
| **Email Alerts** | Nodemailer |
| **Encryption** | Node.js `crypto` (AES-256-GCM + scrypt) |
| **CLI Framework** | Commander.js |
| **Build Tool (server)** | esbuild (via tsx + custom build script) |
| **Build Tool (client)** | Vite |
| **Build Tool (CLI)** | esbuild (bundle.mjs → watcher.cjs) |
| **Container** | Docker + Docker Compose |
| **Cloud** | Azure VM (Ubuntu 22.04, B2s) |
