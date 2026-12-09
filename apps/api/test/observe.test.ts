import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import { createApp } from "../src/app.js";
import { openDb, type Db } from "../src/db.js";
import { jsonLogger, Metrics, type Logger } from "../src/observe.js";
import { issueToken, type AuthConfig } from "../src/auth.js";

const auth: AuthConfig = { serverKeypair: Keypair.random(), networkPassphrase: Networks.TESTNET, homeDomain: "api.test", tokenSecret: "s".repeat(32), tokenTtl: 3600 };
let db: Db;
beforeAll(async () => { db = await openDb(); });
afterAll(() => db.close());

function setup(over: Partial<Parameters<typeof createApp>[0]> = {}) {
  const lines: { level: string; message: string; [k: string]: unknown }[] = [];
  const logger: Logger = jsonLogger((l) => lines.push(JSON.parse(l)));
  const app = createApp({ db, chain: { getEscrow: async () => null }, auth, contractId: "C1", allowedOrigins: [], logger, ...over });
  return { app, lines };
}

describe("request ids", () => {
  it("gives every response an id, and a different one each time", async () => {
    const { app } = setup();
    const a = (await app.request("/health")).headers.get("X-Request-Id");
    const b = (await app.request("/health")).headers.get("X-Request-Id");
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
    expect(a).not.toBe(b);
  });
  it("keeps a safe id the caller sent, and replaces an unsafe one", async () => {
    const { app } = setup();
    expect((await app.request("/health", { headers: { "X-Request-Id": "trace-abc12345" } })).headers.get("X-Request-Id")).toBe("trace-abc12345");
    const bad = (await app.request("/health", { headers: { "X-Request-Id": 'bad id; {"level":"error"}' } })).headers.get("X-Request-Id");
    expect(bad).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("structured logs", () => {
  it("logs one JSON line per request, with the route pattern and not the raw URL", async () => {
    const { app, lines } = setup();
    const res = await app.request("/escrows/123/documents?account=GSECRET");
    const id = res.headers.get("X-Request-Id");
    const line = lines.find((l) => l.message === "request")!;
    expect(line).toMatchObject({ level: "info", requestId: id, method: "GET", route: "/escrows/:id/documents", status: 401 });
    expect(typeof line.ms).toBe("number");
    expect(JSON.stringify(line)).not.toMatch(/123|GSECRET/);
  });
  it("logs an unknown path as unmatched, so scanners can't create endless routes", async () => {
    const { app, lines } = setup();
    await app.request("/wp-admin/setup.php");
    expect(lines.find((l) => l.message === "request")).toMatchObject({ route: "unmatched", status: 404 });
  });
  it("logs a failure with its request id, and tells the caller nothing about it", async () => {
    const broken: Db = { query: async () => { throw new Error("db password=hunter2"); }, exec: async () => {}, close: async () => {} };
    const { app, lines } = setup({ db: broken });
    const token = issueToken(auth, Keypair.random().publicKey(), "sid-for-test");
    const res = await app.request("/escrows/1/documents", { headers: { Authorization: `Bearer ${token}` } });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Internal error" });
    const id = res.headers.get("X-Request-Id");
    const failure = lines.find((l) => l.message === "unhandled error")!;
    expect(failure).toMatchObject({ level: "error", requestId: id, error: "db password=hunter2" });
    expect(lines.find((l) => l.message === "request")).toMatchObject({ level: "error", status: 500, requestId: id });
  });
});

describe("metrics", () => {
  it("is not served unless a token is configured", async () => {
    const { app } = setup();
    expect((await app.request("/metrics")).status).toBe(404);
  });
  it("needs the token", async () => {
    const { app } = setup({ metricsToken: "right-token" });
    expect((await app.request("/metrics")).status).toBe(401);
    expect((await app.request("/metrics", { headers: { Authorization: "Bearer wrong-token" } })).status).toBe(401);
    expect((await app.request("/metrics", { headers: { Authorization: "Bearer right-token" } })).status).toBe(200);
  });
  it("counts requests by route and status, and times them", async () => {
    const { app } = setup({ metricsToken: "t" });
    await app.request("/health");
    await app.request("/health");
    await app.request("/nope");
    const text = await (await app.request("/metrics", { headers: { Authorization: "Bearer t" } })).text();
    expect(text).toContain('trevlora_http_requests_total{method="GET",route="/health",status="200"} 2');
    expect(text).toContain('trevlora_http_requests_total{method="GET",route="unmatched",status="404"} 1');
    expect(text).toMatch(/trevlora_http_request_duration_seconds_count\{route="\/health"\} 2/);
    expect(text).toMatch(/trevlora_http_request_duration_seconds_bucket\{route="\/health",le="\+Inf"\} 2/);
  });
  it("counts rate limit hits by limiter", async () => {
    const { app } = setup({ metricsToken: "t", authLimit: { limit: 1, windowMs: 60_000 } });
    const acct = Keypair.random().publicKey();
    await app.request(`/auth/challenge?account=${acct}`);
    expect((await app.request(`/auth/challenge?account=${acct}`)).status).toBe(429);
    const text = await (await app.request("/metrics", { headers: { Authorization: "Bearer t" } })).text();
    expect(text).toContain('trevlora_rate_limit_hits_total{limiter="auth"} 1');
  });
});

describe("Metrics.render", () => {
  it("escapes label values", () => {
    const m = new Metrics();
    m.request("GET", 'a"b\\c', 200, 0.01);
    expect(m.render()).toContain('route="a\\"b\\\\c"');
  });
});
