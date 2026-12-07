/** Stellar classic assets (including USDC) use 7 decimal places. */
export const STELLAR_DECIMALS = 7;

/**
 * Convert a human decimal amount ("100", "12.5") to integer base units.
 * Rejects negative numbers, junk input and more precision than `decimals`.
 */
export function toBaseUnits(amount: string | number, decimals = STELLAR_DECIMALS): bigint {
  const s = typeof amount === "number" ? numberToPlainString(amount) : amount.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!match) throw new RangeError(`Invalid amount: "${amount}"`);
  const [, whole, frac = ""] = match;
  if (frac.length > decimals) {
    throw new RangeError(`Amount "${amount}" has more than ${decimals} decimal places`);
  }
  return BigInt(whole + frac.padEnd(decimals, "0"));
}

/** Convert integer base units to a decimal string without trailing zeros. */
export function fromBaseUnits(units: bigint, decimals = STELLAR_DECIMALS): string {
  const negative = units < 0n;
  const abs = (negative ? -units : units).toString().padStart(decimals + 1, "0");
  const whole = abs.slice(0, abs.length - decimals);
  const frac = abs.slice(abs.length - decimals).replace(/0+$/, "");
  return (negative ? "-" : "") + whole + (frac ? `.${frac}` : "");
}

function numberToPlainString(n: number): string {
  if (!Number.isFinite(n)) throw new RangeError(`Invalid amount: ${n}`);
  // Avoid exponent notation for small/large numbers.
  return n.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 20 });
}
