import assert from "node:assert/strict";
import { test } from "node:test";

import { SUITE, suiteAt } from "./suite.ts";

test("the evening opens on the painting: nobody crossing, the lamp on", () => {
  for (const t of [0, 10, 40]) assert.deepEqual(suiteAt(t), { guest: null, lamp: 1 });
  assert.deepEqual(suiteAt(SUITE.period), suiteAt(0));
});

test("they are only ever seen for a small part of it", () => {
  let seen = 0;
  for (let t = 0; t < SUITE.period; t++) if (suiteAt(t).guest) seen++;
  assert.ok(seen > 10 && seen / SUITE.period < 0.12, `${seen}s`);
});

test("the lamp goes off at its side, and not without them", () => {
  let last = suiteAt(0);
  for (let t = 0.02; t < SUITE.period; t += 0.02) {
    const now = suiteAt(t);
    if (now.lamp !== last.lamp) assert.ok(now.guest && now.guest.reach > 0.5, `at ${t}`);
    if (now.guest && last.guest) assert.ok(Math.abs(now.guest.x - last.guest.x) < 0.5, `jump at ${t}`);
    last = now;
  }
  assert.equal(suiteAt(90).lamp, 0);
  assert.equal(suiteAt(200).lamp, 1);
});
