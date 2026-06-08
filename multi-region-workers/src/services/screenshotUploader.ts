/**
 * Screenshot Uploader Service
 * Uploads screenshots to the control plane
 * Requirements: 6.5, 6.6
 */

import axios, { AxiosError } from 'axios';
import { config } from '../config';
import { logger } from '../utils/logger';
import { UploadResponse } from '../types';

// Legacy type — kept locally since ScreenshotUpload was removed from types
interface ScreenshotUpload {
  job_id: string;
  worker_id: string;
  screenshot_name: string;
  image_data: string;
}

/**
 * Uploads a screenshot to the control plane
 * POST /worker/upload
 */
export async function uploadScreenshot(screenshot: ScreenshotUpload): Promise<UploadResponse> {
  const url = `${config.mainServerUrl}/worker/upload`;

  logger.info({
    msg: 'Uploading screenshot',
    jobId: screenshot.job_id,
    workerId: screenshot.worker_id,
    screenshotName: screenshot.screenshot_name,
    imageSize: screenshot.image_data.length,
  });

  try {
    const response = await axios.post<UploadResponse>(url, screenshot, {
      timeout: 30000,
      headers: {
        'Content-Type': 'application/json',
      },
    });

    logger.info({
      msg: 'Screenshot uploaded successfully',
      jobId: screenshot.job_id,
      workerId: screenshot.worker_id,
      screenshotName: screenshot.screenshot_name,
      response: response.data,
    });

    return {
      success: response.data.success ?? true,
      url: response.data.url,
      message: response.data.message,
    };
  } catch (error) {
    const axiosError = error as AxiosError;

    logger.error({
      msg: 'Failed to upload screenshot',
      jobId: screenshot.job_id,
      workerId: screenshot.worker_id,
      screenshotName: screenshot.screenshot_name,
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
 * Uploads multiple screenshots
 */
export async function uploadScreenshots(
  screenshots: ScreenshotUpload[]
): Promise<{ success: boolean; uploaded: number; failed: number }> {
  let uploaded = 0;
  let failed = 0;

  for (const screenshot of screenshots) {
    const result = await uploadScreenshot(screenshot);
    if (result.success) {
      uploaded++;
    } else {
      failed++;
    }
  }

  logger.info({
    msg: 'Batch screenshot upload completed',
    total: screenshots.length,
    uploaded,
    failed,
  });

  return {
    success: failed === 0,
    uploaded,
    failed,
  };
}

/**
 * Uploads a screenshot with retry logic
 */
export async function uploadScreenshotWithRetry(
  screenshot: ScreenshotUpload,
  maxRetries: number = 3,
  baseDelayMs: number = 1000
): Promise<UploadResponse> {
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const response = await uploadScreenshot(screenshot);

    if (response.success) {
      return response;
    }

    lastError = new Error(response.message || 'Screenshot upload failed');

    if (attempt < maxRetries) {
      const delay = Math.min(baseDelayMs * Math.pow(2, attempt - 1), 30000);
      logger.warn({
        msg: 'Retrying screenshot upload',
        jobId: screenshot.job_id,
        screenshotName: screenshot.screenshot_name,
        attempt,
        maxRetries,
        delayMs: delay,
        error: lastError.message,
      });

      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }

  logger.error({
    msg: 'Screenshot upload failed after all retries',
    jobId: screenshot.job_id,
    screenshotName: screenshot.screenshot_name,
    maxRetries,
    error: lastError?.message,
  });

  return {
    success: false,
    message: lastError?.message || 'Screenshot upload failed after retries',
  };
}