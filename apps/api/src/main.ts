import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { sdkChainReader } from "./chain.js";
import { loadConfig } from "./config.js";
import { openDb } from "./db.js";

const cfg = loadConfig();
const db = await openDb(cfg.databaseUrl);
const app = createApp({
  db,
  chain: sdkChainReader(cfg.contractId),
  auth: cfg.auth,
  contractId: cfg.contractId,
  allowedOrigins: cfg.allowedOrigins,
  authLimit: cfg.authLimit,
  uploadLimit: cfg.uploadLimit,
  trustProxy: cfg.trustProxy,
});

serve({ fetch: app.fetch, port: cfg.port }, (info) => {
  console.log(`Trevlora API on http://localhost:${info.port} (contract ${cfg.contractId})`);
  if (!cfg.databaseUrl) console.log("No DATABASE_URL: using in-memory PGlite. Data is lost on restart.");
  if (cfg.ephemeralSecrets) console.log("No TOKEN_SECRET: using ephemeral keys. Sessions reset on restart.");
});

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => db.close().finally(() => process.exit(0)));
}
