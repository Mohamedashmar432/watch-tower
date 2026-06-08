import { BlobServiceClient, StorageSharedKeyCredential } from "@azure/storage-blob";

/**
 * Initialize Azure Blob Storage container for screenshot storage.
 * Creates container if it doesn't exist.
 * Function name kept as initializeMinIO for backwards compatibility with callers.
 */
export async function initializeMinIO(): Promise<boolean> {
  const accountName   = process.env.AZURE_STORAGE_ACCOUNT;
  const accountKey    = process.env.AZURE_STORAGE_KEY;
  const containerName = process.env.AZURE_STORAGE_CONTAINER || "synthetic-screenshots";

  if (!accountName || !accountKey) {
    console.log("[Azure Storage] Not configured — screenshot uploads disabled.");
    console.log("[Azure Storage] Required env vars: AZURE_STORAGE_ACCOUNT, AZURE_STORAGE_KEY");
    return false;
  }

  console.log("[Azure Storage] Initializing connection...");
  console.log(`[Azure Storage] Account: ${accountName}`);
  console.log(`[Azure Storage] Container: ${containerName}`);

  try {
    const credential        = new StorageSharedKeyCredential(accountName, accountKey);
    const blobServiceClient = new BlobServiceClient(
      `https://${accountName}.blob.core.windows.net`,
      credential
    );
    const containerClient = blobServiceClient.getContainerClient(containerName);

    const exists = await containerClient.exists();
    if (!exists) {
      await containerClient.create({ access: "blob" });
      console.log(`[Azure Storage] ✓ Container '${containerName}' created`);
    } else {
      console.log(`[Azure Storage] ✓ Container '${containerName}' already exists`);
    }
    return true;
  } catch (error) {
    console.error("[Azure Storage] ✗ Initialization failed:", error);
    return false;
  }
}

/**
 * Test Azure Blob Storage connectivity.
 * Function name kept as testMinIOConnection for backwards compatibility with callers.
 */
export async function testMinIOConnection(): Promise<boolean> {
  const accountName = process.env.AZURE_STORAGE_ACCOUNT;
  const accountKey  = process.env.AZURE_STORAGE_KEY;

  if (!accountName || !accountKey) return false;

  try {
    const credential        = new StorageSharedKeyCredential(accountName, accountKey);
    const blobServiceClient = new BlobServiceClient(
      `https://${accountName}.blob.core.windows.net`,
      credential
    );
    const iter = blobServiceClient.listContainers();
    await iter.next();
    return true;
  } catch {
    return false;
  }
}
