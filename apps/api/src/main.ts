import { serve } from "@hono/node-server";
import { rpc } from "@stellar/stellar-sdk";
import { createApp } from "./app.js";
import { sdkChainReader, verifyContract } from "./chain.js";
import { loadConfig } from "./config.js";
import { openDb } from "./db.js";
import { jsonLogger } from "./observe.js";
import { rpcEventSource, scheduleIndexer } from "./indexer.js";
import { schedulePurge } from "./retention.js";

const cfg = loadConfig();
const log = jsonLogger();
const db = await openDb(cfg.databaseUrl, cfg.pool);
schedulePurge(db, cfg.retentionDays, (m) => log("info", m));
const chain = sdkChainReader(cfg.contractId, cfg.network, { timeoutMs: cfg.rpcTimeoutMs });
await verifyContract(chain, cfg.contractId, cfg.network.name);
if (cfg.indexerIntervalMs > 0) {
  const server = new rpc.Server(cfg.network.rpcUrl, { allowHttp: cfg.network.rpcUrl.startsWith("http://") });
  scheduleIndexer(
    { db, chain, contractId: cfg.contractId, source: rpcEventSource(server, cfg.contractId) },
    cfg.indexerIntervalMs,
    (level, message, fields) => log(level, message, fields),
  );
}
const app = createApp({
  db,
  chain,
  logger: log,
  metricsToken: cfg.metricsToken,
  auth: cfg.auth,
  contractId: cfg.contractId,
  allowedOrigins: cfg.allowedOrigins,
  authLimit: cfg.authLimit,
  uploadLimit: cfg.uploadLimit,
  readLimit: cfg.readLimit,
  readIpLimit: cfg.readIpLimit,
  escrowCacheMs: cfg.escrowCacheMs,
  indexer: cfg.indexerIntervalMs > 0,
  trustProxy: cfg.trustProxy,
});

const server = serve({ fetch: app.fetch, port: cfg.port }, (info) => {
  log("info", "started", { port: info.port, network: cfg.network.name, contract: cfg.contractId });
  if (!cfg.databaseUrl) log("warn", "No DATABASE_URL: using in-memory PGlite. Data is lost on restart.");
  if (cfg.ephemeralSecrets) log("warn", "No TOKEN_SECRET: using ephemeral keys. Sessions reset on restart.");
});

/** How long to let in-flight requests finish after a stop signal before giving up. */
const DRAIN_MS = 10_000;

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    // Stop taking new connections, let running requests finish, then close the database.
    const giveUp = setTimeout(() => process.exit(1), DRAIN_MS);
    giveUp.unref();
    server.close(() => {
      db.close().finally(() => process.exit(0));
    });
    // Keep-alive connections with no request in flight would otherwise hold the server open.
    if ("closeIdleConnections" in server) server.closeIdleConnections();
  });
}
