// What-ifs: replay your real cash flows (same dates, same amounts) into something else.
// Nothing here predicts anything. Every number is "what would have happened".
// Pure functions, no I/O, so they run under `node --test`.

export type Price = { date: string; nav: number }; // YYYY-MM-DD, sorted ascending
export type CashFlow = { date: string; amount: number }; // + money in (buy/SIP), − money out (sell)

/** Last price on or before `date` (funds don't price on holidays). Falls back to the first. */
export function navOn(series: Price[], date: string): number {
  if (!series.length) throw new Error("empty price series");
  let lo = 0;
  let hi = series.length - 1;
  if (date < series[0].date) return series[0].nav;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (series[mid].date <= date) lo = mid;
    else hi = mid - 1;
  }
  return series[lo].nav;
}

/** Units held after replaying `flows` up to and including `date`. */
export function unitsOn(flows: CashFlow[], series: Price[], date: string): number {
  let units = 0;
  for (const f of flows) {
    if (f.date > date) continue;
    units += f.amount / navOn(series, f.date);
  }
  return Math.max(units, 0);
}

export function valueOn(flows: CashFlow[], series: Price[], date: string): number {
  return unitsOn(flows, series, date) * navOn(series, date);
}

/** Fixed deposit: each deposit compounds quarterly, as Indian bank FDs do. */
export function fdValueOn(flows: CashFlow[], annualRate: number, date: string): number {
  let v = 0;
  for (const f of flows) {
    if (f.date > date) continue;
    const years = (Date.parse(date) - Date.parse(f.date)) / (365 * 86_400_000);
    v += f.amount * (1 + annualRate / 4) ** (4 * years);
  }
  return v;
}

export function investedOn(flows: CashFlow[], date: string): number {
  return flows.filter((f) => f.date <= date).reduce((s, f) => s + f.amount, 0);
}

/** Weekly dates from `start` to `end`, always including both ends. */
export function weeklyDates(start: string, end: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(start); t < Date.parse(end); t += 7 * 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  out.push(end);
  return out;
}

/**
 * Yearly cost of a Regular plan versus its Direct twin over the same days: how much
 * faster the Direct NAV grew, annualised. Both are Growth options, so this is the
 * distributor commission plus any other expense difference.
 */
export function annualDrag(regular: Price[], direct: Price[], from: string, to: string): number {
  const r = navOn(regular, to) / navOn(regular, from);
  const d = navOn(direct, to) / navOn(direct, from);
  const years = (Date.parse(to) - Date.parse(from)) / (365 * 86_400_000);
  if (years <= 0) return 0;
  return (d / r) ** (1 / years) - 1;
}

export type Instalment = {
  fund: string;
  date: string;
  amount: number;
  navThen: number;
  /** Gain on this one instalment from its purchase day to today. */
  gain: number;
};

/** Every purchase with how it has done on its own. Teaches rupee-cost averaging. */
export function instalments(
  fund: string,
  flows: CashFlow[],
  series: Price[],
  asOf: string,
): Instalment[] {
  const now = navOn(series, asOf);
  return flows
    .filter((f) => f.amount > 0)
    .map((f) => {
      const navThen = navOn(series, f.date);
      return { fund, date: f.date, amount: f.amount, navThen, gain: now / navThen - 1 };
    });
}
