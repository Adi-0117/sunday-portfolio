// Return calculations. Mirrors services/worker/src/sunday_worker/{xirr,analytics}.py;
// keep the two in step (both have tests built on the same cases).
// Dependency-free so it runs under `node --test` without a build.

/** A cash flow from the investor's point of view: negative = money put in. */
export type Flow = { date: string; amount: number }; // date: YYYY-MM-DD

export type Return = {
  value: number; // 0.06 == 6%
  /** true: XIRR, per year. false: plain gain since the first investment. */
  annualised: boolean;
};

/** Below a year, an annualised rate exaggerates (+6% in 5 months reads as ~15%/yr). */
export const MIN_DAYS_TO_ANNUALISE = 365;

const DAY_MS = 86_400_000;
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY_MS;

function npv(rate: number, flows: [number, number][]) {
  return flows.reduce((s, [t, cf]) => s + cf / (1 + rate) ** t, 0);
}
function dnpv(rate: number, flows: [number, number][]) {
  return flows.reduce((s, [t, cf]) => s - (t * cf) / (1 + rate) ** (t + 1), 0);
}

export function xirr(input: Flow[]): number | null {
  const cfs = input.filter((f) => f.amount !== 0).sort((a, b) => a.date.localeCompare(b.date));
  if (cfs.length < 2 || cfs.every((f) => f.amount > 0) || cfs.every((f) => f.amount < 0)) {
    return null;
  }
  const t0 = cfs[0].date;
  const flows: [number, number][] = cfs.map((f) => [days(t0, f.date) / 365, f.amount]);

  let rate = 0.1;
  for (let i = 0; i < 100; i++) {
    const f = npv(rate, flows);
    const df = dnpv(rate, flows);
    if (df === 0 || !Number.isFinite(f) || !Number.isFinite(df)) break;
    const next = rate - f / df;
    if (next <= -0.9999 || !Number.isFinite(next)) break;
    if (Math.abs(next - rate) < 1e-10) return next;
    rate = next;
  }

  let lo = -0.9999;
  let hi = 10_000;
  let fLo = npv(lo, flows);
  if (fLo * npv(hi, flows) > 0) return null;
  for (let i = 0; i < 300; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid, flows);
    if (Math.abs(fMid) < 1e-9 || hi - lo < 1e-12) return mid;
    if (fLo * fMid < 0) hi = mid;
    else [lo, fLo] = [mid, fMid];
  }
  return (lo + hi) / 2;
}

/** Plain gain under a year, XIRR from a year on: what fund factsheets do too. */
export function returnFromFlows(flows: Flow[], asOf: string): Return | null {
  const out = -flows.filter((f) => f.amount < 0).reduce((s, f) => s + f.amount, 0);
  if (!flows.length || out <= 0) return null;
  const first = flows.reduce((m, f) => (f.date < m ? f.date : m), flows[0].date);
  if (days(first, asOf) >= MIN_DAYS_TO_ANNUALISE) {
    const r = xirr(flows);
    return r === null ? null : { value: r, annualised: true };
  }
  const back = flows.filter((f) => f.amount > 0).reduce((s, f) => s + f.amount, 0);
  return { value: back / out - 1, annualised: false };
}

const OUTFLOW = new Set(["buy", "sip"]);
const INFLOW = new Set(["sell", "dividend_payout"]);

export type Txn = { date: string; kind: string; amount: number | null };

/** Cash flows for one holding: purchases out, redemptions/payouts in, today's value in. */
export function holdingFlows(txns: Txn[], value: number, asOf: string): Flow[] {
  const flows: Flow[] = [];
  for (const t of txns) {
    if (t.amount === null) continue;
    const amt = Math.abs(t.amount);
    if (OUTFLOW.has(t.kind)) flows.push({ date: t.date, amount: -amt });
    else if (INFLOW.has(t.kind)) flows.push({ date: t.date, amount: amt });
  }
  if (flows.length && value) flows.push({ date: asOf, amount: value });
  return flows;
}

/** Net cash put in: purchases minus redemptions. Reinvested dividends are not new money. */
export function netInvested(txns: Txn[]): number {
  let total = 0;
  for (const t of txns) {
    if (t.amount === null) continue;
    if (OUTFLOW.has(t.kind)) total += Math.abs(t.amount);
    else if (t.kind === "sell") total -= Math.abs(t.amount);
  }
  return total;
}
