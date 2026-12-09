import { describe, expect, it, vi } from "vitest";
import { backoffMs, retryOnRateLimit } from "./retry.js";

describe("backoffMs", () => {
  it("doubles, up to a cap", () => {
    expect([1, 2, 3].map((n) => backoffMs(n, undefined, 500, 8000))).toEqual([500, 1000, 2000]);
    expect(backoffMs(10, undefined, 500, 8000)).toBe(8000);
  });
  it("prefers Retry-After, within the cap", () => {
    expect(backoffMs(1, "2")).toBe(2000);
    expect(backoffMs(1, "600", 500, 8000)).toBe(8000);
    expect(backoffMs(1, "soon")).toBe(500);
  });
});

/** A fake client whose first `fail` requests answer 429, then succeed. */
function fake(fail: number, status = 429) {
  let handler: (e: any) => unknown = (e) => { throw e; };
  let calls = 0;
  const http = {
    interceptors: { response: { use: (_: undefined, h: (e: any) => unknown) => void (handler = h) } },
    request: vi.fn(async (config: any) => {
      calls++;
      if (calls <= fail) {
        try { return await handler({ config, response: { status, headers: { "retry-after": "1" } } }); } catch (e) { throw e; }
      }
      return "ok";
    }),
  };
  return { http, start: () => http.request({}) , calls: () => calls };
}

describe("retryOnRateLimit", () => {
  it("retries a 429 and then succeeds", async () => {
    const sleep = vi.fn(async () => {});
    const f = fake(2);
    retryOnRateLimit(f.http, { retries: 3, sleep });
    await expect(f.start()).resolves.toBe("ok");
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(1000);
  });
  it("gives up after the allowed retries", async () => {
    const f = fake(10);
    retryOnRateLimit(f.http, { retries: 2, sleep: async () => {} });
    await expect(f.start()).rejects.toMatchObject({ response: { status: 429 } });
  });
  it("does not retry other errors", async () => {
    const sleep = vi.fn(async () => {});
    const f = fake(5, 503);
    retryOnRateLimit(f.http, { retries: 3, sleep });
    await expect(f.start()).rejects.toMatchObject({ response: { status: 503 } });
    expect(sleep).not.toHaveBeenCalled();
  });
  it("installs nothing when retries is 0", () => {
    const f = fake(0);
    const use = vi.spyOn(f.http.interceptors.response, "use");
    retryOnRateLimit(f.http, { retries: 0 });
    expect(use).not.toHaveBeenCalled();
  });
});
