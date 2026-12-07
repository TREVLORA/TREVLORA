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
