/** Easing that starts fast and settles gently. t in [0, 1]. */
export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

/** The whole number to show `elapsedMs` into an animation from 0 to `target` lasting `durationMs`. */
export function countUpValue(target: number, elapsedMs: number, durationMs: number): number {
  if (!Number.isFinite(target) || target <= 0) return 0;
  if (durationMs <= 0 || elapsedMs >= durationMs) return Math.round(target);
  return Math.round(target * easeOutCubic(elapsedMs / durationMs));
}
