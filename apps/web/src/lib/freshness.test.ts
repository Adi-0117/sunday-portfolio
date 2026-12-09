import assert from "node:assert/strict";
import { test } from "node:test";

import { freshness, updatedLabel } from "./freshness.ts";

const now = new Date("2026-12-10T08:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);

test("fresh, stale and running", () => {
  assert.equal(freshness(null, now), "stale");
  assert.equal(freshness({ startedAt: hoursAgo(3), finishedAt: hoursAgo(2.9), failed: [] }, now), "fresh");
  assert.equal(freshness({ startedAt: hoursAgo(21), finishedAt: hoursAgo(20.9), failed: [] }, now), "stale");
  assert.equal(freshness({ startedAt: hoursAgo(0.2), finishedAt: null, failed: [] }, now), "running");
  // An unfinished run from long ago crashed: refresh again.
  assert.equal(freshness({ startedAt: hoursAgo(3), finishedAt: null, failed: [] }, now), "stale");
});

test("label says when, and what didn't update", () => {
  assert.equal(updatedLabel(null, now), "Not refreshed yet");
  assert.equal(updatedLabel({ startedAt: hoursAgo(5), finishedAt: hoursAgo(4.6), failed: [] }, now), "Updated 5 h ago");
  assert.equal(
    updatedLabel({ startedAt: hoursAgo(1), finishedAt: hoursAgo(0.5), failed: ["stock prices"] }, now),
    "Updated less than an hour ago (stock prices didn't update)",
  );
  assert.equal(updatedLabel({ startedAt: hoursAgo(50), finishedAt: hoursAgo(49), failed: [] }, now), "Updated 2 d ago");
});
