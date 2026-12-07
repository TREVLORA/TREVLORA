import type { EscrowView } from "@trevlora/sdk";

/** `part` as a percentage of `whole`, clamped to 0-100. Both are decimal strings; 0 when `whole` is 0. */
export function sharePercent(part: string, whole: string): number {
  const w = Number(whole);
  const p = Number(part);
  if (!(w > 0) || !Number.isFinite(p)) return 0;
  return Math.max(0, Math.min(100, (p / w) * 100));
}

export interface FundsBarProps {
  escrow: Pick<EscrowView, "totalAmount" | "releasedAmount" | "refundedAmount" | "remainingAmount">;
  /** Also draw the amount still locked in the contract as a segment. Off by default (the track shows it). */
  showRemaining?: boolean;
  /** A slimmer bar, for cards and lists. */
  thin?: boolean;
  /** Currency label for the screen-reader description, e.g. "USDC". */
  symbol?: string;
  className?: string;
}

/** Where the money went: paid, refunded and (optionally) still locked. */
export function FundsBar({ escrow, showRemaining = false, thin = false, symbol = "", className }: FundsBarProps) {
  const unit = symbol ? ` ${symbol}` : "";
  const label = `${escrow.releasedAmount}${unit} paid, ${escrow.refundedAmount}${unit} refunded, ${escrow.remainingAmount}${unit} locked of ${escrow.totalAmount}${unit}`;
  const w = (v: string) => `${sharePercent(v, escrow.totalAmount)}%`;
  return (
    <div className={className ? `tv-funds ${className}` : "tv-funds"} data-thin={thin || undefined} role="img" aria-label={label}>
      <span className="tv-funds-paid" style={{ width: w(escrow.releasedAmount) }} />
      <span className="tv-funds-refunded" style={{ width: w(escrow.refundedAmount) }} />
      {showRemaining && <span className="tv-funds-locked" style={{ width: w(escrow.remainingAmount) }} />}
    </div>
  );
}
