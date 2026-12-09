/** The slice of the Storage API these helpers use. */
export type KeyValueStore = Pick<Storage, "length" | "key" | "getItem" | "removeItem">;

const TERMS = "trevlora:terms:";
const DELIVERY = "trevlora:delivery:";
const SESSION = "trevlora:session:";
const HIDDEN = "trevlora:hidden:";

/** Remove every key that starts with one of `prefixes`. Returns how many were removed. */
function removeWithPrefix(store: KeyValueStore, prefixes: string[]): number {
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k && prefixes.some((p) => k.startsWith(p))) keys.push(k);
  }
  keys.forEach((k) => store.removeItem(k));
  return keys.length;
}

/** Forget every document-service sign-in kept in this tab. Used on disconnect. */
export function clearSessions(session: KeyValueStore): number {
  return removeWithPrefix(session, [SESSION]);
}

/**
 * Forget everything private this app keeps in the browser: saved agreement text, saved delivery
 * text, the list of hidden invitations and document-service sessions. Keeps the theme and the wallet to reconnect to, which are
 * not private. Nothing on-chain or on the document service is touched.
 */
export function clearPrivateData(local: KeyValueStore, session: KeyValueStore): number {
  return removeWithPrefix(local, [TERMS, DELIVERY, HIDDEN]) + removeWithPrefix(session, [SESSION]);
}
