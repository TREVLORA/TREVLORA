import { isDocumentKey } from "@trevlora/sdk";
import { CONTRACT_ID } from "./config";

/** localStorage key for the key that opens an escrow's encrypted documents. It never leaves this browser. */
export function docKeyStorage(id: bigint | string): string {
  return `trevlora:dockey:${CONTRACT_ID}:${id}`;
}

/**
 * The document key in a URL fragment such as `#k=<key>`, or null. The fragment is never sent to a
 * server, which is why the share link carries the key there.
 */
export function keyFromFragment(hash: string): string | null {
  const m = /(?:^#|&)k=([^&]*)/.exec(hash);
  if (!m) return null;
  let key: string;
  try {
    key = decodeURIComponent(m[1]);
  } catch {
    return null;
  }
  return isDocumentKey(key) ? key : null;
}

/** A link to the escrow that also carries its document key, for the client to send to the others. */
export function shareLink(origin: string, id: bigint | string, key: string): string {
  return `${origin}/escrows/${id}#k=${encodeURIComponent(key)}`;
}

/** Read a saved key, ignoring anything that is not a key. Never throws. */
export function loadDocKey(id: bigint | string, storage: Pick<Storage, "getItem"> = localStorage): string | null {
  try {
    const v = storage.getItem(docKeyStorage(id));
    return v && isDocumentKey(v) ? v : null;
  } catch {
    return null;
  }
}

/** Save a key for this escrow. Returns false if the browser would not store it. */
export function saveDocKey(id: bigint | string, key: string, storage: Pick<Storage, "setItem"> = localStorage): boolean {
  try {
    storage.setItem(docKeyStorage(id), key);
    return true;
  } catch {
    return false;
  }
}

/** Forget a saved key. */
export function forgetDocKey(id: bigint | string, storage: Pick<Storage, "removeItem"> = localStorage): void {
  try {
    storage.removeItem(docKeyStorage(id));
  } catch {
    // nothing to forget
  }
}
