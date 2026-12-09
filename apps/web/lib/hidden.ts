/** Ids of invitations this person chose to hide, kept per account in this browser. */
export function hiddenKey(contractId: string, address: string): string {
  return `trevlora:hidden:${contractId}:${address}`;
}

export function parseHidden(raw: string | null): Set<string> {
  if (!raw) return new Set();
  try {
    const v = JSON.parse(raw) as unknown;
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^\d+$/.test(x)) : []);
  } catch {
    return new Set();
  }
}

export function serializeHidden(ids: Set<string>): string {
  return JSON.stringify([...ids].sort((a, b) => Number(a) - Number(b)));
}
