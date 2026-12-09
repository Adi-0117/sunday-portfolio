import assert from "node:assert/strict";
import { test } from "node:test";

import { GLOSSARY } from "./glossary.ts";
import { exampleFor, type ExampleContext } from "./glossary-examples.ts";

const ctx: ExampleContext = {
  funds: [
    { name: "Demo Liquid Fund", plan: "Regular Plan · IDCW Daily", category: "Debt Scheme - Liquid Fund", units: 49.5, price: 1010.1, value: 50000, invested: 49900 },
    { name: "Demo Flexi Cap Fund", plan: "Direct Plan · Growth", category: "Equity Scheme - Flexi Cap Fund", units: 200.5, price: 60.25, value: 12080, invested: 11000 },
  ],
  stocks: [{ name: "Demo Bank Ltd", symbol: "DEMOBANK", isin: "INE000DEMO01", units: 12, value: 19680 }],
  totalValue: 81760,
  companyCount: 120,
  topCompany: { name: "Demo Bank Ltd", total: 20000, routes: 2 },
  maxOverlap: { a: "Demo Flexi Cap Fund", b: "Demo Small Cap Fund", pct: 0.05 },
  composition: { equity: 30000, debt: 48000, cash: 3760 },
  bench: { label: "Nifty 50 index fund", you: 40000, benchmark: 41500, months: 4 },
  directCost: { name: "Demo Liquid Fund", rupees: 7, annualDrag: 0.0012 },
  bestInstalment: { fund: "Demo Flexi Cap Fund", date: "2026-05-04", gain: 0.08 },
  worstInstalment: { fund: "Demo Flexi Cap Fund", date: "2026-06-04", gain: -0.02 },
  sipCount: { fund: "Demo Flexi Cap Fund", count: 4, amount: 3000 },
  fundsReturn: { value: 0.03, annualised: false },
  firstInvested: "2026-04-04",
  debtHoldings: [{ name: "Demo Bank CD", rating: "CRISIL A1+", pct: 0.03, fund: "Demo Liquid Fund" }],
};

test("NAV example multiplies the real units and price", () => {
  const s = exampleFor("nav", ctx)!;
  assert.match(s, /You hold 49\.5 units, so 49\.5 × ₹1,010\.10 = ₹50,000/);
});

test("Regular plan example shows the real commission cost", () => {
  assert.match(exampleFor("regular_plan", ctx)!, /₹7 more so far, about 0\.12% a year/);
});

test("short history explains absolute return instead of XIRR", () => {
  assert.match(exampleFor("xirr", ctx)!, /up \+3\.0% so far.*absolute return/);
});

test("terms without data return null rather than inventing an example", () => {
  assert.equal(exampleFor("index_fund", ctx), null); // no index fund in this portfolio
  assert.equal(exampleFor("ipo", ctx), null);
});

test("no example ever contains undefined or NaN", () => {
  for (const t of GLOSSARY) {
    const s = exampleFor(t.slug, ctx);
    if (s) assert.ok(!/undefined|NaN|null/.test(s), `${t.slug}: ${s}`);
  }
});
