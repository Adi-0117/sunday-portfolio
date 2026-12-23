import assert from "node:assert/strict";
import { test } from "node:test";

import {
  backingSize,
  ferryAt,
  MAX_WAYPOINTS,
  paintedSlope,
} from "./harbour.ts";
import { HARBOUR } from "./visual/harbour.ts";

const image = { src: "", w: 50, h: 20, anchor: { x: 25, y: 18 } };
const ferry = {
  hull: image,
  reflection: image,
  wake: image,
  path: [
    { x: 0, y: 0, scale: 1 },
    { x: 300, y: 0, scale: 1 },
    { x: 300, y: 100, scale: 0.8 },
  ],
  start: 0.25,
  passMs: 4000,
  gapMs: 1000,
};

const where = (t: number) => {
  const at = ferryAt(ferry, t);
  return at && { x: at.x, y: at.y, scale: at.scale };
};

test("the wake keeps its painted slope at the start and is gone by the end", () => {
  const at = ferryAt(ferry, 0)!;
  assert.equal(at.trail, 1);
  assert.equal(paintedSlope(ferry), 0);
  assert.equal(paintedSlope(HARBOUR.ferry!), (523 - 534) / (632 - 395));
  assert.ok(ferryAt(ferry, 2999)!.trail < 0.01);
});

test("the ferry starts where it was painted and keeps one speed round corners", () => {
  assert.deepEqual(where(0), { x: 100, y: 0, scale: 1 });
  assert.deepEqual(where(2000), { x: 300, y: 0, scale: 1 });
  const last = ferryAt(ferry, 2999)!;
  assert.ok(Math.abs(last.y - 99.9) < 1e-6 && Math.abs(last.scale - 0.8) < 0.001);
  let was = ferryAt(ferry, 0)!;
  for (let t = 40; t < 3000; t += 40) {
    const is = ferryAt(ferry, t)!;
    assert.ok(Math.hypot(is.x - was.x, is.y - was.y) <= 4 + 1e-9, "never jumps");
    was = is;
  }
});

test("open water between crossings, then the next one begins at the beginning", () => {
  assert.equal(ferryAt(ferry, 3500), null);
  assert.deepEqual(where(4000), { x: 0, y: 0, scale: 1 });
  assert.deepEqual(ferryAt(ferry, 5000 * 700), ferryAt(ferry, 0), "still exact after an hour");
});

test("the canvas is sharp but bounded", () => {
  const crop = { w: 600, h: 160 };
  assert.deepEqual(backingSize(crop, 1672, 1), { w: 600, h: 160 });
  assert.deepEqual(backingSize(crop, 1672, 3), { w: 900, h: 240 });
  assert.deepEqual(backingSize(crop, 0, 1), { w: 1, h: 1 });
});

test("the supplied ferry sails left to right from where it was painted", () => {
  const { path } = HARBOUR.ferry!;
  assert.ok(path.length >= 2 && path.length <= MAX_WAYPOINTS);
  assert.ok(path.slice(1).every((p, i) => p.x > path[i].x));
  const at = ferryAt(HARBOUR.ferry!, 0)!;
  assert.ok(Math.abs(at.x - 632) < 0.01 && Math.abs(at.y - 523) < 0.01);
});
