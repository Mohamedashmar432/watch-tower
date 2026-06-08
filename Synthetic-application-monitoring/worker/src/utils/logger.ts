/**
 * Structured Logger for Synthetic Monitoring Worker
 * Uses pino for JSON logging
 * Requirements: 12.1, 12.2, 12.3, 12.4, 12.5
 */

import pino from 'pino';
import { config } from '../config';

// Create logger instance with JSON formatting
export const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  formatters: {
    level: (label) => {
      return { level: label };
    },
  },
  timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
  base: {
    service: 'synthetic-monitoring-worker',
    workerName: config.workerName,
    workerRegion: config.workerRegion,
  },
});

// Create a child logger with additional context
export function createChildLogger(context: Record<string, unknown>): pino.Logger {
  return logger.child(context);
}