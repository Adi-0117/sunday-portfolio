/** A tiny trend line (no axes): for tiles and cards. Server-safe, no interaction. */
export function Sparkline({
  points,
  className = "h-8 w-24",
  color = "currentColor",
  label,
}: {
  points: number[];
  className?: string;
  color?: string;
  label?: string;
}) {
  if (points.length < 2) return null;
  const w = 100;
  const h = 32;
  // At least a ±1% window, so a nearly flat price (a liquid fund) draws flat, not as cliffs.
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = Math.max(max - min, Math.abs(max) * 0.02) || 1;
  const lo = (min + max) / 2 - span / 2;
  const x = (i: number) => (i / (points.length - 1)) * w;
  const y = (v: number) => h - 3 - ((v - lo) / span) * (h - 6);
  const d = points.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className={className} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <path d={`${d}L${w},${h}L0,${h}Z`} fill={color} opacity={0.12} />
      <path d={d} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      <circle cx={x(points.length - 1)} cy={y(points[points.length - 1])} r={2.2} fill={color} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
