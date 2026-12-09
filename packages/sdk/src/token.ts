import { Account, Contract, TransactionBuilder, scValToNative, rpc } from "@stellar/stellar-sdk";

/** Any well-formed account works as the source of a read-only simulation; it need not exist. */
const SIMULATION_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

/** The most decimal places a token amount can sensibly have (an i128 holds 38 digits). */
export const MAX_DECIMALS = 38;

/**
 * Ask a token contract how many decimals it uses (SEP-41 `decimals()`). Throws if it cannot be
 * read or the answer is not a whole number from 0 to 38, so an amount is never converted with a
 * guess.
 */
export async function readTokenDecimals(
  server: Pick<rpc.Server, "simulateTransaction">,
  networkPassphrase: string,
  token: string,
): Promise<number> {
  const tx = new TransactionBuilder(new Account(SIMULATION_SOURCE, "0"), { fee: "100", networkPassphrase })
    .addOperation(new Contract(token).call("decimals"))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim) || !("result" in sim) || !sim.result) {
    throw new Error(`Could not read the decimals of token ${token}`);
  }
  const value = Number(scValToNative(sim.result.retval));
  if (!Number.isInteger(value) || value < 0 || value > MAX_DECIMALS) {
    throw new Error(`Token ${token} reports an unusable number of decimals`);
  }
  return value;
}
