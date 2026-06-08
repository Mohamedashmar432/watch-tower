import { storage } from "./storage";
import { getMinIOClient, isMinIOConfigured } from "./storage/minio-client";
import * as fs from "fs";
import * as path from "path";

const SCREENSHOTS_DIR = path.join(process.cwd(), "screenshots");

/**
 * Cleanup policy configuration
 * Read from environment variables:
 * - RETENTION_DAYS: Days to keep executions and screenshots (default: 30)
 * - CLEANUP_INTERVAL_HOURS: How often to run cleanup (default: 24)
 */
export interface CleanupConfig {
  retentionDays: number;
  cleanupIntervalMs: number;
}

/**
 * Retention and cleanup policy manager
 */
export class RetentionPolicy {
  private config: CleanupConfig;
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor() {
    const retentionDays = parseInt(process.env.RETENTION_DAYS || "30", 10);
    const cleanupIntervalHours = parseInt(process.env.CLEANUP_INTERVAL_HOURS || "24", 10);

    this.config = {
      retentionDays: Math.max(1, retentionDays), // At least 1 day
      cleanupIntervalMs: Math.max(3600000, cleanupIntervalHours * 3600000), // At least 1 hour
    };
  }

  /**
   * Start the cleanup scheduler
   */
  start() {
    console.log(`[Retention] Starting cleanup scheduler (runs every ${this.config.cleanupIntervalMs / 3600000} hours)`);
    console.log(`[Retention] Retention period: ${this.config.retentionDays} days`);

    // Run cleanup immediately
    this.cleanup();

    // Schedule periodic cleanup
    this.cleanupTimer = setInterval(() => {
      this.cleanup().catch(err => {
        console.error("[Retention] Cleanup failed:", err);
      });
    }, this.config.cleanupIntervalMs);
  }

  /**
   * Stop the cleanup scheduler
   */
  stop() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
      console.log("[Retention] Cleanup scheduler stopped");
    }
  }

  /**
   * Run the cleanup process
   */
  async cleanup(): Promise<{ executionsDeleted: number; screenshotsDeleted: number }> {
    console.log("[Retention] Running cleanup...");

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - this.config.retentionDays);

    let screenshotsDeleted = 0;

    try {
      // Single call: DB records deleted inside, screenshot paths/metadata returned for file cleanup
      const { executionsDeleted, screenshotPaths, screenshotMetadata } =
        await storage.cleanupOldExecutions(cutoffDate);

      if (executionsDeleted === 0) {
        console.log("[Retention] No old executions to clean up.");
        return { executionsDeleted: 0, screenshotsDeleted: 0 };
      }

      // Delete local screenshot files (backward-compat fallback)
      for (const screenshotPath of screenshotPaths) {
        const filepath = path.join(SCREENSHOTS_DIR, screenshotPath);
        try {
          if (fs.existsSync(filepath)) {
            fs.unlinkSync(filepath);
            screenshotsDeleted++;
            console.log(`[Retention] Deleted local screenshot: ${filepath}`);
          }
        } catch (err) {
          console.error(`[Retention] Failed to delete local screenshot: ${filepath}`, err);
        }
      }

      // Delete Azure Blob screenshots
      if (isMinIOConfigured() && screenshotMetadata.length > 0) {
        const azureClient = getMinIOClient();
        for (const meta of screenshotMetadata) {
          try {
            await azureClient.deleteScreenshot(meta.key);
            screenshotsDeleted++;
            console.log(`[Azure Storage] Deleted screenshot: ${meta.key}`);
          } catch (err) {
            console.error(`[Azure Storage] Failed to delete screenshot: ${meta.key}`, err);
          }
        }
      }

      console.log(
        `[Retention] Cleanup completed: ${executionsDeleted} executions deleted, ${screenshotsDeleted} screenshots deleted`
      );
      return { executionsDeleted, screenshotsDeleted };
    } catch (err) {
      console.error("[Retention] Cleanup error:", err);
      throw err;
    }
  }
}

// Create and export singleton
export const retentionPolicy = new RetentionPolicy();
