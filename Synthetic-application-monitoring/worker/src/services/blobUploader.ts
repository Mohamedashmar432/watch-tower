/**
 * Azure Blob Storage — direct screenshot uploader for the worker.
 *
 * Mirrors the server's minio-client.ts interface so screenshots stored by the
 * worker use the same container / key format as screenshots stored by the main
 * runner.  The server's signed-URL endpoint and ScreenshotImage component then
 * work identically for both sources.
 *
 * Behaviour:
 *  - Azure configured  → upload buffer directly, return ScreenshotMetadata
 *  - Azure NOT configured → log a clear note, return null (screenshot skipped)
 *
 * Required env vars (same as the main server):
 *   AZURE_STORAGE_ACCOUNT   — storage account name
 *   AZURE_STORAGE_KEY       — storage account key
 *   AZURE_STORAGE_CONTAINER — container name (default: synthetic-screenshots)
 */

import {
  BlobServiceClient,
  StorageSharedKeyCredential,
  ContainerClient,
} from '@azure/storage-blob';
import { logger } from '../utils/logger';

// ── Types ─────────────────────────────────────────────────────────────────────

/** Identical to the server's ScreenshotMetadata so the write-back stores correctly */
export interface ScreenshotMetadata {
  provider: 'azure';
  bucket: string;
  key: string;
  contentType: string;
  size: number;
  createdAt: Date;
}

// ── Client singleton ──────────────────────────────────────────────────────────

let _containerClient: ContainerClient | null = null;
let _accountName = '';
let _containerName = '';
let _notifiedNotConfigured = false;

function getContainerClient(): ContainerClient | null {
  if (_containerClient) return _containerClient;

  const accountName   = process.env.AZURE_STORAGE_ACCOUNT;
  const accountKey    = process.env.AZURE_STORAGE_KEY;
  const containerName = process.env.AZURE_STORAGE_CONTAINER || 'synthetic-screenshots';

  if (!accountName || !accountKey) {
    // Log once at startup — not on every screenshot attempt
    if (!_notifiedNotConfigured) {
      logger.warn(
        '[BlobUploader] Azure Blob Storage is not configured ' +
        '(AZURE_STORAGE_ACCOUNT / AZURE_STORAGE_KEY missing). ' +
        'Screenshots will NOT be saved. ' +
        'Set these env vars in worker/.env to enable screenshot storage.'
      );
      _notifiedNotConfigured = true;
    }
    return null;
  }

  _accountName   = accountName;
  _containerName = containerName;

  const credential    = new StorageSharedKeyCredential(accountName, accountKey);
  const serviceClient = new BlobServiceClient(
    `https://${accountName}.blob.core.windows.net`,
    credential
  );
  _containerClient = serviceClient.getContainerClient(containerName);

  logger.info(
    { account: accountName, container: containerName },
    '[BlobUploader] Azure Blob Storage configured — screenshots will be uploaded'
  );

  return _containerClient;
}

export function isBlobConfigured(): boolean {
  return !!(process.env.AZURE_STORAGE_ACCOUNT && process.env.AZURE_STORAGE_KEY);
}

// ── Upload ────────────────────────────────────────────────────────────────────

/**
 * Upload a PNG screenshot buffer directly to Azure Blob Storage.
 *
 * Key format (mirrors main runner's generateObjectKey):
 *   worker/<flowId>/<executionId>/step_<stepIndex>.png
 *
 * Returns ScreenshotMetadata on success, null if Azure is not configured
 * or if the upload fails (error is logged, execution continues).
 */
export async function uploadScreenshotToBlob(
  buffer: Buffer,
  flowId: string,
  executionId: string,
  stepIndex: number
): Promise<ScreenshotMetadata | null> {
  const client = getContainerClient();

  // Azure not configured — skip silently (warning already logged once at startup)
  if (!client) return null;

  const key = `worker/${flowId}/${executionId}/step_${stepIndex}.png`;

  try {
    const blockBlob = client.getBlockBlobClient(key);
    await blockBlob.uploadData(buffer, {
      blobHTTPHeaders: { blobContentType: 'image/png' },
    });

    logger.info({ key, bytes: buffer.length }, '[BlobUploader] Screenshot uploaded');

    return {
      provider: 'azure',
      bucket: _containerName,
      key,
      contentType: 'image/png',
      size: buffer.length,
      createdAt: new Date(),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error(
      { error: message, key },
      '[BlobUploader] Azure Blob upload failed — screenshot skipped for this step'
    );
    return null;
  }
}
