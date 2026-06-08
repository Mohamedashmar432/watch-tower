// Worker Registration Types
// Requirements: 1.2, 1.3

export interface WorkerCapabilities {
  maxConcurrency: number;
  supportedActions: string[];
  browserType?: 'chromium' | 'firefox' | 'webkit';
}

export interface WorkerRegistrationRequest {
  worker_name: string;
  worker_region: string;
  worker_capabilities: WorkerCapabilities;
}

export interface WorkerRegistrationResponse {
  worker_id?: string;   // snake_case legacy
  workerId?: string;    // camelCase — what the server returns
  pollInterval?: number;
  status?: 'registered' | 'error';
  message?: string;
}

// Heartbeat Types
// Requirements: 2.2, 2.3

export type WorkerStatus = 'idle' | 'busy' | 'starting' | 'stopping';

export interface HeartbeatRequest {
  worker_id: string;
  status: WorkerStatus;
  current_load: number;
  last_job_timestamp?: string;
}

export interface HeartbeatResponse {
  valid: boolean;
  worker_id?: string;
  message?: string;
}

// Job Polling Types
// Requirements: 3.2, 3.3

export interface JobPollRequest {
  worker_id: string;
  current_concurrency: number;
}

export interface JobPollResponse {
  job_id: string | null;
  flow?: Flow;
  timeout_ms?: number;
  /** Config delta sent by server when the dashboard has updated worker settings */
  config?: {
    maxConcurrency?: number;
    pollInterval?: number;
    jobTimeoutMs?: number;
    heartbeatInterval?: number;
  };
}

// Flow and Step Types
// Requirements: 4.3, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9

export type StepAction = 
  | 'goto' 
  | 'fill' 
  | 'click'
  | 'hover'
  | 'select'
  | 'press'
  | 'type'
  // snake_case (worker-native)
  | 'wait_for_selector'
  | 'wait_for_navigation'
  // camelCase (main platform format — mapped at runtime)
  | 'waitForSelector'
  | 'waitForNavigation'
  | 'use_credentials'
  | 'uploadFile'
  | 'screenshot'
  | 'evaluate';

export interface Step {
  action: StepAction;
  // goto
  url?: string;
  // fill
  selector?: string;
  value?: string;
  // click
  // wait_for_selector
  state?: 'visible' | 'hidden' | 'attached' | 'detached';
  // wait_for_navigation
  url_pattern?: string;
  // screenshot
  name?: string;
  // evaluate
  script?: string;
  // Common
  timeout_ms?: number;
}

export interface Flow {
  id: string;
  name: string;
  type?: 'application' | 'api';
  steps: Step[];
  apiConfig?: Record<string, any>;
  browsers?: string[];
}

// Step Result Types
// Requirements: 4.4, 4.5, 6.3

export type StepStatus = 'success' | 'failed' | 'skipped' | 'timeout';

/** Matches server's ScreenshotMetadata — stored in MongoDB, used by signed-URL endpoint */
export interface ScreenshotMetadata {
  provider: 'azure';
  bucket: string;
  key: string;          // e.g. worker/<flowId>/<executionId>/step_0.png
  contentType: string;
  size: number;
  createdAt: Date;
}

export interface StepResult {
  step_index: number;
  action: StepAction;
  status: StepStatus;
  start_time: string;
  end_time: string;
  duration_ms: number;
  error_message?: string;
  error_stack?: string;
  /**
   * Azure Blob metadata for this step's screenshot.
   * null / undefined when Azure Blob is not configured — screenshot was skipped.
   * The server write-back stores this as StepResult.screenshotMetadata.
   */
  screenshot_metadata?: ScreenshotMetadata;
  /** URL of the page at the end of this step */
  page_url?: string;
  /** HTTP status of the last navigation response (goto steps) */
  http_status?: number | null;
  /** Network requests captured during this step */
  assets?: Array<{ url: string; durationMs: number }>;
  /** Failed network requests (status >= 400 or connection error) */
  failed_assets?: Array<{ url: string; status: number | null }>;
  /** Browser console messages captured during this step */
  console_logs?: Array<{ type: "error" | "warning" | "log"; text: string }>;
}

// Job Result Types
// Requirements: 6.1, 6.2, 6.3, 6.4

export type JobStatus = 'success' | 'failed' | 'timeout' | 'cancelled';

export interface JobResult {
  job_id: string;
  worker_id: string;
  status: JobStatus;
  start_time: string;
  end_time: string;
  duration_ms: number;
  /** Legacy alias for duration_ms — sent alongside for server compatibility */
  duration?: number;
  step_results: StepResult[];
  error_message?: string;
  /** Legacy alias for error_message — sent alongside for server compatibility */
  error?: string;
  error_stack?: string;
}

// Health Check Types
// Requirements: 9.1, 9.2, 9.3

export interface HealthCheckResponse {
  status: 'healthy' | 'unhealthy' | 'degraded';
  worker_id: string | null;
  region: string;
  current_concurrency: number;
  uptime_seconds: number;
  healthy: boolean;
  last_heartbeat?: string;
  heartbeat_failures?: number;
}

// Upload Response Type
// Requirements: 6.5, 6.6

export interface UploadResponse {
  success: boolean;
  url?: string;
  message?: string;
}