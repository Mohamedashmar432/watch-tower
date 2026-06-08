/**
 * Extension-based recording session manager.
 * Accepts steps directly from the Chrome extension — no Playwright browser required.
 * Steps are buffered in memory, then converted to FlowStepDefinitions on save.
 */

import type { FlowStepDefinition, FlowStepAction } from "@shared/schema";

export interface ExtensionStep {
  action: string;
  selector: string;
  value: string | null;
  url: string | null;
  key: string | null;
  timestamp: number;
  isCredential: boolean;
  credentialHint: "username" | "password" | "api_key" | null;
  fieldName: string | null;
}

export interface ExtensionCredentialMapping {
  stepSelector: string;
  credentialId: string;
  credentialField: "usernameValue" | "passwordValue" | "value";
}

export interface ExtensionRecordingSession {
  id: string;
  name: string;
  clientName?: string;
  projectName?: string;
  steps: ExtensionStep[];
  startedAt: number;
  isRecording: boolean;
}

// Map extension action names → FlowStepAction (only supported actions)
const ACTION_MAP: Partial<Record<string, FlowStepAction>> = {
  click: "click",
  fill: "fill",
  goto: "goto",
  hover: "hover",
  select: "select",
  press: "press",
  type: "type",
};

class ExtensionRecorder {
  private session: ExtensionRecordingSession | null = null;
  private stepCounter = 0;

  startSession(name: string, clientName?: string, projectName?: string): ExtensionRecordingSession {
    this.session = {
      id: `ext_recording_${Date.now()}`,
      name,
      clientName,
      projectName,
      steps: [],
      startedAt: Date.now(),
      isRecording: true,
    };
    this.stepCounter = 0;
    console.log("[ExtensionRecorder] Session started:", this.session.id);
    return this.session;
  }

  addStep(step: ExtensionStep): void {
    if (!this.session || !this.session.isRecording) {
      throw new Error("No active extension recording session");
    }
    this.session.steps.push(step);
    console.log(
      `[ExtensionRecorder] Step ${this.session.steps.length}: ${step.action} ${step.selector || step.url || ""}`
    );
  }

  getSession(): ExtensionRecordingSession | null {
    return this.session;
  }

  /**
   * FIX: Collapse consecutive fill/select/credential-placeholder steps on the
   * same selector into a single step — keeps the last one (most complete value).
   * Prevents character-by-character debounce firing AND browser autocomplete
   * producing a fill followed by a credential step on the same field.
   */
  private deduplicateSteps(steps: ExtensionStep[]): ExtensionStep[] {
    const result: ExtensionStep[] = [];
    for (let i = 0; i < steps.length; i++) {
      const curr = steps[i];
      const next = steps[i + 1];

      const currIsFillLike =
        curr.action === "fill" ||
        curr.action === "select" ||
        (curr.isCredential && curr.value === "{{credential:PENDING}}");

      const nextIsSameFieldFill =
        next &&
        next.selector === curr.selector &&
        (next.action === "fill" ||
          next.action === "select" ||
          (next.isCredential && next.value === "{{credential:PENDING}}"));

      if (currIsFillLike && nextIsSameFieldFill) {
        // Skip this intermediate step; the next one is more recent/complete
        console.log(
          `[ExtensionRecorder] Deduplicating ${curr.action} on ${curr.selector} (keeping next step)`
        );
        continue;
      }

      result.push(curr);
    }
    return result;
  }

  /**
   * Convert buffered extension steps into FlowStepDefinitions.
   *
   * Credential handling:
   * - If a credentialId maps to BOTH a username selector and a password selector
   *   (same credentialId, different credentialFields), the two placeholder steps
   *   are replaced with a single use_credentials step.
   * - If a credentialId maps to only one field, the placeholder fill step gets the
   *   credentialId attached.
   */
  convertToFlowSteps(
    credentialMappings: ExtensionCredentialMapping[]
  ): FlowStepDefinition[] {
    if (!this.session) throw new Error("No active extension recording session");

    // FIX: Deduplicate consecutive fills on the same selector before converting
    const steps = this.deduplicateSteps(this.session.steps);

    const mappingBySelector = new Map<string, ExtensionCredentialMapping>(
      credentialMappings.map((m) => [m.stepSelector, m])
    );

    // Identify username+password pairs by credentialId
    const usernameSelectorByCredId = new Map<string, string>();
    const passwordSelectorByCredId = new Map<string, string>();
    for (const m of credentialMappings) {
      if (m.credentialField === "usernameValue") usernameSelectorByCredId.set(m.credentialId, m.stepSelector);
      if (m.credentialField === "passwordValue") passwordSelectorByCredId.set(m.credentialId, m.stepSelector);
    }

    // Build pairs: credIds that have both username AND password selectors → use_credentials
    const pairByCredId = new Map<string, { usernameSelector: string; passwordSelector: string }>();
    const mergedSelectors = new Set<string>();
    for (const credId of Array.from(usernameSelectorByCredId.keys())) {
      if (passwordSelectorByCredId.has(credId)) {
        const us = usernameSelectorByCredId.get(credId)!;
        const ps = passwordSelectorByCredId.get(credId)!;
        pairByCredId.set(credId, { usernameSelector: us, passwordSelector: ps });
        mergedSelectors.add(us);
        mergedSelectors.add(ps);
      }
    }

    const result: FlowStepDefinition[] = [];
    const insertedPairs = new Set<string>();

    for (const extStep of steps) {
      const isPlaceholder =
        extStep.isCredential && extStep.value === "{{credential:PENDING}}";

      if (isPlaceholder && mergedSelectors.has(extStep.selector)) {
        // This placeholder belongs to a username+password pair
        const mapping = mappingBySelector.get(extStep.selector);
        if (mapping) {
          const credId = mapping.credentialId;
          if (pairByCredId.has(credId) && !insertedPairs.has(credId)) {
            const pair = pairByCredId.get(credId)!;
            result.push({
              id: `step_${this.stepCounter++}`,
              action: "use_credentials",
              credentialId: credId,
              usernameSelector: pair.usernameSelector,
              passwordSelector: pair.passwordSelector,
              timeout: 10000,
            });
            insertedPairs.add(credId);
          }
          // Second placeholder for the same pair → already inserted, skip
        }
        continue;
      }

      // Skip scroll — no direct Playwright equivalent
      if (extStep.action === "scroll") continue;

      // Skip observation-only metadata steps — they inform smart timeout calculations
      // but do not correspond to Playwright actions
      if (
        extStep.action === "page_load_observed" ||
        extStep.action === "user_wait_observed"
      ) {
        console.log(`[ExtensionRecorder] Skipping metadata step: ${extStep.action}`);
        continue;
      }

      const mappedAction = ACTION_MAP[extStep.action];
      if (!mappedAction) {
        console.warn(`[ExtensionRecorder] Unknown action '${extStep.action}' — skipping`);
        continue;
      }

      const step: FlowStepDefinition = {
        id: `step_${this.stepCounter++}`,
        action: mappedAction,
        timeout: extStep.action === "goto" ? 30000 : 10000,
      };

      if (extStep.selector) step.selector = extStep.selector;
      if (extStep.url) step.url = extStep.url;

      if (mappedAction === "press") {
        // For press actions the key name IS the value
        step.value = extStep.key ?? extStep.value ?? undefined;
      } else if (isPlaceholder) {
        // Individual credential (no username+password pair) — attach credentialId
        const mapping = mappingBySelector.get(extStep.selector);
        if (mapping) {
          step.credentialId = mapping.credentialId;
          step.value = "***";
        }
      } else if (extStep.value !== null && extStep.value !== undefined) {
        step.value = extStep.value;
      }

      result.push(step);
    }

    return result;
  }

  cancelSession(): void {
    if (this.session) {
      console.log("[ExtensionRecorder] Session cancelled:", this.session.id);
    }
    this.session = null;
    this.stepCounter = 0;
  }
}

export const extensionRecorder = new ExtensionRecorder();
