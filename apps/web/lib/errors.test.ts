import { describe, expect, it, vi } from "vitest";
import { TrevloraError } from "@trevlora/sdk";
import { errorText, explainError, isStaleState, kindOf, MESSAGES } from "./errors";

const wrapped = (message: string) => new TrevloraError("TransactionFailed", message, { message });
const rejected = () => new TrevloraError("UserRejected", "Cancelled in your wallet. Nothing was sent.");

describe("kindOf", () => {
  it("recognises a wallet cancellation however it is worded, for errors that did not come from the SDK", () => {
    for (const m of ["The user rejected this request.", "User declined access", "Request cancelled", "Transaction denied by user"]) {
      expect(kindOf(new Error(m)), m).toBe("cancelled");
    }
    expect(kindOf({ code: -4, message: "The user rejected this request." })).toBe("cancelled");
  });

  it("trusts the SDK's own verdict instead of the wording", () => {
    expect(kindOf(rejected())).toBe("cancelled");
    expect(kindOf(new TrevloraError("TransactionPending", "x", undefined, "abc"))).toBe("pending");
    // A network that refuses a transaction is not the person cancelling, and "timeout" after sending is not "offline".
    expect(kindOf(new TrevloraError("NetworkRejected", "The network did not accept the transaction."))).toBe("other");
    expect(kindOf(wrapped("The request was rejected by the network"))).toBe("other");
    expect(kindOf(new TrevloraError("TransactionPending", "x", new Error("Waited 60 seconds: timed out"), "abc"))).toBe("pending");
  });

  it("recognises network failures and missing accounts", () => {
    expect(kindOf(new TypeError("Failed to fetch"))).toBe("network");
    expect(kindOf(new Error("NetworkError when attempting to fetch resource."))).toBe("network");
    expect(kindOf(new Error("Account not found: GABC"))).toBe("account");
  });

  it("leaves contract errors alone, even if their text mentions a keyword", () => {
    expect(kindOf(new TrevloraError("Unauthorized", "Your account is not allowed to perform this action."))).toBe("other");
    expect(kindOf(new TrevloraError("InvalidMilestoneState", "The milestone was cancelled earlier"))).toBe("other");
  });

  it("calls anything else other", () => {
    expect(kindOf(new Error("Something odd"))).toBe("other");
    expect(kindOf(undefined)).toBe("other");
  });
});

describe("errorText", () => {
  it("gives a plain sentence for each kind", () => {
    expect(errorText(rejected())).toBe(MESSAGES.cancelled);
    expect(errorText(new TrevloraError("TransactionPending", "x", undefined, "abc"))).toBe(MESSAGES.pending);
    expect(errorText(new TypeError("Failed to fetch"))).toBe(MESSAGES.network);
  });

  it("passes contract errors and other text through", () => {
    expect(errorText(new TrevloraError("InvalidAmount", "Milestone amounts must be greater than zero."))).toBe("Milestone amounts must be greater than zero.");
    expect(errorText(new Error("Something odd"))).toBe("Something odd");
    expect(errorText(undefined)).toBe("Something went wrong.");
  });

  it("shortens very long text and never shows [object Object]", () => {
    expect(errorText(new Error("x".repeat(500))).length).toBe(201);
    expect(errorText({ foo: 1 })).toBe("Something went wrong.");
  });
});

describe("explainError", () => {
  const missing = new Error("Account not found: GABC");

  it("blames the account when the network answers", async () => {
    const fetcher = vi.fn(async () => new Response("{}", { status: 200 }));
    expect(await explainError(missing, "https://rpc.test", fetcher)).toBe(MESSAGES.account);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("blames the network when it doesn't answer", async () => {
    expect(await explainError(missing, "https://rpc.test", vi.fn(async () => { throw new TypeError("Failed to fetch"); }))).toBe(MESSAGES.network);
    expect(await explainError(missing, "https://rpc.test", vi.fn(async () => new Response("", { status: 503 })))).toBe(MESSAGES.network);
  });

  it("does not touch the network for other errors", async () => {
    const fetcher = vi.fn();
    expect(await explainError(rejected(), "https://rpc.test", fetcher as never)).toBe(MESSAGES.cancelled);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("isStaleState", () => {
  it("flags the errors that mean the page showed old state", () => {
    for (const code of ["SubmissionMismatch", "InvalidMilestoneState", "InvalidEscrowState"] as const) {
      expect(isStaleState(new TrevloraError(code, "x")), code).toBe(true);
    }
  });

  it("leaves everything else alone", () => {
    expect(isStaleState(new TrevloraError("Unauthorized", "x"))).toBe(false);
    expect(isStaleState(new TrevloraError("TransactionFailed", "x"))).toBe(false);
    expect(isStaleState(new Error("SubmissionMismatch"))).toBe(false);
    expect(isStaleState(undefined)).toBe(false);
  });
});

describe("archived escrows", () => {
  it("recognises EscrowArchived, and treats it as stale so the page reloads into the restore prompt", async () => {
    const { TrevloraError } = await import("@trevlora/sdk");
    const { isArchived, isStaleState } = await import("./errors");
    const e = new TrevloraError("EscrowArchived");
    expect(isArchived(e)).toBe(true);
    expect(isStaleState(e)).toBe(true);
    expect(isArchived(new Error("EscrowArchived"))).toBe(false);
  });
});
