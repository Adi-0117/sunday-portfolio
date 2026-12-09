import assert from "node:assert/strict";
import { test } from "node:test";

import { borrowerName, gradeOf, lending } from "./lending.ts";
import type { ConstituentInput } from "./lookthrough.ts";

test("lending: grades from agency ratings", () => {
  assert.equal(gradeOf("Sovereign"), "sovereign");
  assert.equal(gradeOf(null, "91 Days TBILL MAT 171226"), "sovereign");
  assert.equal(gradeOf("CRISIL - A1+"), "top_short");
  assert.equal(gradeOf("ICRA - AAA"), "aaa");
  assert.equal(gradeOf("CARE - AA-"), "aa");
  assert.equal(gradeOf("IND - A+"), "below_aa");
  assert.equal(gradeOf(null), "unrated");
});

test("lending: borrower names merge across papers", () => {
  assert.equal(borrowerName("91 Days TBILL MAT 031226^"), "Government of India (Treasury bills)");
  assert.equal(borrowerName("Demo Industries Ltd.^"), borrowerName("Demo Industries Ltd."));
  assert.equal(borrowerName("Demo  Bank Limited"), "Demo Bank Ltd");
});

test("lending: amounts per borrower and grade, weakest grade wins", () => {
  const fund = { isin: "F1", name: "Demo Liquid Fund", value: 10_000 };
  const c = (name: string, industry: string, pctNav: number): ConstituentInput => ({
    fundIsin: "F1", isin: name, name, industry, assetType: "debt", pctNav,
  });
  const out = lending([fund], [
    c("91 Days TBILL MAT 171226", "Sovereign", 0.2),
    c("182 Days TBILL MAT 070127^", "Sovereign", 0.1),
    c("Demo Finance Ltd.^", "CRISIL - A1+", 0.3),
    c("Demo Finance Ltd.", "ICRA - AA", 0.1),
    { fundIsin: "F1", isin: "X", name: "Demo Motors", industry: "Auto", assetType: "equity", pctNav: 0.2 },
  ]);
  assert.equal(out.total, 7000);
  assert.deepEqual(out.borrowers.map((b) => [b.name, b.grade, b.amount, b.papers]), [
    ["Demo Finance Ltd", "aa", 4000, 2],
    ["Government of India (Treasury bills)", "sovereign", 3000, 2],
  ]);
  assert.deepEqual(out.grades, [
    { grade: "sovereign", amount: 3000 },
    { grade: "top_short", amount: 3000 },
    { grade: "aa", amount: 1000 },
  ]);
  assert.deepEqual(out.funds, ["Demo Liquid Fund"]);
});
