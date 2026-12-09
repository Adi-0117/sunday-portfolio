import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";

import { db, schema } from "@/db";

import { lending, type Lending } from "./lending";
import { lookThrough, type ConstituentInput, type LookThrough } from "./lookthrough";
import { getPortfolio, type PortfolioView } from "./portfolio";

const { fundConstituents, fundDisclosures } = schema;

export type LookThroughView = LookThrough & {
  portfolio: PortfolioView;
  disclosureDates: Record<string, string>; // fund isin -> as-of date of the disclosure used
  lending: Lending;
};

export async function getLookThrough(slug: string): Promise<LookThroughView | null> {
  const portfolio = await getPortfolio(slug);
  if (!portfolio) return null;

  const fundIsins = portfolio.funds.map((f) => f.isin);
  const latest = fundIsins.length
    ? await db
        .select({
          fundIsin: fundDisclosures.fundIsin,
          asOf: sql<string>`max(${fundDisclosures.asOf})`.as("as_of"),
        })
        .from(fundDisclosures)
        .where(inArray(fundDisclosures.fundIsin, fundIsins))
        .groupBy(fundDisclosures.fundIsin)
    : [];

  const constituents: ConstituentInput[] = [];
  for (const { fundIsin, asOf } of latest) {
    const rows = await db
      .select({
        isin: fundConstituents.isin,
        name: fundConstituents.name,
        industry: fundConstituents.industry,
        assetType: fundConstituents.assetType,
        pctNav: fundConstituents.pctNav,
      })
      .from(fundConstituents)
      .where(and(eq(fundConstituents.fundIsin, fundIsin), eq(fundConstituents.asOf, asOf)));
    for (const r of rows) constituents.push({ ...r, fundIsin });
  }

  const fundInputs = portfolio.funds.map((f) => ({ isin: f.isin, name: f.name, value: f.value }));
  const lt = lookThrough(
    fundInputs,
    constituents,
    portfolio.stocks.map((s) => ({ isin: s.isin, name: s.name, industry: s.industry, value: s.value })),
  );
  return {
    ...lt,
    portfolio,
    disclosureDates: Object.fromEntries(latest.map((l) => [l.fundIsin, l.asOf])),
    lending: lending(fundInputs, constituents),
  };
}
