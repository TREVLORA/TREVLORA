import type { Context, MiddlewareHandler } from "hono";
import { getConnInfo } from "@hono/node-server/conninfo";

export interface RateLimit {
  /** Requests allowed per window. 0 turns the limit off. */
  limit: number;
  windowMs: number;
}

/**
 * In-memory sliding-window limiter. State lives in this process, so with several
 * instances each one enforces its own limit.
 */
export function createLimiter({ limit, windowMs }: RateLimit, now: () => number = Date.now) {
  const hits = new Map<string, number[]>();
  let lastSweep = now();

  return function check(key: string): { ok: true } | { ok: false; retryAfter: number } {
    if (limit <= 0) return { ok: true };
    const t = now();
    // Drop idle keys now and then so the map can't grow without bound.
    if (t - lastSweep > windowMs) {
      for (const [k, list] of hits) if (list[list.length - 1]! <= t - windowMs) hits.delete(k);
      lastSweep = t;
    }
    const recent = (hits.get(key) ?? []).filter((h) => h > t - windowMs);
    if (recent.length >= limit) {
      hits.set(key, recent);
      return { ok: false, retryAfter: Math.max(1, Math.ceil((recent[0]! + windowMs - t) / 1000)) };
    }
    recent.push(t);
    hits.set(key, recent);
    return { ok: true };
  };
}

/**
 * The caller's address. Forwarding headers are believed only when `trustProxy` is set.
 * A proxy appends the address it saw to the end of `X-Forwarded-For`, while everything
 * before it is whatever the caller sent. So the last entry is the one to trust, and
 * reading the first would let a caller dodge the limit by inventing addresses.
 */
export function clientIp(c: Context, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = c.req.header("X-Forwarded-For")?.split(",").at(-1)?.trim();
    if (forwarded) return forwarded;
  }
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "unknown"; // no socket, e.g. in tests
  }
}

export function rateLimit(
  check: ReturnType<typeof createLimiter>,
  keyOf: (c: Context) => string,
  onLimited: () => void = () => {},
): MiddlewareHandler {
  return async (c, next) => {
    const result = check(keyOf(c));
    if (!result.ok) {
      onLimited();
      c.header("Retry-After", String(result.retryAfter));
      return c.json({ error: "Too many requests. Try again later." }, 429);
    }
    await next();
  };
}
