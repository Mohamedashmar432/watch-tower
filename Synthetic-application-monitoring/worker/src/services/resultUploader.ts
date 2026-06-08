/**
 * Result Uploader Service
 * Uploads job execution results to the control plane
 * Requirements: 6.1, 6.2, 6.3, 6.4
 */

import axios, { AxiosError } from 'axios';
import { config } from '../config';
import { logger } from '../utils/logger';
import { JobResult, JobStatus, StepResult } from '../types';

export interface UploadResultResponse {
  success: boolean;
  message?: string;
}

/**
 * Creates a JobResult object from execution data
 */
export function createJobResult(
  jobId: string,
  workerId: string,
  status: JobStatus,
  startTime: Date,
  endTime: Date,
  stepResults: StepResult[],
  errorMessage?: string,
  errorStack?: string
): JobResult {
  const durationMs = endTime.getTime() - startTime.getTime();

  return {
    job_id: jobId,
    worker_id: workerId,
    status,
    start_time: startTime.toISOString(),
    end_time: endTime.toISOString(),
    // Send BOTH forms — server reads duration_ms (canonical); duration is legacy fallback
        duration_ms: durationMs,
    duration: durationMs,
    step_results: stepResults,
    // Send BOTH forms — server reads error_message (canonical); error is legacy fallback
    error_message: errorMessage,
    error: errorMessage,
    error_stack: errorStack,
    // No screenshots field — images are uploaded directly to Azure Blob by the worker.
    // Each step_result carries screenshot_metadata (blob key) if Azure is configured.
  };
}

/**
 * Uploads job result to the control plane
 * POST /worker/result
 */
export async function uploadJobResult(result: JobResult): Promise<UploadResultResponse> {
  const url = `${config.mainServerUrl}/worker/result`;

  logger.info({
    msg: 'Uploading job result',
    jobId: result.job_id,
    workerId: result.worker_id,
    status: result.status,
    durationMs: result.duration_ms,
    stepCount: result.step_results.length,
  });

    try {
    const response = await axios.post<{ success: boolean; message?: string }>(url, result, {
      // Increase timeout for large payloads (many step results)
      timeout: 30000,
      headers: {
        'Content-Type': 'application/json',
      },
    });

    logger.info({
      msg: 'Job result uploaded successfully',
      jobId: result.job_id,
      workerId: result.worker_id,
      response: response.data,
    });

    return {
      success: response.data.success ?? true,
      message: response.data.message,
    };
  } catch (error) {
    const axiosError = error as AxiosError;
    
    logger.error({
      msg: 'Failed to upload job result',
      jobId: result.job_id,
      workerId: result.worker_id,
      status: result.status,
      error: axiosError.message,
      response: axiosError.response?.data,
    });

    return {
      success: false,
      message: axiosError.message,
    };
  }
}

/**
 * Uploads a job result with retry logic
 */
export async function uploadJobResultWithRetry(
  result: JobResult,
  maxRetries: number = 3,
  baseDelayMs: number = 1000
): Promise<UploadResultResponse> {
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const response = await uploadJobResult(result);
    
    if (response.success) {
      return response;
    }

    lastError = new Error(response.message || 'Upload failed');
    
    if (attempt < maxRetries) {
      const delay = Math.min(baseDelayMs * Math.pow(2, attempt - 1), 30000);
      logger.warn({
        msg: 'Retrying job result upload',
        jobId: result.job_id,
        attempt,
        maxRetries,
        delayMs: delay,
        error: lastError.message,
      });
      
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }

  logger.error({
    msg: 'Job result upload failed after all retries',
    jobId: result.job_id,
    maxRetries,
    error: lastError?.message,
  });

  return {
    success: false,
    message: lastError?.message || 'Upload failed after retries',
  };
}