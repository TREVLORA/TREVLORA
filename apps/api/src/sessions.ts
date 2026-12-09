import type { Db } from "./db.js";

/**
 * Remember that a challenge was used. Returns false if it already was, which is how a captured
 * signed challenge is stopped from being replayed for a second session.
 */
export async function consumeChallenge(db: Db, id: string, expiresAt: number): Promise<boolean> {
  // Forget challenges that have expired: they can no longer be replayed anyway.
  await db.query("DELETE FROM used_challenges WHERE expires_at < now()");
  const rows = await db.query(
    "INSERT INTO used_challenges (id, expires_at) VALUES ($1, to_timestamp($2)) ON CONFLICT DO NOTHING RETURNING id",
    [id, expiresAt],
  );
  return rows.length === 1;
}

export async function createSession(db: Db, sid: string, account: string, expiresAt: number): Promise<void> {
  await db.query("DELETE FROM sessions WHERE expires_at < now() - interval '1 day'");
  await db.query("INSERT INTO sessions (id, account, expires_at) VALUES ($1, $2, to_timestamp($3))", [sid, account, expiresAt]);
}

/** True if the session exists for this account, has not been revoked and has not expired. */
export async function sessionActive(db: Db, sid: string, account: string): Promise<boolean> {
  const rows = await db.query(
    "SELECT 1 FROM sessions WHERE id = $1 AND account = $2 AND revoked_at IS NULL AND expires_at > now()",
    [sid, account],
  );
  return rows.length === 1;
}

export async function revokeSession(db: Db, sid: string): Promise<void> {
  await db.query("UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL", [sid]);
}

/** End every session the account has. Returns how many were active. */
export async function revokeAllSessions(db: Db, account: string): Promise<number> {
  const rows = await db.query(
    "UPDATE sessions SET revoked_at = now() WHERE account = $1 AND revoked_at IS NULL AND expires_at > now() RETURNING id",
    [account],
  );
  return rows.length;
}
