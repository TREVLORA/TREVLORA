"use client";

import { useEffect, useState } from "react";
import { StrKey } from "@stellar/stellar-sdk";
import { RECIPIENT_MESSAGES, type RecipientCheck } from "@trevlora/sdk";
import { useWallet } from "./wallet";

/**
 * Whether `account` can be paid in `token`, checked against the ledger. `null` while it is being
 * checked, when there is nothing valid to check yet, or when the network can't say.
 * `delayMs` waits for typing to settle before asking.
 */
export function useRecipientCheck(account: string | null | undefined, token: string, delayMs = 0): RecipientCheck | null {
  const { trevlora } = useWallet();
  const [result, setResult] = useState<{ key: string; check: RecipientCheck } | null>(null);
  const key = `${account}:${token}`;
  const valid = !!account && StrKey.isValidEd25519PublicKey(account);

  useEffect(() => {
    if (!valid) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      trevlora.canReceive(account!, token).then((check) => {
        if (!cancelled) setResult({ key, check });
      });
    }, delayMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trevlora, account, token, key, valid, delayMs]);

  // Ignore an answer for a different account or token than the one asked about now.
  return valid && result?.key === key && result.check.checked ? result.check : null;
}

/** The sentence to show for a recipient that can't be paid, or null when they can (or we can't tell). */
export function recipientProblemText(check: RecipientCheck | null, symbol: string): string | null {
  return check && !check.canReceive && check.problem ? RECIPIENT_MESSAGES[check.problem](symbol) : null;
}
