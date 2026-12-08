import { Asset, Keypair, StrKey, xdr, type rpc } from "@stellar/stellar-sdk";
import { usdcContractId, type NetworkConfig } from "./networks.js";

export type RecipientProblem = "NoAccount" | "NoTrustline" | "NotAuthorized";

export interface RecipientCheck {
  /** False only when the network shows the account cannot receive the token. */
  canReceive: boolean;
  /** Set when `canReceive` is false. */
  problem?: RecipientProblem;
  /** False when we could not tell (a token we do not know how to check). `canReceive` is then true. */
  checked: boolean;
}

/** Plain-language explanation of why an account can't be paid, for people rather than logs. */
export const RECIPIENT_MESSAGES: Record<RecipientProblem, (symbol: string) => string> = {
  NoAccount: () => "This account doesn't exist on the network yet, so it can't receive payments. It needs to be funded first.",
  NoTrustline: (symbol) => `This account hasn't added ${symbol} yet, so it can't receive it. It needs to add a ${symbol} trustline in its wallet first.`,
  NotAuthorized: (symbol) => `The ${symbol} issuer hasn't authorised this account to hold ${symbol}, so it can't receive it.`,
};

/** TrustLineFlags.authorizedFlag: the holder is allowed to hold and receive the asset. */
const AUTHORIZED = 1;

/**
 * Can `account` be paid in `token`? A payout to a classic account fails if the account doesn't
 * exist, and for an issued asset such as USDC if it has no authorised trustline. Finding that out
 * after the client has funded and the freelancer has delivered would leave the money stuck until
 * the freelancer fixes their account, so ask the ledger before that point.
 *
 * Only native XLM and the network's USDC are checked. Contract addresses (C...) hold balances in
 * the token's own storage and need no trustline. Anything else reports `checked: false`.
 */
export async function checkRecipient(
  server: Pick<rpc.Server, "getLedgerEntries">,
  network: NetworkConfig,
  account: string,
  token: string,
): Promise<RecipientCheck> {
  const unknown: RecipientCheck = { canReceive: true, checked: false };
  if (!StrKey.isValidEd25519PublicKey(account)) return { canReceive: true, checked: true };

  const native = Asset.native();
  const usdc = network.usdcIssuer ? new Asset("USDC", network.usdcIssuer) : null;
  const isNative = token === native.contractId(network.networkPassphrase);
  const isUsdc = !!usdc && token === usdcContractId(network);
  if (!isNative && !isUsdc) return unknown;

  const accountId = Keypair.fromPublicKey(account).xdrAccountId();
  const keys = [xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId }))];
  if (isUsdc) {
    keys.push(xdr.LedgerKey.trustline(new xdr.LedgerKeyTrustLine({ accountId, asset: usdc!.toTrustLineXDRObject() })));
  }

  const { entries } = await server.getLedgerEntries(...keys);
  const kinds = new Map(entries.map((e) => [e.val.switch().name, e.val] as const));
  if (!kinds.has("account")) return { canReceive: false, problem: "NoAccount", checked: true };
  if (isUsdc) {
    const line = kinds.get("trustline");
    if (!line) return { canReceive: false, problem: "NoTrustline", checked: true };
    if ((line.trustLine().flags() & AUTHORIZED) === 0) return { canReceive: false, problem: "NotAuthorized", checked: true };
  }
  return { canReceive: true, checked: true };
}
