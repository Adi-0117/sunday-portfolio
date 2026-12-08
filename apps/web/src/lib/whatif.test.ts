import assert from "node:assert/strict";
import { test } from "node:test";

import {
  annualDrag,
  fdValueOn,
  instalments,
  investedOn,
  navOn,
  valueOn,
  weeklyDates,
  type Price,
} from "./whatif.ts";

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

const series: Price[] = [
  { date: "2026-01-01", nav: 10 },
  { date: "2026-02-02", nav: 8 }, // a dip
  { date: "2026-03-02", nav: 12 },
];

test("navOn uses the last price on or before the date", () => {
  assert.equal(navOn(series, "2026-02-15"), 8); // a holiday gap
  assert.equal(navOn(series, "2026-03-02"), 12);
  assert.equal(navOn(series, "2025-12-01"), 10); // before the series: first price
});

test("replaying SIPs buys more units in the dip", () => {
  const flows = [
    { date: "2026-01-01", amount: 1000 }, // 100 units
    { date: "2026-02-02", amount: 1000 }, // 125 units
  ];
  near(valueOn(flows, series, "2026-03-02"), 225 * 12);
  near(valueOn(flows, series, "2026-01-15"), 100 * 10); // second SIP not yet made
  assert.equal(investedOn(flows, "2026-03-02"), 2000);
});

test("redemptions remove units at that day's price", () => {
  const flows = [
    { date: "2026-01-01", amount: 1000 }, // +100 units
    { date: "2026-03-02", amount: -600 }, // −50 units at 12
  ];
  near(valueOn(flows, series, "2026-03-02"), 50 * 12);
});

test("fixed deposit compounds quarterly", () => {
  near(fdValueOn([{ date: "2025-01-01", amount: 1000 }], 0.07, "2026-01-01"), 1000 * 1.0175 ** 4, 1e-3);
});

test("weekly dates include both ends", () => {
  const d = weeklyDates("2026-01-01", "2026-01-20");
  assert.deepEqual(d, ["2026-01-01", "2026-01-08", "2026-01-15", "2026-01-20"]);
});

test("regular vs direct drag is the extra yearly growth of direct", () => {
  const regular: Price[] = [
    { date: "2025-01-01", nav: 100 },
    { date: "2026-01-01", nav: 106 },
  ];
  const direct: Price[] = [
    { date: "2025-01-01", nav: 100 },
    { date: "2026-01-01", nav: 106.53 },
  ];
  near(annualDrag(regular, direct, "2025-01-01", "2026-01-01"), 106.53 / 106 - 1, 1e-9);
});

test("each instalment's own gain", () => {
  const got = instalments("F", [{ date: "2026-02-02", amount: 1000 }], series, "2026-03-02");
  near(got[0].gain, 12 / 8 - 1);
});
