// What the portfolio was worth on past dates: the units you actually held that day times
// that day's price. Not a replay into anything else (that's whatif.ts). Pure, so tested.

import type { Price } from "./whatif";

/** Last price on or before `date`; before the first price, the first one. */
function navOn(series: Price[], date: string): number {
  if (date < series[0].date) return series[0].nav;
  let lo = 0;
  let hi = series.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (series[mid].date <= date) lo = mid;
    else hi = mid - 1;
  }
  return series[lo].nav;
}

export type UnitTxn = { date: string; kind: string; units: number | null; amount: number | null };

const UNITS_IN = new Set(["buy", "sip", "dividend_reinvest", "switch_in"]);
const UNITS_OUT = new Set(["sell", "switch_out", "redemption"]);
const CASH_IN = new Set(["buy", "sip"]); // new money; reinvested dividends are not

export type PathPoint = { date: string; value: number; invested: number };

/** Units held after every transaction up to and including `date`. */
export function unitsHeld(txns: UnitTxn[], date: string): number {
  let units = 0;
  for (const t of txns) {
    if (t.date > date || t.units === null) continue;
    const u = Math.abs(t.units);
    if (UNITS_IN.has(t.kind)) units += u;
    else if (UNITS_OUT.has(t.kind)) units -= u;
  }
  return Math.max(units, 0);
}

/** Net new money put in up to and including `date` (purchases minus sales). */
export function investedBy(txns: UnitTxn[], date: string): number {
  let total = 0;
  for (const t of txns) {
    if (t.date > date || t.amount === null) continue;
    if (CASH_IN.has(t.kind)) total += Math.abs(t.amount);
    else if (t.kind === "sell") total -= Math.abs(t.amount);
  }
  return total;
}

/**
 * Value and money-in across several holdings on each date. A holding counts from its first
 * transaction; dates before any price exists use the first known price.
 */
export function portfolioPath(items: { txns: UnitTxn[]; series: Price[] }[], dates: string[]): PathPoint[] {
  return dates.map((date) => {
    let value = 0;
    let invested = 0;
    for (const { txns, series } of items) {
      if (!series.length || !txns.length || txns[0].date > date) continue;
      value += unitsHeld(txns, date) * navOn(series, date);
      invested += investedBy(txns, date);
    }
    return { date, value, invested };
  });
}

/** Every date any series has a price on, from `from` to `to`, sorted. */
export function priceDates(series: Price[][], from: string, to: string): string[] {
  const set = new Set<string>();
  for (const s of series) for (const p of s) if (p.date >= from && p.date <= to) set.add(p.date);
  return [...set].sort();
}

/** Change between the first and last price of the last `days` days (null without two prices). */
export function changeOver(series: Price[], days: number, asOf: string): { from: string; pct: number } | null {
  const since = shiftDays(asOf, -days);
  const window = series.filter((p) => p.date >= since && p.date <= asOf);
  if (window.length < 2 || !window[0].nav) return null;
  return { from: window[0].date, pct: window[window.length - 1].nav / window[0].nav - 1 };
}

export function shiftDays(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
