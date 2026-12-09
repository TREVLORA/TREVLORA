import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("refuses to start in production without a database and token secret", () => {
    expect(() => loadConfig({ NODE_ENV: "production" })).toThrow(/DATABASE_URL and TOKEN_SECRET/);
    expect(() => loadConfig({ NODE_ENV: "production", DATABASE_URL: "postgres://x" })).toThrow();
    expect(() => loadConfig({ NODE_ENV: "production", TOKEN_SECRET: "s" })).toThrow();
  });

  it("derives a stable sign-in key from TOKEN_SECRET", () => {
    const a = loadConfig({ TOKEN_SECRET: "one" }).auth.serverKeypair.publicKey();
    expect(loadConfig({ TOKEN_SECRET: "one" }).auth.serverKeypair.publicKey()).toBe(a);
    expect(loadConfig({ TOKEN_SECRET: "two" }).auth.serverKeypair.publicKey()).not.toBe(a);
    expect(loadConfig({}).auth.serverKeypair.publicKey()).not.toBe(loadConfig({}).auth.serverKeypair.publicKey());
  });

  it("takes the home domain from HOME_DOMAIN, then Render, then localhost", () => {
    expect(loadConfig({ HOME_DOMAIN: "a.com", RENDER_EXTERNAL_HOSTNAME: "b.com" }).auth.homeDomain).toBe("a.com");
    expect(loadConfig({ RENDER_EXTERNAL_HOSTNAME: "b.com" }).auth.homeDomain).toBe("b.com");
    expect(loadConfig({}).auth.homeDomain).toBe("localhost");
  });
});

describe("rate limit settings", () => {
  it("has defaults and can be configured", () => {
    const d = loadConfig({});
    expect(d.authLimit).toEqual({ limit: 30, windowMs: 60_000 });
    expect(d.uploadLimit).toEqual({ limit: 20, windowMs: 60_000 });
    expect(d.trustProxy).toBe(false);
    const c = loadConfig({ AUTH_RATE_LIMIT: "5", UPLOAD_RATE_LIMIT: "0", RATE_LIMIT_WINDOW: "10", TRUST_PROXY: "true" });
    expect(c.authLimit).toEqual({ limit: 5, windowMs: 10_000 });
    expect(c.uploadLimit.limit).toBe(0);
    expect(c.trustProxy).toBe(true);
  });
});

describe("port and contract settings", () => {
  it("defaults to port 8787 and the deployed Testnet contract", () => {
    const c = loadConfig({});
    expect(c.port).toBe(8787);
    expect(c.contractId).toMatch(/^C[A-Z2-7]{55}$/);
  });
  it("reads PORT and TREVLORA_CONTRACT_ID", () => {
    const c = loadConfig({ PORT: "9000", TREVLORA_CONTRACT_ID: "CCUSTOM" });
    expect(c.port).toBe(9000);
    expect(c.contractId).toBe("CCUSTOM");
  });
});

describe("CORS origins", () => {
  it("defaults to the local web app", () => {
    expect(loadConfig({}).allowedOrigins).toEqual(["http://localhost:3000"]);
  });
  it("splits a comma-separated list and trims spaces", () => {
    const c = loadConfig({ ALLOWED_ORIGINS: "https://a.com, https://b.com ,https://c.com" });
    expect(c.allowedOrigins).toEqual(["https://a.com", "https://b.com", "https://c.com"]);
  });
});

describe("sessions and secrets", () => {
  it("uses a one-hour session unless TOKEN_TTL says otherwise", () => {
    expect(loadConfig({}).auth.tokenTtl).toBe(3600);
    expect(loadConfig({ TOKEN_TTL: "60" }).auth.tokenTtl).toBe(60);
  });
  it("refuses a short TOKEN_SECRET in production but not in development", () => {
    const prod = { NODE_ENV: "production", DATABASE_URL: "postgres://x", HOME_DOMAIN: "api.example.com" };
    expect(() => loadConfig({ ...prod, TOKEN_SECRET: "s".repeat(31) })).toThrow(/at least 32 characters/);
    expect(() => loadConfig({ ...prod, TOKEN_SECRET: "s".repeat(32) })).not.toThrow();
    expect(() => loadConfig({ TOKEN_SECRET: "short" })).not.toThrow();
  });

  it("marks secrets as ephemeral only without TOKEN_SECRET", () => {
    expect(loadConfig({}).ephemeralSecrets).toBe(true);
    expect(loadConfig({ TOKEN_SECRET: "s" }).ephemeralSecrets).toBe(false);
  });
  it("prefers an explicit SERVER_SECRET for the sign-in key", async () => {
    const { Keypair } = await import("@stellar/stellar-sdk");
    const kp = Keypair.random();
    const c = loadConfig({ TOKEN_SECRET: "s", SERVER_SECRET: kp.secret() });
    expect(c.auth.serverKeypair.publicKey()).toBe(kp.publicKey());
  });
  it("accepts production settings when the required variables exist", () => {
    expect(() => loadConfig({ NODE_ENV: "production", DATABASE_URL: "postgres://x", TOKEN_SECRET: "s".repeat(32), HOME_DOMAIN: "api.example.com" })).not.toThrow();
  });

  it("requires a host name in production, from HOME_DOMAIN or Render", () => {
    const prod = { NODE_ENV: "production", DATABASE_URL: "postgres://x", TOKEN_SECRET: "s".repeat(32) };
    expect(() => loadConfig(prod)).toThrow(/HOME_DOMAIN/);
    expect(loadConfig({ ...prod, RENDER_EXTERNAL_HOSTNAME: "trevlora-api.onrender.com" }).auth.homeDomain).toBe("trevlora-api.onrender.com");
    expect(loadConfig({ ...prod, HOME_DOMAIN: "api.example.com" }).auth.homeDomain).toBe("api.example.com");
  });
});

describe("numeric settings", () => {
  it("refuses values that would silently disable a safeguard", () => {
    expect(() => loadConfig({ AUTH_RATE_LIMIT: "abc" })).toThrow(/AUTH_RATE_LIMIT/);
    expect(() => loadConfig({ UPLOAD_RATE_LIMIT: "-5" })).toThrow(/UPLOAD_RATE_LIMIT/);
    expect(() => loadConfig({ RATE_LIMIT_WINDOW: "1.5" })).toThrow(/RATE_LIMIT_WINDOW/);
    expect(() => loadConfig({ TOKEN_TTL: "soon" })).toThrow(/TOKEN_TTL/);
    expect(() => loadConfig({ PORT: "eighty" })).toThrow(/PORT/);
  });

  it("still allows 0 to turn a limit off, and an empty value means the default", () => {
    expect(loadConfig({ AUTH_RATE_LIMIT: "0" }).authLimit.limit).toBe(0);
    expect(loadConfig({ AUTH_RATE_LIMIT: "" }).authLimit.limit).toBe(30);
  });
});

describe("database pool settings", () => {
  it("has safe defaults and reads overrides", () => {
    expect(loadConfig({} as NodeJS.ProcessEnv).pool).toEqual({ max: 10, connectionTimeoutMs: 5000, idleTimeoutMs: 30000, statementTimeoutMs: 10000 });
    expect(loadConfig({ DB_POOL_MAX: "4", DB_STATEMENT_TIMEOUT_MS: "2500" } as NodeJS.ProcessEnv).pool).toMatchObject({ max: 4, statementTimeoutMs: 2500 });
  });

  it("refuses a malformed value", () => {
    expect(() => loadConfig({ DB_POOL_MAX: "ten" } as NodeJS.ProcessEnv)).toThrow(/DB_POOL_MAX/);
  });
});

describe("read limits and the escrow cache", () => {
  it("has defaults and reads overrides", () => {
    const c = loadConfig({});
    expect(c.readLimit.limit).toBe(60);
    expect(c.readIpLimit.limit).toBe(300);
    expect(c.escrowCacheMs).toBe(5000);
    expect(loadConfig({ READ_RATE_LIMIT: "5", ESCROW_CACHE_MS: "0" }).readLimit.limit).toBe(5);
    expect(() => loadConfig({ READ_RATE_LIMIT: "x" })).toThrow(/READ_RATE_LIMIT/);
  });
});

describe("network", () => {
  it("defaults to testnet", () => {
    const c = loadConfig({});
    expect(c.network.name).toBe("testnet");
    expect(c.auth.networkPassphrase).toBe("Test SDF Network ; September 2015");
  });
  it("selects mainnet, and then needs an explicit contract", () => {
    expect(() => loadConfig({ NETWORK: "mainnet" })).toThrow(/TREVLORA_CONTRACT_ID/);
    const c = loadConfig({ NETWORK: "mainnet", TREVLORA_CONTRACT_ID: "CMAIN" });
    expect(c.network.name).toBe("mainnet");
    expect(c.auth.networkPassphrase).toBe("Public Global Stellar Network ; September 2015");
    expect(c.contractId).toBe("CMAIN");
  });
  it("refuses an unknown network and a bad RPC address", () => {
    expect(() => loadConfig({ NETWORK: "mainet" })).toThrow(/Unknown network/);
    expect(() => loadConfig({ RPC_URL: "rpc.example.com" })).toThrow(/http/);
  });
  it("takes another RPC address", () => {
    expect(loadConfig({ RPC_URL: "https://rpc.example.com" }).network.rpcUrl).toBe("https://rpc.example.com");
  });
});
