// Look-through: turn "₹25,000 in a small cap fund" into "₹510 of HDFC Bank, ₹450 of
// TD Power, ...". Pure functions, no I/O, so they run under `node --test`.

export type FundInput = { isin: string; name: string; value: number };
export type ConstituentInput = {
  fundIsin: string;
  isin: string;
  name: string;
  industry: string | null;
  assetType: "equity" | "debt" | "other";
  pctNav: number; // 0..1
};
export type StockInput = { isin: string; name: string; industry: string | null; value: number };

export type Route = { via: "direct" | "fund"; fundIsin?: string; label: string; amount: number };

export type CompanyExposure = {
  isin: string;
  name: string;
  industry: string;
  total: number;
  routes: Route[]; // largest first
};

export type LookThrough = {
  companies: CompanyExposure[];
  sectors: { industry: string; amount: number }[];
  /** Everything, split by what the money is actually in. Sums to the portfolio total. */
  composition: { key: "equity" | "debt" | "cash" | "unknown"; amount: number }[];
  coveredFunds: FundInput[];
  missingFunds: FundInput[];
  /** Pairwise overlap between equity funds: sum over shared stocks of the smaller weight. */
  overlap: { a: string; b: string; pct: number }[];
};

export const UNCLASSIFIED = "Unclassified";

export function lookThrough(
  funds: FundInput[],
  constituents: ConstituentInput[],
  stocks: StockInput[],
): LookThrough {
  const byFund = Map.groupBy(constituents, (c) => c.fundIsin);
  const industryOf = new Map<string, string>();
  for (const c of constituents) if (c.industry && c.assetType === "equity") industryOf.set(c.isin, c.industry);

  const companies = new Map<string, CompanyExposure>();
  const add = (isin: string, name: string, industry: string | null, route: Route) => {
    let e = companies.get(isin);
    if (!e) {
      e = { isin, name, industry: industry ?? industryOf.get(isin) ?? UNCLASSIFIED, total: 0, routes: [] };
      companies.set(isin, e);
    }
    e.total += route.amount;
    e.routes.push(route);
  };

  let equity = 0;
  let debt = 0;
  let cash = 0;
  let unknown = 0;
  const coveredFunds: FundInput[] = [];
  const missingFunds: FundInput[] = [];

  for (const f of funds) {
    const cs = byFund.get(f.isin);
    if (!cs?.length) {
      missingFunds.push(f);
      unknown += f.value;
      continue;
    }
    coveredFunds.push(f);
    let covered = 0;
    for (const c of cs) {
      const amount = f.value * c.pctNav;
      covered += c.pctNav;
      if (c.assetType === "equity") {
        equity += amount;
        add(c.isin, c.name, c.industry, { via: "fund", fundIsin: f.isin, label: f.name, amount });
      } else if (c.assetType === "debt") {
        debt += amount;
      } else {
        cash += amount;
      }
    }
    // Whatever the disclosure doesn't list by ISIN is cash, repo and net current assets.
    cash += f.value * Math.max(0, 1 - covered);
  }

  for (const s of stocks) {
    equity += s.value;
    add(s.isin, s.name, s.industry, { via: "direct", label: "You hold it directly", amount: s.value });
  }

  const list = [...companies.values()].sort((a, b) => b.total - a.total);
  for (const c of list) c.routes.sort((a, b) => b.amount - a.amount);

  const sectorMap = new Map<string, number>();
  for (const c of list) sectorMap.set(c.industry, (sectorMap.get(c.industry) ?? 0) + c.total);

  return {
    companies: list,
    sectors: [...sectorMap.entries()]
      .map(([industry, amount]) => ({ industry, amount }))
      .sort((a, b) => b.amount - a.amount),
    composition: (
      [
        { key: "equity", amount: equity },
        { key: "debt", amount: debt },
        { key: "cash", amount: cash },
        { key: "unknown", amount: unknown },
      ] as const
    ).filter((x) => x.amount > 0.5),
    coveredFunds,
    missingFunds,
    overlap: fundOverlap(coveredFunds, byFund),
  };
}

export function fundOverlap(
  funds: FundInput[],
  byFund: Map<string, ConstituentInput[]>,
): LookThrough["overlap"] {
  const equityWeights = (isin: string) =>
    new Map(
      (byFund.get(isin) ?? []).filter((c) => c.assetType === "equity").map((c) => [c.isin, c.pctNav]),
    );
  const eq = funds.map((f) => ({ f, w: equityWeights(f.isin) })).filter((x) => x.w.size > 0);
  const out: LookThrough["overlap"] = [];
  for (let i = 0; i < eq.length; i++) {
    for (let j = i + 1; j < eq.length; j++) {
      let pct = 0;
      for (const [isin, w] of eq[i].w) {
        const v = eq[j].w.get(isin);
        if (v !== undefined) pct += Math.min(w, v);
      }
      out.push({ a: eq[i].f.isin, b: eq[j].f.isin, pct });
    }
  }
  return out;
}
