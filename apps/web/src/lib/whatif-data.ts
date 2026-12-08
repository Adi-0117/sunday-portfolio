import "server-only";

import { and, asc, eq, gte, inArray } from "drizzle-orm";

import { db, schema } from "@/db";

import { getPortfolio, type AssetClass } from "./portfolio";
import { returnFromFlows, type Return } from "./returns";
import {
  annualDrag,
  fdValueOn,
  instalments,
  investedOn,
  valueOn,
  weeklyDates,
  type CashFlow,
  type Instalment,
  type Price,
} from "./whatif";

const { benchmarks, instruments, navHistory, transactions } = schema;

/** Assumed FD rate for the "safe" yardstick. Shown on the page as an assumption. */
export const FD_RATE = 0.07;

export type Scenario = {
  key: "you" | "benchmark" | "fd";
  label: string;
  value: number;
  ret: Return | null;
};

export type DirectCost = {
  name: string;
  plan: string | null;
  regularValue: number;
  directValue: number;
  annualDrag: number;
};

export type ParkedCash = {
  name: string;
  invested: number;
  value: number;
  ret: Return | null;
  fdValue: number;
  fdRet: Return | null;
};

export type WhatIfView = {
  isDemo: boolean;
  asOf: string;
  /** Equity SIPs: where the choice of fund matters. Null if there are none. */
  equity: {
    firstDate: string;
    invested: number;
    scenarios: Scenario[];
    path: { date: string; you: number; benchmark: number; fd: number; invested: number }[];
    instalments: Instalment[];
  } | null;
  /** Debt/liquid money is parked cash: compare it with an FD, not with the stock market. */
  parked: ParkedCash[];
  directCosts: DirectCost[];
  skippedFunds: string[];
};

const OUT_KINDS = new Set(["buy", "sip"]);

export async function getWhatIf(slug: string): Promise<WhatIfView | null> {
  const portfolio = await getPortfolio(slug);
  if (!portfolio || !portfolio.funds.length) return null;

  const fundIsins = portfolio.funds.map((f) => f.isin);
  const meta = await db
    .select({
      isin: instruments.isin,
      growthIsin: instruments.growthIsin,
      directGrowthIsin: instruments.directGrowthIsin,
    })
    .from(instruments)
    .where(inArray(instruments.isin, fundIsins));
  const metaBy = new Map(meta.map((m) => [m.isin, m]));

  const [bench] = await db
    .select()
    .from(benchmarks)
    .where(and(eq(benchmarks.scope, portfolio.isDemo ? "demo" : "real"), eq(benchmarks.key, "nifty50")));
  if (!bench) return null;

  // Cash flows per fund: purchases in, redemptions out. Dividend reinvestments and
  // taxes aren't new money, so they're left out.
  const txns = await db
    .select({ isin: transactions.isin, date: transactions.date, kind: transactions.kind, amount: transactions.amount })
    .from(transactions)
    .innerJoin(schema.portfolios, eq(schema.portfolios.id, transactions.portfolioId))
    .where(and(eq(schema.portfolios.slug, slug), inArray(transactions.isin, fundIsins)))
    .orderBy(asc(transactions.date));
  const flowsBy = new Map<string, CashFlow[]>();
  for (const t of txns) {
    if (t.amount === null) continue;
    const amount = OUT_KINDS.has(t.kind) ? Math.abs(t.amount) : t.kind === "sell" ? -Math.abs(t.amount) : 0;
    if (!amount) continue;
    flowsBy.set(t.isin, [...(flowsBy.get(t.isin) ?? []), { date: t.date, amount }]);
  }
  const allFlows = [...flowsBy.values()].flat().sort((a, b) => a.date.localeCompare(b.date));
  if (!allFlows.length) return null;
  const firstDate = allFlows[0].date;

  const needed = new Set<string>([bench.isin]);
  for (const m of meta) {
    if (m.growthIsin) needed.add(m.growthIsin);
    if (m.directGrowthIsin) needed.add(m.directGrowthIsin);
  }
  const prices = await db
    .select()
    .from(navHistory)
    .where(and(inArray(navHistory.isin, [...needed]), gte(navHistory.date, shiftDays(firstDate, -10))))
    .orderBy(asc(navHistory.date));
  const seriesBy = new Map<string, Price[]>();
  for (const p of prices) seriesBy.set(p.isin, [...(seriesBy.get(p.isin) ?? []), { date: p.date, nav: p.nav }]);

  const benchSeries = seriesBy.get(bench.isin);
  if (!benchSeries?.length) return null;

  // Replay each fund into its own Growth-option prices (total return, even for IDCW plans).
  const replayed: { name: string; isin: string; cls: AssetClass; flows: CashFlow[]; series: Price[] }[] = [];
  const skippedFunds: string[] = [];
  for (const f of portfolio.funds) {
    const flows = flowsBy.get(f.isin);
    const series = seriesBy.get(metaBy.get(f.isin)?.growthIsin ?? "");
    if (!flows?.length) continue;
    if (!series?.length) {
      skippedFunds.push(f.name);
      continue;
    }
    replayed.push({ name: f.name, isin: f.isin, cls: f.assetClass, flows, series });
  }

  // Value everything on the latest date every series has a price for.
  const asOf = [benchSeries, ...replayed.map((r) => r.series)]
    .map((s) => s[s.length - 1].date)
    .reduce((a, b) => (a < b ? a : b));

  const retFor = (flows: CashFlow[], value: number) =>
    returnFromFlows([...flows.map((f) => ({ date: f.date, amount: -f.amount })), { date: asOf, amount: value }], asOf);

  // Equity and hybrid funds compete with an index fund; debt funds are parked cash.
  const growth = replayed.filter((r) => r.cls !== "debt_funds");
  const parkedFunds = replayed.filter((r) => r.cls === "debt_funds");

  let equity: WhatIfView["equity"] = null;
  if (growth.length) {
    const flows = growth.flatMap((r) => r.flows).sort((a, b) => a.date.localeCompare(b.date));
    const start = flows[0].date;
    const path = weeklyDates(start, asOf).map((d) => ({
      date: d,
      you: growth.reduce((s, r) => s + valueOn(r.flows, r.series, d), 0),
      benchmark: valueOn(flows, benchSeries, d),
      fd: fdValueOn(flows, FD_RATE, d),
      invested: investedOn(flows, d),
    }));
    const end = path[path.length - 1];
    equity = {
      firstDate: start,
      invested: end.invested,
      path,
      scenarios: [
        { key: "you", label: "Your equity funds", value: end.you, ret: retFor(flows, end.you) },
        { key: "benchmark", label: bench.label, value: end.benchmark, ret: retFor(flows, end.benchmark) },
        { key: "fd", label: `Fixed deposit at ${(FD_RATE * 100).toFixed(0)}%`, value: end.fd, ret: retFor(flows, end.fd) },
      ],
      instalments: growth
        .flatMap((r) => instalments(r.name, r.flows, r.series, asOf))
        .sort((a, b) => b.gain - a.gain),
    };
  }

  const parked: ParkedCash[] = parkedFunds.map((r) => {
    const value = valueOn(r.flows, r.series, asOf);
    const fdValue = fdValueOn(r.flows, FD_RATE, asOf);
    return {
      name: r.name,
      invested: investedOn(r.flows, asOf),
      value,
      ret: retFor(r.flows, value),
      fdValue,
      fdRet: retFor(r.flows, fdValue),
    };
  });

  const directCosts: DirectCost[] = [];
  for (const r of replayed) {
    const m = metaBy.get(r.isin);
    const direct = seriesBy.get(m?.directGrowthIsin ?? "");
    if (!m?.directGrowthIsin || m.directGrowthIsin === m.growthIsin || !direct?.length) continue;
    const fund = portfolio.funds.find((f) => f.isin === r.isin)!;
    directCosts.push({
      name: r.name,
      plan: fund.plan,
      regularValue: valueOn(r.flows, r.series, asOf),
      directValue: valueOn(r.flows, direct, asOf),
      annualDrag: annualDrag(r.series, direct, r.flows[0].date, asOf),
    });
  }

  return { isDemo: portfolio.isDemo, asOf, equity, parked, directCosts, skippedFunds };
}

function shiftDays(iso: string, days: number) {
  return new Date(Date.parse(iso) + days * 86_400_000).toISOString().slice(0, 10);
}
