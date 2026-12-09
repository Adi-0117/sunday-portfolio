// "How one event spreads": a story names companies; your money reaches each company
// directly or through funds. This lays out that flow (companies -> your holdings) as bands
// whose thickness is rupees. Pure: the server and the tests both use it.

import type { CompanyExposure } from "./lookthrough";

export type SpreadNode = { key: string; label: string; amount: number; y: number; h: number; slotTop: number };
export type SpreadLink = { from: string; to: string; amount: number; path: string };
export type Spread = {
  total: number;
  left: SpreadNode[]; // companies the story names that you own
  right: SpreadNode[]; // where that money sits: your shares or a fund
  links: SpreadLink[];
  width: number;
  height: number;
  x: { left: number; right: number; bar: number };
};

/** Pixel height of all bars together; a slot is never shorter than a two-line label. */
const BARS = 140;
const SLOT = 30;
const GAP = 6;
export const MAX_LEFT = 5;
export const MAX_RIGHT = 6;

type Flow = { from: string; fromLabel: string; to: string; toLabel: string; amount: number };

/** The money flows, with long tails folded into "Other". */
export function flows(companies: CompanyExposure[]): Flow[] {
  const byCompany = [...companies].filter((c) => c.total > 0).sort((a, b) => b.total - a.total);
  const keepLeft = new Set(byCompany.slice(0, MAX_LEFT).map((c) => c.isin));
  const raw: Flow[] = byCompany.flatMap((c) =>
    c.routes
      .filter((r) => r.amount > 0)
      .map((r) => ({
        from: keepLeft.has(c.isin) ? c.isin : "other-companies",
        fromLabel: keepLeft.has(c.isin) ? c.name : "Other companies",
        to: r.via === "direct" ? "direct" : (r.fundIsin ?? r.label),
        toLabel: r.via === "direct" ? "Your own shares" : r.label,
        amount: r.amount,
      })),
  );
  const byHolding = new Map<string, number>();
  for (const f of raw) byHolding.set(f.to, (byHolding.get(f.to) ?? 0) + f.amount);
  const keepRight = new Set([...byHolding].sort((a, b) => b[1] - a[1]).slice(0, MAX_RIGHT).map(([k]) => k));
  const merged = new Map<string, Flow>();
  for (const f of raw) {
    const g = keepRight.has(f.to) ? f : { ...f, to: "other-funds", toLabel: "Other funds" };
    const k = `${g.from}|${g.to}`;
    const prev = merged.get(k);
    merged.set(k, prev ? { ...prev, amount: prev.amount + g.amount } : { ...g });
  }
  return [...merged.values()];
}

function column(items: { key: string; label: string; amount: number }[], scale: number): SpreadNode[] {
  // Largest first, but "Other ..." always last.
  const sorted = [...items].sort((a, b) => (a.key.startsWith("other-") ? 1 : 0) - (b.key.startsWith("other-") ? 1 : 0) || b.amount - a.amount);
  let top = 0;
  return sorted.map((it) => {
    const h = Math.max(2, it.amount * scale);
    const slot = Math.max(h, SLOT);
    const node = { ...it, h, slotTop: top, y: top + (slot - h) / 2 };
    top += slot + GAP;
    return node;
  });
}

export function layoutSpread(companies: CompanyExposure[], width = 640): Spread | null {
  const fl = flows(companies);
  const total = fl.reduce((s, f) => s + f.amount, 0);
  if (!fl.length || total <= 0) return null;
  const scale = BARS / total;
  const sum = (key: "from" | "to") => {
    const m = new Map<string, { key: string; label: string; amount: number }>();
    for (const f of fl) {
      const k = f[key];
      const label = key === "from" ? f.fromLabel : f.toLabel;
      const prev = m.get(k);
      m.set(k, { key: k, label, amount: (prev?.amount ?? 0) + f.amount });
    }
    return [...m.values()];
  };
  const left = column(sum("from"), scale);
  const right = column(sum("to"), scale);
  const height = Math.max(...[left, right].map((c) => { const n = c[c.length - 1]; return n.slotTop + Math.max(n.h, SLOT); }));
  const x = { left: Math.round(width * 0.3), right: Math.round(width * 0.62), bar: 8 };

  // Stack bands inside each bar in the order of the other column, so they cross as little as possible.
  const order = (nodes: SpreadNode[]) => new Map(nodes.map((n, i) => [n.key, i]));
  const li = order(left);
  const ri = order(right);
  const cursorL = new Map(left.map((n) => [n.key, n.y]));
  const cursorR = new Map(right.map((n) => [n.key, n.y]));
  const sorted = [...fl].sort((a, b) => li.get(a.from)! - li.get(b.from)! || ri.get(a.to)! - ri.get(b.to)!);
  const links: SpreadLink[] = [];
  // Left side: bands in right-node order; right side: bands in left-node order.
  const leftBands = new Map<string, number>();
  for (const f of sorted) {
    leftBands.set(`${f.from}|${f.to}`, cursorL.get(f.from)!);
    cursorL.set(f.from, cursorL.get(f.from)! + f.amount * scale);
  }
  for (const f of [...fl].sort((a, b) => ri.get(a.to)! - ri.get(b.to)! || li.get(a.from)! - li.get(b.from)!)) {
    const h = f.amount * scale;
    const y0 = leftBands.get(`${f.from}|${f.to}`)!;
    const y1 = cursorR.get(f.to)!;
    cursorR.set(f.to, y1 + h);
    const x0 = x.left + x.bar;
    const x1 = x.right;
    const xm = (x0 + x1) / 2;
    const r = (n: number) => Math.round(n * 10) / 10;
    links.push({
      from: f.from,
      to: f.to,
      amount: f.amount,
      path: `M${x0},${r(y0)} C${xm},${r(y0)} ${xm},${r(y1)} ${x1},${r(y1)} L${x1},${r(y1 + h)} C${xm},${r(y1 + h)} ${xm},${r(y0 + h)} ${x0},${r(y0 + h)} Z`,
    });
  }
  return { total, left, right, links, width, height, x };
}
