"use client";

import { useCallback, useEffect, useState } from "react";
import { isDocumentKey } from "@trevlora/sdk";
import { forgetDocKey, keyFromFragment, loadDocKey, saveDocKey } from "./doc-keys";

/**
 * The document key for an escrow: from a share link's `#k=` fragment if there is one (saved, and
 * removed from the address bar), otherwise the one saved in this browser. `setKey` accepts a pasted
 * key and returns false if it is not shaped like one.
 */
export function useDocKey(id: bigint | string | null): { key: string | null; setKey: (k: string) => boolean; clear: () => void } {
  const [key, setKeyState] = useState<string | null>(null);

  useEffect(() => {
    if (id === null) return;
    const fromLink = keyFromFragment(window.location.hash);
    if (fromLink) {
      saveDocKey(id, fromLink);
      // Keep the key out of the address bar, history entries and anything the person copies from it.
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      setKeyState(fromLink);
      return;
    }
    setKeyState(loadDocKey(id));
  }, [id]);

  const setKey = useCallback(
    (k: string) => {
      const trimmed = k.trim();
      if (id === null || !isDocumentKey(trimmed)) return false;
      saveDocKey(id, trimmed);
      setKeyState(trimmed);
      return true;
    },
    [id],
  );
  const clear = useCallback(() => {
    if (id !== null) forgetDocKey(id);
    setKeyState(null);
  }, [id]);

  return { key, setKey, clear };
}
