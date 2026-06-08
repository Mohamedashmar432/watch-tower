/**
 * Health Check Service for Synthetic Monitoring Worker
 * Exposes GET /health endpoint for load balancers and monitoring
 * Requirements: 9.1, 9.2, 9.3, 9.4
 */

import { Request, Response } from 'express';
import { config } from '../config';
import { HealthCheckResponse } from '../types';
import { logger } from '../utils/logger';
import { registrationService } from './registration';
import { jobQueueManager } from './jobQueueManager';
import { heartbeatManager } from './heartbeat';

// Track worker start time for uptime calculation
const workerStartTime = Date.now();

/**
 * Get the worker's current health status
 * Requirements: 9.2, 9.3
 */
export function getHealthStatus(): HealthCheckResponse {
  const workerId = registrationService.getWorkerId();
  const currentConcurrency = jobQueueManager.getCurrentConcurrency();
  const uptimeSeconds = Math.floor((Date.now() - workerStartTime) / 1000);
  const heartbeatHealthy = heartbeatManager.isHealthy();
  const heartbeatFailures = heartbeatManager.getConsecutiveFailures();
  const lastHeartbeat = heartbeatManager.getLastHeartbeatTime();

  // Determine overall status based on heartbeat health
  let status: 'healthy' | 'unhealthy' | 'degraded';
  if (!workerId) {
    status = 'unhealthy';
  } else if (!heartbeatHealthy || heartbeatFailures > 0) {
    status = 'degraded';
  } else {
    status = 'healthy';
  }

  return {
    status,
    worker_id: workerId,
    region: config.workerRegion,
    current_concurrency: currentConcurrency,
    uptime_seconds: uptimeSeconds,
    healthy: heartbeatHealthy && workerId !== null,
    last_heartbeat: lastHeartbeat?.toISOString(),
    heartbeat_failures: heartbeatFailures,
  };
}

/**
 * Health check request handler
 * Requirements: 9.1, 9.4
 */
export function healthCheckHandler(_req: Request, res: Response): void {
  const startTime = Date.now();

  const healthStatus = getHealthStatus();

  // Ensure response is fast (within 100ms)
  const responseTime = Date.now() - startTime;
  
  if (responseTime > 100) {
    logger.warn('Health check response time exceeded 100ms', {
      responseTimeMs: responseTime,
    });
  }

  logger.debug('Health check request', {
    responseTimeMs: responseTime,
    status: healthStatus.status,
  });

  res.json(healthStatus);
}