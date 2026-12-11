"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { isDocumentKey } from "@trevlora/sdk";
import { forgetDocKey, keyFromFragment, loadDocKey, saveDocKey } from "./doc-keys";

/** Tells every `useDocKey` on the page that a saved key changed (the `storage` event covers other tabs). */
const CHANGED = "trevlora:dockey-changed";
const notify = () => window.dispatchEvent(new Event(CHANGED));

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/**
 * The document key for an escrow: from a share link's `#k=` fragment if there is one (saved, and
 * removed from the address bar), otherwise the one saved in this browser. `setKey` accepts a pasted
 * key and returns false if it is not shaped like one.
 */
export function useDocKey(id: bigint | string | null): { key: string | null; setKey: (k: string) => boolean; clear: () => void } {
  const key = useSyncExternalStore(
    subscribe,
    () => (id === null ? null : loadDocKey(id)),
    () => null, // nothing is saved on the server
  );

  useEffect(() => {
    if (id === null) return;
    function takeFromLink() {
      const fromLink = keyFromFragment(window.location.hash);
      if (!fromLink || id === null) return;
      saveDocKey(id, fromLink);
      // Keep the key out of the address bar, history entries and anything the person copies from it.
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      notify();
    }
    takeFromLink();
    // Opening a share link while already on this escrow only changes the fragment, so the page is not reloaded.
    window.addEventListener("hashchange", takeFromLink);
    return () => window.removeEventListener("hashchange", takeFromLink);
  }, [id]);

  const setKey = useCallback(
    (k: string) => {
      const trimmed = k.trim();
      if (id === null || !isDocumentKey(trimmed) || !saveDocKey(id, trimmed)) return false;
      notify();
      return true;
    },
    [id],
  );
  const clear = useCallback(() => {
    if (id !== null) forgetDocKey(id);
    notify();
  }, [id]);

  return { key, setKey, clear };
}
