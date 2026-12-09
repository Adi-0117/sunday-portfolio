import assert from "node:assert/strict";
import { test } from "node:test";

import type { CompanyExposure } from "./lookthrough.ts";
import { flows, layoutSpread, MAX_LEFT, MAX_RIGHT } from "./spread.ts";

const co = (isin: string, routes: [string, number][]): CompanyExposure => ({
  isin,
  name: `Co ${isin}`,
  industry: "x",
  total: routes.reduce((s, [, a]) => s + a, 0),
  routes: routes.map(([to, amount]) =>
    to === "direct" ? { via: "direct", label: "You hold it directly", amount } : { via: "fund", fundIsin: to, label: `Fund ${to}`, amount },
  ),
});

test("a company reached directly and through two funds", () => {
  const s = layoutSpread([co("A", [["direct", 600], ["F1", 300], ["F2", 100]])])!;
  assert.equal(s.total, 1000);
  assert.equal(s.left.length, 1);
  assert.deepEqual(s.right.map((n) => n.label), ["Your own shares", "Fund F1", "Fund F2"]);
  assert.equal(s.links.length, 3);
});

test("a fund carrying two named companies is one node with both bands", () => {
  const s = layoutSpread([co("A", [["F1", 200]]), co("B", [["F1", 50], ["direct", 100]])])!;
  const f1 = s.right.find((n) => n.key === "F1")!;
  assert.equal(f1.amount, 250);
  assert.equal(s.links.filter((l) => l.to === "F1").length, 2);
});

test("bars are proportional and both columns add up to the total", () => {
  const s = layoutSpread([co("A", [["direct", 300], ["F1", 100]]), co("B", [["F2", 100]])])!;
  const sumH = (ns: { h: number }[]) => ns.reduce((t, n) => t + n.h, 0);
  assert.ok(Math.abs(sumH(s.left) - sumH(s.right)) < 1e-6);
  const a = s.left.find((n) => n.key === "A")!;
  const b = s.left.find((n) => n.key === "B")!;
  assert.ok(Math.abs(a.h / b.h - 4) < 1e-6);
});

test("labels never overlap: slots are at least 30px apart", () => {
  const s = layoutSpread([co("A", [["direct", 100000], ["F1", 1], ["F2", 1], ["F3", 1]])])!;
  for (const col of [s.left, s.right]) {
    for (let i = 1; i < col.length; i++) assert.ok(col[i].slotTop - col[i - 1].slotTop >= 30);
  }
  assert.ok(s.height >= s.right[s.right.length - 1].slotTop + 30 - 1e-9);
});

test("long tails fold into Other, never into a new colour or node per item", () => {
  const many = Array.from({ length: 9 }, (_, i) => co(`C${i}`, [[`F${i}`, 100 - i]]));
  const f = flows(many);
  const left = new Set(f.map((x) => x.from));
  const right = new Set(f.map((x) => x.to));
  assert.equal(left.size, MAX_LEFT + 1);
  assert.ok(left.has("other-companies"));
  assert.ok(right.size <= MAX_RIGHT + 1 && right.has("other-funds"));
  const s = layoutSpread(many)!;
  assert.equal(s.left[s.left.length - 1].label, "Other companies");
  const total = many.reduce((t, c) => t + c.total, 0);
  assert.equal(s.total, total);
});

test("nothing owned, nothing drawn", () => {
  assert.equal(layoutSpread([]), null);
});
