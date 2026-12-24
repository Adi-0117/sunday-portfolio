"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { compactRupees, monthLabel, rupees, shortDate } from "@/lib/format";

export type LineSeries = {
  key: string;
  label: string;
  color: string;
  /** Dashed, for reference lines such as "money put in". */
  dashed?: boolean;
  values: number[];
};

type Props = {
  dates: string[];
  series: LineSeries[];
  ariaLabel: string;
};

// Rupee values only for now; formatters live here because server components
// can't pass functions to a client component.
const format = rupees;
const formatAxis = compactRupees;

const H = 300;
/** Below this the names at the line ends don't fit; the legend underneath has them anyway. */
const NARROW = 560;

/** Multi-series line chart: one y-axis, crosshair + tooltip, labels at line ends. */
export function LineChart({ dates, series, ariaLabel }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const boxRef = useRef<HTMLElement>(null);
  // Drawn at the real width, so the labels stay legible on a phone.
  const [W, setW] = useState(760);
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
  const narrow = W < NARROW;
  const M = useMemo(() => ({ top: 12, right: narrow ? 16 : 150, bottom: 28, left: 56 }), [narrow]);

  const { x, y, ticks, xTicks } = useMemo(() => {
    const all = series.flatMap((s) => s.values);
    const lo = Math.min(...all);
    const hi = Math.max(...all);
    const pad = (hi - lo) * 0.08 || hi * 0.05 || 1;
    const y0 = Math.max(0, lo - pad);
    const y1 = hi + pad;
    const innerW = W - M.left - M.right;
    const innerH = H - M.top - M.bottom;
    const x = (i: number) => M.left + (dates.length > 1 ? (i / (dates.length - 1)) * innerW : innerW / 2);
    const y = (v: number) => M.top + innerH - ((v - y0) / (y1 - y0)) * innerH;
    const ticks = Array.from({ length: 4 }, (_, k) => y0 + ((y1 - y0) * k) / 3);
    // One tick per month, at the first point that falls in that month.
    const xTicks: number[] = [];
    let last = "";
    dates.forEach((d, i) => {
      const ym = d.slice(0, 7);
      if (ym !== last) xTicks.push(i);
      last = ym;
    });
    const every = Math.ceil((xTicks.length * 52) / innerW);
    const spaced = xTicks.filter((_, i) => i % every === 0);
    return { x, y, ticks, xTicks: spaced };
  }, [dates, series, W, M]);

  // Labels at the right end, nudged apart so they never overlap.
  const endLabels = useMemo(() => {
    const items = series
      .map((s) => ({ s, y: y(s.values[s.values.length - 1]) }))
      .sort((a, b) => a.y - b.y);
    for (let i = 1; i < items.length; i++) {
      if (items[i].y - items[i - 1].y < 16) items[i].y = items[i - 1].y + 16;
    }
    return items;
  }, [series, y]);

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const rect = svgRef.current!.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const innerW = W - M.left - M.right;
    const i = Math.round(((px - M.left) / innerW) * (dates.length - 1));
    setHover(Math.min(dates.length - 1, Math.max(0, i)));
  }

  const path = (vals: number[]) => vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");

  return (
    <figure ref={boxRef} className="relative">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full touch-pan-y select-none"
        role="img"
        aria-label={`${ariaLabel}. Use the arrow keys to read values.`}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            const d = e.key === "ArrowLeft" ? -1 : 1;
            setHover((v) => Math.max(0, Math.min(dates.length - 1, (v ?? dates.length - 1) + d)));
          } else if (e.key === "Escape") setHover(null);
        }}
        onBlur={() => setHover(null)}
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={1} />
            <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--text-secondary)">
              {formatAxis(t)}
            </text>
          </g>
        ))}
        {xTicks.map((i) => (
          <text key={i} x={x(i)} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--text-secondary)">
            {monthLabel(dates[i])}
          </text>
        ))}
        {series.map((s) => (
          <path
            key={s.key}
            d={path(s.values)}
            fill="none"
            stroke={s.color}
            strokeWidth={2}
            strokeDasharray={s.dashed ? "5 4" : undefined}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
        {!narrow && endLabels.map(({ s, y: ly }) => (
          <text key={s.key} x={W - M.right + 10} y={ly} dy="0.32em" fontSize={12} fill="var(--text-primary)">
            {s.label}
          </text>
        ))}
        {hover !== null && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={M.top} y2={H - M.bottom} stroke="var(--text-secondary)" strokeWidth={1} />
            {series.map((s) => (
              <circle
                key={s.key}
                cx={x(hover)}
                cy={y(s.values[hover])}
                r={4.5}
                fill={s.color}
                stroke="var(--surface-0)"
                strokeWidth={2}
              />
            ))}
          </g>
        )}
        {/* Hit area larger than the marks. */}
        <rect x={M.left} y={M.top} width={W - M.left - M.right} height={H - M.top - M.bottom} fill="transparent" />
      </svg>

      {hover !== null && (
        <div
          role="tooltip"
          className="pointer-events-none absolute top-2 z-10 rounded-md border border-[var(--border)] bg-[var(--surface-1)] px-3 py-2 text-xs shadow-lg"
          style={{
            left: `${(x(hover) / W) * 100}%`,
            transform: x(hover) > W / 2 ? "translateX(calc(-100% - 12px))" : "translateX(12px)",
          }}
        >
          <div className="mb-1 font-medium text-[var(--text-primary)]">{shortDate(dates[hover])}</div>
          <ul className="space-y-0.5">
            {[...series]
              .sort((a, b) => b.values[hover] - a.values[hover])
              .map((s) => (
                <li key={s.key} className="flex items-center justify-between gap-4">
                  <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <span aria-hidden className="inline-block h-0.5 w-3" style={{ background: s.color }} />
                    {s.label}
                  </span>
                  <span className="tabular-nums text-[var(--text-primary)]">{format(s.values[hover])}</span>
                </li>
              ))}
          </ul>
        </div>
      )}

      <figcaption>
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {series.map((s) => (
            <li key={s.key} className="flex items-center gap-2">
              <svg width="18" height="8" aria-hidden>
                <line x1="0" x2="18" y1="4" y2="4" stroke={s.color} strokeWidth="2" strokeDasharray={s.dashed ? "5 4" : undefined} />
              </svg>
              <span>{s.label}</span>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}
