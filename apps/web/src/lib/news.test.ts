import assert from "node:assert/strict";
import { test } from "node:test";

import { isMarketWrap, rankStories, storyScore, type Exposure, type StoryInput } from "./news.ts";

const now = new Date("2026-12-09T12:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
const story = (id: number, clusterId: number, mentions: string[], h: number, source = "et_markets"): StoryInput => ({
  id,
  clusterId,
  title: `Story ${id}`,
  url: `https://example.com/${id}`,
  source,
  snippet: null,
  publishedAt: hoursAgo(h),
  mentions,
});
const exposure = new Map<string, Exposure>([
  ["BIG", { isin: "BIG", name: "Big Co", amount: 20_000 }],
  ["SMALL", { isin: "SMALL", name: "Small Co", amount: 500 }],
]);

test("more of your money ranks higher at equal age", () => {
  const ranked = rankStories([story(1, 1, ["SMALL"], 2), story(2, 2, ["BIG"], 2)], exposure, now);
  assert.deepEqual(ranked.map((s) => s.id), [2, 1]);
});

test("old news decays: a week-old story about your biggest holding loses to today's", () => {
  const ranked = rankStories([story(1, 1, ["BIG"], 24 * 7), story(2, 2, ["SMALL"], 1)], exposure, now);
  assert.deepEqual(ranked.map((s) => s.id), [2, 1]);
});

test("stories about companies you don't own are dropped; clusters collapse to one card", () => {
  const ranked = rankStories(
    [story(1, 1, ["BIG"], 3, "et_markets"), story(2, 1, ["BIG"], 2, "livemint_companies"), story(3, 3, ["OTHER"], 1)],
    exposure,
    now,
  );
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].id, 1); // the earliest report
  assert.deepEqual(ranked[0].alsoIn, ["livemint_companies"]);
});

test("score halves every 36 hours", () => {
  assert.ok(Math.abs(storyScore(1000, 36) - storyScore(1000, 0) / 2) < 1e-9);
});

test("market wraps are recognised and rank below real company news", () => {
  assert.ok(isMarketWrap("Sensex today | Stock Market Live: Sensex up 100 pts, Nifty near 25,900"));
  assert.ok(isMarketWrap("Sensex up 301 points at 84,708 in early trade"));
  assert.ok(isMarketWrap("Stocks drift higher; Nifty above 26,000 as Fed decision awaited"));
  assert.ok(!isMarketWrap("HDFC Bank gains modestly despite senior banker's exit"));
  const wrap = { ...story(1, 1, ["BIG"], 0.5), title: "Sensex today | Stock Market Live: Big Co up 6%" };
  const news = { ...story(2, 2, ["BIG"], 12), title: "Big Co's chief executive resigns" };
  assert.deepEqual(rankStories([wrap, news], exposure, now).map((s) => s.id), [2, 1]);
});
