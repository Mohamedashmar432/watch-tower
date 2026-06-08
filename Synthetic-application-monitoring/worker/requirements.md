# Requirements Document

## Introduction

This document specifies the requirements for a distributed multi-region synthetic monitoring worker system. The worker is a lightweight regional server that executes Playwright-based synthetic monitoring flows and communicates with a central control plane deployed in India. The system enables global deployment of workers that register, send heartbeats, poll jobs, execute synthetic flows, and report results back to the control plane.

## Glossary

- **Control_Plane**: The central server (deployed in India) that manages worker registration, job distribution, and result collection
- **Worker**: The regional worker service that executes synthetic monitoring flows using Playwright
- **Heartbeat**: A periodic signal sent by the worker to indicate it is alive and ready to process jobs
- **Job**: A synthetic monitoring task containing a flow definition to be executed
- **Flow**: A sequence of steps (goto, fill, click, etc.) to be executed by Playwright
- **Step**: A single action in a flow (e.g., navigate to URL, fill form field, click button)
- **Result**: The outcome of executing a flow, including status, screenshots, and timing data
- **Region**: Geographic location where a worker is deployed (e.g., us-east-1, eu-west-1)
- **Concurrency_Limit**: Maximum number of jobs a worker can execute in parallel

## Requirements

### Requirement 1: Worker Registration

**User Story:** As a DevOps engineer, I want workers to automatically register with the control plane on startup, so that the control plane knows which workers are available for job distribution.

#### Acceptance Criteria

1. WHEN the Worker starts, THE Worker SHALL send a registration request to the Control_Plane at POST /worker/register
2. THE registration request SHALL include worker_name, worker_region, and worker_capabilities
3. WHEN registration succeeds, THE Worker SHALL store the worker_id returned by the Control_Plane
4. WHEN registration fails, THE Worker SHALL log the error and retry after the heartbeat_interval
5. THE Worker SHALL re-register if the worker_id is invalid or expired

### Requirement 2: Heartbeat System

**User Story:** As an operator, I want workers to send periodic heartbeats, so that I can monitor worker health and detect offline workers.

#### Acceptance Criteria

1. THE Worker SHALL send a heartbeat to the Control_Plane at POST /worker/heartbeat every HEARTBEAT_INTERVAL seconds
2. THE heartbeat request SHALL include worker_id, status, current_load, and last_job_timestamp
3. WHEN the Control_Plane responds with worker_id invalid, THE Worker SHALL re-register
4. WHEN heartbeat fails, THE Worker SHALL log the error and continue attempting heartbeats
5. THE Worker SHALL track consecutive heartbeat failures and log a warning after 3 failures

### Requirement 3: Job Polling

**User Story:** As a scheduler, I want workers to poll for jobs from the queue, so that jobs are distributed to available workers.

#### Acceptance Criteria

1. THE Worker SHALL poll for jobs from the Control_Plane at GET /worker/job every POLL_INTERVAL seconds
2. THE poll request SHALL include worker_id and current_concurrency
3. WHEN a job is available, THE Worker SHALL accept the job and mark it as in-progress
4. WHEN no jobs are available, THE Worker SHALL wait for POLL_INTERVAL before polling again
5. THE Worker SHALL NOT accept jobs when current_concurrency >= MAX_CONCURRENCY

### Requirement 4: Playwright Execution Engine

**User Story:** As a monitoring engineer, I want workers to execute synthetic flows using Playwright, so that I can verify application behavior from different geographic regions.

#### Acceptance Criteria

1. WHEN a job is received, THE Worker SHALL create a new Playwright browser instance
2. FOR EACH step in the flow, THE Worker SHALL execute the corresponding Playwright action
3. THE Worker SHALL support the following step actions: goto, fill, click, wait_for_selector, wait_for_navigation, screenshot, evaluate
4. THE Worker SHALL capture timing data for each step execution
5. WHEN a step fails, THE Worker SHALL capture the error message and stack trace
6. THE Worker SHALL close the browser instance after all steps are executed or on error

### Requirement 5: Flow Definition Schema

**User Story:** As a flow designer, I want a standardized flow format, so that workers can execute any defined flow consistently.

#### Acceptance Criteria

1. THE flow SHALL be defined as a JSON object with a steps array
2. EACH step SHALL contain an action property with one of: goto, fill, click, wait_for_selector, wait_for_navigation, screenshot, evaluate
3. FOR goto action, THE step SHALL include url property
4. FOR fill action, THE step SHALL include selector and value properties
5. FOR click action, THE step SHALL include selector property
6. FOR wait_for_selector action, THE step SHALL include selector and optional state properties
7. FOR wait_for_navigation action, THE step SHALL include optional url pattern
8. FOR screenshot action, THE step SHALL include optional name property
9. FOR evaluate action, THE step SHALL include script property

### Requirement 6: Result Upload

**User Story:** As an analyst, I want execution results uploaded to the control plane, so that I can analyze monitoring data centrally.

#### Acceptance Criteria

1. WHEN a job completes (success or failure), THE Worker SHALL send the result to POST /worker/result
2. THE result SHALL include job_id, worker_id, status, start_time, end_time, duration_ms
3. THE result SHALL include step_results array with timing and status for each step
4. THE result SHALL include error message and stack trace if any step failed
5. WHEN screenshots are captured, THE Worker SHALL upload them separately to POST /worker/upload
6. THE upload request SHALL include job_id, worker_id, screenshot_name, and base64-encoded image data

### Requirement 7: Error Handling and Retry

**User Story:** As a reliability engineer, I want failed jobs to be retried, so that transient failures do not cause false alerts.

#### Acceptance Criteria

1. WHEN a job execution fails, THE Worker SHALL mark the job as failed and upload the result
2. THE Control_Plane SHALL retry failed jobs up to MAX_RETRY_COUNT times
3. WHEN a job times out (exceeds JOB_TIMEOUT_MS), THE Worker SHALL terminate execution and mark as timeout
4. THE Worker SHALL handle browser launch failures gracefully and report the error
5. THE Worker SHALL implement exponential backoff for retry attempts (base: 1000ms, max: 30000ms)

### Requirement 8: Concurrency Control

**User Story:** As an infrastructure manager, I want to limit concurrent job execution, so that workers do not exhaust system resources.

#### Acceptance Criteria

1. THE Worker SHALL enforce MAX_CONCURRENCY limit for parallel job execution
2. THE Worker SHALL track current_concurrency count in real-time
3. THE Worker SHALL reject job offers when current_concurrency >= MAX_CONCURRENCY
4. THE Worker SHALL update the Control_Plane with current_load in each heartbeat
5. THE current_concurrency SHALL be decremented after job completion (success or failure)

### Requirement 9: Health Check Endpoint

**User Story:** As an operator, I want a health check endpoint, so that I can verify worker status via load balancers and monitoring systems.

#### Acceptance Criteria

1. THE Worker SHALL expose GET /health endpoint
2. THE /health response SHALL include status, worker_id, region, current_concurrency, uptime_seconds
3. THE /health response SHALL include a boolean healthy flag based on heartbeat status
4. THE /health endpoint SHALL respond within 100ms

### Requirement 10: Docker Readiness

**User Story:** As a DevOps engineer, I want the worker to run in Docker, so that I can deploy it consistently across different environments.

#### Acceptance Criteria

1. THE Worker SHALL include a Dockerfile based on mcr.microsoft.com/playwright:v1.40.0-node18
2. THE Dockerfile SHALL install all Playwright browser dependencies
3. THE Worker SHALL accept configuration via environment variables
4. THE Worker SHALL run as a non-root user in the container
5. THE Docker image SHALL expose port 3000 for the health check endpoint

### Requirement 11: Configuration Management

**User Story:** As an operator, I want to configure the worker via environment variables, so that I can customize behavior without code changes.

#### Acceptance Criteria

1. THE Worker SHALL read MAIN_SERVER_URL from environment variables
2. THE Worker SHALL read WORKER_REGION from environment variables
3. THE Worker SHALL read WORKER_NAME from environment variables
4. THE Worker SHALL read MAX_CONCURRENCY from environment variables (default: 5)
5. THE Worker SHALL read HEARTBEAT_INTERVAL from environment variables (default: 30)
6. THE Worker SHALL read POLL_INTERVAL from environment variables (default: 5)
7. THE Worker SHALL read JOB_TIMEOUT_MS from environment variables (default: 120000)
8. THE Worker SHALL provide a .env.example file with all configuration options

### Requirement 12: Logging and Structured Output

**User Story:** As an operator, I want structured logging, so that I can analyze worker behavior and troubleshoot issues.

#### Acceptance Criteria

1. THE Worker SHALL log all HTTP requests and responses at INFO level
2. THE Worker SHALL log job execution start and completion at INFO level
3. THE Worker SHALL log errors and exceptions at ERROR level
4. THE Worker SHALL include worker_id, job_id, and timestamp in all log entries
5. THE logs SHALL be formatted as JSON for easy parsing by log aggregation systems