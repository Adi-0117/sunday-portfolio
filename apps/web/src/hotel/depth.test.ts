import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createLean,
  DEPTH_LIMITS,
  DEPTH_MEDIA,
  DEPTH_VARS,
  depthActive,
  depthTranslate,
  depthVars,
  leanFor,
  onDepthChange,
  planeOf,
  setDepthReady,
  setDepthWanted,
  type Point,
} from "./depth.ts";
import { STAGE_BLEED } from "./views.ts";
import { ANCHORS } from "./visual/anchors.ts";

const screen = { w: 1440, h: 900 };

/** A clock and frame queue the test turns by hand. */
function rig() {
  const written: (Point | null)[] = [];
  const queue = new Map<number, (now: number) => void>();
  let id = 0;
  let now = 0;
  const lean = createLean({
    write: (at) => written.push(at),
    request: (step) => (queue.set(++id, step), id),
    cancel: (frame) => queue.delete(frame),
  });
  const run = (frames: number, ms = 16) => {
    for (let i = 0; i < frames && queue.size; i++) {
      const [[key, step]] = queue;
      queue.delete(key);
      step((now += ms));
    }
  };
  return { lean, written, queue, run, last: () => written.at(-1) };
}

test("the centre is neutral and leaning is opposite to the pointer", () => {
  assert.deepEqual(leanFor({ x: 720, y: 450 }, screen), { x: 0, y: 0 });
  assert.deepEqual(leanFor({ x: 1440, y: 900 }, screen), { x: -1, y: -1 });
  assert.deepEqual(leanFor({ x: 0, y: 0 }, screen), { x: 1, y: 1 });
  assert.deepEqual(leanFor({ x: 9000, y: -50 }, screen), { x: -1, y: 1 }, "never past the limit");
  assert.deepEqual(leanFor({ x: 5, y: 5 }, { w: 0, h: 0 }), { x: 0, y: 0 });
});

test("full lean gives each plane its limit, nearer planes further, inside the bleed", () => {
  assert.deepEqual(depthVars({ x: 1, y: -1 }), {
    "--depth-far-x": "1.00px",
    "--depth-far-y": "-0.50px",
    "--depth-near-x": "3.00px",
    "--depth-near-y": "-1.00px",
    "--depth-room-x": "8.00px",
    "--depth-room-y": "-3.00px",
  });
  const { far, near, room } = DEPTH_LIMITS;
  for (const axis of ["x", "y"] as const) {
    assert.ok(far[axis] < near[axis] && near[axis] < room[axis] && room[axis] < STAGE_BLEED);
  }
  assert.ok(Object.values(depthVars({ x: -0, y: -0.0001 })).every((v) => v === "0.00px"));
});

test("each Home anchor moves with the plane it is painted on", () => {
  assert.deepEqual(
    Object.fromEntries(Object.keys(ANCHORS.home).map((a) => [a, planeOf(a)])),
    { folder: "room", window: "far", lamp: "room", notebook: "room", keycard: "room" },
  );
  for (const plane of ["far", "near", "room"] as const) {
    const used = depthTranslate(plane).match(/--[\w-]+/g)!;
    assert.ok(used.every((v) => DEPTH_VARS.includes(v)), "reads only variables the engine writes");
    assert.equal(depthTranslate(plane).match(/, 0px\)/g)?.length, 2, "still when depth is off");
  }
});

test("it eases to the target, lands exactly, and stops asking for frames", () => {
  const { lean, run, queue, last } = rig();
  lean.aim({ x: 1, y: -1 });
  run(1);
  assert.ok(last()!.x > 0 && last()!.x < 0.2, "no jump on the first frame");
  run(500);
  assert.deepEqual(last(), { x: 1, y: -1 });
  assert.equal(queue.size, 0);
});

test("the same time gives the same position at 60Hz and 144Hz", () => {
  const at = (ms: number) => {
    const r = rig();
    r.lean.aim({ x: 1, y: 0 });
    r.run(1, ms); // the first frame has no elapsed time to go by
    const start = r.last()!.x;
    r.run(Math.round(320 / ms), ms);
    return (1 - r.last()!.x) / (1 - start);
  };
  assert.ok(Math.abs(at(16) - at(8)) < 1e-9);
});

test("holding over a control freezes, and moving off resumes without a jump", () => {
  const { lean, run, queue, last } = rig();
  lean.aim({ x: 1, y: 0 });
  run(10);
  const held = last()!;
  lean.hold();
  run(50);
  assert.deepEqual(last(), held);
  assert.equal(queue.size, 0);
  lean.aim({ x: -1, y: 0 });
  run(1);
  assert.ok(Math.abs(last()!.x - held.x) < 0.15);
});

test("leaving glides home, then clears up once", () => {
  const { lean, run, queue, last } = rig();
  let done = 0;
  lean.aim({ x: 1, y: 1 });
  run(500);
  lean.leave(() => done++);
  run(1);
  assert.ok(last()!.x > 0.5 && last()!.x < 1);
  assert.equal(done, 0);
  run(40); // 0.64s at most
  assert.equal(last(), null);
  assert.equal(done, 1);
  assert.equal(queue.size, 0);
  lean.leave(() => done++);
  assert.equal(done, 2, "already neutral: at once");
});

test("coming back mid-glide cancels the leaving", () => {
  const { lean, run, queue } = rig();
  let done = 0;
  lean.aim({ x: 1, y: 0 });
  run(500);
  lean.leave(() => done++);
  run(2);
  lean.reset();
  assert.equal(queue.size, 0);
  lean.aim({ x: 1, y: 0 });
  run(500);
  assert.equal(done, 0);
});

test("nothing is active until the shell wants depth and the scene is ready", () => {
  const seen: boolean[] = [];
  const stop = onDepthChange(() => seen.push(depthActive()));
  setDepthReady(true);
  assert.equal(depthActive(), false);
  setDepthReady(false);
  setDepthWanted(true);
  assert.equal(depthActive(), false, "a layer that never loads leaves the original still");
  setDepthReady(true);
  assert.equal(depthActive(), true);
  setDepthReady(true);
  setDepthReady(false);
  assert.equal(depthActive(), false);
  stop();
  setDepthWanted(false);
  assert.deepEqual(seen, [false, false, false, true, false], "told once per change");
});

test("touch, small screens and reduced motion stay still", () => {
  for (const part of ["min-width: 1024px", "hover: hover", "pointer: fine", "prefers-reduced-motion: no-preference"]) {
    assert.ok(DEPTH_MEDIA.includes(`(${part})`));
  }
});
