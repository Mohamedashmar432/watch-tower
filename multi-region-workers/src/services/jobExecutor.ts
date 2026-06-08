/**
 * Job Executor Service
 * Handles job execution with error handling, timeout, and retry logic
 * Requirements: 7.1, 7.3, 7.4, 7.5
 */

import { config } from '../config';
import { logger, createChildLogger } from '../utils/logger';
import { executeFlow, FlowExecutionResult } from './flowExecutor';
import { createJobResult, uploadJobResultWithRetry } from './resultUploader';
import { Flow, JobStatus } from '../types';
import { registrationService } from './registration';
import { jobTracker } from './jobTracker';

/**
 * Job execution wrapper that handles errors, timeouts, and retries
 * @param jobId - The job ID
 * @param flow - The flow to execute
 * @param timeoutMs - Custom timeout in milliseconds (defaults to config.jobTimeoutMs)
 */
export async function executeJobWithErrorHandling(
  jobId: string,
  flow: Flow,
  timeoutMs?: number
): Promise<void> {
  const workerId = registrationService.getWorkerId();
  const effectiveTimeout = timeoutMs ?? config.jobTimeoutMs;
  
  const childLogger = createChildLogger({ 
    jobId, 
    flowId: flow.id, 
    flowName: flow.name,
    timeoutMs: effectiveTimeout,
    workerId 
  });

    childLogger.info('Starting job execution with error handling');

  // Track this job in the in-memory status-page ring buffer
  jobTracker.onJobQueued(jobId, flow.id, flow.name);
  jobTracker.onJobStarted(jobId);

  const startTime = new Date();
  let stepResults: any[] = [];
  let status: JobStatus = 'success';
  let errorMessage: string | undefined;
  let errorStack: string | undefined;

  try {
    // Execute with timeout
    const result = await executeJobWithTimeout(jobId, flow, workerId!, effectiveTimeout);
    
    stepResults = result.stepResults;
    
    if (result.success) {
      status = 'success';
      childLogger.info({ 
        stepCount: stepResults.length,
        durationMs: new Date().getTime() - startTime.getTime()
      }, 'Job execution completed successfully');
    } else {
      status = 'failed';
      errorMessage = result.errorMessage;
      errorStack = result.errorStack;
      childLogger.error({ 
        error: errorMessage,
        stack: errorStack,
        failedStep: stepResults.find((s: any) => s.status !== 'success')
      }, 'Job execution failed');
    }
  } catch (error) {
    status = 'failed';
    errorMessage = error instanceof Error ? error.message : String(error);
    errorStack = error instanceof Error ? error.stack : undefined;
    
    childLogger.error({ 
      error: errorMessage, 
      stack: errorStack,
      errorType: error instanceof Error ? error.constructor.name : typeof error
    }, 'Job execution threw an error');
  }

      // Screenshots are already uploaded to Azure Blob inside flowExecutor.
  // Each stepResult carries screenshot_metadata (blob key + size etc.) or
  // undefined when Azure Blob is not configured.
  // The payload sent to the server contains NO image data — only metadata —
  // so there is no 413 "request entity too large" error.
  const endTime = new Date();
  const jobResult = createJobResult(
    jobId,
    workerId!,
    status,
    startTime,
    endTime,
    stepResults,
    errorMessage,
    errorStack
  );

  // Upload result with exponential backoff retry
  childLogger.info({ status, retryEnabled: true }, 'Uploading job result');
  const uploadResult = await uploadJobResultWithRetry(
    jobResult,
    3,  // maxRetries
    1000 // baseDelayMs - will be exponentially increased: 1000, 2000, 4000 (capped at 30000)
  );

    if (uploadResult.success) {
    childLogger.info('Job result uploaded successfully');
  } else {
    childLogger.error({ error: uploadResult.message }, 'Failed to upload job result after retries');
  }

  // Update status-page tracker with final result
  if (status === 'success') {
    jobTracker.onJobSuccess(jobId, stepResults.length);
  } else if (errorMessage?.toLowerCase().includes('timed out')) {
    jobTracker.onJobTimeout(jobId);
  } else {
    jobTracker.onJobFailed(jobId, errorMessage);
  }
}

/**
 * Executes a job with timeout handling
 */
async function executeJobWithTimeout(
  jobId: string,
  flow: Flow,
  workerId: string,
  timeoutMs: number
): Promise<FlowExecutionResult> {
  const childLogger = createChildLogger({ jobId, workerId, timeoutMs });
  
  // Create a promise that rejects after timeout
  const timeoutPromise = new Promise<FlowExecutionResult>((_, reject) => {
    setTimeout(() => {
      reject(new Error(`Job execution timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  // Execute the flow
  const executionPromise = executeFlow(flow, jobId, workerId, { 
    headless: true,
    timeout: timeoutMs 
  });

    // Race between execution and timeout
  try {
    const result = await Promise.race([executionPromise, timeoutPromise]);
    
    // Check if result indicates a timeout (could be set by flow executor)
    if (result.stepResults.some((s: { status: string }) => s.status === 'timeout')) {
      childLogger.warn('Job had timeout step(s)');
    }
    
    return result;
  } catch (error) {
    // If it's a timeout error, mark the job as timed out
    if (error instanceof Error && error.message.includes('timed out')) {
      childLogger.error({ timeoutMs }, 'Job execution timed out');
      
      // Get partial results if available
      let partialResults: any[] = [];
      try {
        const execution = await executionPromise.catch(() => null);
        if (execution) {
          partialResults = execution.stepResults;
        }
      } catch {
        // Ignore errors when trying to get partial results
      }

      return {
        success: false,
        stepResults: partialResults,
        errorMessage: `Job execution timed out after ${timeoutMs}ms`,
        errorStack: undefined,
      };
    }
    
    // Re-throw other errors
    throw error;
  }
}

/**
 * Handles browser launch failures gracefully
 * This is called when the flow executor fails to launch a browser
 */
export function handleBrowserLaunchFailure(
  jobId: string,
  flow: Flow,
  error: Error
): { status: JobStatus; errorMessage: string; errorStack?: string } {
  const childLogger = createChildLogger({ jobId, flowId: flow.id });
  
  childLogger.error({ 
    error: error.message,
    stack: error.stack,
    errorType: error.constructor.name
  }, 'Browser launch failed');

  // Determine if this is a recoverable error
  const isRecoverable = isRecoverableBrowserError(error);
  
  if (!isRecoverable) {
    childLogger.error('Browser launch failure is not recoverable, job will be marked as failed');
  }

  return {
    status: 'failed',
    errorMessage: `Browser launch failed: ${error.message}`,
    errorStack: error.stack,
  };
}

/**
 * Determines if a browser error is recoverable (worth retrying)
 */
function isRecoverableBrowserError(error: Error): boolean {
  const recoverablePatterns = [
    'ECONNREFUSED',
    'ETIMEDOUT',
    'ENOTFOUND',
    'ENETUNREACH',
    'temporary failure',
    'EADDRINFO',
  ];
  
  const nonRecoverablePatterns = [
    'executable does not exist',
    'browser not found',
    'no such file or directory',
    'permission denied',
    'EBUSY',
  ];

  const errorMessage = error.message.toLowerCase();
  
  // Check for non-recoverable errors first
  for (const pattern of nonRecoverablePatterns) {
    if (errorMessage.includes(pattern.toLowerCase())) {
      return false;
    }
  }
  
  // Check for recoverable errors
  for (const pattern of recoverablePatterns) {
    if (errorMessage.includes(pattern.toLowerCase())) {
      return true;
    }
  }
  
  // Default to recoverable for unknown errors
  return true;
}

/**
 * Calculates exponential backoff delay
 * @param attempt - The current attempt number (0-indexed)
 * @param baseDelayMs - Base delay in milliseconds (default: 1000)
 * @param maxDelayMs - Maximum delay in milliseconds (default: 30000)
 * @returns Delay in milliseconds
 */
export function calculateExponentialBackoff(
  attempt: number,
  baseDelayMs: number = 1000,
  maxDelayMs: number = 30000
): number {
  const delay = baseDelayMs * Math.pow(2, attempt);
  return Math.min(delay, maxDelayMs);
}