#!/usr/bin/env node
import { Trevlora } from "@trevlora/sdk";
import { run, UsageError } from "./cli.js";

const DEFAULT_CONTRACT = "CDCBCV3WNTF24QF35QAKP4DICSY2DB54TVJ2HKZX3IZL36LDAOV5ZCFN";

const argv = process.argv.slice(2);
const flag = argv.indexOf("--contract");
const contractId = (flag >= 0 ? argv[flag + 1] : undefined) ?? process.env.TREVLORA_CONTRACT_ID ?? DEFAULT_CONTRACT;

try {
  console.log(await run(argv, new Trevlora({ contractId })));
} catch (e) {
  console.error(e instanceof UsageError ? e.message : `Error: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = e instanceof UsageError ? 2 : 1;
}
