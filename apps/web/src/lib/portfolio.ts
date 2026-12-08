import "server-only";

import { asc, eq } from "drizzle-orm";

import { db, schema } from "@/db";
import { holdingFlows, netInvested, returnFromFlows, type Flow, type Return } from "./returns";

const { holdings, instruments, portfolios, transactions } = schema;

export type AssetClass = "equity_funds" | "debt_funds" | "hybrid_funds" | "stocks" | "other";

export const ASSET_CLASS_LABEL: Record<AssetClass, string> = {
  equity_funds: "Equity funds",
  debt_funds: "Debt funds",
  hybrid_funds: "Hybrid funds",
  stocks: "Stocks",
  other: "Other",
};

export type HoldingView = {
  isin: string;
  kind: "fund" | "equity";
  name: string;
  symbol: string | null;
  amc: string | null;
  plan: string | null;
  category: string | null;
  industry: string | null;
  assetClass: AssetClass;
  units: number;
  price: number;
  priceDate: string;
  value: number;
  /** Net cash put in; null when we have no purchase history (stocks, for now). */
  invested: number | null;
  ret: Return | null;
  firstInvested: string | null;
  weight: number; // share of the whole portfolio, 0..1
};

export type PortfolioView = {
  slug: string;
  name: string;
  isDemo: boolean;
  totalValue: number;
  funds: HoldingView[];
  stocks: HoldingView[];
  fundsValue: number;
  fundsInvested: number;
  fundsReturn: Return | null;
  fundsPriceDate: string | null;
  stocksPriceDate: string | null;
  firstInvested: string | null;
  allocation: { key: AssetClass; label: string; value: number; weight: number }[];
};

/** Map an AMFI/SEBI category to a broad asset class. Index funds and ETFs hold stocks. */
export function assetClassFor(kind: "fund" | "equity", category: string | null): AssetClass {
  if (kind === "equity") return "stocks";
  const c = (category ?? "").toLowerCase();
  if (c.startsWith("debt")) return "debt_funds";
  if (c.startsWith("hybrid")) return "hybrid_funds";
  if (c.startsWith("equity") || c.includes("index") || c.includes("etf")) return "equity_funds";
  return "other";
}

const maxDate = (ds: string[]) => (ds.length ? ds.reduce((a, b) => (a > b ? a : b)) : null);
const minDate = (ds: string[]) => (ds.length ? ds.reduce((a, b) => (a < b ? a : b)) : null);

export async function getPortfolio(slug: string): Promise<PortfolioView | null> {
  const [p] = await db.select().from(portfolios).where(eq(portfolios.slug, slug));
  if (!p) return null;

  const rows = await db
    .select({ h: holdings, i: instruments })
    .from(holdings)
    .innerJoin(instruments, eq(holdings.isin, instruments.isin))
    .where(eq(holdings.portfolioId, p.id));

  const txns = await db
    .select({
      isin: transactions.isin,
      date: transactions.date,
      kind: transactions.kind,
      amount: transactions.amount,
    })
    .from(transactions)
    .where(eq(transactions.portfolioId, p.id))
    .orderBy(asc(transactions.date));

  const txnsByIsin = Map.groupBy(txns, (t) => t.isin);
  const totalValue = rows.reduce((s, r) => s + r.h.value, 0);
  const allFlows: Flow[] = [];

  const views: HoldingView[] = rows.map(({ h, i }) => {
    const ts = txnsByIsin.get(h.isin) ?? [];
    const flows = holdingFlows(ts, h.value, h.priceDate);
    allFlows.push(...flows);
    return {
      isin: h.isin,
      kind: i.kind,
      name: i.name,
      symbol: i.symbol,
      amc: i.amc,
      plan: i.plan,
      category: i.category,
      industry: i.industry,
      assetClass: assetClassFor(i.kind, i.category),
      units: h.units,
      price: h.price,
      priceDate: h.priceDate,
      value: h.value,
      invested: ts.length ? netInvested(ts) : h.cost,
      ret: returnFromFlows(flows, h.priceDate),
      firstInvested: ts[0]?.date ?? null,
      weight: totalValue ? h.value / totalValue : 0,
    };
  });

  const funds = views.filter((v) => v.kind === "fund").sort((a, b) => b.value - a.value);
  const stocks = views.filter((v) => v.kind === "equity").sort((a, b) => b.value - a.value);
  const fundsPriceDate = maxDate(funds.map((f) => f.priceDate));

  const byClass = new Map<AssetClass, number>();
  for (const v of views) byClass.set(v.assetClass, (byClass.get(v.assetClass) ?? 0) + v.value);
  const order: AssetClass[] = ["equity_funds", "stocks", "debt_funds", "hybrid_funds", "other"];

  return {
    slug: p.slug,
    name: p.name,
    isDemo: p.isDemo,
    totalValue,
    funds,
    stocks,
    fundsValue: funds.reduce((s, f) => s + f.value, 0),
    fundsInvested: funds.reduce((s, f) => s + (f.invested ?? 0), 0),
    // Aggregate: every fund's flows, valued on each fund's own price date.
    fundsReturn: fundsPriceDate ? returnFromFlows(allFlows, fundsPriceDate) : null,
    fundsPriceDate,
    stocksPriceDate: minDate(stocks.map((s) => s.priceDate)),
    firstInvested: minDate(funds.flatMap((f) => (f.firstInvested ? [f.firstInvested] : []))),
    allocation: order
      .filter((k) => byClass.get(k))
      .map((k) => ({
        key: k,
        label: ASSET_CLASS_LABEL[k],
        value: byClass.get(k)!,
        weight: totalValue ? byClass.get(k)! / totalValue : 0,
      })),
  };
}
