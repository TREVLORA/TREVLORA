import { describe, expect, it } from "vitest";
import { ERROR_MESSAGES, TrevloraError, type TrevloraErrorCode } from "./errors.js";
import { Errors } from "./generated.js";

describe("ERROR_MESSAGES", () => {
  it("has a message for every contract error", () => {
    const names = Object.values(Errors).map((e) => e.message);
    expect(names.length).toBeGreaterThanOrEqual(16);
    for (const name of names) {
      expect(ERROR_MESSAGES[name as TrevloraErrorCode], name).toBeTruthy();
    }
  });
  it("has non-empty, distinct messages", () => {
    const messages = Object.values(ERROR_MESSAGES);
    expect(messages.every((m) => m.length > 5)).toBe(true);
    expect(new Set(messages).size).toBe(messages.length);
  });
});

describe("TrevloraError", () => {
  it("carries its code and falls back to it as the message", () => {
    const e = new TrevloraError("Unauthorized");
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe("TrevloraError");
    expect(e.code).toBe("Unauthorized");
    expect(e.message).toBe("Unauthorized");
  });
  it("keeps the original cause", () => {
    const cause = new Error("boom");
    expect(new TrevloraError("TransactionFailed", "failed", cause).cause).toBe(cause);
  });
});
