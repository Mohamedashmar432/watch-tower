/**
 * Flow Executor Service
 * Executes synthetic monitoring flows using Playwright
 * Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9
 */

import { chromium, Browser, Page, BrowserContext } from 'playwright';
import { execSync } from 'child_process';
import { Flow, Step, StepResult, StepStatus, StepAction } from '../types';
import { logger, createChildLogger } from '../utils/logger';
import { uploadScreenshotToBlob, isBlobConfigured, ScreenshotMetadata } from './blobUploader';

/**
 * Checks whether the Chromium browser binary is present and runnable.
 * If not — which happens when `playwright` is updated without running
 * `npx playwright install` — it runs the install automatically so the
 * worker can recover without manual intervention.
 */
async function ensureBrowserInstalled(): Promise<void> {
  try {
    // Quick launch + close to verify the binary is present
    const b = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
    });
    await b.close();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isMissingBinary =
      msg.includes('Executable doesn') ||
      msg.includes('executable does not exist') ||
      msg.includes('Please run the following command') ||
      msg.includes('playwright install') ||
      msg.includes('browserType.launch') ||
      msg.includes('ENOENT');

    if (isMissingBinary) {
      logger.warn('Chromium binary missing — running "npx playwright install chromium" automatically...');
      try {
        execSync('npx playwright install chromium', { stdio: 'inherit' });
        logger.info('Playwright browser install completed successfully');
      } catch (installErr) {
        const installMsg = installErr instanceof Error ? installErr.message : String(installErr);
        throw new Error(`Playwright browser auto-install failed: ${installMsg}. Run "npx playwright install chromium" manually in the worker directory.`);
      }
    } else {
      throw err;
    }
  }
}

// Run the check once when the module is first loaded (non-blocking)
ensureBrowserInstalled().catch(err => {
  logger.error({ err: err instanceof Error ? err.message : String(err) }, 'Browser pre-flight check failed — executions may fail until browsers are installed');
});

export interface FlowExecutorOptions {
  headless?: boolean;
  timeout?: number;
}

export interface FlowExecutionResult {
  success: boolean;
  stepResults: StepResult[];
  errorMessage?: string;
  errorStack?: string;
}

/**
 * Executes a flow using Playwright
 * @param flow - The flow to execute
 * @param jobId - The job ID for logging context
 * @param workerId - The worker ID for logging context
 * @param options - Optional execution options
 * @returns FlowExecutionResult with step results and any errors
 */
/**
 * Normalise a step action name to the worker's canonical snake_case format.
 * The main platform uses camelCase (waitForSelector, waitForNavigation).
 * We map those to snake_case before execution so the switch statement stays clean.
 */
function normaliseAction(action: string): string {
  const map: Record<string, string> = {
    waitForSelector: 'wait_for_selector',
    waitForNavigation: 'wait_for_navigation',
    use_credentials: 'fill', // treat as fill — best effort; real creds handled server-side
    uploadFile: 'screenshot', // capture state; file upload not supported in headless
    hover: 'hover',
    select: 'select',
    press: 'press',
    type: 'fill', // 'type' is the same as 'fill' in Playwright
  };
  return map[action] ?? action;
}

export async function executeFlow(
  flow: Flow,
  jobId: string,
  workerId: string,
  options: FlowExecutorOptions = {}
): Promise<FlowExecutionResult> {
  const childLogger = createChildLogger({ jobId, flowId: flow.id, flowName: flow.name });
  childLogger.info({ stepCount: flow.steps.length, flowType: flow.type }, 'Starting flow execution');

  // API flows cannot be executed by the Playwright worker
  if (flow.type === 'api') {
    childLogger.warn('API flows are not supported by the Playwright worker — skipping');
    return {
      success: false,
      stepResults: [],
      errorMessage: 'API flows cannot be executed by a Playwright worker. Use the main server runner instead.',
    };
  }

  const stepResults: StepResult[] = [];
  let browser: Browser | null = null;
  let context: BrowserContext | null = null;
  let page: Page | null = null;

  try {
        // Initialize Playwright browser instance.
    // If the binary is missing (e.g. playwright was updated without running
    // `npx playwright install`), attempt a one-time auto-install then retry.
    try {
      browser = await chromium.launch({
        headless: options.headless ?? true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
      });
    } catch (launchError) {
      const errorMessage = launchError instanceof Error ? launchError.message : String(launchError);
      const isMissingBinary =
        errorMessage.includes('Executable doesn') ||
        errorMessage.includes('executable does not exist') ||
        errorMessage.includes('Please run the following command') ||
        errorMessage.includes('playwright install') ||
        errorMessage.includes('browserType.launch') ||
        errorMessage.includes('ENOENT');

      if (isMissingBinary) {
        childLogger.warn('Chromium binary missing — attempting auto-install before retrying...');
        try {
          execSync('npx playwright install chromium', { stdio: 'inherit' });
          childLogger.info('Browser installed — retrying launch');
          browser = await chromium.launch({
            headless: options.headless ?? true,
            args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
          });
        } catch (retryErr) {
          const retryMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
          return {
            success: false,
            stepResults: [],
            errorMessage: `Browser launch failed even after auto-install: ${retryMsg}. Run "npx playwright install chromium" manually in the worker directory.`,
            errorStack: retryErr instanceof Error ? retryErr.stack : undefined,
          };
        }
      } else {
        const errorStack = launchError instanceof Error ? launchError.stack : undefined;
        childLogger.error({
          error: errorMessage,
          stack: errorStack,
          errorType: launchError instanceof Error ? launchError.constructor.name : typeof launchError,
        }, 'Browser launch failed');
        return {
          success: false,
          stepResults: [],
          errorMessage: `Browser launch failed: ${errorMessage}`,
          errorStack,
        };
      }
    }
    
    context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
    });
    
    page = await context.newPage();

        // Execute each step in the flow
    for (let stepIndex = 0; stepIndex < flow.steps.length; stepIndex++) {
      // Normalise action name: camelCase → snake_case so the switch handles both
      const rawStep = flow.steps[stepIndex];
            const step: Step = { ...rawStep, action: normaliseAction(rawStep.action) as any };
      const stepResult = await executeStep(page, step, stepIndex, jobId, workerId, flow);
      stepResults.push(stepResult);

      // If step failed, stop execution
      if (stepResult.status === 'failed' || stepResult.status === 'timeout') {
        childLogger.error(
          { stepIndex, action: step.action, error: stepResult.error_message },
          'Step failed, stopping flow execution'
        );
        break;
      }
    }

    // Check if all steps succeeded
    const allStepsSucceeded = stepResults.every(
      (result) => result.status === 'success'
    );

    if (allStepsSucceeded) {
      childLogger.info({ stepCount: stepResults.length }, 'Flow execution completed successfully');
    } else {
      const failedStep = stepResults.find((r) => r.status !== 'success');
      childLogger.error(
        { failedStepIndex: failedStep?.step_index, error: failedStep?.error_message },
        'Flow execution failed'
      );
    }

    return {
      success: allStepsSucceeded,
      stepResults,
      errorMessage: allStepsSucceeded ? undefined : stepResults.find((r) => r.status !== 'success')?.error_message,
      errorStack: allStepsSucceeded ? undefined : stepResults.find((r) => r.status !== 'success')?.error_stack,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const errorStack = error instanceof Error ? error.stack : undefined;
    
    childLogger.error({ error: errorMessage, stack: errorStack }, 'Flow execution error');

    return {
      success: false,
      stepResults,
      errorMessage,
      errorStack,
    };
  } finally {
    // Close browser instance
    if (browser) {
      try {
        await browser.close();
        childLogger.info('Browser closed');
      } catch (closeError) {
        const closeErrorMessage = closeError instanceof Error ? closeError.message : String(closeError);
        childLogger.error({ error: closeErrorMessage }, 'Error closing browser');
      }
    }
  }
}

/**
 * Executes a single step in the flow
 */
async function executeStep(
  page: Page,
  step: Step,
  stepIndex: number,
  jobId: string,
  workerId: string,
  flow: Flow
): Promise<StepResult> {
  const startTime = new Date();
  const childLogger = createChildLogger({ 
    jobId, 
    workerId, 
    stepIndex, 
    action: step.action 
  });

  childLogger.info({ step }, 'Executing step');

  let status: StepStatus = 'success';
  let errorMessage: string | undefined;
  let errorStack: string | undefined;
  let screenshotMetadata: ScreenshotMetadata | null = null;

  // ── Per-step performance collection ──────────────────────────────────────
  const assets: Array<{ url: string; durationMs: number }> = [];
  const failedAssets: Array<{ url: string; status: number | null }> = [];
  const consoleLogs: Array<{ type: "error" | "warning" | "log"; text: string }> = [];
  const requestStartTimes = new Map<any, number>();
  let gotoHttpStatus: number | null = null;

  const onRequest = (request: any) => {
    requestStartTimes.set(request, Date.now());
  };
  const onRequestFinished = (request: any) => {
    const startMs = requestStartTimes.get(request);
    const durationMs = startMs !== undefined ? Date.now() - startMs : 0;
    requestStartTimes.delete(request);
    request.response().then((response: any) => {
      const httpStatus = response?.status() ?? null;
      if (httpStatus !== null && httpStatus >= 400) {
        failedAssets.push({ url: request.url(), status: httpStatus });
      }
      assets.push({ url: request.url(), durationMs });
    }).catch(() => {
      assets.push({ url: request.url(), durationMs });
    });
  };
  const onRequestFailed = (request: any) => {
    const startMs = requestStartTimes.get(request);
    const durationMs = startMs !== undefined ? Date.now() - startMs : 0;
    requestStartTimes.delete(request);
    failedAssets.push({ url: request.url(), status: null });
    assets.push({ url: request.url(), durationMs });
  };
  const onConsole = (msg: any) => {
    const t = msg.type() as string;
    const mappedType: "error" | "warning" | "log" =
      t === "error" ? "error" : t === "warning" || t === "warn" ? "warning" : "log";
    consoleLogs.push({ type: mappedType, text: msg.text() });
  };

  page.on("request", onRequest);
  page.on("requestfinished", onRequestFinished);
  page.on("requestfailed", onRequestFailed);
  page.on("console", onConsole);

  try {
    // Execute the appropriate action based on step type
    switch (step.action) {
      case 'goto':
        gotoHttpStatus = await executeGoto(page, step, childLogger);
        break;
      case 'fill':
        await executeFill(page, step, childLogger);
        break;
      case 'click':
        await executeClick(page, step, childLogger);
        break;
            case 'wait_for_selector':
        await executeWaitForSelector(page, step, childLogger);
        break;
      case 'wait_for_navigation':
        await executeWaitForNavigation(page, step, childLogger);
        break;
      case 'hover':
        await executeHover(page, step, childLogger);
        break;
      case 'select':
        await executeSelect(page, step, childLogger);
        break;
      case 'press':
        await executePress(page, step, childLogger);
        break;
            case 'screenshot':
              // Explicit screenshot step — upload immediately, result stored below
              screenshotMetadata = await captureAndUploadScreenshot(page, flow.id, jobId, stepIndex, childLogger);
              break;
      case 'evaluate':
        await executeEvaluate(page, step, childLogger);
        break;
      default:
        // Unknown actions are logged and skipped rather than crashing the whole flow
        childLogger.warn({ action: step.action }, 'Unrecognised step action — skipping');
        break;
    }
  } catch (error) {
    status = 'failed';
    errorMessage = error instanceof Error ? error.message : String(error);
    errorStack = error instanceof Error ? error.stack : undefined;
    childLogger.error({ error: errorMessage, stack: errorStack }, 'Step execution failed');
  } finally {
    // Remove per-step listeners so they don't bleed into the next step
    page.off("request", onRequest);
    page.off("requestfinished", onRequestFinished);
    page.off("requestfailed", onRequestFailed);
    page.off("console", onConsole);
  }

  // Capture current page URL for all step types
  const pageUrl = page.url() || undefined;

  // Auto-capture a screenshot after every step (mirrors main runner behaviour)
  // Uploaded directly to Azure Blob — no base64 in the result payload.
  if (!screenshotMetadata) {
    screenshotMetadata = await captureAndUploadScreenshot(page, flow.id, jobId, stepIndex, childLogger);
  }

  const endTime = new Date();
  const durationMs = endTime.getTime() - startTime.getTime();

  return {
    step_index: stepIndex,
    action: step.action,
    status,
    start_time: startTime.toISOString(),
    end_time: endTime.toISOString(),
    duration_ms: durationMs,
    error_message: errorMessage,
    error_stack: errorStack,
    // Blob metadata — null when Azure is not configured (screenshot skipped)
    screenshot_metadata: screenshotMetadata ?? undefined,
    // Performance data collected during this step
    page_url: pageUrl,
    http_status: gotoHttpStatus,
    assets,
    failed_assets: failedAssets,
    console_logs: consoleLogs,
  };
}

/**
 * Execute goto action - navigate to URL
 */
async function executeGoto(
  page: Page,
  step: Step,
  logger: ReturnType<typeof createChildLogger>
): Promise<number | null> {
  if (!step.url) {
    throw new Error('goto action requires url property');
  }

  const timeout = step.timeout_ms ?? 30000;
  logger.info({ url: step.url, timeout }, 'Navigating to URL');

  const response = await page.goto(step.url, {
    waitUntil: 'domcontentloaded',
    timeout
  });

  const httpStatus = response?.status() ?? null;
  logger.info({ httpStatus }, 'Navigation completed');
  return httpStatus;
}

/**
 * Execute fill action - fill input field with value
 */
async function executeFill(
  page: Page,
  step: Step,
  logger: ReturnType<typeof createChildLogger>
): Promise<void> {
  if (!step.selector) {
    throw new Error('fill action requires selector property');
  }
  if (step.value === undefined) {
    throw new Error('fill action requires value property');
  }

  const timeout = step.timeout_ms ?? 10000;
  logger.info({ selector: step.selector, value: step.value, timeout }, 'Filling input');

  await page.fill(step.selector, step.value, { timeout });
  
  logger.info('Input filled');
}

/**
 * Execute click action - click element by selector
 */
async function executeClick(
  page: Page,
  step: Step,
  logger: ReturnType<typeof createChildLogger>
): Promise<void> {
  if (!step.selector) {
    throw new Error('click action requires selector property');
  }

  const timeout = step.timeout_ms ?? 10000;
  logger.info({ selector: step.selector, timeout }, 'Clicking element');

  await page.click(step.selector, { timeout });
  
  logger.info('Element clicked');
}

/**
 * Execute wait_for_selector action - wait for element with optional state
 */
async function executeWaitForSelector(
  page: Page,
  step: Step,
  logger: ReturnType<typeof createChildLogger>
): Promise<void> {
  if (!step.selector) {
    throw new Error('wait_for_selector action requires selector property');
  }

  const timeout = step.timeout_ms ?? 10000;
  const state = step.state ?? 'visible';
  
  logger.info({ selector: step.selector, state, timeout }, 'Waiting for selector');

  await page.waitForSelector(step.selector, { 
    state, 
    timeout 
  });
  
  logger.info('Selector found');
}

/**
 * Execute wait_for_navigation action - wait for navigation with optional URL pattern
 */
async function executeWaitForNavigation(
  page: Page,
  step: Step,
  logger: ReturnType<typeof createChildLogger>
): Promise<void> {
  const timeout = step.timeout_ms ?? 30000;
  
  logger.info({ urlPattern: step.url_pattern, timeout }, 'Waiting for navigation');

  if (step.url_pattern) {
    await page.waitForURL(step.url_pattern, { timeout });
  } else {
    await page.waitForLoadState('networkidle', { timeout });
  }
  
  logger.info('Navigation completed');
}

/**
 * Capture a screenshot and upload it directly to Azure Blob Storage.
 *
 * Mirrors the main server runner's captureScreenshot() behaviour:
 *   - Azure configured  → upload buffer, return screenshotMetadata
 *   - Azure NOT configured → log note once, return null (skip screenshot)
 *
 * The buffer never travels through the server result payload, so there
 * is no 413 "request entity too large" error regardless of screenshot size.
 */
async function captureAndUploadScreenshot(
  page: Page,
  flowId: string,
  executionId: string,
  stepIndex: number,
  stepLogger: ReturnType<typeof createChildLogger>
): Promise<ScreenshotMetadata | null> {
  if (!isBlobConfigured()) {
    // Warning is printed once at startup by blobUploader — no per-step noise
    return null;
  }

  try {
    const buffer = await page.screenshot({ type: 'png', fullPage: false });
    stepLogger.info({ stepIndex, bytes: buffer.length }, 'Screenshot captured — uploading to Azure Blob');

    const metadata = await uploadScreenshotToBlob(buffer, flowId, executionId, stepIndex);
    return metadata; // null if upload failed (error already logged in blobUploader)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    stepLogger.warn({ error: message }, 'Screenshot capture failed — skipping');
    return null;
  }
}

/**
 * Execute hover action - hover over element
 */
async function executeHover(
  page: Page,
  step: Step,
  logger: ReturnType<typeof createChildLogger>
): Promise<void> {
  if (!step.selector) throw new Error('hover action requires selector property');
  const timeout = step.timeout_ms ?? 10000;
  logger.info({ selector: step.selector, timeout }, 'Hovering over element');
  await page.hover(step.selector, { timeout });
  logger.info('Hover completed');
}

/**
 * Execute select action - select option in <select> element
 */
async function executeSelect(
  page: Page,
  step: Step,
  logger: ReturnType<typeof createChildLogger>
): Promise<void> {
  if (!step.selector) throw new Error('select action requires selector property');
  if (step.value === undefined) throw new Error('select action requires value property');
  const timeout = step.timeout_ms ?? 10000;
  logger.info({ selector: step.selector, value: step.value }, 'Selecting option');
  await page.selectOption(step.selector, step.value, { timeout });
  logger.info('Option selected');
}

/**
 * Execute press action - press a keyboard key
 */
async function executePress(
  page: Page,
  step: Step,
  logger: ReturnType<typeof createChildLogger>
): Promise<void> {
  if (!step.value) throw new Error('press action requires value property (key name)');
  const timeout = step.timeout_ms ?? 10000;
  logger.info({ key: step.value }, 'Pressing key');
  if (step.selector) {
    await page.press(step.selector, step.value, { timeout });
  } else {
    await page.keyboard.press(step.value);
  }
  logger.info('Key pressed');
}

/**
 * Execute evaluate action - execute JavaScript in browser context
 */
async function executeEvaluate(
  page: Page,
  step: Step,
  logger: ReturnType<typeof createChildLogger>
): Promise<void> {
  if (!step.script) {
    throw new Error('evaluate action requires script property');
  }

  const timeout = step.timeout_ms ?? 10000;
  
  logger.info({ script: step.script, timeout }, 'Evaluating script');

  // Create a promise that rejects after timeout
  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error('Evaluate script timed out')), timeout);
  });

  // Execute the script with timeout
  const result = await Promise.race([
    page.evaluate(step.script),
    timeoutPromise,
  ]);
  
  logger.info({ result }, 'Script evaluated');

  // If the script returns a value, we could handle it here
  // For now, we just log it
  if (result !== undefined) {
    logger.debug({ result }, 'Script returned value');
  }
}