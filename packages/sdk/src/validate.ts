import { ERROR_MESSAGES, TrevloraError } from "./errors.js";
import type { ContentInput } from "./hash.js";
import { containsNul, MAX_MILESTONES, MAX_REVIEW_PERIOD_SECONDS, MAX_TERMS_BYTES, MAX_TITLE_BYTES, utf8Length } from "./limits.js";

/** The parts of `CreateEscrowParams` that are checked before a transaction is built. */
export interface CreateEscrowInput {
  terms: ContentInput;
  milestones: { title: string; deadline?: Date | number }[];
  reviewPeriod?: number;
}

const fail = (code: keyof typeof ERROR_MESSAGES, detail?: string) =>
  new TrevloraError(code, detail ? `${ERROR_MESSAGES[code]} ${detail}` : undefined);

/**
 * Refuse what the contract or the document service would refuse, before a wallet is asked to
 * sign. Without this a bad escrow fails at simulation with a message about the contract, and bad
 * terms are worse: their hash goes on-chain and the text can then never be stored.
 * `nowSeconds` is passed in so the result is deterministic.
 */
export function validateCreateEscrow(p: CreateEscrowInput, nowSeconds = Math.floor(Date.now() / 1000)): void {
  if (typeof p.terms === "string") {
    if (containsNul(p.terms)) throw fail("InvalidTerms");
    const bytes = utf8Length(p.terms);
    if (bytes > MAX_TERMS_BYTES) throw fail("TermsTooLarge", `It is ${bytes} bytes; the limit is ${MAX_TERMS_BYTES}.`);
  }
  if (p.milestones.length < 1 || p.milestones.length > MAX_MILESTONES) {
    throw fail("InvalidMilestoneCount", `You gave ${p.milestones.length}.`);
  }
  p.milestones.forEach((m, i) => {
    const bytes = utf8Length(m.title);
    if (bytes < 1 || bytes > MAX_TITLE_BYTES) throw fail("InvalidMilestoneTitle", `Milestone ${i + 1} is ${bytes} bytes.`);
    if (m.deadline !== undefined) {
      const at = m.deadline instanceof Date ? Math.floor(m.deadline.getTime() / 1000) : m.deadline;
      if (!Number.isFinite(at) || at <= nowSeconds) throw fail("InvalidDeadline", `Milestone ${i + 1}'s deadline has passed.`);
    }
  });
  const review = p.reviewPeriod ?? 0;
  if (!Number.isInteger(review) || review < 0 || review > MAX_REVIEW_PERIOD_SECONDS) {
    throw fail("InvalidReviewPeriod", `The longest is ${MAX_REVIEW_PERIOD_SECONDS} seconds.`);
  }
}
