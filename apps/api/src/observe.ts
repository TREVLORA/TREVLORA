import { randomUUID } from "node:crypto";
import type { MiddlewareHandler } from "hono";

export type Level = "info" | "warn" | "error";
export type Logger = (level: Level, message: string, fields?: Record<string, unknown>) => void;

/** One JSON object per line on stdout, which log collectors (Render, Datadog, Loki) parse as fields. */
export function jsonLogger(write: (line: string) => void = (l) => process.stdout.write(l + "\n")): Logger {
  return (level, message, fields = {}) => write(JSON.stringify({ time: new Date().toISOString(), level, message, ...fields }));
}

export const silentLogger: Logger = () => {};

const BUCKETS = [0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

const esc = (v: string) => v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
const labels = (l: Record<string, string>) => `{${Object.entries(l).map(([k, v]) => `${k}="${esc(v)}"`).join(",")}}`;

/** In-memory counters in the Prometheus text format. Per process: it resets when the process restarts. */
export class Metrics {
  private requests = new Map<string, number>();
  private rateLimited = new Map<string, number>();
  private latency = new Map<string, { counts: number[]; sum: number; count: number }>();

  request(method: string, route: string, status: number, seconds: number): void {
    const key = JSON.stringify([method, route, String(status)]);
    this.requests.set(key, (this.requests.get(key) ?? 0) + 1);
    const lat = this.latency.get(route) ?? { counts: BUCKETS.map(() => 0), sum: 0, count: 0 };
    BUCKETS.forEach((b, i) => {
      if (seconds <= b) lat.counts[i]++;
    });
    lat.sum += seconds;
    lat.count++;
    this.latency.set(route, lat);
  }

  rateLimitHit(limiter: string): void {
    this.rateLimited.set(limiter, (this.rateLimited.get(limiter) ?? 0) + 1);
  }

  render(): string {
    const out: string[] = [];
    out.push("# HELP trevlora_http_requests_total Requests by method, route pattern and status.", "# TYPE trevlora_http_requests_total counter");
    for (const [key, n] of this.requests) {
      const [method, route, status] = JSON.parse(key) as string[];
      out.push(`trevlora_http_requests_total${labels({ method, route, status })} ${n}`);
    }
    out.push("# HELP trevlora_http_request_duration_seconds Request time by route pattern.", "# TYPE trevlora_http_request_duration_seconds histogram");
    for (const [route, lat] of this.latency) {
      BUCKETS.forEach((b, i) => out.push(`trevlora_http_request_duration_seconds_bucket${labels({ route, le: String(b) })} ${lat.counts[i]}`));
      out.push(`trevlora_http_request_duration_seconds_bucket${labels({ route, le: "+Inf" })} ${lat.count}`);
      out.push(`trevlora_http_request_duration_seconds_sum${labels({ route })} ${lat.sum}`);
      out.push(`trevlora_http_request_duration_seconds_count${labels({ route })} ${lat.count}`);
    }
    out.push("# HELP trevlora_rate_limit_hits_total Requests refused with 429, by limiter.", "# TYPE trevlora_rate_limit_hits_total counter");
    for (const [limiter, n] of this.rateLimited) out.push(`trevlora_rate_limit_hits_total${labels({ limiter })} ${n}`);
    return out.join("\n") + "\n";
  }
}

const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/;

/**
 * Give every request an id (the caller's `X-Request-Id` if it looks safe, else a new one), send it
 * back in the response, and record one log line and the metrics when it finishes. Logs carry the
 * route pattern, never the raw URL, so ids, accounts and query strings stay out of them.
 */
export function observe(logger: Logger, metrics: Metrics): MiddlewareHandler {
  return async (c, next) => {
    const given = c.req.header("X-Request-Id");
    const requestId = given && SAFE_ID.test(given) ? given : randomUUID();
    c.set("requestId", requestId);
    c.header("X-Request-Id", requestId);
    const started = performance.now();
    try {
      await next();
    } finally {
      const ms = performance.now() - started;
      // Middleware is registered for every method; the last handler that is not is the route itself.
      const route = c.req.matchedRoutes.filter((r) => r.method !== "ALL").at(-1)?.path ?? "unmatched";
      const status = c.res.status;
      metrics.request(c.req.method, route, status, ms / 1000);
      logger(status >= 500 ? "error" : "info", "request", { requestId, method: c.req.method, route, status, ms: Math.round(ms) });
    }
  };
}
