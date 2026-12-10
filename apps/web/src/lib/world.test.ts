import assert from "node:assert/strict";
import { test } from "node:test";

import { fromDelhi, kmBetween, outletName, outletsLabel, rankWorld, readMinutes, worldScore } from "./world.ts";

test("bigger stories outlast smaller ones", () => {
  assert.equal(worldScore(8, 0), 8);
  assert.equal(worldScore(10, 72), 5); // a 10 halves in three days
  assert.equal(worldScore(7, 36), 3.5); // a 7 in a day and a half
  // A fresh 7 beats a two-day-old 8; a two-day-old 10 still beats a fresh 7.
  const now = new Date("2026-12-10T12:00:00Z");
  const h = (n: number) => new Date(now.getTime() - n * 3_600_000);
  const ranked = rankWorld(
    [
      { id: "old8", importance: 8, firstSeenAt: h(48) },
      { id: "new7", importance: 7, firstSeenAt: h(1) },
      { id: "old10", importance: 10, firstSeenAt: h(48) },
    ],
    now,
  );
  assert.deepEqual(
    ranked.map((s) => s.id),
    ["new7", "old10", "old8"],
  );
});

test("outlets", () => {
  assert.equal(outletName("bbc_world"), "BBC");
  assert.equal(outletName("bbc_india"), "BBC");
  assert.equal(outletsLabel(["BBC", "BBC", "Mint"]), "BBC and Mint");
  assert.equal(outletsLabel(["BBC", "Mint", "NPR", "The Hindu"]), "BBC, Mint and 2 more");
});

test("distances read as scale", () => {
  const mumbai = { lat: 19.076, lon: 72.8777 };
  assert.ok(Math.abs(kmBetween({ lat: 28.6139, lon: 77.209 }, mumbai) - 1150) < 20);
  assert.equal(fromDelhi(mumbai), "1,100 km from Delhi");
  assert.equal(fromDelhi({ lat: 28.62, lon: 77.21 }), "In Delhi");
  assert.equal(fromDelhi({ lat: 28.6139, lon: 79.6 }), "250 km from Delhi");
});

test("read time", () => {
  assert.equal(readMinutes(["word ".repeat(50)]), 1);
  assert.equal(readMinutes(["word ".repeat(450)]), 2);
});
