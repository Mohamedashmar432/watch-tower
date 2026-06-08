/**
 * Registration Service for Synthetic Monitoring Worker
 * Handles worker registration with the control plane
 * Requirements: 1.1, 1.2, 1.3, 1.4, 1.5
 */

import axios, { AxiosError } from 'axios';
import { config } from '../config';
import {
  WorkerRegistrationRequest,
  WorkerRegistrationResponse,
  WorkerCapabilities,
} from '../types';
import { logger } from '../utils/logger';

export class RegistrationService {
  private workerId: string | null = null;
  private isRegistered = false;
  private consecutiveFailures = 0;
  private readonly maxRetries = 3; // per register() call — caller retries indefinitely
  private readonly baseRetryDelay = 1000;
  private readonly maxRetryDelay = 30000;

  constructor() {
    logger.info('RegistrationService initialized', {
      workerName: config.workerName,
      workerRegion: config.workerRegion,
    });
  }

  /**
   * Get the current worker ID
   */
  getWorkerId(): string | null {
    return this.workerId;
  }

  /**
   * Check if worker is registered
   */
  getIsRegistered(): boolean {
    return this.isRegistered;
  }

  /**
   * Set worker ID (used when re-registering)
   */
  setWorkerId(id: string | null): void {
    this.workerId = id;
    this.isRegistered = id !== null;
    logger.info('Worker ID updated', { workerId: this.workerId, isRegistered: this.isRegistered });
  }

  /**
   * Build the registration request payload
   */
  private buildRegistrationRequest(): WorkerRegistrationRequest {
    const capabilities: WorkerCapabilities = {
      maxConcurrency: config.maxConcurrency,
      supportedActions: [
        'goto',
        'fill',
        'click',
        'wait_for_selector',
        'wait_for_navigation',
        'screenshot',
        'evaluate',
      ],
      browserType: 'chromium',
    };

    // Detect the host machine's IANA timezone (e.g. "Asia/Kolkata").
    // process.env.TZ is respected by Node; Intl falls back gracefully if unset.
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || null;

    return {
      worker_name: config.workerName,
      worker_region: config.workerRegion,
      worker_capabilities: capabilities,
      // Also send camelCase fields to match the server's expected format
      workerName: config.workerName,
      region: config.workerRegion,
      capabilities: {
        browser: true,
        api: true,
        maxConcurrency: config.maxConcurrency,
      },
      timezone,
    } as any;
  }

  /**
   * Calculate retry delay with exponential backoff
   */
  private calculateRetryDelay(attempt: number): number {
    const delay = this.baseRetryDelay * Math.pow(2, attempt);
    return Math.min(delay, this.maxRetryDelay);
  }

  /**
   * Register the worker with the control plane
   * Implements retry logic with exponential backoff
   */
  async register(): Promise<boolean> {
    const registrationUrl = `${config.mainServerUrl}/worker/register`;
    const request = this.buildRegistrationRequest();

    logger.info('Attempting worker registration', {
      url: registrationUrl,
      workerName: request.worker_name,
      workerRegion: request.worker_region,
    });

    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      try {
        const response = await axios.post<WorkerRegistrationResponse>(
          registrationUrl,
          request,
          {
            timeout: 10000,
            headers: {
              'Content-Type': 'application/json',
            },
          }
        );

                const data = response.data;

                // Server returns { workerId, pollInterval, message } (camelCase)
        const receivedWorkerId = data.workerId || data.worker_id;
        if (receivedWorkerId) {
          this.workerId = receivedWorkerId;
          this.isRegistered = true;
          this.consecutiveFailures = 0;

          logger.info('Worker registration successful', {
            workerId: this.workerId,
            workerName: config.workerName,
            workerRegion: config.workerRegion,
          });

          return true;
        } else {
          logger.warn('Registration response did not include a workerId', {
            responseData: data,
          });
          this.isRegistered = false;
          return false;
        }
      } catch (error) {
        this.consecutiveFailures++;
        const axiosError = error as AxiosError;

        logger.error('Registration attempt failed', {
          attempt: attempt + 1,
          maxRetries: this.maxRetries,
          error: axiosError.message,
          statusCode: axiosError.response?.status,
        });

        // Don't wait after the last attempt
        if (attempt < this.maxRetries - 1) {
          const delay = this.calculateRetryDelay(attempt);
          logger.info('Retrying registration after delay', {
            delayMs: delay,
            nextAttempt: attempt + 2,
          });
          await this.sleep(delay);
        }
      }
    }

    logger.error('Registration failed after all retry attempts', {
      maxRetries: this.maxRetries,
      consecutiveFailures: this.consecutiveFailures,
    });

    return false;
  }

  /**
   * Handle re-registration when worker_id is invalid
   */
  async reRegister(): Promise<boolean> {
    logger.info('Re-registering worker (worker_id invalid or expired)');

    // Clear the invalid worker_id
    this.workerId = null;
    this.isRegistered = false;

    // Attempt to register again
    return this.register();
  }

  /**
   * Handle invalid worker_id response from control plane
   */
  handleInvalidWorkerId(): void {
    logger.warn('Received invalid worker_id from control plane, will re-register');
    this.workerId = null;
    this.isRegistered = false;
  }

  /**
   * Get consecutive failure count
   */
  getConsecutiveFailures(): number {
    return this.consecutiveFailures;
  }

  /**
   * Reset failure count after successful operation
   */
  resetFailureCount(): void {
    this.consecutiveFailures = 0;
  }

  /**
   * Sleep for specified milliseconds
   */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

// Export singleton instance
export const registrationService = new RegistrationService();