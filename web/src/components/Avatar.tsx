/** A small, deterministic avatar for an address: two warm colours from its bytes. */
export function Avatar({ address, size = 34 }: { address: string; size?: number }) {
  const h = parseInt(address.slice(2, 8), 16);
  const a = h % 360;
  const b = (a + 40 + ((h >> 8) % 80)) % 360;
  return (
    <span
      className="avatar"
      aria-hidden="true"
      style={{ width: size, height: size, background: `conic-gradient(from ${h % 180}deg, hsl(${a} 75% 58%), hsl(${b} 80% 62%), hsl(${a} 75% 58%))` }}
    />
  );
}
