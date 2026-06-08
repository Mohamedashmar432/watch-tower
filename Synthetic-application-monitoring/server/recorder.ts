import { chromium, Browser, Page } from "playwright";
import type { FlowStepDefinition } from "@shared/schema";
import { vault } from "./vault";

export interface RecordingSession {
  id: string;
  recordedSteps: FlowStepDefinition[];
  isRecording: boolean;
  startTime: Date;
  // Input tracking for smart grouping
  pendingInputs: Map<string, {
    selector: string;
    value: string;
    isPassword: boolean;
    lastUpdate: number;
  }>;
  inputDebounceTimeout: NodeJS.Timeout | null;
}

class FlowRecorder {
  private browser: Browser | null = null;
  private page: Page | null = null;
  private recordingSession: RecordingSession | null = null;
  private stepCounter = 0;
  private lastRecordedUrl: string | null = null;

  async startRecording(startUrl?: string): Promise<RecordingSession> {
    try {
      // Launch browser in headless mode (required for Docker/server environments)
      // In Docker, there's no display server, so we must use headless mode
      this.browser = await chromium.launch({
        headless: false, // Use headless mode for Docker compatibility
        // args: ['--no-sandbox', '--disable-setuid-sandbox'], // Required for Docker
      });

      this.page = await this.browser.newPage();

      // Navigate to start URL (required) and record initial goto
      await this.page.goto(startUrl!, { waitUntil: "domcontentloaded" });

      this.recordingSession = {
        id: `recording_${Date.now()}`,
        recordedSteps: [],
        isRecording: true,
        startTime: new Date(),
        pendingInputs: new Map(),
        inputDebounceTimeout: null,
      };

      // Record the initial navigation as the first step
      const initialUrl = this.page.url();
      this.lastRecordedUrl = initialUrl;
      this.recordStep({
        id: `step_${this.stepCounter++}`,
        action: "goto",
        url: initialUrl,
        timeout: 30000,
      });

      // Set up listeners for user interactions
      this.setupRecorders();
      await this.injectRecorderScript();

      console.log("[Recorder] Recording started - URL:", this.page.url());
      console.log("[Recorder] Interact with the page to record actions");

      return this.recordingSession;
    } catch (error) {
      console.error("[Recorder] Failed to start recording:", error);
      throw error;
    }
  }

  private setupRecorders() {
    if (!this.page) return;

    // Record goto when URL changes from the last recorded URL
    // Use framenavigated instead of load to avoid duplicate recordings
    let navigationTimeout: NodeJS.Timeout | null = null;
    
    this.page.on("framenavigated", (frame) => {
      if (frame !== this.page!.mainFrame()) return;
      if (!this.recordingSession || !this.recordingSession.isRecording) return;
      
      // Debounce navigation recording to avoid duplicates
      if (navigationTimeout) {
        clearTimeout(navigationTimeout);
      }
      
      navigationTimeout = setTimeout(() => {
        const url = this.page!.url();
        if (url && url !== this.lastRecordedUrl && url !== "about:blank") {
          this.recordStep({
            id: `step_${this.stepCounter++}`,
            action: "goto",
            url,
            timeout: 30000,
          });
          this.lastRecordedUrl = url;
          console.log("[Recorder] Navigation recorded as goto:", url);
        }
      }, 500); // Wait 500ms before recording navigation
    });
  }

  /**
   * Inject a small script into the page that listens to user interactions
   * (click, input, change) and reports them back to Node via an exposed binding.
   */
  private async injectRecorderScript() {
    if (!this.page) return;

    // Expose a binding that the page can call when an action occurs
    await this.page.exposeBinding("__recordFlowAction", async (_source, payload: any) => {
      if (!this.recordingSession || !this.recordingSession.isRecording) return;

      const { type, selector, value, isPassword } = payload as {
        type: "click" | "fill" | "type";
        selector: string;
        value?: string;
        isPassword?: boolean;
      };

      switch (type) {
        case "click":
          // Process any pending inputs before recording click
          await this.processPendingInputs();
          await this.recordClick(selector);
          break;
        case "fill":
        case "type":
          if (value !== undefined) {
            await this.handleSmartInput(selector, value, isPassword || false);
          }
          break;
        default:
          break;
      }
    });

    // Helper to generate a reasonable CSS selector for an element
    const recorderScript = `
      (function () {
        function getSelector(el) {
          if (!el || !(el instanceof Element)) return "";
          if (el.getAttribute("data-testid")) {
            return '[data-testid="' + el.getAttribute("data-testid") + '"]';
          }
          if (el.id) {
            return "#" + CSS.escape(el.id);
          }
          const name = el.getAttribute("name");
          if (name) {
            return el.tagName.toLowerCase() + '[name="' + name + '"]';
          }
          let selector = el.tagName.toLowerCase();
          if (el.className && typeof el.className === "string") {
            const classes = el.className
              .split(/\\s+/)
              .filter(Boolean)
              .map(c => "." + CSS.escape(c))
              .join("");
            if (classes) selector += classes;
          }
          return selector;
        }

        function handleClick(event) {
          const target = event.target;
          const selector = getSelector(target);
          if (!selector || !window.__recordFlowAction) return;
          window.__recordFlowAction({ type: "click", selector }).catch?.(() => {});
        }

        function handleInput(event) {
          const target = event.target;
          if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
            return;
          }
          const selector = getSelector(target);
          if (!selector || !window.__recordFlowAction) return;
          const value = target.value;
          const isPassword = target.type === "password" || 
                            target.getAttribute("type") === "password" ||
                            selector.toLowerCase().includes("password");
          window.__recordFlowAction({ 
            type: "fill", 
            selector, 
            value,
            isPassword: isPassword 
          }).catch?.(() => {});
        }

        window.addEventListener("click", handleClick, true);
        window.addEventListener("change", handleInput, true);
        window.addEventListener("input", handleInput, true);
      })();
    `;

    await this.page.addInitScript(recorderScript);
    await this.page.evaluate(recorderScript);
  }

  // Record a click action
  async recordClick(selector: string): Promise<void> {
    if (!this.page) {
      throw new Error("No active recording session");
    }
    this.recordStep({
      id: `step_${this.stepCounter++}`,
      action: "click",
      selector,
      timeout: 5000,
    });
    console.log(`[Recorder] Recorded click: ${selector}`);
  }

  /**
   * Smart input handling - groups inputs and detects login forms
   */
  private async handleSmartInput(selector: string, value: string, isPassword: boolean): Promise<void> {
    if (!this.recordingSession) return;

    // Update pending input
    this.recordingSession.pendingInputs.set(selector, {
      selector,
      value,
      isPassword,
      lastUpdate: Date.now(),
    });

    // Clear existing timeout
    if (this.recordingSession.inputDebounceTimeout) {
      clearTimeout(this.recordingSession.inputDebounceTimeout);
    }

    // Set new timeout to process inputs after user stops typing
    this.recordingSession.inputDebounceTimeout = setTimeout(async () => {
      await this.processPendingInputs();
    }, 1000); // 1 second debounce
  }

  /**
   * Process all pending inputs and detect login forms
   */
  private async processPendingInputs(): Promise<void> {
    if (!this.recordingSession || this.recordingSession.pendingInputs.size === 0) return;

    const inputs = Array.from(this.recordingSession.pendingInputs.values());
    const usernameInput = inputs.find(input => this.isUsernameField(input.selector));
    const passwordInput = inputs.find(input => input.isPassword);

    // If we have both username and password, create a login credential
    if (usernameInput && passwordInput) {
      await this.recordLoginCredentials(usernameInput, passwordInput);
    } else {
      // Record individual inputs
      for (const input of inputs) {
        await this.recordFill(input.selector, input.value, input.isPassword);
      }
    }

    // Clear pending inputs
    this.recordingSession.pendingInputs.clear();
    if (this.recordingSession.inputDebounceTimeout) {
      clearTimeout(this.recordingSession.inputDebounceTimeout);
      this.recordingSession.inputDebounceTimeout = null;
    }
  }

  /**
   * Detect if a selector is likely a username field
   */
  private isUsernameField(selector: string): boolean {
    const lowerSelector = selector.toLowerCase();
    return (
      lowerSelector.includes("username") ||
      lowerSelector.includes("email") ||
      lowerSelector.includes("login") ||
      lowerSelector.includes("user") ||
      lowerSelector.includes('[type="email"]') ||
      lowerSelector.includes('input[name="email"]') ||
      lowerSelector.includes('input[name="username"]') ||
      lowerSelector.includes('input[name="login"]')
    );
  }

  /**
   * Record login credentials as a single step with post-login waits
   */
  private async recordLoginCredentials(
    usernameInput: { selector: string; value: string },
    passwordInput: { selector: string; value: string }
  ): Promise<void> {
    try {
      // Create a login pair credential in the vault
      const credentialName = `Login for ${this.page?.url() || 'Unknown Site'}`;
      const cred = await vault.createCredential({
        name: credentialName,
        value: "", // Not used for login_pair
        type: "login_pair",
        usernameValue: usernameInput.value,
        passwordValue: passwordInput.value,
        description: `Auto-recorded login credentials for ${usernameInput.selector} and ${passwordInput.selector}`,
      });

      // Record use_credentials step with longer timeout for login
      this.recordStep({
        id: `step_${this.stepCounter++}`,
        action: "use_credentials",
        credentialId: cred.id,
        usernameSelector: usernameInput.selector,
        passwordSelector: passwordInput.selector,
        credentialName: credentialName,
        timeout: 10000,  // Longer timeout for login process
      });

      console.log(`[Recorder] Recorded login credentials with enhanced post-login handling: ${credentialName}`);
      console.log(`[Recorder] Note: use_credentials action now automatically waits for navigation and auth state`);
    } catch (err) {
      console.error("[Recorder] Failed to create login credentials:", err);
      // Fallback to individual fill actions
      await this.recordFill(usernameInput.selector, usernameInput.value, false);
      await this.recordFill(passwordInput.selector, passwordInput.value, true);
    }
  }

  // Record a fill action
  async recordFill(selector: string, value: string, isPassword: boolean = false): Promise<void> {
    let credentialId: string | undefined;
    
    // If this is a password input, store it in the vault
    if (isPassword && value) {
      try {
        const cred = await vault.createCredential({
          name: `Password for ${selector}`,
          value,
          type: "password",
          description: `Auto-recorded password for selector: ${selector}`,
        });
        credentialId = cred.id;
        console.log(`[Recorder] Password stored in vault: ${cred.id}`);
      } catch (err) {
        console.error("[Recorder] Failed to store password in vault:", err);
      }
    }
    
    this.recordStep({
      id: `step_${this.stepCounter++}`,
      action: "fill",
      selector,
      value: isPassword ? "***" : value, // Mask password in step definition
      credentialId, // Reference to vault
      timeout: 5000,
    });
    console.log(`[Recorder] Recorded fill: ${selector} = "${isPassword ? "***" : value}"`);
  }

  // Record a goto action
  async recordGoto(url: string): Promise<void> {
    if (!this.page) {
      throw new Error("No active recording session");
    }
    this.recordStep({
      id: `step_${this.stepCounter++}`,
      action: "goto",
      url,
      timeout: 30000,
    });
    console.log(`[Recorder] Recorded goto: ${url}`);
  }

  // Record a wait for selector
  async recordWaitForSelector(selector: string): Promise<void> {
    this.recordStep({
      id: `step_${this.stepCounter++}`,
      action: "waitForSelector",
      selector,
      timeout: 10000,
    });
    console.log(`[Recorder] Recorded wait for selector: ${selector}`);
  }

  // Record a type action
  async recordType(selector: string, text: string): Promise<void> {
    this.recordStep({
      id: `step_${this.stepCounter++}`,
      action: "type",
      selector,
      value: text,
      timeout: 5000,
    });
    console.log(`[Recorder] Recorded type: ${selector} = "${text}"`);
  }

  // Record a screenshot
  async recordScreenshot(): Promise<void> {
    this.recordStep({
      id: `step_${this.stepCounter++}`,
      action: "screenshot",
      timeout: 5000,
    });
    console.log("[Recorder] Recorded screenshot");
  }

  private recordStep(step: FlowStepDefinition): void {
    if (this.recordingSession && this.recordingSession.isRecording) {
      this.recordingSession.recordedSteps.push(step);
      console.log(
        `[Recorder] Step ${this.recordingSession.recordedSteps.length}: ${step.action}`
      );
    }
  }

  async stopRecording(): Promise<FlowStepDefinition[]> {
    if (!this.recordingSession) {
      throw new Error("No active recording session");
    }

    // Process any remaining pending inputs
    await this.processPendingInputs();

    this.recordingSession.isRecording = false;
    const recordedSteps = this.recordingSession.recordedSteps;

    // Close browser and cleanup
    try {
      if (this.browser) {
        console.log("[Recorder] Closing browser session...");
        await this.browser.close();
        this.browser = null;
        this.page = null;
        console.log("[Recorder] Browser session closed successfully");
      }
    } catch (error) {
      console.error("[Recorder] Error closing browser:", error);
      // Force cleanup even if close fails
      this.browser = null;
      this.page = null;
    }

    console.log(
      `[Recorder] Recording stopped. Total steps recorded: ${recordedSteps.length}`
    );

    this.recordingSession = null;
    this.stepCounter = 0;
    this.lastRecordedUrl = null;

    return recordedSteps;
  }

  async cancelRecording(): Promise<void> {
    if (!this.recordingSession) {
      throw new Error("No active recording session");
    }

    this.recordingSession.isRecording = false;

    // Close browser and cleanup
    try {
      if (this.browser) {
        console.log("[Recorder] Closing browser session (cancelled)...");
        await this.browser.close();
        this.browser = null;
        this.page = null;
        console.log("[Recorder] Browser session closed successfully");
      }
    } catch (error) {
      console.error("[Recorder] Error closing browser:", error);
      // Force cleanup even if close fails
      this.browser = null;
      this.page = null;
    }

    console.log("[Recorder] Recording cancelled");

    this.recordingSession = null;
    this.stepCounter = 0;
    this.lastRecordedUrl = null;
  }

  getRecordingSession(): RecordingSession | null {
    return this.recordingSession;
  }

  getCurrentSteps(): FlowStepDefinition[] {
    return this.recordingSession?.recordedSteps || [];
  }

  /**
   * Force cleanup - closes browser and resets state
   * Use this if recording gets stuck or needs emergency cleanup
   */
  async forceCleanup(): Promise<void> {
    console.log("[Recorder] Force cleanup initiated");
    
    if (this.recordingSession) {
      this.recordingSession.isRecording = false;
    }

    try {
      if (this.browser) {
        await this.browser.close();
      }
    } catch (error) {
      console.error("[Recorder] Error during force cleanup:", error);
    } finally {
      this.browser = null;
      this.page = null;
      this.recordingSession = null;
      this.stepCounter = 0;
      this.lastRecordedUrl = null;
      console.log("[Recorder] Force cleanup completed");
    }
  }
}

export const flowRecorder = new FlowRecorder();
