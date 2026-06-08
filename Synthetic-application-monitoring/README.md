# SynthMon - Application Analysis & Architecture - observability tool

## Executive Summary

**SynthMon** is a production-grade synthetic monitoring platform that automates end-to-end user flow testing using real browsers. It provides comprehensive monitoring, analytics, alerting, and credential management capabilities for web applications.

---

## 🏗️ Technology Stack

### Frontend

- **Framework**: React 18.3.1
- **Build Tool**: Vite 5.4.20
- **Language**: TypeScript 5.6.3
- **Routing**: Wouter 3.3.5 (lightweight React router)
- **State Management**: TanStack Query (React Query) 5.60.5
- **UI Framework**: Radix UI (comprehensive component library)
- **Styling**:
    - Tailwind CSS 3.4.17
    - Tailwind CSS v4 (via @tailwindcss/vite)
    - Framer Motion 11.13.1 (animations)
    - class-variance-authority (CVA) for component variants
- **Form Management**: React Hook Form 7.55.0 + Zod validation
- **Charts**: Recharts 2.15.2
- **Icons**: Lucide React 0.453.0, React Icons 5.4.0

### Backend

- **Runtime**: Node.js (ES Modules)
- **Framework**: Express 4.21.2
- **Language**: TypeScript 5.6.3
- **Build Tool**: tsx 4.20.5 (TypeScript execution)
- **Database**: MongoDB (via Mongoose 9.0.2)
- **Browser Automation**: Playwright 1.57.0
- **Scheduling**: node-cron 4.2.1
- **Session Management**: express-session 1.18.1
- **Object Storage**: MinIO (S3-compatible via AWS SDK)
- **WebSocket**: ws 8.18.0
- **Email**: nodemailer (for alerts)

### Shared/Common

- **Validation**: Zod 3.24.2 (shared schemas)
- **Schema Management**: Drizzle ORM 0.39.3 + Drizzle Zod
- **Environment**: dotenv 17.2.3

### Development Tools

- **Package Manager**: npm
- **TypeScript Compiler**: 5.6.3
- **Bundler**: esbuild 0.25.0
- **Database Tools**: Drizzle Kit 0.31.4
- **Cross-platform**: cross-env 10.1.0

---

## 📐 Architecture Overview

### High-Level Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        Client Layer                          │
│  (React SPA - Vite Dev Server / Static Build)              │
│  - Dashboard, Analytics, Flow Management UI                 │
│  - Real-time updates via polling/WebSocket                  │
└─────────────────────────────────────────────────────────────┘
                            ↓ HTTP/REST API
┌─────────────────────────────────────────────────────────────┐
│                      Express Server                          │
│  - RESTful API Endpoints                                    │
│  - Session Management                                        │
│  - Request Validation (Zod)                                 │
└─────────────────────────────────────────────────────────────┘
                            ↓
┌─────────────────────────────────────────────────────────────┐
│                    Business Logic Layer                      │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐     │
│  │   Runner     │  │  Scheduler   │  │   Alerter    │     │
│  │ (Playwright) │  │  (node-cron) │  │  (SMTP/HTTP) │     │
│  └──────────────┘  └──────────────┘  └──────────────┘     │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐     │
│  │   Recorder   │  │    Vault     │  │ Browser Pool │     │
│  │  (Flow Rec)  │  │ (Encryption) │  │  (Multi-Br)  │     │
│  └──────────────┘  └──────────────┘  └──────────────┘     │
└─────────────────────────────────────────────────────────────┘
                            ↓
┌─────────────────────────────────────────────────────────────┐
│                    Data Persistence Layer                    │
│  ┌──────────────────────┐  ┌──────────────────────┐        │
│  │      MongoDB         │  │   MinIO (Optional)   │        │
│  │  - Flows             │  │  - Screenshots       │        │
│  │  - Executions        │  │  - Binary Assets     │        │
│  │  - Credentials       │  │  - S3-compatible     │        │
│  │  - Alerts            │  └──────────────────────┘        │
│  │  - Analytics         │                                   │
│  └──────────────────────┘                                   │
└─────────────────────────────────────────────────────────────┘
```

### Directory Structure

```
synthmon/
├── client/                    # Frontend React application
│   ├── src/
│   │   ├── components/       # Reusable UI components
│   │   │   ├── ui/          # Base UI components (Radix)
│   │   │   ├── analytics-chart.tsx
│   │   │   ├── api-flow-editor.tsx
│   │   │   ├── flow-list.tsx
│   │   │   ├── step-builder.tsx
│   │   │   └── ...
│   │   ├── pages/           # Page components
│   │   │   ├── dashboard.tsx
│   │   │   ├── flows.tsx
│   │   │   ├── flow-detail.tsx
│   │   │   ├── analytics.tsx
│   │   │   └── credentials.tsx
│   │   ├── hooks/           # Custom React hooks
│   │   ├── lib/             # Utilities & helpers
│   │   ├── App.tsx          # Root component
│   │   └── main.tsx         # Entry point
│   └── index.html
│
├── server/                   # Backend Express application
│   ├── models/              # Mongoose models
│   │   ├── Flow.ts
│   │   ├── Execution.ts
│   │   ├── StepResult.ts
│   │   ├── Credential.ts
│   │   ├── AlertConfig.ts
│   │   └── AlertHistory.ts
│   ├── storage/             # Storage abstractions
│   │   └── minio-client.ts  # MinIO S3 client
│   ├── index.ts             # Server entry point
│   ├── routes.ts            # API route definitions
│   ├── runner.ts            # Playwright execution engine
│   ├── api-runner.ts        # API flow execution
│   ├── recorder.ts          # Flow recording engine
│   ├── scheduler.ts         # Cron job scheduler
│   ├── alerter.ts           # Alert evaluation & dispatch
│   ├── vault.ts             # Credential encryption
│   ├── browser-pool.ts      # Multi-browser management
│   ├── retention.ts         # Data cleanup policies
│   ├── db.ts                # MongoDB connection
│   ├── storage.ts           # Storage interface
│   ├── storage-mongodb.ts   # MongoDB implementation
│   ├── vite.ts              # Vite dev server integration
│   └── static.ts            # Static file serving
│
├── shared/                  # Shared code between client/server
│   └── schema.ts           # Zod schemas & TypeScript types
│
├── screenshots/            # Local screenshot storage (fallback)
├── script/                 # Build scripts
├── .env                    # Environment configuration
├── package.json
├── tsconfig.json
├── vite.config.ts
└── tailwind.config.ts
```

---

## 🎯 Core Features

### 1. **Flow Management**

- **Flow Types**:
    - **Browser Flows**: Automated browser interactions (Playwright)
    - **API Flows**: HTTP API testing and monitoring
- **Flow Definition**: JSON-based step configuration
- **Flow Versioning**: Automatic version tracking on changes
- **Flow Comparison**: Diff between versions
- **Active/Inactive States**: Enable/disable flows

### 2. **Browser Automation Engine**

Powered by Playwright with support for:

**Supported Actions**:
- `goto` - Navigate to URL
- `fill` - Fill input fields
- `click` - Click elements
- `waitForSelector` - Wait for elements
- `hover` - Hover over elements
- `select` - Select dropdown options
- `press` - Press keyboard keys
- `type` - Type with delays
- `uploadFile` - File uploads
- `screenshot` - Capture screenshots
- `waitForNavigation` - Wait for page navigation
- `use_credentials` - Use stored credentials

**Multi-Browser Support**:
- Chromium
- Firefox
- WebKit
- Parallel execution capability
- Browser pool management with concurrency limits

### 3. **Flow Recording** 🎥

- **Live Recording**: Record flows by interacting with real Chrome browser
- **Automatic Step Detection**: Captures clicks, fills, navigation
- **Smart Input Grouping**: Prevents character-by-character recording
- **Credential Detection**: Automatically detects login forms
- **Manual Action Recording**: API for programmatic step recording

### 4. **Credential Management** 🔐

- **Secure Storage**: AES-256-GCM encryption
- **Credential Types**:
    - Individual credentials (password, API key, etc.)
    - Login pairs (username + password)
- **Credential Vault**: Centralized management
- **Flow Integration**: Reference credentials in flows (no plaintext)
- **Auto-detection**: During flow recording

### 5. **Scheduling & Automation** ⏰

- **Cron-based Scheduler**: node-cron integration
- **Per-Flow Intervals**: Configurable execution frequency
- **Manual Execution**: On-demand flow runs
- **Scheduler Controls**: Pause/resume functionality
- **Automatic Retry**: On failure (configurable)

### 6. **Analytics & Monitoring** 📊

- **Dashboard Summary**:
    - Overall health metrics
    - Success/failure rates
    - Response time trends
- **Flow Analytics**:
    - Execution history
    - Step-level performance
    - Slowest steps identification
    - Error tracking
- **Real-time Updates**: Via polling/WebSocket
- **Historical Data**: Trend analysis

### 7. **Alerting System** 🚨

- **Alert Types**:
    - Email alerts (SMTP/nodemailer)
    - Webhook alerts (HTTP POST)
- **Trigger Conditions**:
    - Flow execution failure
    - SLA breach (response time)
    - Custom thresholds
- **Alert Configuration**: Per-flow settings
- **Alert History**: Audit trail

### 8. **Data Retention & Cleanup** 🗑️

- **Automatic Cleanup**: Scheduled old data removal
- **Configurable Retention**: Default 30 days
- **Cleanup Targets**:
    - Old executions
    - Screenshots (local & MinIO)
    - Step results
- **Scheduled Runs**: Every 24 hours (configurable)

### 9. **Screenshot Management** 📸

- **Capture**: At each step or on-demand
- **Storage Options**:
    - **MinIO**: Production S3-compatible object storage
    - **Local Filesystem**: Fallback storage
- **Signed URLs**: Secure temporary access
- **Metadata Storage**: MongoDB (bucket, key, size)
- **Automatic Cleanup**: Via retention policy

### 10. **API Testing** 🔌

- **HTTP Methods**: GET, POST, PUT, PATCH, DELETE
- **Request Configuration**:
    - Headers
    - Body (JSON, form-data, etc.)
    - Query parameters
    - Authentication
- **Response Validation**:
    - Status code checks
    - Response time tracking
    - Body assertions
- **API Flow Editor**: Visual configuration

---

## 🔄 Data Flow

### Flow Execution Lifecycle

```
1. Trigger (Manual/Scheduled)
   ↓
2. Scheduler checks due flows
   ↓
3. Runner creates execution record
   ↓
4. Browser Pool allocates browser
   ↓
5. Playwright executes steps sequentially
   ↓
6. Each step:
   - Execute action
   - Measure response time
   - Capture screenshot (optional)
   - Record result (success/failure)
   - Store in MongoDB
   ↓
7. Upload screenshots to MinIO (if configured)
   ↓
8. Evaluate alerts (Alerter)
   ↓
9. Send notifications (Email/Webhook)
   ↓
10. Update analytics
   ↓
11. Release browser back to pool
```

### Credential Usage Flow

```
1. User creates credential via API
   ↓
2. Vault encrypts value (AES-256-GCM)
   ↓
3. Store encrypted in MongoDB
   ↓
4. Flow references credential by ID
   ↓
5. During execution:
   - Runner requests credential
   - Vault decrypts value
   - Inject into browser/API call
   - Never logged or exposed
```

---

## 🗄️ Database Schema (MongoDB)

### Collections

### **flows**

```tsx
{
  _id: string,
  name: string,
  description?: string,
  type: "browser" | "api",
  steps: FlowStep[],
  apiConfig?: ApiConfig,
  isActive: boolean,
  scheduleIntervalMinutes?: number,
  browsers?: ("chromium" | "firefox" | "webkit")[],
  parallelEnabled?: boolean,
  version: number,
  createdAt: Date,
  updatedAt: Date
}
```

### **executions**

```tsx
{
  _id: string,
  flowId: string,
  flowVersion: number,
  browser?: string,
  status: "running" | "success" | "failed",
  startedAt: Date,
  completedAt?: Date,
  duration?: number,
  error?: string,
  failedStep?: string
}
```

### **stepresults**

```tsx
{
  _id: string,
  executionId: string,
  flowId: string,
  stepId: string,
  stepIndex: number,
  action: string,
  status: "success" | "failed",
  responseTime: number,
  screenshot?: string, // Local path (legacy)
  screenshotMetadata?: { // MinIO metadata
    bucket: string,
    key: string,
    size: number,
    contentType: string
  },
  error?: string,
  timestamp: Date
}
```

### **credentials**

```tsx
{
  _id: string,
  name: string,
  value: string, // Encrypted
  type: "password" | "username" | "api_key" | "other" | "login_pair",
  description?: string,
  usernameValue?: string, // Encrypted (login_pair)
  passwordValue?: string, // Encrypted (login_pair)
  createdAt: Date,
  updatedAt: Date
}
```

### **alertconfigs**

```tsx
{
  _id: string,
  flowId: string,
  name: string,
  enabled: boolean,
  triggers: ("execution_failed" | "sla_breach")[],
  type: "email" | "webhook",
  recipient?: string, // Email
  webhookUrl?: string, // Webhook
  slaBudgetMs?: number,
  createdAt: Date,
  updatedAt: Date
}
```

### **alerthistory**

```tsx
{
  _id: string,
  configId: string,
  flowId: string,
  executionId: string,
  trigger: string,
  sentAt: Date,
  success: boolean,
  error?: string
}
```

---

## 🔐 Security Features

### 1. **Credential Encryption**

- **Algorithm**: AES-256-GCM
- **Key Derivation**: scrypt with salt
- **Storage**: Encrypted values only in database
- **Access**: Decryption only during execution
- **Environment**: `VAULT_SECRET` for key derivation

### 2. **API Security**

- **Input Validation**: Zod schemas on all endpoints
- **Session Management**: express-session
- **Error Handling**: Sanitized error messages
- **Path Traversal Protection**: Filename sanitization

### 3. **Screenshot Security**

- **Signed URLs**: Temporary access via MinIO
- **Expiration**: Configurable (default 1 hour)
- **Access Control**: Per-execution permissions
- **Sanitization**: Path traversal prevention

---

## 🌐 API Endpoints

### Flow Management

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/flows` | List all flows |
| POST | `/api/flows` | Create flow |
| GET | `/api/flows/:id` | Get flow details |
| PATCH | `/api/flows/:id` | Update flow |
| DELETE | `/api/flows/:id` | Delete flow |
| GET | `/api/flows/:id/executions` | Get executions |

### Flow Recording

| Method | Endpoint | Description |
| --- | --- | --- |
| POST | `/api/flows/record/start` | Start recording |
| GET | `/api/flows/record/session` | Get session |
| POST | `/api/flows/record/action` | Record action |
| POST | `/api/flows/record/save` | Save flow |
| POST | `/api/flows/record/cancel` | Cancel recording |

### Execution

| Method | Endpoint | Description |
| --- | --- | --- |
| POST | `/api/run/:flowId` | Run flow |
| POST | `/api/run/:flowId/:browser` | Run on browser |
| POST | `/api/run/all` | Run all active |

### Analytics

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/dashboard/summary` | Dashboard data |
| GET | `/api/analytics/:flowId` | Flow analytics |
| GET | `/api/analytics` | All analytics |

### Credentials

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/credentials` | List credentials |
| POST | `/api/credentials` | Create credential |
| GET | `/api/credentials/:id` | Get credential |
| PATCH | `/api/credentials/:id` | Update credential |
| DELETE | `/api/credentials/:id` | Delete credential |

### Alerts

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/flows/:id/alerts` | List alerts |
| POST | `/api/flows/:id/alerts` | Create alert |
| PATCH | `/api/alerts/:id` | Update alert |
| DELETE | `/api/alerts/:id` | Delete alert |
| GET | `/api/alerts/history` | Alert history |

### Versioning

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/flows/:id/versions` | List versions |
| GET | `/api/flows/:id/versions/:v` | Get version |
| GET | `/api/flows/:id/versions/:v1/compare/:v2` | Compare |

---

## 🎨 UI/UX Design

### Design System

- **Component Library**: Radix UI (headless, accessible)
- **Styling**: Tailwind CSS with custom theme
- **Animations**: Framer Motion
- **Icons**: Lucide React + React Icons
- **Theme**: Dark/Light mode support (next-themes)
- **Typography**: Custom font families (sans, serif, mono)

### Key UI Components

- **Dashboard**: Metric cards, charts, recent executions
- **Flow List**: Sortable, filterable table
- **Flow Detail**: Execution timeline, screenshots, analytics
- **Step Builder**: Visual flow editor with drag-drop
- **API Flow Editor**: Request/response configuration
- **Analytics Charts**: Recharts-based visualizations
- **Screenshot Viewer**: Lightbox with zoom
- **Credential Manager**: Secure credential CRUD

### Responsive Design

- Mobile-first approach
- Breakpoint-based layouts
- Touch-friendly interactions
- Adaptive navigation (sidebar collapse)

---

## ⚙️ Configuration

### Environment Variables

```bash
# Server
PORT=5000
NODE_ENV=development|production

# Database
MONGODB_URI=mongodb://localhost:27017/synthmon

# MinIO (Optional)
MINIO_ENDPOINT=localhost
MINIO_PORT=9000
MINIO_ACCESS_KEY=minioadmin
MINIO_SECRET_KEY=minioadmin
MINIO_BUCKET_NAME=synthetic-screenshots
MINIO_USE_SSL=false
MINIO_REGION=us-east-1
SCREENSHOT_URL_EXPIRY=3600

# Credentials
VAULT_SECRET=your-encryption-key

# Alerts (Optional)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-email@gmail.com
SMTP_PASS=your-app-password
SMTP_FROM=noreply@synthmon.local

# Retention
RETENTION_DAYS=30
CLEANUP_INTERVAL_HOURS=24

# Browser Pool
MAX_CONCURRENT_BROWSERS=3
```

---

## 🚀 Deployment

### Development

```bash
npm install
npm run dev
```

- Vite dev server with HMR
- tsx for TypeScript execution
- Runs on http://localhost:5000

### Production Build

```bash
npm run build
npm start
```

- Builds client to `dist/public`
- Bundles server to `dist/index.cjs`
- Serves static files from Express

### Docker Deployment

```docker
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --production
COPY . .
RUN npm run build
EXPOSE 5000
CMD ["npm", "start"]
```

---

## 📊 Performance Considerations

### Optimization Strategies

1. **Browser Pool**: Reuse browser instances
2. **Parallel Execution**: Multi-flow concurrency
3. **Screenshot Optimization**: MinIO for scalability
4. **Database Indexing**: MongoDB indexes on flowId, executionId
5. **Caching**: React Query for client-side caching
6. **Lazy Loading**: Code splitting with React.lazy
7. **Asset Optimization**: Vite build optimizations

### Scalability

- **Horizontal Scaling**: Multiple server instances (requires external scheduler)
- **Database**: MongoDB replica sets
- **Object Storage**: MinIO distributed mode
- **Load Balancing**: Nginx/HAProxy
- **Queue System**: Bull/RabbitMQ for job distribution

---

## 🔧 Extensibility

### Adding New Step Actions

1. Update `shared/schema.ts` with new action type
2. Implement execution logic in `server/runner.ts`
3. Add UI controls in `client/src/components/step-builder.tsx`

### Custom Storage Backend

Implement `IStorage` interface in `server/storage.ts`:

```tsx
interface IStorage {
  getFlows(): Promise<Flow[]>;
  createFlow(data: InsertFlow): Promise<Flow>;
  // ... other methods
}
```

### Custom Alert Channels

Extend `server/alerter.ts`:

```tsx
async function sendSlackAlert(config, execution) {
  // Slack webhook implementation
}
```

---

## 🐛 Known Limitations

1. **Single Instance Scheduler**: Requires external queue for multi-instance
2. **Browser Pool**: Limited to single server instance
3. **Alert Retries**: No automatic retry on webhook failure
4. **Real-time Updates**: Polling-based (no WebSocket implementation yet)
5. **File Uploads**: Limited to local filesystem during recording

---

## 📝 Development Workflow

### Code Organization

- **Monorepo Structure**: Client, server, shared in one repo
- **Type Safety**: End-to-end TypeScript
- **Shared Schemas**: Zod schemas for validation
- **Path Aliases**: `@/` for client, `@shared/` for shared

### Build Process

1. **Development**: Vite dev server + tsx
2. **Type Checking**: `npm run check`
3. **Build**: `npm run build` (esbuild for server, Vite for client)
4. **Database**: `npm run db:push` (Drizzle migrations)

---

## 🎯 Use Cases

1. **E2E Monitoring**: Monitor critical user journeys
2. **API Health Checks**: Continuous API endpoint monitoring
3. **Performance Tracking**: Response time trends
4. **Regression Testing**: Automated UI testing
5. **SLA Monitoring**: Alert on performance degradation
6. **Multi-Browser Testing**: Cross-browser compatibility
7. **Credential Testing**: Secure login flow validation

---

## 📚 Dependencies Summary

### Production Dependencies (Key)

- **express**: Web server framework
- **mongoose**: MongoDB ODM
- **playwright**: Browser automation
- **react**: UI library
- **@tanstack/react-query**: Data fetching
- **zod**: Schema validation
- **node-cron**: Job scheduling
- **@aws-sdk/client-s3**: MinIO/S3 client
- **framer-motion**: Animations
- **recharts**: Charts

### Development Dependencies (Key)

- **typescript**: Type system
- **vite**: Build tool
- **tsx**: TypeScript execution
- **tailwindcss**: CSS framework
- **drizzle-kit**: Database tools
- **esbuild**: Bundler

---

## 🏆 Best Practices Implemented

1. **Type Safety**: Full TypeScript coverage
2. **Validation**: Zod schemas for runtime validation
3. **Error Handling**: Comprehensive try-catch blocks
4. **Logging**: Structured logging with timestamps
5. **Security**: Encrypted credentials, input sanitization
6. **Modularity**: Separation of concerns
7. **Scalability**: Pluggable storage, browser pooling
8. **Maintainability**: Clear directory structure
9. **Documentation**: Inline comments, README
10. **Testing**: Playwright for E2E (infrastructure ready)

---

## 📈 Future Enhancement Opportunities

1. **WebSocket Support**: Real-time execution updates
2. **Distributed Scheduler**: Redis/Bull queue integration
3. **Advanced Analytics**: ML-based anomaly detection
4. **Multi-tenancy**: Organization/team support
5. **API Mocking**: Mock server integration
6. **Test Data Management**: Parameterized flows
7. **CI/CD Integration**: GitHub Actions, Jenkins plugins
8. **Mobile Testing**: Appium integration
9. **Performance Budgets**: Lighthouse integration
10. **Collaboration**: Team sharing, comments

---

## 📄 License

MIT License (as specified in package.json)

---

**Generated**: 2025
**Version**: 1.0.0
**Status**: Production-Ready