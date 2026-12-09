import { describe, expect, it } from "vitest";
import { validateCreateEscrow } from "./validate.js";
import { MAX_MILESTONES, MAX_REVIEW_PERIOD_SECONDS, MAX_TERMS_BYTES, MAX_TITLE_BYTES } from "./limits.js";
import { readFileSync } from "node:fs";

const NOW = 1_800_000_000;
const ok = { terms: "Build it.", milestones: [{ title: "Design" }] };
const code = (fn: () => void) => { try { fn(); } catch (e) { return (e as { code?: string }).code; } return undefined; };

describe("validateCreateEscrow", () => {
  it("accepts a normal escrow", () => {
    expect(code(() => validateCreateEscrow({ ...ok, reviewPeriod: 86_400, milestones: [{ title: "A", deadline: NOW + 10 }] }, NOW))).toBeUndefined();
  });
  it("accepts terms given as a hash", () => {
    expect(code(() => validateCreateEscrow({ ...ok, terms: new Uint8Array(32) }, NOW))).toBeUndefined();
  });
  it("refuses terms that are too long, or contain NUL", () => {
    expect(code(() => validateCreateEscrow({ ...ok, terms: "x".repeat(MAX_TERMS_BYTES + 1) }, NOW))).toBe("TermsTooLarge");
    expect(code(() => validateCreateEscrow({ ...ok, terms: "a\u0000b" }, NOW))).toBe("InvalidTerms");
    expect(code(() => validateCreateEscrow({ ...ok, terms: "x".repeat(MAX_TERMS_BYTES) }, NOW))).toBeUndefined();
  });
  it("refuses 0 or too many milestones", () => {
    expect(code(() => validateCreateEscrow({ ...ok, milestones: [] }, NOW))).toBe("InvalidMilestoneCount");
    const many = Array.from({ length: MAX_MILESTONES + 1 }, () => ({ title: "m" }));
    expect(code(() => validateCreateEscrow({ ...ok, milestones: many }, NOW))).toBe("InvalidMilestoneCount");
    expect(code(() => validateCreateEscrow({ ...ok, milestones: many.slice(0, MAX_MILESTONES) }, NOW))).toBeUndefined();
  });
  it("counts a title in bytes, not characters", () => {
    expect(code(() => validateCreateEscrow({ ...ok, milestones: [{ title: "" }] }, NOW))).toBe("InvalidMilestoneTitle");
    expect(code(() => validateCreateEscrow({ ...ok, milestones: [{ title: "x".repeat(MAX_TITLE_BYTES) }] }, NOW))).toBeUndefined();
    expect(code(() => validateCreateEscrow({ ...ok, milestones: [{ title: "é".repeat(MAX_TITLE_BYTES / 2 + 1) }] }, NOW))).toBe("InvalidMilestoneTitle");
  });
  it("refuses a deadline that is not in the future, as a Date or seconds", () => {
    expect(code(() => validateCreateEscrow({ ...ok, milestones: [{ title: "A", deadline: NOW }] }, NOW))).toBe("InvalidDeadline");
    expect(code(() => validateCreateEscrow({ ...ok, milestones: [{ title: "A", deadline: new Date((NOW - 5) * 1000) }] }, NOW))).toBe("InvalidDeadline");
    expect(code(() => validateCreateEscrow({ ...ok, milestones: [{ title: "A", deadline: new Date((NOW + 5) * 1000) }] }, NOW))).toBeUndefined();
  });
  it("limits the review period", () => {
    expect(code(() => validateCreateEscrow({ ...ok, reviewPeriod: MAX_REVIEW_PERIOD_SECONDS + 1 }, NOW))).toBe("InvalidReviewPeriod");
    expect(code(() => validateCreateEscrow({ ...ok, reviewPeriod: -1 }, NOW))).toBe("InvalidReviewPeriod");
    expect(code(() => validateCreateEscrow({ ...ok, reviewPeriod: 1.5 }, NOW))).toBe("InvalidReviewPeriod");
    expect(code(() => validateCreateEscrow({ ...ok, reviewPeriod: MAX_REVIEW_PERIOD_SECONDS }, NOW))).toBeUndefined();
  });
  it("keeps the limits in step with the contract", () => {
    const rust = readFileSync(new URL("../../../contracts/escrow/src/types.rs", import.meta.url), "utf8");
    expect(MAX_MILESTONES).toBe(Number(/pub const MAX_MILESTONES: u32 = (\d+);/.exec(rust)![1]));
    expect(MAX_REVIEW_PERIOD_SECONDS).toBe(90 * 24 * 60 * 60);
    expect(/pub const MAX_REVIEW_PERIOD: u64 = 90 \* 24 \* 60 \* 60;/.test(rust)).toBe(true);
  });
});
