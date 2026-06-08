# Implementation Plan: synthetic-monitoring-worker

## Overview

This implementation plan creates a distributed multi-region synthetic monitoring worker that executes Playwright-based synthetic monitoring flows and communicates with a central control plane. The worker will register with the control plane, send heartbeats, poll for jobs, execute flows using Playwright, and report results.

## Tasks

- [ ] 1. Project Setup
  - [x] 1.1 Initialize Node.js project with package.json
    - Add dependencies: express, playwright, axios, dotenv, pino
    - Add devDependencies: typescript, @types/node, ts-node, nodemon
    - Set up scripts: start, dev, build
    - _Requirements: 10.1, 10.3, 11.8_

  - [x] 1.2 Create TypeScript configuration
    - Set up tsconfig.json with Node.js 18 target
    - Configure outDir, rootDir, strict mode
    - _Requirements: 10.2_

  - [x] 1.3 Create folder structure
    - src/services/ - for business logic services
    - src/types/ - for TypeScript interfaces
    - src/utils/ - for utility functions
    - src/config/ - for configuration management
    - _Requirements: 10.1_

  - [x] 1.4 Create .env.example file
    - MAIN_SERVER_URL
    - WORKER_REGION
    - WORKER_NAME
    - MAX_CONCURRENCY (default: 5)
    - HEARTBEAT_INTERVAL (default: 30)
    - POLL_INTERVAL (default: 5)
    - JOB_TIMEOUT_MS (default: 120000)
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8_

- [ ] 2. Configuration Management
  - [x] 2.1 Create config loader
    - Load environment variables with defaults
    - Validate required configuration
    - Export typed configuration object
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7_

- [ ] 3. Type Definitions
  - [x] 3.1 Create TypeScript interfaces
    - WorkerRegistrationRequest/Response
    - HeartbeatRequest/Response
    - JobPollResponse
    - JobResult
    - Flow, Step, StepResult
    - HealthCheckResponse
    - _Requirements: 1.2, 2.2, 3.2, 4.3, 5.1, 5.2, 6.2, 6.3_

- [ ] 4. Worker Registration
  - [x] 4.1 Create registration service
    - Implement POST /worker/register call
    - Handle registration request with worker_name, worker_region, worker_capabilities
    - Store worker_id on successful registration
    - Implement retry logic on failure
    - Handle re-registration when worker_id is invalid
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_

- [ ] 5. Heartbeat System
  - [x] 5.1 Create heartbeat manager
    - Implement periodic heartbeat sending (HEARTBEAT_INTERVAL)
    - Include worker_id, status, current_load, last_job_timestamp
    - Handle re-registration on invalid worker_id response
    - Track consecutive heartbeat failures
    - Log warning after 3 failures
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_

- [x] 6. Job Polling
  - [x] 6.1 Create job poller service
    - Implement GET /worker/job polling
    - Include worker_id and current_concurrency in request
    - Accept job and mark as in-progress
    - Skip jobs when at MAX_CONCURRENCY
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_

- [ ] 7. Playwright Execution Engine
  - [x] 7.1 Create flow executor service
    - Initialize Playwright browser instance per job
    - Execute each step in the flow
    - Support actions: goto, fill, click, wait_for_selector, wait_for_navigation, screenshot, evaluate
    - Capture timing data for each step
    - Capture error message and stack trace on failure
    - Close browser after execution or on error
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9_

  - [x] 7.2 Implement step action handlers
    - goto: navigate to URL
    - fill: fill input field with value
    - click: click element by selector
    - wait_for_selector: wait for element with optional state
    - wait_for_navigation: wait for navigation with optional URL pattern
    - screenshot: capture screenshot with optional name
    - evaluate: execute JavaScript in browser context
    - _Requirements: 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9_

- [ ] 8. Screenshot & Result Upload
  - [x] 8.1 Create result uploader service
    - Implement POST /worker/result upload
    - Include job_id, worker_id, status, start_time, end_time, duration_ms
    - Include step_results array with timing and status
    - Include error message and stack trace if failed
    - _Requirements: 6.1, 6.2, 6.3, 6.4_

  - [x] 8.2 Create screenshot uploader
    - Implement POST /worker/upload for screenshots
    - Include job_id, worker_id, screenshot_name, base64 image data
    - _Requirements: 6.5, 6.6_

- [ ] 9. Error Handling & Retry
  - [x] 9.1 Implement job execution error handling
    - Mark job as failed and upload result on execution failure
    - Handle job timeout (JOB_TIMEOUT_MS)
    - Handle browser launch failures gracefully
    - Implement exponential backoff for retries (base: 1000ms, max: 30000ms)
    - _Requirements: 7.1, 7.3, 7.4, 7.5_

- [ ] 10. Concurrency Control
  - [x] 10.1 Create job queue manager
    - Track current_concurrency in real-time
    - Enforce MAX_CONCURRENCY limit
    - Reject job offers when at capacity
    - Decrement concurrency after job completion
    - Update current_load in heartbeat
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5_

- [x] 11. Health Check Endpoint
  - [x] 11.1 Create health check endpoint
    - Expose GET /health
    - Include status, worker_id, region, current_concurrency, uptime_seconds
    - Include healthy flag based on heartbeat status
    - Respond within 100ms
    - _Requirements: 9.1, 9.2, 9.3, 9.4_

- [x] 12. Logging & Structured Output
  - [x] 12.1 Set up structured logging
    - Use pino logger for JSON logging
    - Log HTTP requests/responses at INFO level
    - Log job execution start/completion at INFO level
    - Log errors at ERROR level
    - Include worker_id, job_id, timestamp in all logs
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5_

- [x] 13. Dockerization
  - [x] 13.1 Create Dockerfile
    - Base image: mcr.microsoft.com/playwright:v1.40.0-node18
    - Install Playwright browser dependencies
    - Run as non-root user
    - Expose port 3000
    - _Requirements: 10.1, 10.2, 10.4, 10.5_

  - [x] 13.2 Create .dockerignore
    - Exclude node_modules, .git, dist, logs
    - _Requirements: 10.1_

- [x] 14. Main Application Entry Point
  - [ ] 14.1 Create main.ts
    - Initialize all services
    - Start Express server for health endpoint
    - Start heartbeat manager
    - Start job poller
    - Handle graceful shutdown
    - _Requirements: All_

- [x] 15. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Implementation language: TypeScript with Node.js 18
- Uses Playwright for browser automation
- All configuration via environment variables
- JSON structured logging with pino
- Docker-ready deployment