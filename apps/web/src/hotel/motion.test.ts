import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { createClock, FRAME_MS, joinMotion, motionPaused, toggleMotion } from "./motion.ts";

const page = { hidden: false, watching: new Set<() => void>() };
let queue: ((now: number) => void)[] = [];
let now = 0;
Object.assign(globalThis, {
  document: {
    get hidden() { return page.hidden; },
    addEventListener: (_: string, f: () => void) => page.watching.add(f),
    removeEventListener: (_: string, f: () => void) => page.watching.delete(f),
  },
  requestAnimationFrame: (f: (now: number) => void) => queue.push(f),
  cancelAnimationFrame: () => { queue = []; },
});
function play(ms: number) {
  for (const end = now + ms; now < end; ) {
    now += 20;
    const due = queue;
    queue = [];
    due.forEach((f) => f(now));
  }
}
function hide(hidden: boolean) {
  page.hidden = hidden;
  page.watching.forEach((f) => f());
}
beforeEach(() => assert.equal(queue.length, 0, "nothing left running"));

test("about 30 frames a second on any display, in real time", () => {
  for (const hz of [60, 75, 120, 144]) {
    const clock = createClock();
    let frames = 0;
    for (let i = 0; i <= hz * 10; i++) if (clock.tick((i * 1000) / hz) !== null) frames++;
    assert.ok(frames / 10 <= 32 && frames / 10 >= 24, `${hz}Hz gave ${frames / 10}`);
    assert.ok(Math.abs(clock.elapsed - 10_000) < 60);
  }
});

test("hidden or paused time does not count, and a stall is not a leap", () => {
  const clock = createClock();
  clock.tick(0);
  clock.tick(FRAME_MS);
  const before = clock.elapsed;
  clock.stop();
  assert.equal(clock.tick(60_000), before);
  clock.tick(90_000);
  assert.equal(clock.elapsed, before + FRAME_MS * 3);
});

test("layers share one loop, and each starts from its own first picture", () => {
  const seen: Record<string, number> = {};
  const water = joinMotion((t) => { seen.water = t; });
  play(1000);
  const city = joinMotion((t) => { seen.city = t; });
  assert.equal(queue.length, 1);
  assert.equal(city.elapsed(), 0);
  play(1000);
  assert.ok(seen.city >= 900 && seen.city <= 1040, `${seen.city}`);
  assert.ok(seen.water - seen.city >= 900);
  water.leave();
  water.leave();
  assert.equal(queue.length, 1, "the other carries on");
  city.leave();
});

test("pause and a hidden page stop every layer without losing the place", () => {
  let last = -1;
  const layer = joinMotion((t) => { last = t; });
  play(400);
  const held = last;
  toggleMotion(); // works without storage
  assert.equal(motionPaused(), true);
  play(5000);
  assert.equal(last, held);
  hide(true);
  toggleMotion();
  play(5000);
  assert.equal(last, held, "still hidden");
  hide(false);
  play(200);
  assert.ok(last > held && last - held <= 220);
  layer.leave();
  assert.equal(page.watching.size, 0);
});
