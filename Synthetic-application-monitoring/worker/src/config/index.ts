/**
 * Configuration loader for the Synthetic Monitoring Worker
 * Loads environment variables with defaults and validates required configuration
 */
import dotenv from 'dotenv';
// Load .env before anything reads process.env
dotenv.config();

export interface WorkerConfig {
  mainServerUrl: string;
  workerRegion: string;
  workerName: string;
  maxConcurrency: number;
  heartbeatInterval: number;
  pollInterval: number;
  jobTimeoutMs: number;
  // Azure Blob Storage — optional, same vars as the main server
  azureStorageAccount?: string;
  azureStorageKey?: string;
  azureStorageContainer: string;
}

function getRequiredEnvVar(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    throw new Error(`Required environment variable ${name} is not set`);
  }
  return value;
}

function getEnvVarAsNumber(name: string, defaultValue: number): number {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    return defaultValue;
  }
  const parsed = parseInt(value, 10);
  if (isNaN(parsed)) {
    console.warn(`Invalid value for ${name}, using default: ${defaultValue}`);
    return defaultValue;
  }
  return parsed;
}

export function loadConfig(): WorkerConfig {
    const config: WorkerConfig = {
    mainServerUrl: getRequiredEnvVar('MAIN_SERVER_URL').replace(/\/+$/, ''),
    workerRegion: getRequiredEnvVar('WORKER_REGION'),
    workerName: getRequiredEnvVar('WORKER_NAME'),
    maxConcurrency: getEnvVarAsNumber('MAX_CONCURRENCY', 5),
    heartbeatInterval: getEnvVarAsNumber('HEARTBEAT_INTERVAL', 30),
    pollInterval: getEnvVarAsNumber('POLL_INTERVAL', 5),
    jobTimeoutMs: getEnvVarAsNumber('JOB_TIMEOUT_MS', 120000),
    // Azure Blob — optional, mirrors the main server env vars
    azureStorageAccount: process.env.AZURE_STORAGE_ACCOUNT || undefined,
    azureStorageKey: process.env.AZURE_STORAGE_KEY || undefined,
    azureStorageContainer: process.env.AZURE_STORAGE_CONTAINER || 'synthetic-screenshots',
  };

  return config;
}

export const config = loadConfig();