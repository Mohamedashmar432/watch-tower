# SynthMon — Architecture Document

> **Last updated:** 2026-03-09
> **Version:** 2.0 (post QA hardening + full feature set)

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [High-Level Architecture](#2-high-level-architecture)
3. [Backend Architecture](#3-backend-architecture)
4. [Frontend Architecture](#4-frontend-architecture)
5. [Chrome Extension Architecture](#5-chrome-extension-architecture)
6. [Watcher CLI Architecture](#6-watcher-cli-architecture)
7. [Data Models & Entity Relationships](#7-data-models--entity-relationships)
8. [API Surface](#8-api-surface)
9. [Security Architecture](#9-security-architecture)
10. [Alerting Pipeline](#10-alerting-pipeline)
11. [Execution Data Flow](#11-execution-data-flow)
12. [Storage Architecture](#12-storage-architecture)
13. [Deployment Architecture](#13-deployment-architecture)
14. [Technology Stack](#14-technology-stack)
15. [Environment Variables Reference](#15-environment-variables-reference)

---

## 1. System Overview

SynthMon is a full-stack **synthetic application monitoring** platform that enables teams to:

- **Record & replay** browser user flows (Playwright + Chrome Extension)
- **Monitor APIs** with HTTP assertion engines
- **Track batch/cron jobs** via heartbeat pings from any language
- **Monitor SQL jobs** on SQL Server and Azure SQL
- **Detect rogue/unmonitored scheduled jobs** via the Watcher CLI agent
- **Alert on failures** via SendGrid email and webhooks
- **Store screenshots** in Azure Blob Storage
- **Configure everything** from a central enterprise Settings page

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           SYNTHMON PLATFORM                                  │
│                                                                              │
│   ┌─────────────┐   ┌──────────────┐   ┌──────────────┐   ┌─────────────┐  │
│   │   Web App   │   │  REST API    │   │  Schedulers  │   │   Workers   │  │
│   │  (React 18) │◄──│  (Express)   │◄──│  (node-cron) │   │  (SQL/Batch)│  │
│   └─────────────┘   └──────┬───────┘   └──────────────┘   └─────────────┘  │
│                             │                                                │
│                    ┌────────▼────────┐                                       │
│                    │    MongoDB      │                                        │
│                    │  (Atlas/Local)  │                                        │
│                    └─────────────────┘                                       │
└─────────────────────────────────────────────────────────────────────────────┘
         ▲                    ▲                    ▲
         │                    │                    │
┌────────┴──────┐   ┌─────────┴──────┐   ┌────────┴──────┐
│ Chrome        │   │  Watcher CLI   │   │  Batch Jobs   │
│ Extension     │   │  (Node.js CLI) │   │  (Any stack)  │
│ (MV3)         │   │  Linux/Windows │   │  Heartbeats   │
└───────────────┘   └────────────────┘   └───────────────┘
```

---

## 2. High-Level Architecture

```mermaid
graph TB
    subgraph CLIENT["🖥️  Client Layer"]
        WEB["Web Dashboard\nReact 18 + Vite\n(SPA on :5000)"]
        EXT["Chrome Extension\nMV3 Recorder\n(popup + content script)"]
    end

    subgraph SERVER["⚙️  Server Layer  —  Node.js + Express (port 5000)"]
        direction TB
        API["REST API\nroutes.ts\nbatch-routes.ts\nwatcher-routes.ts\nsql-job-routes.ts\nsettings-routes.ts"]
        RUNNER["Execution Engine\nrunner.ts\napi-runner.ts"]
        SCHED["Schedulers\nscheduler.ts\nbatch-watchdog.ts\nretention.ts\nsqlJobWorker.ts"]
        VAULT["Credential Vault\nvault.ts\nAES-256-GCM"]
        REC["Recorder\nrecorder.ts\nextension-recorder.ts"]
        EVENTS["SSE Event Bus\nexecution-events.ts"]
        RECOM["Recommendations\nrecommendations.ts\n5-pattern engine"]
    end

    subgraph STORAGE["💾  Storage Layer"]
        MONGO[("MongoDB Atlas\n13 collections")]
        BLOB["Azure Blob Storage\nscreenshots"]
        INSTORE["In-Memory Store\ndev fallback"]
    end

    subgraph AGENTS["🤖  External Agents"]
        WATCHCLI["Watcher CLI\n(Node.js)\nLinux + Windows"]
        BATCHJOB["Batch Jobs\n(any language)\ncurl / Python / Node\nGo / PHP / Bash"]
        SQLJOB["SQL Server\nAzure SQL\nJob Monitoring"]
    end

    subgraph ALERTS["📣  Alert Channels"]
        SG["SendGrid\nHTML email"]
        SMTP["SMTP Fallback\nnodemailer"]
        WH["Webhooks\nHTTP POST JSON"]
    end

    WEB <-->|"HTTP + SSE\nsame origin"| API
    EXT -->|"POST /api/flows/record/*\nGET /api/credentials"| API
    WATCHCLI -->|"X-Device-Id + X-Device-Secret\n/api/watcher/*"| API
    BATCHJOB -->|"X-Heartbeat-Secret\n/api/cron/:slug/start|success|fail"| API
    SQLJOB <-->|"mssql / Azure Monitor SDK"| SCHED

    API --> RUNNER
    API --> REC
    API --> VAULT
    API --> RECOM
    RUNNER --> EVENTS
    EVENTS -->|"SSE stream"| WEB

    API <--> MONGO
    RUNNER <--> MONGO
    SCHED <--> MONGO
    RUNNER --> BLOB

    SCHED -->|"missed / timeout / delayed"| ALERTS
    API -->|"failed / success alerts"| ALERTS
```

---

## 3. Backend Architecture

### 3.1 Server Startup & Middleware Stack

```mermaid
flowchart TD
    START["npm run dev / npm start"]
    ENV["dotenv/config\nLoad .env"]
    DB["connectToDatabase()\nMongoDB Atlas"]
    BLOB_INIT["initializeMinIO()\nAzure Blob Storage"]

    subgraph MW["Express Middleware — in order"]
        CORS["CORS Middleware\nOrigin whitelist\nCORS_ORIGIN + EXTENSION_ORIGIN env vars\nOPTIONS preflight → 204"]
        JSON_MW["express.json()\n+ rawBody capture for webhooks"]
        URLENC["express.urlencoded({ extended: false })"]
        LOG["Request Logger\nmethod path status duration ms"]
    end

    subgraph ROUTES["Route Registration"]
        R1["registerRoutes()\nFlows / Executions / Credentials\nScheduler / Retention / Extension / SSE"]
        R2["registerBatchRoutes()\nBatch Monitors + Heartbeats"]
        R3["registerWatcherRoutes()\nDevices + Jobs + Install scripts"]
        R4["registerSqlJobRoutes()\nSQL Job Monitors"]
        R5["registerSettingsRoutes()\nApp Settings CRUD (singleton)"]
    end

    ERR["Global Error Handler\nLogs full error server-side\nSafe message to client only\nNo re-throw after res.json"]

    subgraph BG["Background Workers (post-listen)"]
        W1["startScheduler()\nFlow execution cron"]
        W2["retentionPolicy.start()\n24h cleanup cycle"]
        W3["startBatchWatchdog()\n1-min cron tick"]
        W4["startSqlJobWorker()\nSQL polling loop"]
    end

    STATIC["Serve dist/public\nproduction only"]

    START --> ENV --> DB --> BLOB_INIT --> MW --> ROUTES --> ERR --> STATIC --> BG
```

### 3.2 Route Map

```
FLOWS ──────────────────────────────────────────────────────────────────────────
GET    /api/flows                          list flows with last execution status
POST   /api/flows                          create flow (Zod validated)
GET    /api/flows/:id                      single flow
PATCH  /api/flows/:id                      update (name, steps, projectName, tags, …)
DELETE /api/flows/:id?deleteData=true      delete + optional blob/screenshot purge

GET    /api/flows/:id/executions           execution history
GET    /api/flows/:id/recommendations      5-pattern AI recommendations (5-min cache)
GET    /api/executions/:id/steps           step results for an execution
GET    /api/executions/:id/progress        SSE live stream

POST   /api/run/:flowId                    trigger single flow (fire-and-forget)
POST   /api/run/all                        trigger all active flows

POST   /api/flows/record/start             start Playwright/extension recording
POST   /api/flows/record/action            record a step
POST   /api/flows/record/save              save recorded session as flow
POST   /api/flows/record/cancel            discard session

SCHEDULER ──────────────────────────────────────────────────────────────────────
GET    /api/scheduler/status               { paused: boolean }
POST   /api/scheduler/pause                pause scheduled executions
POST   /api/scheduler/resume               resume scheduler

CREDENTIALS ────────────────────────────────────────────────────────────────────
GET    /api/credentials                    list (values always "***")
GET    /api/credentials/:id               single (masked)
POST   /api/credentials                   create (AES-256-GCM encrypted at rest)
PATCH  /api/credentials/:id              update
DELETE /api/credentials/:id              remove from vault

RETENTION ──────────────────────────────────────────────────────────────────────
GET    /api/retention/config               RETENTION_DAYS, CLEANUP_INTERVAL_HOURS
POST   /api/retention/run                  manual cleanup trigger

EXTENSION ──────────────────────────────────────────────────────────────────────
GET    /api/extension/ping                 health check for extension

BATCH MONITORS ─────────────────────────────────────────────────────────────────
GET    /api/batch-monitors                 list all
GET    /api/batch-monitors/:id            by _id or slug
POST   /api/batch-monitors                create (cron validated + slug regex validated)
PATCH  /api/batch-monitors/:id           update (cron validated if changed)
DELETE /api/batch-monitors/:id           delete + cascade executions
GET    /api/batch-monitors/:id/stats      uptime%, avgDuration, nextRun, recent
GET    /api/batch-monitors/:id/executions paginated (max 200)
POST   /api/batch-monitors/:id/regenerate-secret  rotate heartbeat secret

POST   /api/cron/:slug/start              heartbeat start (timingSafeEqual auth)
POST   /api/cron/:slug/success            heartbeat success (delayed detection)
POST   /api/cron/:slug/fail               heartbeat fail + alert dispatch

WATCHER ────────────────────────────────────────────────────────────────────────
GET    /api/watcher/ping                  health check
POST   /api/watcher/devices/init          register device → {deviceId, deviceSecret}
GET    /api/watcher/devices/verify        validate credentials (CLI init check)
GET    /api/watcher/devices               list all devices + jobCount/monitoredCount
GET    /api/watcher/devices/:deviceId     device + jobs (auth: path must match token)
DELETE /api/watcher/devices/:deviceId     cascade delete device + jobs + monitors
POST   /api/watcher/devices/:deviceId/sync  bulk upsert jobs (auth: path must match)
GET    /api/watcher/devices/:deviceId/jobs  public job list (no auth)
PATCH  /api/watcher/jobs/:jobId/monitoring  enable/disable BatchMonitor creation
GET    /api/watcher/jobs/:jobId/snippets    6-lang integration snippets

SQL JOB MONITORS ───────────────────────────────────────────────────────────────
GET    /api/sql-jobs                       list all
GET    /api/sql-jobs/:id                  single monitor
POST   /api/sql-jobs                      create
PATCH  /api/sql-jobs/:id                 update
DELETE /api/sql-jobs/:id                 delete
GET    /api/sql-jobs/:id/executions      execution history

SETTINGS ───────────────────────────────────────────────────────────────────────
GET    /api/settings                      full settings (defaults merged in)
PATCH  /api/settings                      partial update (dot-notation MongoDB $set)

INFRASTRUCTURE ─────────────────────────────────────────────────────────────────
GET    /api/minio/test                    Azure Blob connectivity test
GET    /install.sh                        Linux Watcher installer shell script
GET    /install.ps1                       Windows PowerShell installer
GET    /install/watcher                   pre-built Watcher CLI CJS bundle
```

### 3.3 Execution Engine

```mermaid
flowchart LR
    subgraph TRIGGER["Trigger Source"]
        T1["Scheduler\ncron interval"]
        T2["Manual\nPOST /api/run/:id"]
        T3["Run All\nPOST /api/run/all"]
    end

    subgraph PLAYWRIGHT["runner.ts — Playwright Engine"]
        direction TB
        POOL["Browser Pool\nbrowser-pool.ts\nmax concurrent limit"]
        PAGE["Chromium / Firefox / WebKit\nPage + Interceptors"]
        NORM["normalizeSelectorForPlaywright()\nconverts legacy [text=] → :has-text()"]
        STEPS["Step Loop"]
        S1["goto → page.goto()"]
        S2["click → page.click()\nisSubmitButton → waitForNavigation"]
        S3["fill → page.fill()"]
        S4["use_credentials → vault.getLoginPair()\nfill username + password"]
        S5["select → page.selectOption()\nfallback: fill for non-select"]
        S6["waitForSelector"]
        SMART["getSmartTimeout()\nfrom 5 most recent step timings"]
        SHOT["Screenshot → Azure Blob\nurl + key in StepResult"]
        EMIT["executionProgressEmitter\nSSE events: step_start / step_done / execution_done"]
    end

    subgraph APIENGINE["api-runner.ts — HTTP Engine"]
        AUTH["applyAuthentication()\napi_key / bearer\nbasic / oauth2 client_credentials"]
        RETRY["Retry loop (max 2)\nExponential backoff 500ms/1000ms\nTransient errors only: ECONNRESET, ETIMEDOUT, TypeError"]
        TIMEOUT["AbortSignal.timeout()\ndefault 30s if config.timeout ≤ 0"]
        REQ["fetch() request"]
        TRUNC["Response read\n1MB max\nresponseTruncated flag if exceeded"]
        ASSERT["evaluateAssertions()\nstatus_code / response_time\njson_path / text_contains\nheader_exists / header_value"]
    end

    TRIGGER --> PLAYWRIGHT & APIENGINE
    PLAYWRIGHT --> POOL --> PAGE --> NORM --> STEPS
    STEPS --> S1 & S2 & S3 & S4 & S5 & S6
    STEPS --> SMART --> SHOT --> EMIT
    APIENGINE --> AUTH --> RETRY --> TIMEOUT --> REQ --> TRUNC --> ASSERT
```

---

## 4. Frontend Architecture

### 4.1 Application Shell

```mermaid
graph TD
    ENTRY["main.tsx\nReact.createRoot()"]
    APP["App.tsx"]

    subgraph PROVIDERS["Nested Context Providers"]
        QCP["QueryClientProvider\nreact-query v5\nglobal cache + refetch"]
        TTP["TooltipProvider — Radix UI"]
        SBP["SidebarProvider\n--sidebar-width: 16rem"]
    end

    subgraph SHELL["App Shell Layout"]
        SB["AppSidebar\n3 collapsible sections:\nDashboard / Monitoring / Settings\nactive-state detection\ncollapse toggle per section"]
        HDR["Header\nSidebarTrigger + ThemeToggle"]
        EB["ErrorBoundary\nClass component\ncatches render errors\n'Try again' button recovery"]
        RT["wouter Switch Router\n18 routes"]
    end

    ENTRY --> APP --> PROVIDERS --> SHELL
    SHELL --> SB & HDR & EB --> RT
```

### 4.2 Page Inventory

```
DASHBOARD ──────────────────────────────────────────────────────────────────────
/                    dashboard.tsx       Metric cards + FlowList
                                         auto-refresh from useAppSettings hook
                                         tab visibility pause (Visibility API)

/analytics           analytics.tsx       Response time / success rate charts
                                         project-level filter dropdown

SYNTHETIC MONITORS ─────────────────────────────────────────────────────────────
/flows               flows.tsx           Project grouping (collapsible)
                                         Tag filter pills
                                         Search + Pagination
                                         Auto-refresh from settings

/flows/new           flow-form.tsx       API or Browser recording type
/flows/:id/edit                          projectName + tags fields
                                         CronBuilder for schedule
                                         Extension Guide embedded (Record in Browser tab)

/flows/:id           flow-detail.tsx     Live SSE execution progress
                                         Recommendations panel (5-pattern engine)
                                         Screenshot viewer with speed badges
                                         smartTimeoutUsed badge
                                         Execution timeline

BATCH MONITORS ─────────────────────────────────────────────────────────────────
/batch-monitors      batch-monitors.tsx  Project groups + search + pagination

/batch-monitors/new  batch-monitor-form.tsx  3-step wizard
/batch-monitors/:id/edit                     CronBuilder (7 schedule modes)
                                             Alert channels per monitor
                                             Asia/Kolkata timezone support

/batch-monitors/:id  batch-monitor-detail.tsx  Stats: uptime%, avgDuration, nextRun
                                               Execution table with delayed row details
                                               Snippet Select dropdown (6 languages)
                                               Secret rotation button
                                               Status legend with delayed (amber)

SQL JOB MONITORS ───────────────────────────────────────────────────────────────
/sql-jobs            sql-job-monitors.tsx
/sql-jobs/new        sql-job-monitor-form.tsx  SQL Server / Azure SQL
/sql-jobs/:id/edit                             credential selection
/sql-jobs/:id        sql-job-monitor-detail.tsx

WATCHER ────────────────────────────────────────────────────────────────────────
/watcher/devices     watcher-devices.tsx  Online indicator
                                          Delete with cascade AlertDialog
                                          jobCount / monitoredCount

/watcher/devices/:id watcher-device-detail.tsx  Job list + toggle monitoring
                                                 "Monitored ↗" badge → link to BatchMonitor
                                                 Snippet languages dialog

/watcher/docs        watcher-cli-docs.tsx  CLI documentation + command cards

SETTINGS & CONFIG ──────────────────────────────────────────────────────────────
/credentials         credentials.tsx     Vault CRUD (values always ***)
                                         AES-256-GCM encrypted at rest
                                         Type badges: password / username / api_key

/extension           extension-guide.tsx  Setup walkthrough

/settings            settings.tsx        Left-sticky nav + IntersectionObserver scroll-spy
                                          6 sections:
                                          ├── General (auto-refresh interval, rows-per-page)
                                          ├── Scheduler (pause/resume, run all)
                                          ├── Synthetic Monitors (browser, timeout, parallel)
                                          ├── Retention (global days + per-project overrides)
                                          ├── Alerts (global email/webhook channels)
                                          └── Infrastructure (Azure Blob test, status)
                                          Per-section Save with 2.5s "Saved" feedback
```

### 4.3 State Management

```mermaid
flowchart TD
    RQ["@tanstack/react-query v5\nqueryClient.ts"]

    subgraph KEYS["Key Query Keys & Config"]
        K1["['/api/flows']\nrefetchInterval = settings.dashboard.autoRefreshInterval * 1000\npause when document.visibilityState = hidden"]
        K2["['/api/flows', id, 'recommendations']\nstaleTime: 5min\nrefetchOnWindowFocus: true\ninvalidated on execution_done SSE"]
        K3["['/api/settings']\nstaleTime: 60s\nall pages read autoRefreshInterval from here"]
        K4["['/api/batch-monitors']\n['/api/watcher/devices']\n['/api/sql-jobs']"]
    end

    subgraph HOOKS["Custom Hooks"]
        H1["useAppSettings()\ndeepMerge(DEFAULT_SETTINGS, serverData)\nfallback for all missing keys"]
        H2["useToast()\nshadcn toast system"]
    end

    subgraph LOCAL["Local UI State (useState)"]
        L1["Pagination: currentPage, rowsPerPage"]
        L2["Filters: search, selectedProject, selectedTags"]
        L3["collapsedProjects: Record<string, boolean>"]
        L4["liveExecution: SSE state object + 10-min auto-close"]
        L5["Dialog open state, editingEntity"]
    end

    RQ --> KEYS & HOOKS
    H1 --> K1
```

---

## 5. Chrome Extension Architecture

```mermaid
flowchart TD
    subgraph EXT["Chrome Extension — Manifest V3"]
        direction TB

        subgraph BG["background/index.ts — Service Worker"]
            STATE["Session State\nchrome.storage.session\nsurvives service worker kills"]
            MSG["Message Router\nSTART_RECORDING / STOP_RECORDING\nRECORD_STEP / CREDENTIAL_DETECTED\nGET_STATE / SAVE_RECORDING\nOPEN_CREDENTIAL_DIALOG"]
            DEDUP["Step Deduplication\nconsecutive fill guard\npendingCredentials dedup by selector"]
            FAILTRACK["Retry + Fail Tracking\nverify server step count\nretry once after 500ms\ntrack failedSteps[]"]
            RESYNC["Re-sync on save\nre-submit failed steps before save"]
        end

        subgraph CS["content/index.ts — Content Script"]
            CLICK["click handler\nemitUserWaitIfLong()\nidle > 1500ms → user_wait_observed step"]
            FILL["input / change handler\nisSensitiveField() check\n→ CREDENTIAL_DETECTED"]
            NAV["pushState / popstate listener\nemitPageLoadObserved()\n800ms delay\nloadTimeMs + resourceCount"]
            SEL["selector.ts\ngetBestSelector()\nisSensitiveField()\nisInLoginForm()"]
        end

        subgraph OVL["overlay.ts — Shadow DOM Bar"]
            OBAR["Step counter\nnon-metadata steps only\nno React — pure DOM\nShadow DOM isolation"]
        end

        subgraph POPUP["popup/App.tsx — React 18"]
            VIEWS["States:\nidle → recording → credential_dialog\n→ saving → saved → error"]
            CDL["CredentialDialog.tsx\nauto-suggest site name from siteUrl\nSave credential / Skip"]
            RVIEW["RecordingView.tsx\nlive step counter\nSave Flow / Cancel"]
        end

        subgraph OPT["options/index.tsx"]
            OPTS["backendUrl config\napiKey config\nchrome.storage.sync"]
        end
    end

    BACKEND["SynthMon Backend :5000"]

    CS -->|"chrome.runtime.sendMessage"| BG
    BG -->|"chrome.tabs.sendMessage"| CS
    BG -->|"chrome.runtime.sendMessage"| POPUP
    POPUP -->|"chrome.runtime.sendMessage"| BG
    CS --> OVL
    BG <-->|"POST /api/flows/record/*\nGET /api/credentials"| BACKEND
    OPT -.->|"backendUrl"| BG
```

### Recording Flow

```
User → Start Recording
  ├─ Popup sends START_RECORDING
  ├─ Background: GET tab URL → POST /record/start → gets executionId
  └─ Sends RECORDING_STARTED to content script

Content Script Active
  ├─ click → [idle > 1.5s] → emit user_wait_observed step
  ├─ fill on sensitive field → CREDENTIAL_DETECTED → background stores {{credential:PENDING}}
  ├─ page navigation → chrome.tabs.onUpdated → RECORDING_STARTED re-sent
  │                  → content re-inits → goto step auto-recorded
  └─ pushState → emitPageLoadObserved (800ms delay) → page_load_observed step

User → Save Flow
  ├─ pendingCredentials.length > 0? → show CredentialDialog first
  ├─ CredentialDialog: Save → POST /api/credentials → replace {{credential:PENDING}}
  ├─ failedSteps? → re-sync before save
  └─ POST /record/save → flow created with all steps
```

---

## 6. Watcher CLI Architecture

```mermaid
flowchart TD
    subgraph CLI["Watcher CLI — watcher-cli-tool/"]
        ENTRY["index.ts\ncommander program"]

        subgraph CMDS["11 Commands"]
            C1["watcher init --server URL\nPOST /api/watcher/devices/init\nstores deviceId + deviceSecret"]
            C2["watcher discover [--filter]\nlinux.ts: crontab -l, /etc/cron.d, systemd timers\nwindows.ts: Get-ScheduledTask (PowerShell)"]
            C3["watcher sync [--filter]\nPOST /api/watcher/devices/:id/sync\nbulk upsert, chunked batches"]
            C4["watcher apply\nenable monitoring for all discovered jobs"]
            C5["watcher list\nshow cached jobs.json"]
            C6["watcher wrap -- <cmd>\n→ POST /start\n→ exec command\n→ POST /success or /fail\npropagates exit code"]
            C7["watcher snippet <jobId>\nGET /api/watcher/jobs/:jobId/snippets\nprints curl/bash/python/node/go/php"]
            C8["watcher status\ndevice info + job summary"]
            C9["watcher ping\nGET /api/watcher/ping"]
            C10["watcher doctor\nconnectivity + config diagnostics"]
        end

        subgraph CFG["Config Files"]
            CFGF["~/.watcher/config.json (Linux/macOS)\n%PROGRAMDATA%\\watcher\\config.json (Windows)\n{ serverUrl, deviceId, deviceSecret }"]
            JOBSC["~/.watcher/jobs.json\nlocal discovered jobs cache"]
        end

        subgraph DISC["Discovery Modules"]
            DL["discovery/linux.ts\ncrontab -l\n/etc/cron.d/*\ncron.hourly/daily/weekly/monthly\nsystemd list-timers"]
            DW["discovery/windows.ts\nGet-ScheduledTask (PowerShell)\nTask name + schedule + command"]
        end
    end

    BACKEND["SynthMon API\n/api/watcher/*"]

    ENTRY --> CMDS --> CFGF & JOBSC
    C2 --> DISC
    C1 & C3 & C5 & C6 & C7 --> BACKEND
    BACKEND -->|"auto-creates BatchMonitor\non enable monitoring"| BM["BatchMonitor\nslug: watcher-{deviceId[0:6]}-{jobId}"]
```

---

## 7. Data Models & Entity Relationships

```mermaid
erDiagram
    Flow {
        string _id PK "flow_timestamp_rand"
        string name
        string type "application or api"
        array steps
        object apiConfig
        boolean isActive
        string projectName "Default"
        array tags
        string[] browsers
        boolean parallelEnabled
        number scheduleIntervalMinutes
    }

    Execution {
        string _id PK "exec_timestamp_rand"
        string flowId FK
        string status "pending running success failed"
        date startedAt
        date completedAt
        number totalDuration
        string browser
    }

    StepResult {
        string _id PK
        string executionId FK
        number stepIndex
        string action
        string status "success failed skipped"
        number responseTime
        string error
        string screenshotPath
        object screenshotMetadata
        boolean smartTimeoutUsed
        object assertionResults
    }

    Credential {
        string _id PK "cred_timestamp_rand"
        string name
        string type "password username api_key other login_pair"
        string value "AES-256-GCM encrypted"
        string usernameValue "encrypted"
        string passwordValue "encrypted"
    }

    BatchMonitor {
        string _id PK
        string name
        string slug UK "^[a-z0-9-]{1,100}$ validated"
        string cronExpression "validated on create+update"
        string timezone
        number expectedDurationSec
        number gracePeriodSec
        string heartbeatSecret "timingSafeEqual auth"
        boolean enabled
        array alertChannels
        string projectName
        array tags
    }

    BatchExecution {
        string _id PK "be_timestamp_rand"
        string monitorId FK
        string status "running success failed missed timeout delayed"
        date startedAt
        date completedAt
        number durationMs
        string errorMessage
        date alertSentAt
    }

    WatcherDevice {
        string _id PK
        string deviceId UK
        string deviceSecret "timingSafeEqual auth"
        string hostname
        string os
        string platform
        boolean enabled
        date lastSeenAt
    }

    WatcherJob {
        string _id PK
        string jobId UK "HMAC(deviceId, name)"
        string deviceId FK
        string name
        string schedule
        string command
        string source "crontab etc-cron.d systemd windows-task"
        string batchMonitorId FK "optional — slug"
        date removedAt "soft-delete"
    }

    SqlJobMonitor {
        string _id PK
        string name
        string connectionType "sqlserver azure_sql"
        string credentialId FK
        string jobName
        string projectName
        boolean isActive
        number scheduleIntervalMinutes
    }

    SqlJobExecution {
        string _id PK
        string monitorId FK
        string status "success failed running"
        date startedAt
        date completedAt
        string errorMessage
    }

    AppSettings {
        string _id "app_settings singleton"
        object dashboard "autoRefreshInterval defaultRowsPerPage"
        object syntheticMonitors "defaultBrowser defaultTimeout parallelEnabled screenshotOnFailure"
        object retention "defaultDays projectOverrides"
        object alerts "globalChannels"
    }

    Flow ||--o{ Execution : "has many"
    Execution ||--o{ StepResult : "has many"
    BatchMonitor ||--o{ BatchExecution : "has many"
    WatcherDevice ||--o{ WatcherJob : "has many"
    WatcherJob }o--o| BatchMonitor : "optionally linked via slug"
    SqlJobMonitor ||--o{ SqlJobExecution : "has many"
    SqlJobMonitor }o--|| Credential : "uses for DB auth"
```

### MongoDB Index Summary

| Collection | Indexes |
|-----------|---------|
| `flows` | `_id`, `projectName` |
| `executions` | `flowId`, `(flowId, startedAt)`, `status` |
| `stepresults` | `executionId` |
| `batchmonitors` | `slug` (unique) |
| `batchexecutions` | `monitorId`, `(monitorId, startedAt)`, `(monitorId, status)`, `(monitorId, status, startedAt)` |
| `watcherdevices` | `deviceId` (unique) |
| `watcherjobs` | `jobId` (unique), `deviceId` |

---

## 8. API Surface

### Authentication Model

| Endpoint Group | Auth Mechanism |
|---------------|---------------|
| Dashboard / Flows / Settings | None — internal network + CORS origin whitelist |
| Watcher endpoints (authenticated) | `X-Device-Id` + `X-Device-Secret` headers — `timingSafeEqual()` |
| Watcher endpoints (public) | None — `GET /devices/:deviceId/jobs` |
| Batch heartbeats | `X-Heartbeat-Secret` header — `timingSafeEqual()` |

### HTTP Status Conventions

| Status | When used |
|--------|-----------|
| `200` | Success with response body |
| `201` | Resource created |
| `204` | Success, no body (DELETE) |
| `400` | Validation error (bad cron, missing fields, invalid slug) |
| `401` | Missing or wrong credentials |
| `403` | Authenticated but access denied (device mismatch on path param) |
| `404` | Resource not found |
| `409` | Conflict (duplicate slug) |
| `500` | Server error — safe message to client, full details in server log |

---

## 9. Security Architecture

```mermaid
flowchart TD
    subgraph ENCRYPTION["Credential Encryption"]
        E1["VAULT_SECRET env var\n+ VAULT_SALT env var (configurable per-deployment)\n→ scryptSync(secret, salt, 32)\n→ 256-bit AES key"]
        E2["AES-256-GCM per credential\nrandom 16-byte IV per encryption\nauthTag stored: iv:authTag:ciphertext"]
        E3["API responses\nalways mask:\nvalue = '***'\nusernameValue = '***'\npasswordValue = '***'"]
    end

    subgraph AUTHN["Authentication Hardening"]
        A1["Device Secret comparison\ncrypto.timingSafeEqual()\nprevents timing-based enumeration"]
        A2["Heartbeat Secret comparison\ncrypto.timingSafeEqual()\nper-monitor UUID v4"]
        A3["Path-param authorization\ndeviceId in URL must === authenticated device\nreturns 403 on mismatch"]
        A4["CORS middleware\norigin whitelist from env vars\nOPTIONS preflight handled"]
    end

    subgraph VALIDATION["Input Validation"]
        V1["Zod schema validation\nfor all flow CRUD endpoints\nreturns 400 with error details"]
        V2["Cron expression parsing\nbefore create + update\nCronExpressionParser.parse()"]
        V3["Slug format validation\n^[a-z0-9-]{1,100}$\nreturns 400 with clear message"]
        V4["Execution list limit cap\nmax 200 per request\nprevents memory-exhaustion"]
    end

    subgraph ERRORS["Error Safety"]
        ER1["Global Express error handler\nno re-throw after res.json()\nfull stack logged server-side only\nsafe message in HTTP response"]
        ER2["React ErrorBoundary\ncatches component render panics\n'Try again' recovery button"]
    end
```

---

## 10. Alerting Pipeline

```mermaid
flowchart LR
    subgraph TRIGGERS["Trigger Events"]
        T1["Batch job FAILED\nPOST /api/cron/:slug/fail"]
        T2["Batch job TIMED OUT\nbatch-watchdog.ts\ndurationMs > expectedDurationSec"]
        T3["Batch job MISSED\nbatch-watchdog.ts\nno execution in grace window"]
        T4["Batch job DELAYED\nPOST /api/cron/:slug/success\nran too long"]
        T5["SQL job FAILED\nsqlJobWorker.ts"]
        T6["Synthetic flow FAILED\nrunner.ts → alerter.ts"]
    end

    subgraph DISPATCH["Alert Dispatch Logic"]
        MERGE["Merge channels:\nmonitor.alertChannels\n+ AppSettings.alerts.globalChannels"]
        DEDUP["alertSentAt guard\nskip duplicate alerts\nfor same execution"]
        SGCHECK{"SENDGRID_API_KEY\nconfigured?"}
        SG_SEND["sendgrid.ts\nsendMultiple()\nHTML email template\nColour per event:\nfailed=red / timeout=orange\nmissed=yellow / delayed=amber\nsuccess=green"]
        SMTP_SEND["nodemailer\nSMTP fallback\nplain text"]
        WH_SEND["HTTP POST\nJSON payload\n{event, monitor, detail, timestamp}"]
    end

    T1 & T2 & T3 & T4 & T5 & T6 --> MERGE --> DEDUP --> SGCHECK
    SGCHECK -->|Yes| SG_SEND
    SGCHECK -->|No| SMTP_SEND
    MERGE --> WH_SEND
```

---

## 11. Execution Data Flow

### Browser Flow Execution

```mermaid
sequenceDiagram
    participant U as User / Scheduler
    participant API as Express :5000
    participant R as runner.ts
    participant BP as Browser Pool
    participant PW as Playwright
    participant DB as MongoDB
    participant BL as Azure Blob
    participant SSE as Client EventSource

    U->>API: POST /api/run/:flowId
    API->>DB: getFlow(flowId)
    DB-->>API: Flow document
    API->>R: runFlow(flowId, cb)
    R->>DB: createExecution {status:"running"}
    DB-->>R: executionId
    R-->>API: callback(executionId)
    API-->>U: {executionId} 200

    loop For each step
        R->>BP: acquireBrowser()
        BP-->>R: browser instance
        R->>PW: normalize selector
        R->>PW: goto / click / fill / waitForSelector
        PW-->>R: result + responseTime
        R->>BL: uploadScreenshot()
        BL-->>R: {url, key}
        R->>DB: createStepResult {status, screenshotMetadata, smartTimeoutUsed}
        R->>SSE: emit step_done
        SSE-->>U: real-time step progress
    end

    R->>DB: updateExecution {status:"success|failed", totalDuration}
    R->>SSE: emit execution_done
    SSE-->>U: final status + auto-close
    Note over SSE: Client 10-min safety timeout\nauto-closes zombie connections
```

### Batch Heartbeat Flow

```mermaid
sequenceDiagram
    participant JOB as Batch Job
    participant API as /api/cron/:slug
    participant DB as MongoDB
    participant WD as Watchdog (1-min cron)
    participant AL as Alerter

    JOB->>API: POST /start  (X-Heartbeat-Secret, timingSafeEqual)
    API->>DB: Close stale "running" → status:"timeout"
    API->>DB: Create execution {status:"running", startedAt}
    API-->>JOB: {executionId}

    alt Job succeeds within expectedDurationSec
        JOB->>API: POST /success
        API->>DB: durationMs > expectedDuration?
        API->>DB: status = "success"
        API-->>JOB: {ok, durationMs, delayed:false}
    else Job takes too long but succeeds
        JOB->>API: POST /success
        API->>DB: status = "delayed", errorMessage = overrun detail
        API->>AL: dispatchAlert("delayed")
        API-->>JOB: {ok, delayed:true}
    else Job fails
        JOB->>API: POST /fail {error:"reason"}
        API->>DB: status = "failed"
        API->>AL: dispatchAlert("failed")
    end

    Note over WD: Every 60 seconds
    WD->>DB: Find "running" exec past expectedDuration + gracePeriod
    WD->>DB: status = "timeout"
    WD->>AL: dispatchAlert("timeout")
    WD->>DB: Find monitors with no exec in last grace window
    WD->>DB: Create {status:"missed"}
    WD->>AL: dispatchAlert("missed")
```

---

## 12. Storage Architecture

```mermaid
flowchart TD
    APP["Application Layer\nstorage.ts abstraction"]

    subgraph MONGO["MongoDB — Primary Store"]
        direction LR
        M1["flows\nexecutions\nstepresults"]
        M2["batchmonitors\nbatchexecutions"]
        M3["watcherdevices\nwatcherjobs"]
        M4["sqljobmonitors\nsqljobexecutions"]
        M5["credentials\nappsettings\nalertconfigs\nalerthistories"]
    end

    subgraph BLOB["Azure Blob Storage — Binary Assets"]
        CONT["Container: synthetic-screenshots\naccess level: blob"]
        PATH["Path pattern:\n{executionId}/{stepIndex}_{timestamp}.png"]
        META["Metadata stored in StepResult:\n{ key, url, size, contentType }"]
    end

    subgraph FALLBACK["Development Fallbacks"]
        MEM["In-Memory Storage\nNo MONGODB_URI → storage.ts map-based"]
        FS["Local Filesystem\nNo Azure → screenshots/ directory"]
    end

    APP --> MONGO & BLOB
    APP --> FALLBACK

    subgraph RETENTION["Retention Policy — retention.ts"]
        RP["Runs every CLEANUP_INTERVAL_HOURS (default 24h)\n1. Query executions older than RETENTION_DAYS (default 30)\n2. Per-project overrides from AppSettings.retention.projectOverrides\n3. Delete local screenshot files\n4. Delete Azure Blob objects\n5. Delete StepResults\n6. Delete Execution documents"]
    end

    MONGO --> RETENTION
    BLOB --> RETENTION
```

---

## 13. Deployment Architecture

### Development Mode

```
npm run dev
  ├── tsx server/index.ts           — Express + Playwright (port 5000)
  ├── Vite dev server               — HMR for React client
  └── MongoDB: MONGODB_URI in .env (or in-memory fallback)
```

### Docker (Self-hosted)

```
docker-compose up
  ├── app container    — Node.js 22, built with npm run build
  ├── Port 5000        — serves both API and static React build
  └── External:        — MongoDB Atlas + Azure Blob (via env vars)
```

### Azure Production (Recommended)

```
┌─────────────────────────────────────────────────────────────────────┐
│                          Azure Cloud                                 │
│                                                                      │
│  ┌────────────────────┐       ┌─────────────────────────────────┐   │
│  │ Azure Container    │       │ Azure Cosmos DB (MongoDB API)   │   │
│  │ Apps               │◄─────►│ M10 cluster                     │   │
│  │                    │       │ 13 collections                  │   │
│  │ SynthMon App       │       │ ~$57/month                      │   │
│  │ 1-2 vCPU / 2GB RAM │       └─────────────────────────────────┘   │
│  │ ~$15–30/month      │                                             │
│  │                    │       ┌─────────────────────────────────┐   │
│  │ PORT=5000          │──────►│ Azure Blob Storage              │   │
│  │ NODE_ENV=production│       │ synthetic-screenshots container  │   │
│  └────────────────────┘       │ ~$0.02/GB/month                 │   │
│                               └─────────────────────────────────┘   │
│                                                                      │
│  Total estimated cost: $22–$40/month                                 │
└─────────────────────────────────────────────────────────────────────┘

Watcher CLI agents installed on:
  ├── Linux servers   →  curl https://synthmon.example.com/install.sh | sh
  └── Windows servers →  irm https://synthmon.example.com/install.ps1 | iex
```

---

## 14. Technology Stack

### Backend

| Component | Technology | Version |
|-----------|-----------|---------|
| Runtime | Node.js | 22.x |
| Web Framework | Express | 4.21.2 |
| Language | TypeScript | 5.6.3 |
| Database ODM | Mongoose | 9.0.2 |
| Input Validation | Zod | 3.24.2 |
| Browser Automation | Playwright | 1.57.0 |
| Task Scheduling | node-cron | 4.2.1 |
| Cron Parsing | cron-parser | 5.5.0 |
| Email (primary) | @sendgrid/mail | 8.1.6 |
| Email (fallback) | nodemailer | 8.0.1 |
| Blob Storage | @azure/storage-blob | 12.31.0 |
| SQL Server | mssql | 12.2.0 |
| Build | esbuild | 0.25.0 |

### Frontend

| Component | Technology | Version |
|-----------|-----------|---------|
| Framework | React | 18.3.1 |
| Build Tool | Vite | 5.4.20 |
| Language | TypeScript | 5.6.3 |
| Routing | wouter | 3.3.5 |
| Data Fetching | @tanstack/react-query | 5.60.5 |
| Styling | Tailwind CSS | 3.4.17 |
| UI Primitives | Radix UI | 47 components |
| Component Library | shadcn/ui | latest |
| Icons | Lucide React | 0.453.0 |
| Date Utilities | date-fns | 4.1.0 |

### Chrome Extension

| Component | Technology |
|-----------|-----------|
| Manifest | MV3 |
| Build | Webpack 5 |
| UI | React 18 + Tailwind CSS |
| State | chrome.storage.session |

### Watcher CLI

| Component | Technology |
|-----------|-----------|
| Runtime | Node.js 18+ |
| CLI Framework | commander 12.x |
| Language | TypeScript |
| Build | esbuild → single CJS bundle |
| Distribution | `/install/watcher` endpoint |

---

## 15. Environment Variables Reference

```bash
# ── Core ─────────────────────────────────────────────────────────────────────
NODE_ENV=production
PORT=5000

# ── Database ──────────────────────────────────────────────────────────────────
MONGODB_URI=mongodb+srv://user:pass@cluster.mongodb.net/synthmon

# ── Security ──────────────────────────────────────────────────────────────────
VAULT_SECRET=your-super-secret-key-min-32-chars     # AES-256-GCM key input
VAULT_SALT=unique-per-deployment-random-salt        # *** NEW — set this in production!
CORS_ORIGIN=https://your-dashboard.example.com      # allowed frontend origin
EXTENSION_ORIGIN=chrome-extension://abcdef1234      # Chrome extension origin (optional)

# ── Azure Blob Storage ────────────────────────────────────────────────────────
AZURE_STORAGE_ACCOUNT=mystorageaccount
AZURE_STORAGE_KEY=base64key==
AZURE_STORAGE_CONTAINER=synthetic-screenshots

# ── Email Alerts (SendGrid — primary) ─────────────────────────────────────────
SENDGRID_API_KEY=SG.xxxx
SENDGRID_FROM_EMAIL=alerts@yourdomain.com
SENDGRID_ALERT_RECIPIENTS=ops@company.com,dev@company.com
DASHBOARD_URL=https://synthmon.yourdomain.com

# ── Email Alerts (SMTP — fallback) ───────────────────────────────────────────
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your@gmail.com
SMTP_PASS=your-app-password
SMTP_FROM=noreply@synthmon.local

# ── Data Retention ───────────────────────────────────────────────────────────
RETENTION_DAYS=30
CLEANUP_INTERVAL_HOURS=24

# ── Browser Pool ─────────────────────────────────────────────────────────────
MAX_CONCURRENT_BROWSERS=3
```

---

*Architecture document auto-generated from source — SynthMon v2.0 — 2026-03-09*
