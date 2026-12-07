import { randomBytes } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import { TESTNET } from "@trevlora/sdk";
import type { AuthConfig } from "./auth.js";

const DEFAULT_CONTRACT = "CDCZ6QKWMG3ZFV66EN755WLVRDOJ2SL3I7LTIQNXZGQAKH7KVPHPUWTO";

export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === "production";
  if (production && (!env.DATABASE_URL || !env.SERVER_SECRET || !env.TOKEN_SECRET)) {
    throw new Error("In production set DATABASE_URL, SERVER_SECRET (Stellar secret key) and TOKEN_SECRET");
  }
  const serverKeypair = env.SERVER_SECRET ? Keypair.fromSecret(env.SERVER_SECRET) : Keypair.random();
  const auth: AuthConfig = {
    serverKeypair,
    networkPassphrase: TESTNET.networkPassphrase,
    homeDomain: env.HOME_DOMAIN ?? "localhost",
    tokenSecret: env.TOKEN_SECRET ?? randomBytes(32).toString("hex"),
    tokenTtl: Number(env.TOKEN_TTL ?? 3600),
  };
  return {
    port: Number(env.PORT ?? 8787),
    databaseUrl: env.DATABASE_URL,
    contractId: env.TREVLORA_CONTRACT_ID ?? DEFAULT_CONTRACT,
    allowedOrigins: (env.ALLOWED_ORIGINS ?? "http://localhost:3000").split(",").map((s) => s.trim()),
    auth,
    ephemeralSecrets: !env.SERVER_SECRET || !env.TOKEN_SECRET,
  };
}
