/**
 * Job Queue Manager for Synthetic Monitoring Worker
 * Manages job concurrency control and tracking
 * Requirements: 8.1, 8.2, 8.3, 8.4, 8.5
 */

import { config } from '../config';
import { logger } from '../utils/logger';

class JobQueueManager {
  private currentConcurrency: number = 0;
  private maxConcurrency: number;

  constructor() {
    this.maxConcurrency = config.maxConcurrency;
    logger.info({ maxConcurrency: this.maxConcurrency }, 'JobQueueManager initialized');
  }

  /**
   * Update max concurrency at runtime (applied from server config delta).
   */
  setMaxConcurrency(n: number): void {
    this.maxConcurrency = n;
    logger.info({ maxConcurrency: n }, 'JobQueueManager maxConcurrency updated');
  }

  /**
   * Check if a new job can be accepted based on current concurrency
   * Requirements: 8.1, 8.3
   */
  canAcceptJob(): boolean {
    return this.currentConcurrency < this.maxConcurrency;
  }

  /**
   * Get current load as a percentage (0-1)
   * Used for heartbeat current_load field
   * Requirements: 8.4
   */
  getCurrentLoad(): number {
    if (this.maxConcurrency === 0) return 0;
    return this.currentConcurrency / this.maxConcurrency;
  }

  /**
   * Get current concurrency count
   * Requirements: 8.2
   */
  getCurrentConcurrency(): number {
    return this.currentConcurrency;
  }

  /**
   * Increment concurrency when a job starts
   * Requirements: 8.2
   */
  incrementConcurrency(): void {
    this.currentConcurrency++;
    logger.info(
      { currentConcurrency: this.currentConcurrency, maxConcurrency: this.maxConcurrency },
      'Job started - concurrency incremented'
    );
  }

  /**
   * Decrement concurrency when a job completes (success or failure)
   * Requirements: 8.5
   */
  decrementConcurrency(): void {
    if (this.currentConcurrency > 0) {
      this.currentConcurrency--;
      logger.info(
        { currentConcurrency: this.currentConcurrency, maxConcurrency: this.maxConcurrency },
        'Job completed - concurrency decremented'
      );
    } else {
      logger.warn('Attempted to decrement concurrency below 0');
    }
  }

  /**
   * Get status object for health check
   */
  getStatus(): { currentConcurrency: number; maxConcurrency: number; currentLoad: number } {
    return {
      currentConcurrency: this.currentConcurrency,
      maxConcurrency: this.maxConcurrency,
      currentLoad: this.getCurrentLoad(),
    };
  }
}

// Export singleton instance
export const jobQueueManager = new JobQueueManager();