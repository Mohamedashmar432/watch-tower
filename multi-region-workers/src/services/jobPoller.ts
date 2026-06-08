/**
 * Job Poller Service for Synthetic Monitoring Worker
 * Handles job polling from the control plane
 * Requirements: 3.1, 3.2, 3.3, 3.4, 3.5
 */

import axios, { AxiosError } from 'axios';
import { config } from '../config';
import {
  JobPollRequest,
  JobPollResponse,
  Flow,
} from '../types';
import { logger } from '../utils/logger';
import { registrationService } from './registration';
import { executeJobWithErrorHandling } from './jobExecutor';
import { jobQueueManager } from './jobQueueManager';

export type JobHandler = (jobId: string, flow: Flow, timeoutMs: number) => Promise<void>;

export class JobPollerService {
  private intervalId: NodeJS.Timeout | null = null;
  private isRunning = false;
  private currentConcurrency = 0;
  private jobHandler: JobHandler | null = null;

  constructor() {
    logger.info('JobPollerService initialized', {
      pollInterval: config.pollInterval,
      maxConcurrency: config.maxConcurrency,
    });

    // Set the default job handler with error handling
    this.jobHandler = executeJobWithErrorHandling;
  }

  /**
   * Set the job handler callback
   */
  setJobHandler(handler: JobHandler): void {
    this.jobHandler = handler;
  }

  /**
   * Get current concurrency
   */
  getCurrentConcurrency(): number {
    return this.currentConcurrency;
  }

  /**
   * Increment concurrency (called when job starts)
   */
  incrementConcurrency(): void {
    this.currentConcurrency++;
    logger.debug('Concurrency incremented', {
      currentConcurrency: this.currentConcurrency,
      maxConcurrency: config.maxConcurrency,
    });
  }

  /**
   * Decrement concurrency (called when job completes)
   */
  decrementConcurrency(): void {
    this.currentConcurrency = Math.max(0, this.currentConcurrency - 1);
    logger.debug('Concurrency decremented', {
      currentConcurrency: this.currentConcurrency,
      maxConcurrency: config.maxConcurrency,
    });
  }

  /**
   * Check if at max concurrency
   */
  isAtMaxConcurrency(): boolean {
    return this.currentConcurrency >= config.maxConcurrency;
  }

  /**
   * Start polling for jobs
   */
  start(): void {
    if (this.isRunning) {
      logger.warn('JobPollerService already running');
      return;
    }

    this.isRunning = true;

    // Poll immediately on start
    this.pollForJobs();

    // Set up periodic polling
    this.intervalId = setInterval(
      () => this.pollForJobs(),
      config.pollInterval * 1000
    );

    logger.info('JobPollerService started', {
      pollIntervalSeconds: config.pollInterval,
      maxConcurrency: config.maxConcurrency,
    });
  }

  /**
   * Stop polling for jobs
   */
  stop(): void {
    if (!this.isRunning) {
      return;
    }

    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }

    this.isRunning = false;
    logger.info('JobPollerService stopped');
  }

  /**
   * Build the job poll request
   */
  private buildPollRequest(): JobPollRequest | null {
    const workerId = registrationService.getWorkerId();

    if (!workerId) {
      logger.debug('Cannot poll for jobs: worker_id not available');
      return null;
    }

    return {
      worker_id: workerId,
      current_concurrency: this.currentConcurrency,
    };
  }

  /**
   * Poll for jobs from the control plane
   */
  private async pollForJobs(): Promise<void> {
    // Skip polling if at max concurrency
    if (this.isAtMaxConcurrency()) {
      logger.debug('Skipping job poll: at max concurrency', {
        currentConcurrency: this.currentConcurrency,
        maxConcurrency: config.maxConcurrency,
      });
      return;
    }

    const request = this.buildPollRequest();

    if (!request) {
      // Not registered yet, try to register first
      const registered = await registrationService.register();
      if (!registered) {
        logger.debug('Cannot poll for jobs: registration failed');
        return;
      }

      // Try building request again after registration
      const retryRequest = this.buildPollRequest();
      if (!retryRequest) {
        logger.debug('Cannot poll for jobs after registration: no worker_id');
        return;
      }

      // Poll with the new worker_id
      await this.doPollForJobs(retryRequest);
      return;
    }

    await this.doPollForJobs(request);
  }

  /**
   * Apply a config delta received from the server in a job poll response.
   * Updates runtime config immediately without requiring a worker restart.
   */
  private applyServerConfig(cfg: NonNullable<JobPollResponse['config']>): void {
    let changed = false;

    if (cfg.maxConcurrency != null && cfg.maxConcurrency !== config.maxConcurrency) {
      logger.info({ old: config.maxConcurrency, new: cfg.maxConcurrency }, 'Applying server config: maxConcurrency');
      config.maxConcurrency = cfg.maxConcurrency;
      jobQueueManager.setMaxConcurrency(cfg.maxConcurrency);
      changed = true;
    }

    if (cfg.pollInterval != null && cfg.pollInterval !== config.pollInterval) {
      logger.info({ old: config.pollInterval, new: cfg.pollInterval }, 'Applying server config: pollInterval');
      config.pollInterval = cfg.pollInterval;
      // Restart the interval with the new frequency
      if (this.intervalId) {
        clearInterval(this.intervalId);
        this.intervalId = setInterval(() => this.pollForJobs(), cfg.pollInterval * 1000);
      }
      changed = true;
    }

    if (cfg.jobTimeoutMs != null && cfg.jobTimeoutMs !== config.jobTimeoutMs) {
      logger.info({ old: config.jobTimeoutMs, new: cfg.jobTimeoutMs }, 'Applying server config: jobTimeoutMs');
      config.jobTimeoutMs = cfg.jobTimeoutMs;
      changed = true;
    }

    if (cfg.heartbeatInterval != null && cfg.heartbeatInterval !== config.heartbeatInterval) {
      logger.info({ old: config.heartbeatInterval, new: cfg.heartbeatInterval }, 'Applying server config: heartbeatInterval');
      config.heartbeatInterval = cfg.heartbeatInterval;
      changed = true;
    }

    if (changed) {
      logger.info('Server config applied — worker running with updated settings');
    }
  }

  /**
   * Actually perform the poll request.
   * Greedy loop: keeps polling until the queue is empty or concurrency is maxed.
   * Jobs are started fire-and-forget so slots fill up immediately.
   */
  private async doPollForJobs(request: JobPollRequest): Promise<void> {
    const pollUrl = `${config.mainServerUrl}/worker/job`;

    // Greedy loop — accept as many jobs as concurrency allows in one poll cycle
    while (!this.isAtMaxConcurrency()) {
      logger.debug('Polling for jobs', {
        url: pollUrl,
        workerId: request.worker_id,
        currentConcurrency: this.currentConcurrency,
        maxConcurrency: config.maxConcurrency,
      });

      let data: JobPollResponse;
      try {
        const response = await axios.get<JobPollResponse>(pollUrl, {
          params: {
            worker_id: request.worker_id,
            region: config.workerRegion,
            current_concurrency: this.currentConcurrency,
          },
          timeout: 10000,
          headers: { 'Content-Type': 'application/json' },
        });
        data = response.data;
      } catch (error) {
        const axiosError = error as AxiosError;
        logger.error('Job poll failed', {
          workerId: request.worker_id,
          error: axiosError.message,
          statusCode: axiosError.response?.status,
        });
        break; // stop greedy loop on network error
      }

      // Apply any config delta from the server
      if (data.config && Object.keys(data.config).length > 0) {
        this.applyServerConfig(data.config);
      }

      if (!data.job_id || !data.flow) {
        logger.debug('No jobs available');
        break; // queue empty — stop polling
      }

      logger.info('Received job from control plane', {
        jobId: data.job_id,
        flowId: data.flow.id,
        flowName: data.flow.name,
        stepCount: data.flow.steps.length,
        timeoutMs: data.timeout_ms,
      });

      // Start the job fire-and-forget so the loop can immediately claim the next slot
      this.startJob(data.job_id, data.flow, data.timeout_ms ?? config.jobTimeoutMs);

      // Refresh request for next iteration with updated concurrency
      const refreshed = this.buildPollRequest();
      if (!refreshed) break;
      request = refreshed;
    }
  }

  /**
   * Start a job without awaiting its completion (fire-and-forget).
   * Concurrency is incremented now and decremented when the job finishes.
   */
  private startJob(jobId: string, flow: Flow, timeoutMs: number): void {
    if (this.isAtMaxConcurrency()) {
      logger.warn('Cannot start job: at max concurrency', {
        jobId,
        currentConcurrency: this.currentConcurrency,
        maxConcurrency: config.maxConcurrency,
      });
      return;
    }

    this.incrementConcurrency();

    logger.info('Job started (fire-and-forget)', {
      jobId,
      flowId: flow.id,
      currentConcurrency: this.currentConcurrency,
    });

    if (!this.jobHandler) {
      logger.warn('No job handler set', { jobId });
      this.decrementConcurrency();
      return;
    }

    // Run the job without blocking the poll loop
    this.jobHandler(jobId, flow, timeoutMs)
      .catch((error) => {
        logger.error('Job handler threw', {
          jobId,
          error: error instanceof Error ? error.message : String(error),
        });
      })
      .finally(() => {
        this.decrementConcurrency();
        // When a slot opens, immediately try to grab the next queued job
        if (this.isRunning && !this.isAtMaxConcurrency()) {
          this.pollForJobs().catch(() => {});
        }
      });
  }
}

// Export singleton instance
export const jobPollerService = new JobPollerService();