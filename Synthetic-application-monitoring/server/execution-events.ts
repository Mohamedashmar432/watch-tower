import { EventEmitter } from "events";

export interface StepProgressEvent {
  type: "step_start" | "step_done" | "execution_done";
  executionId: string;
  stepIndex?: number;
  action?: string;
  selector?: string;
  url?: string;
  status?: "success" | "failed";
  responseTime?: number;
  error?: string | null;
  totalSteps?: number;
}

class ExecutionProgressEmitter extends EventEmitter {}
export const executionProgressEmitter = new ExecutionProgressEmitter();
executionProgressEmitter.setMaxListeners(200);

// Per-execution event cache — allows SSE clients to replay missed events on connect
const progressCache = new Map<string, StepProgressEvent[]>();

export function recordProgress(event: StepProgressEvent): void {
  const history = progressCache.get(event.executionId) ?? [];
  history.push(event);
  progressCache.set(event.executionId, history);
  executionProgressEmitter.emit(`progress:${event.executionId}`, event);
  // Cleanup 2 minutes after execution ends (avoids memory leak)
  if (event.type === "execution_done") {
    setTimeout(() => progressCache.delete(event.executionId), 2 * 60 * 1000);
  }
}

export function getProgressHistory(executionId: string): StepProgressEvent[] {
  return progressCache.get(executionId) ?? [];
}
