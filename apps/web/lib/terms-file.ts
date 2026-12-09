/** File name for a saved copy of an escrow's terms. The fingerprint prefix lets a copy be matched to its escrow later. */
export function termsFilename(escrowId: bigint | string, termsHash: string): string {
  return `trevlora-escrow-${escrowId}-terms-${termsHash.slice(0, 8)}.txt`;
}

/** Save `text` as a file through the browser. Browser only. */
export function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
