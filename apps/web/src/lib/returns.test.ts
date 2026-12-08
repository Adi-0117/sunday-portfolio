// Run: pnpm test   (node's built-in runner; Node 24 strips the types itself)
import assert from "node:assert/strict";
import { test } from "node:test";

import { holdingFlows, netInvested, returnFromFlows, xirr } from "./returns.ts";

const close = (a: number | null, b: number, eps = 1e-6) =>
  assert.ok(a !== null && Math.abs(a - b) < eps, `${a} != ${b}`);

test("one year, +10%", () => {
  close(xirr([{ date: "2025-01-01", amount: -1000 }, { date: "2026-01-01", amount: 1100 }]), 0.1);
});

test("matches the spreadsheet reference (same case as the Python suite)", () => {
  close(
    xirr([
      { date: "2008-01-01", amount: -10000 },
      { date: "2008-03-01", amount: 2750 },
      { date: "2008-10-30", amount: 4250 },
      { date: "2009-02-15", amount: 3250 },
      { date: "2009-04-01", amount: 2750 },
    ]),
    0.373362535,
  );
});

test("undefined when every flow has the same sign", () => {
  assert.equal(xirr([{ date: "2025-01-01", amount: -1000 }]), null);
  assert.equal(
    xirr([
      { date: "2025-01-01", amount: -1000 },
      { date: "2025-06-01", amount: -500 },
    ]),
    null,
  );
});

test("under a year: plain gain, not annualised", () => {
  const r = returnFromFlows(
    [
      { date: "2026-07-01", amount: -1000 },
      { date: "2026-12-01", amount: 1060 },
    ],
    "2026-12-01",
  );
  assert.equal(r?.annualised, false);
  close(r!.value, 0.06);
});

test("a year or more: XIRR", () => {
  const r = returnFromFlows(
    [
      { date: "2025-01-01", amount: -1000 },
      { date: "2026-01-01", amount: 1100 },
    ],
    "2026-01-01",
  );
  assert.equal(r?.annualised, true);
  close(r!.value, 0.1);
});

test("reinvested dividends and taxes are not new money", () => {
  const txns = [
    { date: "2026-03-02", kind: "buy", amount: 49995 },
    { date: "2026-03-02", kind: "tax", amount: 5 },
    { date: "2026-03-03", kind: "dividend_reinvest", amount: 20 },
    { date: "2026-03-03", kind: "other", amount: null },
  ];
  assert.equal(netInvested(txns), 49995);
  assert.deepEqual(holdingFlows(txns, 50700, "2026-04-10"), [
    { date: "2026-03-02", amount: -49995 },
    { date: "2026-04-10", amount: 50700 },
  ]);
});
