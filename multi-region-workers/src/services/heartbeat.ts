/**
 * Heartbeat Manager for Synthetic Monitoring Worker
 * Handles periodic heartbeat sending to the control plane
 * Requirements: 2.1, 2.2, 2.3, 2.4, 2.5
 */

import axios, { AxiosError } from 'axios';
import { config } from '../config';
import {
  HeartbeatRequest,
  HeartbeatResponse,
  WorkerStatus,
} from '../types';
import { logger } from '../utils/logger';
import { registrationService } from './registration';

export class HeartbeatManager {
  private intervalId: NodeJS.Timeout | null = null;
  private consecutiveFailures = 0;
  private lastHeartbeatTime: Date | null = null;
  private currentStatus: WorkerStatus = 'starting';
  private currentLoad = 0;
  private lastJobTimestamp: string | null = null;
  private isRunning = false;

  constructor() {
    logger.info('HeartbeatManager initialized', {
      heartbeatInterval: config.heartbeatInterval,
    });
  }

  /**
   * Start the heartbeat interval
   */
  start(): void {
    if (this.isRunning) {
      logger.warn('HeartbeatManager already running');
      return;
    }

    this.isRunning = true;
    this.currentStatus = 'idle';

    // Send initial heartbeat immediately
    this.sendHeartbeat();

    // Set up periodic heartbeat
    this.intervalId = setInterval(
      () => this.sendHeartbeat(),
      config.heartbeatInterval * 1000
    );

    logger.info('HeartbeatManager started', {
      intervalSeconds: config.heartbeatInterval,
    });
  }

  /**
   * Stop the heartbeat interval
   */
  stop(): void {
    if (!this.isRunning) {
      return;
    }

    this.currentStatus = 'stopping';

    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }

    this.isRunning = false;
    logger.info('HeartbeatManager stopped');
  }

  /**
   * Update the current status
   */
  setStatus(status: WorkerStatus): void {
    this.currentStatus = status;
  }

  /**
   * Update the current load (concurrency)
   */
  setCurrentLoad(load: number): void {
    this.currentLoad = load;
  }

  /**
   * Update the last job timestamp
   */
  setLastJobTimestamp(timestamp: string): void {
    this.lastJobTimestamp = timestamp;
  }

  /**
   * Get the last heartbeat time
   */
  getLastHeartbeatTime(): Date | null {
    return this.lastHeartbeatTime;
  }

  /**
   * Get the current consecutive failure count
   */
  getConsecutiveFailures(): number {
    return this.consecutiveFailures;
  }

  /**
   * Check if heartbeat is healthy (no recent failures)
   */
  isHealthy(): boolean {
    if (!this.lastHeartbeatTime) {
      return false;
    }
    // Consider healthy if last heartbeat was within 2 intervals
    const maxAge = config.heartbeatInterval * 2 * 1000;
    return Date.now() - this.lastHeartbeatTime.getTime() < maxAge;
  }

  /**
   * Build the heartbeat request payload
   */
  private buildHeartbeatRequest(): HeartbeatRequest | null {
    const workerId = registrationService.getWorkerId();

    if (!workerId) {
      logger.warn('Cannot send heartbeat: worker_id not available');
      return null;
    }

        return {
      worker_id: workerId,   // snake_case kept for type compat
      workerId,              // camelCase — what the server actually expects
      status: this.currentStatus,
      current_load: this.currentLoad,
      lastSeen: new Date().toISOString(),
      last_job_timestamp: this.lastJobTimestamp || undefined,
    } as any;
  }

  /**
   * Send heartbeat to the control plane
   */
  private async sendHeartbeat(): Promise<void> {
    const request = this.buildHeartbeatRequest();

    if (!request) {
      // Not registered yet, try to register first
      logger.info('Attempting registration before heartbeat');
      const registered = await registrationService.register();
      if (!registered) {
        logger.warn('Cannot send heartbeat: registration failed');
        return;
      }

      // Try building request again after registration
      const retryRequest = this.buildHeartbeatRequest();
      if (!retryRequest) {
        logger.warn('Cannot send heartbeat after registration: no worker_id');
        return;
      }

      // Send the heartbeat with the new worker_id
      await this.doSendHeartbeat(retryRequest);
      return;
    }

    await this.doSendHeartbeat(request);
  }

  /**
   * Actually send the heartbeat request
   */
  private async doSendHeartbeat(request: HeartbeatRequest): Promise<void> {
    const heartbeatUrl = `${config.mainServerUrl}/worker/heartbeat`;

    logger.info('Sending heartbeat', {
      url: heartbeatUrl,
      workerId: request.worker_id,
      status: request.status,
      currentLoad: request.current_load,
      lastJobTimestamp: request.last_job_timestamp,
    });

    try {
      const response = await axios.post<HeartbeatResponse>(
        heartbeatUrl,
        request,
        {
          timeout: 10000,
          headers: {
            'Content-Type': 'application/json',
          },
        }
      );

      const data = response.data;

      // Reset failure count on successful response
      this.consecutiveFailures = 0;
      this.lastHeartbeatTime = new Date();

      if (data.valid) {
        logger.info('Heartbeat successful', {
          workerId: request.worker_id,
          serverWorkerId: data.worker_id,
        });
      } else {
        // Worker ID is invalid, need to re-register
        logger.warn('Heartbeat response indicates worker_id is invalid', {
          message: data.message,
        });

        registrationService.handleInvalidWorkerId();

        // Trigger re-registration
        await registrationService.reRegister();
      }
    } catch (error) {
      this.consecutiveFailures++;
      const axiosError = error as AxiosError;

      logger.error('Heartbeat failed', {
        workerId: request.worker_id,
        attempt: this.consecutiveFailures,
        error: axiosError.message,
        statusCode: axiosError.response?.status,
      });

      // Log warning after 3 consecutive failures
      if (this.consecutiveFailures >= 3) {
        logger.warn('Multiple heartbeat failures detected', {
          consecutiveFailures: this.consecutiveFailures,
          workerId: request.worker_id,
          lastHeartbeatTime: this.lastHeartbeatTime?.toISOString(),
        });
      }
    }
  }
}

// Export singleton instance
export const heartbeatManager = new HeartbeatManager();