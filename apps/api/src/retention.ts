import type { Db } from "./db.js";

/**
 * Delete documents older than `days` days. 0 keeps everything until its author deletes it.
 * Returns how many were removed. A party who still has the text can upload it again, because the
 * on-chain fingerprint is unaffected.
 */
export async function purgeOldDocuments(db: Db, days: number): Promise<number> {
  if (days <= 0) return 0;
  const rows = await db.query(
    "DELETE FROM documents WHERE created_at < now() - make_interval(days => $1) RETURNING id",
    [days],
  );
  return rows.length;
}

/** Run the purge now and then every `everyMs`. The timer does not keep the process alive. */
export function schedulePurge(
  db: Db,
  days: number,
  log: (message: string) => void = () => {},
  everyMs = 6 * 60 * 60 * 1000,
): () => void {
  if (days <= 0) return () => {};
  const run = () =>
    purgeOldDocuments(db, days).then(
      (n) => n > 0 && log(`Retention: removed ${n} document${n === 1 ? "" : "s"} older than ${days} days`),
      (e) => log(`Retention purge failed: ${(e as Error).message}`),
    );
  void run();
  const timer = setInterval(run, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
