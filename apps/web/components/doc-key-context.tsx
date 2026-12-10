"use client";

import { createContext, useContext } from "react";

/** The open escrow's document key, shared by the terms and delivery panels so a pasted key unlocks all of them. */
export interface DocKeyState {
  key: string | null;
  setKey: (k: string) => boolean;
  clear: () => void;
}

export const DocKeyContext = createContext<DocKeyState>({ key: null, setKey: () => false, clear: () => {} });

export function useDocKeyContext(): DocKeyState {
  return useContext(DocKeyContext);
}
