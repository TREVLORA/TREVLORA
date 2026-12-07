/* The artwork is a dark tile, so it is shown as a rounded square like an app icon. */
export function Logo({ size = 32 }: { size?: number }) {
  return (
    // A plain <img>: the file is already tiny (128px) and needs no optimization pipeline.
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/logo.png" alt="" width={size} height={size} className="rounded-lg" style={{ width: size, height: size }} />
  );
}
