import {
  BlobServiceClient,
  StorageSharedKeyCredential,
  ContainerClient,
  generateBlobSASQueryParameters,
  BlobSASPermissions,
} from "@azure/storage-blob";
import * as fs from "fs";

/**
 * Screenshot metadata stored in MongoDB alongside step results.
 * provider field kept for backwards compatibility with existing records.
 */
export interface ScreenshotMetadata {
  provider: "azure" | "minio";
  bucket: string;
  key: string;
  contentType: string;
  size: number;
  createdAt: Date;
}

/**
 * Azure Blob Storage client — drop-in replacement for the MinIO/S3 client.
 * Public interface is identical so no callers need to change.
 */
class AzureStorageClient {
  private blobServiceClient: BlobServiceClient;
  private containerClient: ContainerClient;
  private accountName: string;
  private accountKey: string;
  private containerName: string;

  constructor() {
    const accountName = process.env.AZURE_STORAGE_ACCOUNT;
    const accountKey  = process.env.AZURE_STORAGE_KEY;
    this.containerName = process.env.AZURE_STORAGE_CONTAINER || "synthetic-screenshots";

    if (!accountName || !accountKey) {
      throw new Error(
        "Azure Storage not configured. Required env vars: AZURE_STORAGE_ACCOUNT, AZURE_STORAGE_KEY"
      );
    }

    this.accountName = accountName;
    this.accountKey  = accountKey;

    const credential = new StorageSharedKeyCredential(accountName, accountKey);
    this.blobServiceClient = new BlobServiceClient(
      `https://${accountName}.blob.core.windows.net`,
      credential
    );
    this.containerClient = this.blobServiceClient.getContainerClient(this.containerName);
  }

  /** Returns the object key format: projectId/flowId/executionId/stepId.png */
  generateObjectKey(
    projectId: string,
    flowId: string,
    executionId: string,
    stepId: string
  ): string {
    return `${projectId}/${flowId}/${executionId}/${stepId}.png`;
  }

  /** Upload screenshot from a file path */
  async uploadScreenshot(
    filePath: string,
    objectKey: string,
    contentType: string = "image/png"
  ): Promise<ScreenshotMetadata> {
    const stats = fs.statSync(filePath);
    const blockBlob = this.containerClient.getBlockBlobClient(objectKey);

    await blockBlob.uploadFile(filePath, {
      blobHTTPHeaders: { blobContentType: contentType },
    });

    console.log(`[Azure Storage] Uploaded: ${objectKey}`);

    return {
      provider: "azure",
      bucket: this.containerName,
      key: objectKey,
      contentType,
      size: stats.size,
      createdAt: new Date(),
    };
  }

    /** Upload screenshot from a Buffer */
  async uploadScreenshotBuffer(
    buffer: Buffer,
    objectKey: string,
    contentType: string = "image/png"
  ): Promise<ScreenshotMetadata> {
    const blockBlob = this.containerClient.getBlockBlobClient(objectKey);

    try {
      await blockBlob.uploadData(buffer, {
        blobHTTPHeaders: { blobContentType: contentType },
      });
    } catch (err: any) {
      // Surface a clean error message instead of the full RestError JSON dump
      const msg = err?.code === "ENOTFOUND"
        ? `Azure Blob DNS lookup failed for "${this.accountName}.blob.core.windows.net" — check AZURE_STORAGE_ACCOUNT in .env`
        : err?.message ?? String(err);
      console.error(`[Azure Storage] Upload failed for ${objectKey}: ${msg}`);
      throw new Error(msg);
    }

    console.log(`[Azure Storage] Uploaded buffer: ${objectKey}`);

    return {
      provider: "azure",
      bucket: this.containerName,
      key: objectKey,
      contentType,
      size: buffer.length,
      createdAt: new Date(),
    };
  }

  /** Generate a time-limited SAS URL for a screenshot */
  async getSignedUrl(objectKey: string, expiresIn: number = 3600): Promise<string> {
    const credential = new StorageSharedKeyCredential(this.accountName, this.accountKey);
    const expiresOn  = new Date(Date.now() + expiresIn * 1000);

    const sas = generateBlobSASQueryParameters(
      {
        containerName: this.containerName,
        blobName: objectKey,
        permissions: BlobSASPermissions.parse("r"),
        expiresOn,
      },
      credential
    ).toString();

    return `https://${this.accountName}.blob.core.windows.net/${this.containerName}/${objectKey}?${sas}`;
  }

  /** Check whether a screenshot exists */
  async screenshotExists(objectKey: string): Promise<boolean> {
    return this.containerClient.getBlobClient(objectKey).exists();
  }

  /** Delete a screenshot */
  async deleteScreenshot(objectKey: string): Promise<void> {
    await this.containerClient.getBlockBlobClient(objectKey).deleteIfExists();
    console.log(`[Azure Storage] Deleted: ${objectKey}`);
  }

  getBucketName(): string {
    return this.containerName;
  }

  /** Ping the storage account to verify connectivity */
  async testConnection(): Promise<boolean> {
    try {
      const iter = this.blobServiceClient.listContainers();
      await iter.next();
      return true;
    } catch {
      return false;
    }
  }
}

// ── Singleton ─────────────────────────────────────────────────────────────────

let storageClient: AzureStorageClient | null = null;
let initAttempted = false;

export function getMinIOClient(): AzureStorageClient {
  if (!storageClient && !initAttempted) {
    initAttempted = true;
    storageClient = new AzureStorageClient();
  }
  if (!storageClient) {
    throw new Error("Azure Storage client not initialised — check AZURE_STORAGE_ACCOUNT / AZURE_STORAGE_KEY");
  }
  return storageClient;
}

export function isMinIOConfigured(): boolean {
  // Both vars must be set AND must not be the placeholder value from .env.example
  const account = process.env.AZURE_STORAGE_ACCOUNT;
  const key = process.env.AZURE_STORAGE_KEY;
  if (!account || !key) return false;
  if (account === "yourstorageaccount") return false;  // .env.example placeholder
  if (key.startsWith("your-storage-account-key")) return false; // .env.example placeholder
  return true;
}
