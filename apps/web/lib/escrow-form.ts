import { StrKey } from "@stellar/stellar-sdk";
import { fromBaseUnits, toBaseUnits } from "@trevlora/sdk";

export const MAX_MILESTONES = 20;

export interface MilestoneDraft {
  title: string;
  amount: string;
  /** YYYY-MM-DD from a date input, or empty for none. */
  deadline: string;
}

export interface EscrowDraft {
  /** The connected client's address. */
  client: string;
  freelancer: string;
  arbiter: string;
  terms: string;
  milestones: MilestoneDraft[];
}

/**
 * Field errors for the create-escrow form, keyed `freelancer`, `arbiter`, `terms`,
 * `milestones`, and `m{index}title|amount|deadline`. Empty when the draft is valid.
 * `today` is a YYYY-MM-DD string, passed in so the result is deterministic.
 */
export function validateEscrowDraft(d: EscrowDraft, today: string): Record<string, string> {
  const e: Record<string, string> = {};
  const freelancer = d.freelancer.trim();
  const arbiter = d.arbiter.trim();

  if (!StrKey.isValidEd25519PublicKey(freelancer)) e.freelancer = "Enter the freelancer's Stellar address (G…).";
  else if (freelancer === d.client) e.freelancer = "The freelancer must be a different account from yours.";

  if (arbiter) {
    if (!StrKey.isValidEd25519PublicKey(arbiter)) e.arbiter = "Enter a valid Stellar address, or leave empty.";
    else if (arbiter === d.client || arbiter === freelancer) e.arbiter = "The arbiter must be a third party.";
  }

  if (!d.terms.trim()) e.terms = "Describe the agreement. Only its fingerprint (hash) is stored on-chain.";

  if (d.milestones.length === 0) e.milestones = "Add at least one milestone.";
  else if (d.milestones.length > MAX_MILESTONES) e.milestones = `An escrow can have at most ${MAX_MILESTONES} milestones.`;

  d.milestones.forEach((m, i) => {
    if (!m.title.trim()) e[`m${i}title`] = "Required";
    try {
      if (toBaseUnits(m.amount || "x") <= 0n) throw new Error();
    } catch {
      e[`m${i}amount`] = "Enter an amount above 0";
    }
    if (m.deadline && m.deadline <= today) e[`m${i}deadline`] = "Must be in the future";
  });
  return e;
}

/** Sum of the valid milestone amounts, ignoring rows that don't parse yet. */
export function draftTotal(milestones: MilestoneDraft[]): string {
  let sum = 0n;
  for (const m of milestones) {
    try {
      sum += toBaseUnits(m.amount);
    } catch {
      // still being typed
    }
  }
  return fromBaseUnits(sum);
}
