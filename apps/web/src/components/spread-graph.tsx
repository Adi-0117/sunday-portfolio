"use client";

import { useState } from "react";

import { displayName, rupees } from "@/lib/format";
import type { Spread } from "@/lib/spread";

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Companies a story names (left) -> where your money in them sits (right). Band thickness
 * is rupees. One hue: the bands encode amount, and every node is labelled by name.
 */
export function SpreadGraph({ spread, caption }: { spread: Spread; caption: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const { left, right, links, width, height, x } = spread;
  const name = new Map([...left, ...right].map((n) => [n.key, displayName(n.label)]));
  const tip = hover === null ? null : links[hover];
  const pad = 6;

  return (
    <figure className="m-0">
      <div className="relative overflow-x-auto">
        <svg
          viewBox={`0 ${-pad} ${width} ${height + pad * 2}`}
          className="min-w-[560px]"
          width="100%"
          role="group"
          aria-label={caption}
          onMouseLeave={() => setHover(null)}
        >
          {links.map((l, i) => (
            <path
              key={`${l.from}|${l.to}`}
              d={l.path}
              fill="var(--series-1)"
              fillOpacity={hover === null ? 0.28 : hover === i ? 0.55 : 0.12}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              tabIndex={0}
              role="img"
              aria-label={`${rupees(l.amount)} in ${name.get(l.from)} through ${name.get(l.to)}`}
              className="cursor-default outline-none"
            />
          ))}
          {left.map((n) => (
            <g key={n.key}>
              <rect x={x.left} y={n.y} width={x.bar} height={n.h} rx={Math.min(4, n.h / 2)} fill="var(--series-1)" />
              <text x={x.left - 8} y={n.y + n.h / 2 - 2} textAnchor="end" className="fill-[var(--text-primary)] text-[12px]">
                {clip(name.get(n.key)!, 26)}
              </text>
              <text x={x.left - 8} y={n.y + n.h / 2 + 12} textAnchor="end" className="fill-[var(--text-secondary)] text-[11px] tabular-nums">
                {rupees(n.amount)}
              </text>
            </g>
          ))}
          {right.map((n) => (
            <g key={n.key}>
              <rect x={x.right} y={n.y} width={x.bar} height={n.h} rx={Math.min(4, n.h / 2)} fill="var(--series-1)" />
              <text x={x.right + x.bar + 8} y={n.y + n.h / 2 - 2} className="fill-[var(--text-primary)] text-[12px]">
                {clip(name.get(n.key)!, 32)}
              </text>
              <text x={x.right + x.bar + 8} y={n.y + n.h / 2 + 12} className="fill-[var(--text-secondary)] text-[11px] tabular-nums">
                {rupees(n.amount)}
              </text>
            </g>
          ))}
        </svg>
        {tip && (
          <div
            role="status"
            className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2 rounded-md border border-[var(--border)] bg-[var(--surface-1)] px-2.5 py-1.5 text-xs shadow-sm"
          >
            <span className="font-semibold tabular-nums">{rupees(tip.amount)}</span> in {name.get(tip.from)} through{" "}
            {name.get(tip.to)}
          </div>
        )}
      </div>
      <figcaption className="mt-1 text-xs text-[var(--text-secondary)]">{caption}</figcaption>
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-[var(--text-secondary)]">As a table</summary>
        <table className="mt-2 w-full text-left">
          <thead>
            <tr className="text-[var(--text-secondary)]">
              <th className="py-1 font-medium">Company</th>
              <th className="py-1 font-medium">Through</th>
              <th className="py-1 text-right font-medium">Your money</th>
            </tr>
          </thead>
          <tbody>
            {links.map((l) => (
              <tr key={`${l.from}|${l.to}`} className="border-t border-[var(--border)]">
                <td className="py-1">{name.get(l.from)}</td>
                <td className="py-1">{name.get(l.to)}</td>
                <td className="py-1 text-right tabular-nums">{rupees(l.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
