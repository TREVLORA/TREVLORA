import { DecryptionError, decryptDocument, isEncrypted, type DocumentKind } from "@trevlora/sdk";

/** What to show for a stored document: plain text, a document that needs a key, or its opened text. */
export type Shown =
  | { state: "plain"; text: string }
  | { state: "locked" }
  | { state: "opened"; text: string }
  | { state: "failed"; reason: string };

/**
 * Decide what a stored document looks like to this person. Plain text is shown as it is. An
 * encrypted one needs the escrow's key: without it the state is `locked`, with the wrong key or
 * altered text it is `failed`, and otherwise it is `opened`.
 */
export async function showDocument(content: string, key: string | null, kind: DocumentKind): Promise<Shown> {
  if (!isEncrypted(content)) return { state: "plain", text: content };
  if (!key) return { state: "locked" };
  try {
    return { state: "opened", text: await decryptDocument(key, kind, content) };
  } catch (e) {
    return { state: "failed", reason: e instanceof DecryptionError ? e.message : "This document could not be opened" };
  }
}
