import http from "node:http";
import https from "node:https";
import { URL } from "node:url";

export interface HttpOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface HttpResponse {
  status: number;
  body: string;
  json<T = unknown>(): T;
}

// ─── Core request ─────────────────────────────────────────────────────────────

export function request(url: string, opts: HttpOptions = {}): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === "https:" ? https : http;
    const bodyBuf = opts.body ? Buffer.from(opts.body, "utf8") : null;

    const req = (mod as typeof https).request(
      {
        hostname: u.hostname,
        port: u.port || (u.protocol === "https:" ? 443 : 80),
        path: u.pathname + u.search,
        method: opts.method ?? "GET",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "synthmon-watcher/0.1.0",
          ...(bodyBuf ? { "Content-Length": String(bodyBuf.byteLength) } : {}),
          ...(opts.headers ?? {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf8");
          resolve({
            status: res.statusCode ?? 0,
            body,
            json<T>() { return JSON.parse(body) as T; },
          });
        });
      }
    );

    req.on("error", reject);
    if (opts.timeoutMs) req.setTimeout(opts.timeoutMs, () => { req.destroy(); reject(new Error("Request timed out")); });
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

// ─── Retry with exponential backoff ──────────────────────────────────────────

export async function requestWithRetry(
  url: string,
  opts: HttpOptions = {},
  maxRetries = 3,
  baseDelayMs = 500
): Promise<HttpResponse> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await request(url, { ...opts, timeoutMs: opts.timeoutMs ?? 10_000 });
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries) {
        await sleep(baseDelayMs * Math.pow(2, attempt));
      }
    }
  }
  throw lastErr;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

// ─── JSON POST convenience ────────────────────────────────────────────────────

export async function post<T = unknown>(
  url: string,
  body: unknown,
  headers?: Record<string, string>,
  timeoutMs?: number
): Promise<T> {
  const res = await requestWithRetry(url, {
    method: "POST",
    body: JSON.stringify(body),
    headers,
    timeoutMs,
  });
  if (res.status >= 400) {
    let msg = `HTTP ${res.status}`;
    try { msg = (JSON.parse(res.body) as any).error ?? msg; } catch {}
    throw new Error(msg);
  }
  return res.json<T>();
}

export async function get<T = unknown>(
  url: string,
  headers?: Record<string, string>
): Promise<T> {
  const res = await requestWithRetry(url, { method: "GET", headers });
  if (res.status >= 400) {
    let msg = `HTTP ${res.status}`;
    try { msg = (JSON.parse(res.body) as any).error ?? msg; } catch {}
    throw new Error(msg);
  }
  return res.json<T>();
}

export async function patch<T = unknown>(
  url: string,
  body: unknown,
  headers?: Record<string, string>
): Promise<T> {
  const res = await requestWithRetry(url, {
    method: "PATCH",
    body: JSON.stringify(body),
    headers,
  });
  if (res.status >= 400) {
    let msg = `HTTP ${res.status}`;
    try { msg = (JSON.parse(res.body) as any).error ?? msg; } catch {}
    throw new Error(msg);
  }
  return res.json<T>();
}
