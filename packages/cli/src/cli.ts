import { parseArgs } from "node:util";
import { readFile } from "node:fs/promises";
import { sha256, type EscrowEvent, type EscrowView } from "@trevlora/sdk";
import { formatEscrow, formatEvents, formatList, toJson } from "./format.js";

/** The slice of the SDK client the CLI needs, so tests can fake it. */
export interface Reader {
  getEscrow(id: bigint): Promise<EscrowView>;
  listEscrows(opts: { party?: string; limit?: number }): Promise<EscrowView[]>;
  getEvents(id: bigint, createdAt?: Date): Promise<EscrowEvent[]>;
}

export const USAGE = `trevlora: inspect Trevlora escrows on Stellar Testnet

Usage:
  trevlora get <id>                 Show one escrow
  trevlora list [--party G...]      List escrows, newest first [--limit N]
  trevlora events <id>              Show recent on-chain events
  trevlora hash <text | @file>      SHA-256 fingerprint of terms or a delivery

Options:
  --json         Machine-readable output
  --contract C   Contract id (or set TREVLORA_CONTRACT_ID)
  --help         Show this help`;

export class UsageError extends Error {}

export async function run(argv: string[], reader: Reader): Promise<string> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        json: { type: "boolean" },
        party: { type: "string" },
        limit: { type: "string" },
        contract: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (e) {
    // Unknown flags, a missing flag value and the like are the caller's mistake.
    throw new UsageError(`${e instanceof Error ? e.message : String(e)}. Run trevlora --help.`);
  }
  const { values, positionals } = parsed;
  const [command, arg] = positionals;
  if (values.help || !command) return USAGE;
  const out = (data: unknown, text: string) => (values.json ? toJson(data) : text);

  switch (command) {
    case "get": {
      const e = await reader.getEscrow(parseId(arg));
      return out(e, formatEscrow(e));
    }
    case "list": {
      const limit = values.limit === undefined ? undefined : Number(values.limit);
      if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) throw new UsageError("--limit must be a positive whole number");
      const list = await reader.listEscrows({ party: values.party, limit });
      return out(list, formatList(list));
    }
    case "events": {
      const id = parseId(arg);
      const events = await reader.getEvents(id);
      return out(events, formatEvents(events));
    }
    case "hash": {
      if (arg === undefined) throw new UsageError("Give the text to hash, or @path to hash a file");
      const data = arg.startsWith("@") ? await readFile(arg.slice(1)) : arg;
      const hex = (await sha256(data)).toString("hex");
      return out({ sha256: hex }, hex);
    }
    default:
      throw new UsageError(`Unknown command "${command}". Run trevlora --help.`);
  }
}

function parseId(arg: string | undefined): bigint {
  if (!arg || !/^[1-9]\d{0,18}$/.test(arg)) throw new UsageError("Give an escrow id, a positive whole number");
  return BigInt(arg);
}
