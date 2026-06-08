/**
 * Recommendations engine — analyses recent execution history for a flow and
 * returns actionable insights grouped by severity.
 *
 * Results are cached for 5 minutes per flow to avoid hammering the database
 * on every dashboard page load.
 */

import { storage } from "./storage";

export interface Recommendation {
  type: "slow_page" | "tight_timeout" | "heavy_page" | "flaky_step" | "improving_trend";
  severity: "critical" | "warning" | "info";
  title: string;
  description: string;
  stepId?: string;
  stepAction?: string;
  metric?: number;
  unit?: string;
}

// ─── 5-minute in-memory cache per flow ───────────────────────────────────────

interface CacheEntry {
  recs: Recommendation[];
  generatedAt: number;
}

const cache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 5 * 60 * 1000;

// ─── Main entry point ─────────────────────────────────────────────────────────

export async function generateRecommendations(flowId: string): Promise<Recommendation[]> {
  const cached = cache.get(flowId);
  if (cached && Date.now() - cached.generatedAt < CACHE_TTL_MS) {
    return cached.recs;
  }

  const recs: Recommendation[] = [];

  try {
    const [flow, analytics, allExecutions] = await Promise.all([
      storage.getFlow(flowId),
      storage.getFlowAnalytics(flowId),
      storage.getExecutions(flowId),
    ]);

    if (!flow || !analytics) {
      return [];
    }

    const recentExecs = allExecutions
      .filter((e) => e.status === "success" || e.status === "failed")
      .slice(0, 10);

    if (recentExecs.length < 2) {
      return []; // Not enough data to generate meaningful recommendations
    }

    // Load step results for the 5 most recent executions in parallel
    const stepResultsByExec = await Promise.all(
      recentExecs.slice(0, 5).map((e) => storage.getStepResults(e.id))
    );
    const allStepResults = stepResultsByExec.flat();

    // ── 1. Slow page ──────────────────────────────────────────────────────────
    const avgDuration = analytics.averageDuration || 0;
    if (avgDuration > 8000) {
      recs.push({
        type: "slow_page",
        severity: "critical",
        title: "Very slow average execution time",
        description:
          `Average execution is ${Math.round(avgDuration)}ms — well above the 8 s threshold. ` +
          `Investigate the slowest steps and consider reducing scope or parallelising checks.`,
        metric: Math.round(avgDuration),
        unit: "ms",
      });
    } else if (avgDuration > 3000) {
      recs.push({
        type: "slow_page",
        severity: "warning",
        title: "Slow average execution time",
        description:
          `Average execution is ${Math.round(avgDuration)}ms. Steps over 3 s can indicate ` +
          `slow page loads or network latency.`,
        metric: Math.round(avgDuration),
        unit: "ms",
      });
    }

    // ── 2. Heavy page (>150 network resources in a step) ─────────────────────
    let maxResourceCount = 0;
    for (const result of allStepResults) {
      if (Array.isArray(result.assets) && result.assets.length > maxResourceCount) {
        maxResourceCount = result.assets.length;
      }
    }
    if (maxResourceCount > 150) {
      recs.push({
        type: "heavy_page",
        severity: "warning",
        title: "Heavy page detected",
        description:
          `One or more steps recorded ${maxResourceCount} network resources. Heavy pages are ` +
          `prone to flaky timeouts and inflate execution times. Consider lazy-loading assets or ` +
          `reducing third-party scripts.`,
        metric: maxResourceCount,
        unit: "resources",
      });
    }

    // ── 3. Flaky step (≥30 % failure rate, minimum 3 data points) ─────────────
    const stepFailCounts = new Map<
      number,
      { total: number; failed: number; action: string }
    >();
    for (const result of allStepResults) {
      if (result.stepIndex == null) continue;
      const entry = stepFailCounts.get(result.stepIndex) ?? {
        total: 0,
        failed: 0,
        action: result.action,
      };
      entry.total++;
      if (result.status === "failed") entry.failed++;
      stepFailCounts.set(result.stepIndex, entry);
    }
    const flowSteps = flow.steps as Array<{
      id: string;
      action: string;
      selector?: string;
      timeout?: number;
    }>;
    for (const [stepIndex, counts] of Array.from(stepFailCounts.entries())) {
      if (counts.total < 3) continue;
      const failureRate = counts.failed / counts.total;
      if (failureRate >= 0.3) {
        const stepDef = flowSteps[stepIndex];
        recs.push({
          type: "flaky_step",
          severity: failureRate >= 0.5 ? "critical" : "warning",
          title: `Flaky step: ${counts.action} at index ${stepIndex + 1}`,
          description:
            `Step ${stepIndex + 1} (${counts.action}` +
            `${stepDef?.selector ? ` on \`${stepDef.selector}\`` : ""}) ` +
            `failed ${Math.round(failureRate * 100)}% of the time across ${counts.total} executions. ` +
            `Consider adding a waitForSelector before this step or using a more stable selector.`,
          stepId: stepDef?.id,
          stepAction: counts.action,
          metric: Math.round(failureRate * 100),
          unit: "% failure rate",
        });
      }
    }

    // ── 4. Tight timeout (configured timeout < avgSuccessTime × 1.5) ──────────
    const stepAvgTimes = new Map<number, number[]>();
    for (const result of allStepResults) {
      if (result.stepIndex == null || result.responseTime == null) continue;
      if (result.status !== "success") continue; // baseline from successful runs only
      const times = stepAvgTimes.get(result.stepIndex) ?? [];
      times.push(result.responseTime);
      stepAvgTimes.set(result.stepIndex, times);
    }
    for (const [stepIndex, times] of Array.from(stepAvgTimes.entries())) {
      if (times.length < 3) continue;
      const avg = times.reduce((a, b) => a + b, 0) / times.length;
      const stepDef = flowSteps[stepIndex];
      if (!stepDef) continue;
      const configuredTimeout = stepDef.timeout || 10000;
      if (configuredTimeout < avg * 1.5) {
        recs.push({
          type: "tight_timeout",
          severity: "warning",
          title: `Tight timeout on step ${stepIndex + 1}`,
          description:
            `Step ${stepIndex + 1} (${stepDef.action}` +
            `${stepDef.selector ? ` on \`${stepDef.selector}\`` : ""}) ` +
            `has a ${configuredTimeout}ms timeout but averages ${Math.round(avg)}ms. ` +
            `Recommended minimum: ${Math.round(avg * 2)}ms.`,
          stepId: stepDef.id,
          stepAction: stepDef.action,
          metric: Math.round(avg),
          unit: "ms avg",
        });
      }
    }

    // ── 5. Improving trend (last 5 runs ≥15% faster than previous 5) ─────────
    const trends = analytics.responseTimeTrends || [];
    if (trends.length >= 6) {
      const recent = trends.slice(-5).map((t) => t.averageDuration);
      const older = trends.slice(-10, -5).map((t) => t.averageDuration);
      if (older.length >= 3) {
        const recentAvg = recent.reduce((a, b) => a + b, 0) / recent.length;
        const olderAvg = older.reduce((a, b) => a + b, 0) / older.length;
        const improvementPct = ((olderAvg - recentAvg) / olderAvg) * 100;
        if (improvementPct >= 15) {
          recs.push({
            type: "improving_trend",
            severity: "info",
            title: "Performance improving",
            description:
              `Execution time improved by ${Math.round(improvementPct)}% over the last 5 runs ` +
              `(~${Math.round(olderAvg)}ms → ~${Math.round(recentAvg)}ms).`,
            metric: Math.round(improvementPct),
            unit: "% faster",
          });
        }
      }
    }
  } catch (err) {
    console.error("[Recommendations] Failed to generate recommendations:", err);
    return [];
  }

  // Sort critical → warning → info
  const severityOrder: Record<Recommendation["severity"], number> = {
    critical: 0,
    warning: 1,
    info: 2,
  };
  recs.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  cache.set(flowId, { recs, generatedAt: Date.now() });
  return recs;
}

/** Call after a new execution completes to bust the cache for that flow. */
export function invalidateRecommendationsCache(flowId: string): void {
  cache.delete(flowId);
}
