/**
 * jobTracker.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * In-memory ring-buffer that records every job lifecycle event the worker
 * processes.  Used exclusively by the status page — no persistence needed.
 *
 * Events stored per job:
 *   • queued     – job received from control plane
 *   • running    – execution started
 *   • success    – execution completed successfully
 *   • failed     – execution failed or timed out
 *
 * Keeps the last MAX_HISTORY completed jobs and the live running-job set.
 */

export type JobEventStatus = 'queued' | 'running' | 'success' | 'failed' | 'timeout';

export interface TrackedJob {
  jobId:      string;
  flowId:     string;
  flowName:   string;
  status:     JobEventStatus;
  queuedAt:   Date;
  startedAt:  Date | null;
  finishedAt: Date | null;
  /** Duration of execution phase in ms (excludes queue wait) */
  durationMs: number | null;
  errorMessage: string | null;
  stepCount:  number | null;
}

const MAX_HISTORY = 50;   // max completed jobs kept in memory

class JobTracker {
  /** Jobs currently queued or running (keyed by jobId) */
  private active = new Map<string, TrackedJob>();

  /** Circular history of completed jobs, newest first */
  private history: TrackedJob[] = [];

  /** Lifetime counters */
  private totalQueued   = 0;
  private totalSuccess  = 0;
  private totalFailed   = 0;
  private totalTimeout  = 0;

  // ── Lifecycle hooks ──────────────────────────────────────────────────────

  /** Call when a job is accepted from the control plane */
  onJobQueued(jobId: string, flowId: string, flowName: string): void {
    this.totalQueued++;
    const job: TrackedJob = {
      jobId,
      flowId,
      flowName,
      status:      'queued',
      queuedAt:    new Date(),
      startedAt:   null,
      finishedAt:  null,
      durationMs:  null,
      errorMessage: null,
      stepCount:   null,
    };
    this.active.set(jobId, job);
  }

  /** Call when execution begins */
  onJobStarted(jobId: string): void {
    const job = this.active.get(jobId);
    if (!job) return;
    job.status    = 'running';
    job.startedAt = new Date();
  }

  /** Call on successful completion */
  onJobSuccess(jobId: string, stepCount?: number): void {
    const job = this.active.get(jobId);
    if (!job) return;
    job.status     = 'success';
    job.finishedAt = new Date();
    job.durationMs = job.startedAt ? job.finishedAt.getTime() - job.startedAt.getTime() : null;
    job.stepCount  = stepCount ?? null;
    this.totalSuccess++;
    this._archive(jobId, job);
  }

  /** Call on failure */
  onJobFailed(jobId: string, errorMessage?: string): void {
    const job = this.active.get(jobId);
    if (!job) return;
    job.status       = 'failed';
    job.finishedAt   = new Date();
    job.durationMs   = job.startedAt ? job.finishedAt.getTime() - job.startedAt.getTime() : null;
    job.errorMessage = errorMessage ?? null;
    this.totalFailed++;
    this._archive(jobId, job);
  }

  /** Call on timeout */
  onJobTimeout(jobId: string): void {
    const job = this.active.get(jobId);
    if (!job) return;
    job.status     = 'timeout';
    job.finishedAt = new Date();
    job.durationMs = job.startedAt ? job.finishedAt.getTime() - job.startedAt.getTime() : null;
    this.totalTimeout++;
    this._archive(jobId, job);
  }

  // ── Queries ──────────────────────────────────────────────────────────────

  getActive(): TrackedJob[] {
    return Array.from(this.active.values());
  }

  getQueued(): TrackedJob[] {
    return Array.from(this.active.values()).filter((j) => j.status === 'queued');
  }

  getRunning(): TrackedJob[] {
    return Array.from(this.active.values()).filter((j) => j.status === 'running');
  }

  getHistory(): TrackedJob[] {
    return [...this.history];
  }

  getCounters() {
    return {
      queued:   this.getQueued().length,
      running:  this.getRunning().length,
      totalQueued:  this.totalQueued,
      totalSuccess: this.totalSuccess,
      totalFailed:  this.totalFailed,
      totalTimeout: this.totalTimeout,
    };
  }

  // ── Internal ─────────────────────────────────────────────────────────────

  private _archive(jobId: string, job: TrackedJob): void {
    this.active.delete(jobId);
    this.history.unshift(job);
    if (this.history.length > MAX_HISTORY) {
      this.history.length = MAX_HISTORY;
    }
  }
}

export const jobTracker = new JobTracker();
