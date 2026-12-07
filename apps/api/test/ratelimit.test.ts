import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { createLimiter, rateLimit, clientIp } from "../src/ratelimit.js";

describe("createLimiter", () => {
  it("allows up to the limit, then reports when to retry", () => {
    let t = 0;
    const check = createLimiter({ limit: 3, windowMs: 10_000 }, () => t);
    expect(check("a").ok).toBe(true);
    t = 1000; expect(check("a").ok).toBe(true);
    t = 2000; expect(check("a").ok).toBe(true);
    t = 3000;
    expect(check("a")).toEqual({ ok: false, retryAfter: 7 }); // first hit expires at 10 s
  });

  it("frees capacity as old hits leave the window", () => {
    let t = 0;
    const check = createLimiter({ limit: 2, windowMs: 1000 }, () => t);
    check("a"); check("a");
    expect(check("a").ok).toBe(false);
    t = 1000; // both earlier hits are now outside the window
    expect(check("a").ok).toBe(true);
  });

  it("does not count rejected requests against the caller", () => {
    let t = 0;
    const check = createLimiter({ limit: 1, windowMs: 1000 }, () => t);
    check("a");
    for (t = 100; t < 900; t += 100) expect(check("a").ok).toBe(false);
    t = 1000; // only the one accepted hit counts, so the window has cleared
    expect(check("a").ok).toBe(true);
  });

  it("never reports a retry time below one second", () => {
    let t = 0;
    const check = createLimiter({ limit: 1, windowMs: 1000 }, () => t);
    check("a");
    t = 999;
    expect(check("a")).toEqual({ ok: false, retryAfter: 1 });
  });

  it("tracks keys separately", () => {
    const check = createLimiter({ limit: 1, windowMs: 1000 });
    expect(check("a").ok).toBe(true);
    expect(check("b").ok).toBe(true);
    expect(check("a").ok).toBe(false);
  });

  it("is off when the limit is 0", () => {
    const check = createLimiter({ limit: 0, windowMs: 1000 });
    for (let i = 0; i < 100; i++) expect(check("a").ok).toBe(true);
  });
});

describe("rateLimit middleware", () => {
  it("answers 429 with Retry-After", async () => {
    const app = new Hono();
    app.get("/x", rateLimit(createLimiter({ limit: 1, windowMs: 5000 }), () => "k"), (c) => c.text("ok"));
    expect((await app.request("/x")).status).toBe(200);
    const res = await app.request("/x");
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
  });
});

describe("clientIp", () => {
  const ip = async (headers: Record<string, string>, trust: boolean) => {
    const app = new Hono();
    app.get("/", (c) => c.text(clientIp(c, trust)));
    return (await app.request("/", { headers })).text();
  };
  it("ignores X-Forwarded-For unless the proxy is trusted", async () => {
    expect(await ip({ "X-Forwarded-For": "9.9.9.9" }, false)).toBe("unknown");
    expect(await ip({ "X-Forwarded-For": "9.9.9.9, 10.0.0.1" }, true)).toBe("10.0.0.1");
  });

  it("uses the address the proxy appended, so an invented one can't dodge the limit", async () => {
    expect(await ip({ "X-Forwarded-For": "1.1.1.1, 2.2.2.2, 203.0.113.7" }, true)).toBe("203.0.113.7");
    expect(await ip({ "X-Forwarded-For": "203.0.113.7" }, true)).toBe("203.0.113.7");
  });
});
