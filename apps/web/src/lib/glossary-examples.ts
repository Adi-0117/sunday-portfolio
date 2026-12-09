// "In your portfolio": each glossary term explained with the user's own numbers.
// Pure functions over a small context object, built in code from real data, so every
// figure is exact. No AI involved: nothing can be made up here.

import { compactRupees, pct, quantity, rupees, rupees2, share, shortDate } from "./format.ts";

export type ExampleFund = {
  name: string;
  plan: string | null;
  category: string | null;
  units: number;
  price: number;
  value: number;
  invested: number | null;
};

export type ExampleContext = {
  funds: ExampleFund[]; // largest first
  stocks: { name: string; symbol: string | null; isin: string; units: number; value: number }[];
  totalValue: number;
  companyCount: number;
  topCompany: { name: string; total: number; routes: number } | null;
  maxOverlap: { a: string; b: string; pct: number } | null;
  composition: { equity: number; debt: number; cash: number };
  bench: { label: string; you: number; benchmark: number; months: number } | null;
  directCost: { name: string; rupees: number; annualDrag: number } | null;
  bestInstalment: { fund: string; date: string; gain: number } | null;
  worstInstalment: { fund: string; date: string; gain: number } | null;
  sipCount: { fund: string; count: number; amount: number } | null;
  fundsReturn: { value: number; annualised: boolean } | null;
  firstInvested: string | null;
  debtHoldings: { name: string; rating: string | null; pct: number; fund: string }[];
};

const isCat = (f: ExampleFund, re: RegExp) => re.test(`${f.category ?? ""} ${f.name}`);
const firstFund = (c: ExampleContext, re: RegExp) => c.funds.find((f) => isCat(f, re));

export function exampleFor(slug: string, c: ExampleContext): string | null {
  const top = c.funds[0];
  switch (slug) {
    case "nav":
    case "units": {
      const f = c.funds.find((x) => x.units > 0);
      if (!f) return null;
      return `Your ${f.name} units are priced at ${rupees2(f.price)} each today (its NAV). You hold ${quantity(f.units)} units, so ${quantity(f.units)} × ${rupees2(f.price)} = ${rupees(f.value)}.`;
    }
    case "sip":
    case "mutual_fund":
      if (c.sipCount)
        return `You've made ${c.sipCount.count} SIP payments into ${c.sipCount.fund}, ${rupees(c.sipCount.amount)} at a time.`;
      return top ? `Your biggest fund is ${top.name}, worth ${rupees(top.value)}.` : null;
    case "index_fund": {
      const f = firstFund(c, /index/i);
      return f ? `${f.name} is an index fund: it doesn't pick companies, it just holds everything in its index. You have ${rupees(f.value)} in it.` : null;
    }
    case "flexi_cap": {
      const f = firstFund(c, /flexi/i);
      return f ? `${f.name} (${rupees(f.value)}) is a flexi cap fund, so its manager can buy companies of any size.` : null;
    }
    case "small_cap":
    case "mid_cap":
    case "large_cap": {
      const re = slug === "small_cap" ? /small ?cap/i : slug === "mid_cap" ? /mid ?cap/i : /large ?cap/i;
      const f = firstFund(c, re);
      return f ? `${f.name} focuses on these companies; you have ${rupees(f.value)} in it.` : null;
    }
    case "liquid_fund":
    case "debt_fund": {
      const f = firstFund(c, slug === "liquid_fund" ? /liquid/i : /debt|liquid|bond|gilt/i);
      if (!f) return null;
      const d = c.debtHoldings[0];
      return `Your ${f.name} (${rupees(f.value)}) is this kind of fund.${d ? ` Its biggest loan is to ${d.name}${d.rating ? `, rated ${d.rating}` : ""}.` : ""}`;
    }
    case "direct_plan":
    case "regular_plan":
    case "expense_ratio":
      if (c.directCost)
        return `Your ${c.directCost.name} is a Regular plan. The Direct version of the same fund would have earned you ${rupees(c.directCost.rupees)} more so far, about ${pct(c.directCost.annualDrag, 2).replace("+", "")} a year.`;
      return top?.plan?.includes("Direct") ? `Your ${top.name} is a Direct plan, so no commission comes out of it.` : null;
    case "idcw": {
      const f = c.funds.find((x) => /idcw/i.test(x.plan ?? ""));
      return f ? `Your ${f.name} is an IDCW option (${f.plan}). Its NAV stays near ${rupees2(f.price)}; your earnings arrive as extra units instead.` : null;
    }
    case "growth_option": {
      const f = c.funds.find((x) => /growth/i.test(x.plan ?? ""));
      return f ? `Your ${f.name} is a Growth option: its earnings stay inside and push the NAV up (now ${rupees2(f.price)}).` : null;
    }
    case "portfolio_overlap":
      return c.maxOverlap
        ? `Your most-overlapping pair is ${c.maxOverlap.a} and ${c.maxOverlap.b}: they share ${share(c.maxOverlap.pct)} of their holdings. Low, so they're genuinely different.`
        : null;
    case "xirr":
    case "absolute_return":
      if (!c.fundsReturn) return null;
      return c.fundsReturn.annualised
        ? `Your funds' XIRR is ${pct(c.fundsReturn.value)} a year.`
        : `Your funds are up ${pct(c.fundsReturn.value)} so far. Your first investment was on ${c.firstInvested ? shortDate(c.firstInvested) : "a recent date"}, under a year ago, so this is an absolute return; XIRR takes over after a year.`;
    case "rupee_cost_averaging":
      if (!c.bestInstalment || !c.worstInstalment) return null;
      return `Your best SIP instalment so far (${c.bestInstalment.fund}, ${shortDate(c.bestInstalment.date)}) is up ${pct(c.bestInstalment.gain)} because it bought when prices were low; your worst (${shortDate(c.worstInstalment.date)}) is ${pct(c.worstInstalment.gain)}.`;
    case "benchmark":
    case "nifty_50":
      if (!c.bench) return null;
      return `Over ${c.bench.months} months your equity SIPs are worth ${rupees(c.bench.you)}; the same money in a Nifty 50 index fund would be ${rupees(c.bench.benchmark)}.`;
    case "diversification":
      return c.companyCount
        ? `Through your funds and stocks you own pieces of ${c.companyCount} companies, and none is more than ${c.topCompany ? share(c.topCompany.total / c.totalValue) : "a few percent"} of everything you own.`
        : null;
    case "market_cap":
      return c.topCompany ? `${c.topCompany.name} is your biggest company holding (${rupees(c.topCompany.total)}).` : null;
    case "certificate_of_deposit":
    case "commercial_paper":
    case "treasury_bill":
    case "credit_rating": {
      const d = c.debtHoldings.slice(0, 3);
      if (!d.length) return null;
      return `Your ${d[0].fund} lends to ${d.map((x) => `${x.name}${x.rating ? ` (${x.rating})` : ""}`).join(", ")}.`;
    }
    case "demat": {
      const n = c.stocks.length;
      return n ? `Your ${n} directly held stocks (worth ${compactRupees(c.stocks.reduce((s, x) => s + x.value, 0))}) sit in your demat account with CDSL.` : null;
    }
    case "isin": {
      const s = c.stocks[0];
      return s ? `${s.name}, one of your stocks, has the ISIN ${s.isin}.` : null;
    }
    case "cas":
      return "This app read your CAMS and CDSL CAS statements to find everything you own.";
    case "equity":
      return `${share(c.composition.equity / c.totalValue)} of your money is in company shares.`;
    default:
      return null;
  }
}
