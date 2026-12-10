import assert from "node:assert/strict";
import { test } from "node:test";

import { changeOver, investedBy, portfolioPath, priceDates, unitsHeld } from "./history.ts";

const txns = [
  { date: "2025-01-10", kind: "sip", units: 10, amount: 1000 },
  { date: "2025-02-10", kind: "sip", units: 8, amount: 1000 },
  { date: "2025-03-01", kind: "dividend_reinvest", units: 1, amount: 120 },
  { date: "2025-03-05", kind: "tax", units: null, amount: 2 },
  { date: "2025-04-10", kind: "sell", units: 5, amount: 700 },
];

test("units follow buys, reinvested dividends and sales; taxes don't move units", () => {
  assert.equal(unitsHeld(txns, "2025-01-09"), 0);
  assert.equal(unitsHeld(txns, "2025-01-10"), 10);
  assert.equal(unitsHeld(txns, "2025-03-05"), 19);
  assert.equal(unitsHeld(txns, "2025-12-31"), 14);
});

test("money in counts purchases minus sales, not reinvested dividends", () => {
  assert.equal(investedBy(txns, "2025-03-31"), 2000);
  assert.equal(investedBy(txns, "2025-12-31"), 1300);
});

test("the path values held units at each date's price, summed over holdings", () => {
  const a = { txns, series: [{ date: "2025-01-10", nav: 100 }, { date: "2025-02-10", nav: 125 }, { date: "2025-04-10", nav: 140 }] };
  const b = { txns: [{ date: "2025-02-10", kind: "buy", units: 2, amount: 50 }], series: [{ date: "2025-02-10", nav: 25 }] };
  const path = portfolioPath([a, b], ["2025-01-10", "2025-02-10", "2025-03-01", "2025-04-10"]);
  assert.deepEqual(path.map((p) => p.value), [1000, 18 * 125 + 50, 19 * 125 + 50, 14 * 140 + 50]);
  assert.deepEqual(path.map((p) => p.invested), [1000, 2050, 2050, 1350]);
});

test("dates come from the price series, inside the window, once each", () => {
  const s1 = [{ date: "2025-01-01", nav: 1 }, { date: "2025-01-03", nav: 1 }];
  const s2 = [{ date: "2025-01-03", nav: 1 }, { date: "2025-01-05", nav: 1 }];
  assert.deepEqual(priceDates([s1, s2], "2025-01-02", "2025-01-05"), ["2025-01-03", "2025-01-05"]);
});

test("change over a window needs two prices", () => {
  const s = [{ date: "2025-01-01", nav: 100 }, { date: "2025-01-20", nav: 110 }, { date: "2025-02-01", nav: 121 }];
  assert.deepEqual(changeOver(s, 30, "2025-02-01"), { from: "2025-01-20", pct: 121 / 110 - 1 });
  assert.equal(changeOver(s, 5, "2025-02-01"), null);
});
