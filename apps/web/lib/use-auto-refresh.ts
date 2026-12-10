"use client";

import { useEffect, useRef } from "react";

export const REFRESH_EVERY_MS = 30_000;

/**
 * Whether a refresh should run now. Never while the tab is hidden, and never while the person
 * is in the middle of an action, so a refresh cannot change the page under a signature prompt.
 */
export function shouldRefresh(state: { visible: boolean; paused: boolean }): boolean {
  return state.visible && !state.paused;
}

/**
 * Call `refresh` when the tab regains focus or becomes visible, and every `everyMs` while it is
 * visible. Pass `paused` while an action is running or unconfirmed.
 */
export function useAutoRefresh(refresh: () => void, paused: boolean, everyMs = REFRESH_EVERY_MS) {
  // Keep the latest values in a ref so the listeners are set up once and never go stale.
  const latest = useRef({ refresh, paused });
  useEffect(() => {
    latest.current = { refresh, paused };
  });

  useEffect(() => {
    const tick = () => {
      if (shouldRefresh({ visible: document.visibilityState === "visible", paused: latest.current.paused })) {
        latest.current.refresh();
      }
    };
    const timer = setInterval(tick, everyMs);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [everyMs]);
}
