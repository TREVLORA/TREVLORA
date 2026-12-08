import { TrevloraError } from "@trevlora/sdk";

export type ErrorKind = "cancelled" | "network" | "account" | "other";

const CANCELLED = /reject|declin|cancel|denied|refus/i;
const NETWORK = /failed to fetch|networkerror|network request failed|load failed|fetch failed|econn|etimedout|timed out|timeout|offline/i;
const ACCOUNT = /account not found/i;

/** Everything a thrown value says: its message, and the message of whatever caused it. */
function wordsOf(e: unknown): string {
  const parts: string[] = [];
  let cur: unknown = e;
  for (let depth = 0; cur && depth < 4; depth++) {
    if (typeof cur === "string") {
      parts.push(cur);
      break;
    }
    const { message, cause } = cur as { message?: unknown; cause?: unknown };
    if (typeof message === "string") parts.push(message);
    cur = cause;
  }
  return parts.join(" | ");
}

/** What went wrong, in the terms a person can act on. Contract errors are "other": they already read well. */
export function kindOf(e: unknown): ErrorKind {
  if (e instanceof TrevloraError && e.code !== "TransactionFailed") return "other";
  const text = wordsOf(e);
  if (CANCELLED.test(text)) return "cancelled";
  if (ACCOUNT.test(text)) return "account";
  if (NETWORK.test(text)) return "network";
  return "other";
}

export const MESSAGES: Record<Exclude<ErrorKind, "other">, string> = {
  cancelled: "Cancelled in your wallet. Nothing was sent.",
  network: "Couldn't reach the Stellar network. Check your connection and try again.",
  account: "This wallet account doesn't exist on Testnet yet. Fund it with free test XLM from Friendbot, then try again.",
};

/** Short, plain text for any failure. Sync, so it can't tell a missing account from a dead network: see `explainError`. */
export function errorText(e: unknown): string {
  const kind = kindOf(e);
  if (kind !== "other") return MESSAGES[kind];
  if (e instanceof TrevloraError) return e.message;
  const text = wordsOf(e);
  if (text) return text.length > 200 ? `${text.slice(0, 200)}…` : text;
  return "Something went wrong.";
}

/**
 * Like `errorText`, but a missing account and an unreachable network throw the same
 * "Account not found", so ask the network whether it answers before blaming the account.
 */
export async function explainError(e: unknown, rpcUrl: string, fetcher: typeof fetch = fetch): Promise<string> {
  if (kindOf(e) !== "account") return errorText(e);
  try {
    const res = await fetcher(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth" }),
      signal: AbortSignal.timeout(4000),
    });
    return res.ok ? MESSAGES.account : MESSAGES.network;
  } catch {
    return MESSAGES.network;
  }
}

/** Failures that mean the page was showing old state, so it should refresh itself. */
const STALE_CODES = new Set(["SubmissionMismatch", "InvalidMilestoneState", "InvalidEscrowState"]);

export function isStaleState(e: unknown): boolean {
  return e instanceof TrevloraError && STALE_CODES.has(e.code);
}
