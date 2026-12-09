import "server-only";

import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { db, schema } from "@/db";

import type { ExampleContext } from "./glossary-examples";
import { getLookThrough } from "./lookthrough-data";
import { getWhatIf } from "./whatif-data";

/** Gather the user's real numbers that glossary examples draw on. */
export async function loadExampleContext(slug: string): Promise<ExampleContext | null> {
  const [lt, w] = await Promise.all([getLookThrough(slug), getWhatIf(slug)]);
  if (!lt) return null;
  const p = lt.portfolio;

  const debtFunds = p.funds.filter((f) => f.assetClass === "debt_funds").map((f) => f.isin);
  const debtHoldings = debtFunds.length
    ? await db
        .select({
          name: schema.fundConstituents.name,
          rating: schema.fundConstituents.industry,
          pct: schema.fundConstituents.pctNav,
          fundIsin: schema.fundConstituents.fundIsin,
        })
        .from(schema.fundConstituents)
        .where(
          and(
            inArray(schema.fundConstituents.fundIsin, debtFunds),
            eq(schema.fundConstituents.assetType, "debt"),
            eq(
              schema.fundConstituents.asOf,
              sql`(SELECT max(as_of) FROM fund_disclosures d WHERE d.fund_isin = ${schema.fundConstituents.fundIsin})`,
            ),
          ),
        )
        .orderBy(desc(schema.fundConstituents.pctNav))
        .limit(3)
    : [];
  const fundName = new Map(p.funds.map((f) => [f.isin, f.name]));

  const inst = w?.equity?.instalments ?? [];
  const byFund = Map.groupBy(inst, (i) => i.fund);
  const sip = [...byFund.entries()].sort((a, b) => b[1].length - a[1].length)[0];
  const overlap = [...lt.overlap].sort((a, b) => b.pct - a.pct)[0];
  const names = new Map(lt.coveredFunds.map((f) => [f.isin, f.name]));
  const you = w?.equity?.scenarios.find((s) => s.key === "you");
  const bench = w?.equity?.scenarios.find((s) => s.key === "benchmark");
  const top = lt.companies[0];

  return {
    funds: p.funds.map((f) => ({
      name: f.name, plan: f.plan, category: f.category, units: f.units, price: f.price, value: f.value,
      invested: f.invested,
    })),
    stocks: p.stocks.map((s) => ({ name: s.name, symbol: s.symbol, isin: s.isin, units: s.units, value: s.value })),
    totalValue: p.totalValue,
    companyCount: lt.companies.length,
    topCompany: top ? { name: top.name, total: top.total, routes: top.routes.length } : null,
    maxOverlap: overlap ? { a: names.get(overlap.a) ?? "", b: names.get(overlap.b) ?? "", pct: overlap.pct } : null,
    composition: {
      equity: lt.composition.find((x) => x.key === "equity")?.amount ?? 0,
      debt: lt.composition.find((x) => x.key === "debt")?.amount ?? 0,
      cash: lt.composition.find((x) => x.key === "cash")?.amount ?? 0,
    },
    bench:
      w?.equity && you && bench
        ? {
            label: bench.label,
            you: you.value,
            benchmark: bench.value,
            months: Math.max(1, Math.round((Date.parse(w.asOf) - Date.parse(w.equity.firstDate)) / (30.44 * 86_400_000))),
          }
        : null,
    directCost: w?.directCosts[0]
      ? { name: w.directCosts[0].name, rupees: w.directCosts[0].directValue - w.directCosts[0].regularValue, annualDrag: w.directCosts[0].annualDrag }
      : null,
    bestInstalment: inst[0] ? { fund: inst[0].fund, date: inst[0].date, gain: inst[0].gain } : null,
    worstInstalment: inst.length > 1 ? { fund: inst.at(-1)!.fund, date: inst.at(-1)!.date, gain: inst.at(-1)!.gain } : null,
    sipCount: sip ? { fund: sip[0], count: sip[1].length, amount: sip[1][0].amount } : null,
    fundsReturn: p.fundsReturn,
    firstInvested: p.firstInvested,
    debtHoldings: debtHoldings.map((d) => ({ name: d.name, rating: d.rating, pct: d.pct, fund: fundName.get(d.fundIsin) ?? "" })),
  };
}
