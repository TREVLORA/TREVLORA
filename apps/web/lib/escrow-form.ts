import { StrKey } from "@stellar/stellar-sdk";
import { containsNul, fromBaseUnits, maxPlaintextBytes, MAX_MILESTONES, MAX_TERMS_BYTES, MAX_TITLE_BYTES, toBaseUnits, utf8Length } from "@trevlora/sdk";

export { MAX_MILESTONES };

/** The most extra approvers the contract allows (`MAX_APPROVERS`). */
export const MAX_APPROVERS = 5;

/** The addresses in an approvers box, in order, without blanks. Repeats are kept so validation can flag them. */
export function parseApprovers(text: string | undefined): string[] {
  return (text ?? "").split(/[\s,;]+/).filter(Boolean);
}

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
  /** Extra approvers, one address per line or separated by commas or spaces. Empty for none. */
  approvers?: string;
  /** Whether the terms will be encrypted before they are stored. The stored text is then longer than what was typed. */
  encrypt?: boolean;
  /** Approvals needed in total, the client included. Empty or "1" means the client alone. */
  threshold?: string;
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

  const approvers = parseApprovers(d.approvers);
  if (approvers.length) {
    const bad = approvers.find((a) => !StrKey.isValidEd25519PublicKey(a));
    if (bad) e.approvers = `"${bad.length > 12 ? `${bad.slice(0, 6)}…${bad.slice(-4)}` : bad}" isn't a valid Stellar address (G…).`;
    else if (new Set(approvers).size !== approvers.length) e.approvers = "Each approver can only be listed once.";
    else if (approvers.some((a) => a === d.client || a === freelancer || a === arbiter)) e.approvers = "Approvers must be other people: not you, the freelancer or the arbiter.";
    else if (approvers.length > MAX_APPROVERS) e.approvers = `At most ${MAX_APPROVERS} extra approvers.`;
    else {
      const t = Number(d.threshold || "1");
      if (!Number.isInteger(t) || t < 1 || t > approvers.length + 1) e.threshold = `Choose between 1 and ${approvers.length + 1} approvals.`;
    }
  }

  if (!d.terms.trim()) e.terms = "Describe the agreement. Only its fingerprint (hash) is stored on-chain.";
  else if (containsNul(d.terms)) e.terms = "These terms contain a NUL character (U+0000), which can't be stored. Remove it, for example by retyping the text instead of pasting it.";
  else if (d.encrypt && utf8Length(d.terms) > maxPlaintextBytes(MAX_TERMS_BYTES)) {
    // Encrypting adds length, and the service's limit is on the encrypted text.
    e.terms = `These terms are ${utf8Length(d.terms).toLocaleString("en-US")} bytes. Encrypted, the limit is ${maxPlaintextBytes(MAX_TERMS_BYTES).toLocaleString("en-US")}.`;
  } else if (utf8Length(d.terms) > MAX_TERMS_BYTES) {
    // Longer terms would be recorded on-chain but could never be stored for the other parties.
    e.terms = `These terms are ${utf8Length(d.terms).toLocaleString("en-US")} bytes. The limit is ${MAX_TERMS_BYTES.toLocaleString("en-US")} (roughly that many English characters).`;
  }

  if (d.milestones.length === 0) e.milestones = "Add at least one milestone.";
  else if (d.milestones.length > MAX_MILESTONES) e.milestones = `An escrow can have at most ${MAX_MILESTONES} milestones.`;

  d.milestones.forEach((m, i) => {
    if (!m.title.trim()) e[`m${i}title`] = "Required";
    else if (utf8Length(m.title.trim()) > MAX_TITLE_BYTES) e[`m${i}title`] = `Too long. Keep it under ${MAX_TITLE_BYTES} bytes.`;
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

/**
 * True when nothing can ever replace an absent freelancer: no milestone has a deadline and there
 * is no arbiter. The escrow is still valid, so this is a warning and never blocks creating it.
 */
export function lacksExit(d: Pick<EscrowDraft, "arbiter" | "milestones">): boolean {
  return !d.arbiter.trim() && d.milestones.every((m) => !m.deadline);
}
