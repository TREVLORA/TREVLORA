/**
 * Inspect or apply schema migrations by hand:
 *   pnpm --filter @trevlora/api migrate            apply anything pending
 *   pnpm --filter @trevlora/api migrate --status   show what is applied and pending, change nothing
 * The service applies pending migrations itself when it starts, so this is for checking a
 * database before a deploy, or for running the change on its own.
 */
import { loadConfig } from "./config.js";
import { openDbWithoutMigrating } from "./db.js";
import { migrate, migrationStatus } from "./migrations.js";

const cfg = loadConfig();
const db = await openDbWithoutMigrating(cfg.databaseUrl, cfg.pool);
try {
  const before = await migrationStatus(db);
  console.log(`Applied: ${before.applied.map((m) => `${m.id} ${m.name}`).join(", ") || "none"}`);
  console.log(`Pending: ${before.pending.map((m) => `${m.id} ${m.name}`).join(", ") || "none"}`);
  if (before.unknown.length) console.log(`Unknown to this version: ${before.unknown.join(", ")}`);
  if (!process.argv.includes("--status")) {
    const ran = await migrate(db, undefined, (m) => console.log(m));
    console.log(ran.length ? `Applied ${ran.length}.` : "Nothing to do.");
  }
} finally {
  await db.close();
}
