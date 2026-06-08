# Worker Screenshot Investigation Report

## Root Cause Summary

Screenshots taken by the worker **never appear** in Recent Executions because of **5 bugs**
spanning the worker → server → database → frontend pipeline.

---

## Bug 1 — Worker only captures screenshots on explicit `screenshot` steps (flowExecutor.ts)

**File:** `worker/src/services/flowExecutor.ts`

**Problem:**  
The main server runner (`runner.ts`) captures a screenshot **after every single step** automatically.  
The worker only captures a screenshot when the step action is literally `"screenshot"`.  
Regular flows have `goto`, `click`, `fill` steps — none of those ever produce a screenshot on the worker.

```ts
// worker flowExecutor.ts — screenshot only happens for action === 'screenshot'
case 'screenshot':
  const screenshotResult = await executeScreenshot(...);
  screenshotName = screenshotResult.name;
  screenshotData = screenshotResult.data;
  break;
// goto, click, fill → screenshotData stays undefined
```

**Fix:** Capture a screenshot at the end of every step (after the action succeeds or fails),
exactly like `runner.ts` does.

---

## Bug 2 — Screenshot upload is a separate request that is never linked back to the StepResult (worker-routes.ts)

**File:** `server/worker-routes.ts` — `POST /worker/upload` and `POST /worker/result`

**Problem:**  
The worker uploads screenshots via `POST /worker/upload`, which stores them in Azure Blob and
returns a signed URL. But `POST /worker/result` — which creates the `StepResult` records — is
called **independently** and has **no knowledge** of the upload URL or blob key.

The `StepResult` rows created by write-back in `POST /worker/result` always set:
```ts
screenshotPath: sr.screenshot_name ?? null,   // just the filename string, not a real path
screenshotMetadata: null,                      // always null — blob key is never stored
```

So even if the upload succeeded, the `StepResult` has no reference to the image.

**Fix:** Include screenshot metadata **inline in the step_results payload** — the worker should
embed the blob key/URL in the step result object rather than making a separate upload call.
The server's write-back then reads `sr.screenshot_key` and stores it as `screenshotMetadata`.

---

## Bug 3 — `screenshotPath` from worker is a raw name, not a server-accessible path (worker-routes.ts write-back)

**File:** `server/worker-routes.ts` lines ~290–310 (write-back block)

**Problem:**  
```ts
screenshotPath: sr.screenshot_name ?? null,
```
`sr.screenshot_name` is a value like `"exec_abc123_screenshot_1234567890"` — a name the worker
chose locally. The server's `ScreenshotImage` component tries to load it via
`GET /api/screenshots/<filename>`, which looks in the local `screenshots/` directory.
That file doesn't exist on the server — it was captured on the worker machine.

**Fix:** Set `screenshotPath` to `null` for worker executions (there is no local file).
Store the Azure Blob key in `screenshotMetadata` so the signed-URL pathway is used instead.

---

## Bug 4 — `getExecutionsWithResultsPaged` does not include `region` field (storage-mongodb.ts)

**File:** `server/storage-mongodb.ts` — `getExecutionsWithResultsPaged()`

**Problem:**  
The execution timeline uses `getExecutionsWithResultsPaged()` (paginated endpoint).
The returned execution objects are missing the `region` field:

```ts
executionsWithResults.push({
  id: execution._id, flowId: execution.flowId, ...
  // ❌ region: execution.region  ← never included
});
```

So the region badge and region filter in the timeline don't work for worker executions,
and `onViewExecution` passes an execution without `region` to the screenshot viewer.

**Fix:** Add `region: (execution as any).region ?? null` to both
`getExecutionsWithResultsPaged()` and `getExecutionsWithResults()`.

---

## Bug 5 — `ScreenshotImage` component has no fallback for worker screenshots without Azure Blob configured

**File:** `client/src/components/screenshot-image.tsx` (renders inside ScreenshotViewer)

**Problem:**  
When Azure Blob is not configured, `POST /worker/upload` returns:
```json
{ "success": true, "stored": false, "message": "Azure Blob Storage not configured — screenshot discarded" }
```
The screenshot is silently discarded. No `screenshotMetadata` is stored. No `screenshotPath` exists.
The viewer shows "No screenshot available" with no explanation.

**Fix (short-term):** Store the base64 screenshot data directly in the `StepResult.screenshotPath`
as a `data:image/png;base64,...` URI when Azure Blob is not configured.
This way screenshots always render regardless of cloud storage config.
