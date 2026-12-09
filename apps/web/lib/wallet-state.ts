/** What is kept to reconnect to the wallet used last time, or null if the saved value is unusable. */
export function parseSavedWallet(raw: string | null): { walletId: string } | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    const id = (v as { walletId?: unknown } | null)?.walletId;
    return typeof id === "string" && id.length > 0 ? { walletId: id } : null;
  } catch {
    return null;
  }
}

/**
 * A sentence for the person when their wallet is on a different network than the app, or null
 * when it matches or the wallet did not say. Signing on the wrong network can never move money
 * here, but it fails in a confusing way, so say it first.
 */
export function networkProblem(expectedPassphrase: string, actualPassphrase: string | undefined, expectedName: string): string | null {
  if (!actualPassphrase || actualPassphrase === expectedPassphrase) return null;
  return `Your wallet is set to a different network. Switch it to ${expectedName}, or transactions will fail.`;
}
