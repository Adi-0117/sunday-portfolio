import "server-only";

import { and, asc, eq, inArray } from "drizzle-orm";

import { db, schema } from "@/db";

import { changeOver, portfolioPath, priceDates, shiftDays, type PathPoint, type UnitTxn } from "./history";
import type { PortfolioView } from "./portfolio";
import type { Price } from "./whatif";

const { instruments, navHistory, portfolios, transactions } = schema;

export type Spark = { points: number[]; change: { from: string; pct: number } | null };

export type PortfolioHistory = {
  /** Mutual funds only: their price history is long; stock prices only start recently. */
  funds: PathPoint[];
  sparks: Record<string, Spark>;
};

const SPARK_DAYS = 120;
const CHANGE_DAYS = 30;

export async function getPortfolioHistory(p: PortfolioView): Promise<PortfolioHistory> {
  const all = [...p.funds, ...p.stocks];
  if (!all.length) return { funds: [], sparks: {} };
  const isins = all.map((h) => h.isin);

  const [txns, meta] = await Promise.all([
    db
      .select({ isin: transactions.isin, date: transactions.date, kind: transactions.kind, units: transactions.units, amount: transactions.amount })
      .from(transactions)
      .innerJoin(portfolios, eq(portfolios.id, transactions.portfolioId))
      .where(and(eq(portfolios.slug, p.slug), inArray(transactions.isin, isins)))
      .orderBy(asc(transactions.date)),
    db.select({ isin: instruments.isin, growthIsin: instruments.growthIsin }).from(instruments).where(inArray(instruments.isin, isins)),
  ]);
  // IDCW plans pay their return out as units, so their own NAV stays flat (a daily-IDCW liquid
  // fund sits at the same price for months). The Growth plan of the same scheme shows the trend.
  const growthOf = new Map(meta.filter((m) => m.growthIsin && m.growthIsin !== m.isin).map((m) => [m.isin, m.growthIsin!]));
  const prices = await db
    .select()
    .from(navHistory)
    .where(inArray(navHistory.isin, [...new Set([...isins, ...growthOf.values()])]))
    .orderBy(asc(navHistory.date));

  const txnsBy = Map.groupBy(txns as (UnitTxn & { isin: string })[], (t) => t.isin);
  const seriesBy = new Map<string, Price[]>();
  for (const r of prices) {
    const s = seriesBy.get(r.isin) ?? [];
    s.push({ date: r.date, nav: r.nav });
    seriesBy.set(r.isin, s);
  }

  const sparks: Record<string, Spark> = {};
  for (const h of all) {
    const growth = seriesBy.get(growthOf.get(h.isin) ?? "");
    // The statement price counts too, so a holding with a thin history still gets a line.
    const series = growth?.length ? growth : withPoint(seriesBy.get(h.isin) ?? [], { date: h.priceDate, nav: h.price });
    const since = shiftDays(h.priceDate, -SPARK_DAYS);
    sparks[h.isin] = {
      points: series.filter((x) => x.date >= since).map((x) => x.nav),
      change: changeOver(series, CHANGE_DAYS, h.priceDate),
    };
  }

  const items = p.funds
    .map((f) => ({ txns: txnsBy.get(f.isin) ?? [], series: seriesBy.get(f.isin) ?? [] }))
    .filter((i) => i.txns.length && i.series.length);
  const first = items.map((i) => i.txns[0].date).sort()[0];
  const funds =
    first && p.fundsPriceDate
      ? portfolioPath(items, priceDates(items.map((i) => i.series), first, p.fundsPriceDate))
      : [];

  return { funds, sparks };
}

function withPoint(series: Price[], point: Price): Price[] {
  if (series.some((s) => s.date === point.date)) return series;
  return [...series, point].sort((a, b) => a.date.localeCompare(b.date));
}
