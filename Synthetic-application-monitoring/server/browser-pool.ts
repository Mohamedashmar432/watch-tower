import type { FlowBrowser } from "@shared/schema";
import { chromium, firefox, webkit, Browser, BrowserType } from "playwright";

/**
 * Browser pool for managing multiple browser instances
 * Supports chromium, firefox, and webkit
 */
export class BrowserPool {
  private browsers: Map<FlowBrowser, Browser | null> = new Map();
  private maxConcurrent: number;
  private activeConnections: number = 0;

  constructor(maxConcurrent: number = 3) {
    this.maxConcurrent = Math.max(1, maxConcurrent);
    this.browsers.set("chromium", null);
    this.browsers.set("firefox", null);
    this.browsers.set("webkit", null);
  }

  /**
   * Get or launch a browser instance
   */
  async getBrowser(browserType: FlowBrowser): Promise<Browser> {
    // Wait if at max concurrent connections
    while (this.activeConnections >= this.maxConcurrent) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    let browser = this.browsers.get(browserType);

    if (!browser || !browser.isConnected()) {
      const launcherType = this.getBrowserLauncher(browserType);
      browser = await launcherType.launch({
        headless: true,
        args: ["--no-sandbox", "--disable-setuid-sandbox"],
      });
      this.browsers.set(browserType, browser);
    }

    this.activeConnections++;
    return browser;
  }

  /**
   * Release a browser connection
   */
  releaseConnection() {
    this.activeConnections = Math.max(0, this.activeConnections - 1);
  }

  /**
   * Get the Playwright browser launcher for a given browser type
   */
  private getBrowserLauncher(browserType: FlowBrowser): BrowserType {
    switch (browserType) {
      case "chromium":
        return chromium;
      case "firefox":
        return firefox;
      case "webkit":
        return webkit;
      default:
        return chromium;
    }
  }

  /**
   * Close all browser instances
   */
  async closeAll() {
    const browsers = Array.from(this.browsers.values());
    for (const browser of browsers) {
      if (browser && browser.isConnected()) {
        await browser.close();
      }
    }
    this.browsers.clear();
    this.activeConnections = 0;
    console.log("[BrowserPool] All browsers closed");
  }
}

// Create global browser pool (3 concurrent by default, or from env)
const maxConcurrentBrowsers = parseInt(process.env.MAX_CONCURRENT_BROWSERS || "3", 10);
export const browserPool = new BrowserPool(maxConcurrentBrowsers);
