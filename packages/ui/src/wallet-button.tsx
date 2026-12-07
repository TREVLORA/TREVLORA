/** Shorten a Stellar address to `GABC…WXYZ`. */
export function shortAddress(address: string): string {
  return address.length <= 11 ? address : `${address.slice(0, 4)}…${address.slice(-4)}`;
}

export interface WalletButtonProps {
  /** The connected account, or null when disconnected. */
  address: string | null;
  connecting?: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  className?: string;
}

/** Connect/disconnect control. Wallet logic stays with the host app. */
export function WalletButton({ address, connecting = false, onConnect, onDisconnect, className }: WalletButtonProps) {
  if (!address) {
    return (
      <button type="button" className={className ? `tv-button ${className}` : "tv-button"} disabled={connecting} aria-busy={connecting} onClick={onConnect}>
        {connecting ? "Connecting…" : "Connect wallet"}
      </button>
    );
  }
  return (
    <span className={className ? `tv-wallet ${className}` : "tv-wallet"}>
      <span className="tv-wallet-address" title={address}>{shortAddress(address)}</span>
      <button type="button" className="tv-button" data-variant="ghost" onClick={onDisconnect}>
        Disconnect
      </button>
    </span>
  );
}
