"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

import { HOTEL } from "@/hotel/flag";
import { compactRupees, rupees, shortDate, signedRupees } from "@/lib/format";
import type { PathPoint } from "@/lib/history";

const RANGES = [
  { key: "3M", days: 92 },
  { key: "6M", days: 183 },
  { key: "1Y", days: 366 },
  { key: "3Y", days: 1096 },
  { key: "All", days: Infinity },
] as const;
type RangeKey = (typeof RANGES)[number]["key"];

const M = { top: 24, right: 12, bottom: 26, left: 52 };
const VALUE = "var(--chart-value, var(--accent))";
const PUT_IN = "var(--chart-put-in, #b9a6e8)";

function since(last: string, days: number) {
  if (!Number.isFinite(days)) return "";
  const d = new Date(last + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/**
 * Worth vs money put in over time. One y-axis; hairlines under the value line give the
 * "curtain" texture; crosshair and pill on hover or arrow keys.
 */
export function ValueChart({ points }: { points: PathPoint[] }) {
  // A range is offered only if it shows something the shorter ones don't.
  const lastDate = points[points.length - 1]?.date ?? "";
  const firstDate = points[0]?.date ?? "";
  const usable = RANGES.filter((r, i) => {
    const from = since(lastDate, r.days);
    if (points.filter((p) => p.date >= from).length < 3) return false;
    const prev = RANGES[i - 1];
    return !prev || since(lastDate, prev.days) > firstDate;
  });
  const [range, setRange] = useState<RangeKey>(usable.find((r) => r.key === "1Y")?.key ?? usable.at(-1)?.key ?? "All");
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const gid = useId().replace(/:/g, "");
  // Drawn at the real width, so labels stay legible on a phone; taller there, too.
  const [W, setW] = useState(800);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      // A page you have left is hidden, not gone: keep its size, or coming back loses your place.
      if (e.contentRect.width) setW(Math.max(280, Math.round(e.contentRect.width)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = W < 520 ? 260 : Math.round(Math.min(360, W * 0.42));

  const view = useMemo(() => {
    const r = RANGES.find((x) => x.key === range)!;
    const from = since(points[points.length - 1]?.date ?? "", r.days);
    const pts = points.filter((p) => p.date >= from);
    const all = pts.flatMap((p) => [p.value, p.invested]);
    const lo = Math.min(...all);
    const hi = Math.max(...all);
    const pad = (hi - lo) * 0.12 || hi * 0.05 || 1;
    const y0 = Math.max(0, lo - pad);
    const y1 = hi + pad;
    const iw = W - M.left - M.right;
    const ih = H - M.top - M.bottom;
    const x = (i: number) => M.left + (pts.length > 1 ? (i / (pts.length - 1)) * iw : iw / 2);
    const y = (v: number) => M.top + ih - ((v - y0) / (y1 - y0)) * ih;
    const line = (key: "value" | "invested") => pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join("");
    const ticks = [0, 1, 2, 3].map((k) => y0 + ((y1 - y0) * k) / 3);
    const xTicks = [0, Math.round((pts.length - 1) / 2), pts.length - 1].filter((v, i, a) => a.indexOf(v) === i);
    const first = pts[0];
    const last = pts[pts.length - 1];
    const gainChange = first && last ? last.value - last.invested - (first.value - first.invested) : 0;
    return { pts, x, y, line, ticks, xTicks, baseline: M.top + ih, gainChange };
  }, [points, range, W, H]);

  const { pts, x, y } = view;
  const h = hover !== null && hover < pts.length ? hover : null;

  function pick(clientX: number) {
    const svg = svgRef.current;
    if (!svg || pts.length < 2) return;
    const box = svg.getBoundingClientRect();
    const sx = ((clientX - box.left) / box.width) * W;
    const i = Math.round(((sx - M.left) / (W - M.left - M.right)) * (pts.length - 1));
    setHover(Math.max(0, Math.min(pts.length - 1, i)));
  }

  if (pts.length < 2) return null;
  const tipLeft = h !== null ? `${(x(h) / W) * 100}%` : "0";

  return (
    <div className="value-chart">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full" style={{ background: VALUE }} /> Worth
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-4 border-t border-dashed" style={{ borderColor: PUT_IN }} /> Put in
          </span>
          <span className={HOTEL ? "tabular-nums" : "hidden tabular-nums sm:inline"}>
            {HOTEL && view.gainChange < 0 ? "Loss" : "Gain"} this period <strong className="font-medium text-[var(--text-primary)]">{signedRupees(view.gainChange)}</strong>
          </span>
        </div>
        <div role="tablist" aria-label="Time range" className="flex gap-1">
          {usable.map((r) => (
            <button
              key={r.key}
              role="tab"
              aria-selected={range === r.key}
              onClick={() => {
                setRange(r.key);
                setHover(null);
              }}
              className={`rounded-full px-3 py-1 text-xs tabular-nums transition-colors ${
                range === r.key
                  ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]"
                  : "bg-[var(--wash,rgb(255_255_255/0.06))] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {r.key}
            </button>
          ))}
        </div>
      </div>

      <div ref={boxRef} className="relative mt-4">
        {h !== null && (
          <div
            className="chart-tooltip pointer-events-none absolute -top-2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/80 px-3 py-1 text-xs tabular-nums shadow-lg ring-1 ring-white/10"
            style={{ left: tipLeft }}
          >
            <span className="font-medium">{rupees(pts[h].value)}</span>
            <span className="text-[var(--text-secondary)]"> · put in {rupees(pts[h].invested)} · {shortDate(pts[h].date)}</span>
          </div>
        )}
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full touch-pan-y select-none outline-none"
          role="img"
          tabIndex={0}
          aria-label={`Funds worth ${rupees(pts[pts.length - 1].value)} on ${shortDate(pts[pts.length - 1].date)}, against ${rupees(pts[pts.length - 1].invested)} put in. Use the arrow keys to read past values.`}
          onPointerMove={(e) => pick(e.clientX)}
          onPointerDown={(e) => pick(e.clientX)}
          onPointerLeave={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              const d = e.key === "ArrowLeft" ? -1 : 1;
              setHover((v) => Math.max(0, Math.min(pts.length - 1, (v ?? pts.length - 1) + d)));
            } else if (e.key === "Escape") setHover(null);
          }}
          onBlur={() => setHover(null)}
        >
          <defs>
            <linearGradient id={`fade-${gid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#f4b860" stopOpacity="0.28" />
              <stop offset="1" stopColor="#f4b860" stopOpacity="0" />
            </linearGradient>
            <filter id={`glow-${gid}`} x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="3" />
            </filter>
          </defs>

          {view.ticks.map((t, i) => (
            <g key={i}>
              <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} stroke="white" strokeOpacity={0.06} />
              <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill="var(--text-secondary)">
                {compactRupees(t)}
              </text>
            </g>
          ))}
          {view.xTicks.map((i) => (
            <text
              key={i}
              x={x(i)}
              y={H - 6}
              fontSize="11"
              fill="var(--text-secondary)"
              textAnchor={i === 0 ? "start" : i === pts.length - 1 ? "end" : "middle"}
            >
              {shortDate(pts[i].date)}
            </text>
          ))}

          {/* Hairline curtain under the value line. */}
          {pts.map((p, i) => (
            <line
              key={p.date}
              x1={x(i)}
              x2={x(i)}
              y1={view.baseline}
              y2={y(p.value)}
              stroke={`url(#fade-${gid})`}
              strokeWidth={Math.max(1, Math.min(3, (W / pts.length) * 0.35))}
            />
          ))}

          <path d={view.line("invested")} fill="none" stroke={PUT_IN} strokeWidth={1.5} strokeDasharray="4 4" strokeOpacity={0.8} />
          <path d={view.line("value")} fill="none" stroke={VALUE} strokeWidth={5} strokeOpacity={0.35} filter={`url(#glow-${gid})`} />
          <path d={view.line("value")} fill="none" stroke={VALUE} strokeWidth={2} strokeLinejoin="round" />

          {h !== null && (
            <g>
              <line x1={x(h)} x2={x(h)} y1={M.top - 8} y2={view.baseline} stroke="white" strokeOpacity={0.5} />
              <circle cx={x(h)} cy={y(pts[h].invested)} r={3.5} fill={PUT_IN} stroke="var(--night)" strokeWidth={2} />
              <circle cx={x(h)} cy={y(pts[h].value)} r={10} fill={VALUE} opacity={0.25} />
              <circle cx={x(h)} cy={y(pts[h].value)} r={4.5} fill={VALUE} stroke="var(--night)" strokeWidth={2} />
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
