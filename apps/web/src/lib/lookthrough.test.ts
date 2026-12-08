import assert from "node:assert/strict";
import { test } from "node:test";

import { lookThrough, type ConstituentInput } from "./lookthrough.ts";

const funds = [
  { isin: "F1", name: "Flexi Cap", value: 10_000 },
  { isin: "F2", name: "Index Fund", value: 5_000 },
  { isin: "F3", name: "No Disclosure Fund", value: 2_000 },
];
const c = (
  fundIsin: string,
  isin: string,
  pctNav: number,
  assetType: ConstituentInput["assetType"] = "equity",
): ConstituentInput => ({
  fundIsin,
  isin,
  name: `Co ${isin}`,
  industry: isin === "BANK" ? "Banks" : "IT - Software",
  assetType,
  pctNav,
});
const constituents = [
  c("F1", "BANK", 0.5),
  c("F1", "TECH", 0.4),
  c("F1", "CD1", 0.05, "debt"), // 5% debt; remaining 5% is cash
  c("F2", "BANK", 0.3),
  c("F2", "OTHER", 0.7),
];
const stocks = [{ isin: "BANK", name: "Co BANK", industry: null, value: 1_000 }];

test("adds up direct and fund routes per company", () => {
  const lt = lookThrough(funds, constituents, stocks);
  const bank = lt.companies.find((x) => x.isin === "BANK")!;
  // 10,000 × 50% + 5,000 × 30% + 1,000 direct
  assert.equal(bank.total, 5_000 + 1_500 + 1_000);
  assert.deepEqual(
    bank.routes.map((r) => [r.via, r.amount]),
    [
      ["fund", 5_000],
      ["fund", 1_500],
      ["direct", 1_000],
    ],
  );
  assert.equal(lt.companies[0].isin, "BANK"); // largest first
});

test("composition accounts for every rupee", () => {
  const lt = lookThrough(funds, constituents, stocks);
  const total = lt.composition.reduce((s, x) => s + x.amount, 0);
  assert.equal(Math.round(total), 10_000 + 5_000 + 2_000 + 1_000);
  const by = Object.fromEntries(lt.composition.map((x) => [x.key, Math.round(x.amount)]));
  assert.deepEqual(by, { equity: 5_000 + 4_000 + 5_000 + 1_000, debt: 500, cash: 500, unknown: 2_000 });
  assert.deepEqual(lt.missingFunds.map((f) => f.isin), ["F3"]);
});

test("direct stocks borrow their sector from fund disclosures", () => {
  const lt = lookThrough(funds, constituents, stocks);
  assert.equal(lt.companies.find((x) => x.isin === "BANK")!.industry, "Banks");
});

test("overlap is the sum of the smaller weight in shared stocks", () => {
  const lt = lookThrough(funds, constituents, stocks);
  assert.equal(lt.overlap.length, 1);
  assert.ok(Math.abs(lt.overlap[0].pct - 0.3) < 1e-9); // only BANK is shared: min(0.5, 0.3)
});
