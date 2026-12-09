import assert from "node:assert/strict";
import { test } from "node:test";

import { periodKey, sortCalls, toneRows, type ToneCall } from "./tone.ts";

const q1: ToneCall = {
  period: "Q1 FY27",
  cautionPer1k: 3,
  topics: [
    { topic: "margins", stance: "positive", summary: "Margins expanded.", quote: "Margins expanded." },
    { topic: "demand", stance: "steady", summary: "Demand held.", quote: "Demand held up." },
  ],
};
const q2: ToneCall = {
  period: "Q2 FY27",
  cautionPer1k: 5,
  topics: [
    { topic: "margins", stance: "cautious", summary: "Margins under pressure.", quote: "Margins came under pressure." },
    { topic: "expansion", stance: "positive", summary: "New plant.", quote: "The new plant opens." },
  ],
};

test("tone: sorts periods like the worker", () => {
  assert.deepEqual(periodKey("FY26"), [26, 5]);
  assert.deepEqual(periodKey(null), [0, 0]);
  assert.deepEqual(sortCalls([q2, q1]).map((c) => c.period), ["Q1 FY27", "Q2 FY27"]);
});

test("tone: one row per covered topic, with the shift since the previous mention", () => {
  const rows = toneRows([q2, q1]);
  assert.deepEqual(rows.map((r) => r.topic), ["demand", "margins", "expansion"]);
  const margins = rows.find((r) => r.topic === "margins")!;
  assert.deepEqual(margins.stances, ["positive", "cautious"]);
  assert.equal(margins.shift, "cooler");
  assert.equal(margins.latest.quote, "Margins came under pressure.");
  assert.deepEqual(rows.find((r) => r.topic === "demand")!.stances, ["steady", null]);
  assert.equal(rows.find((r) => r.topic === "expansion")!.shift, null);
});
