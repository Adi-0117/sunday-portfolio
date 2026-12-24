import assert from "node:assert/strict";
import { test } from "node:test";

import { greeting, project, viewFor } from "./views.ts";

test("every route has a composition; unknown ones sit at home", () => {
  assert.equal(viewFor("/portfolio"), "window");
  assert.equal(viewFor("/company/INE000A01001"), "window");
  assert.equal(viewFor("/companies"), "window");
  assert.equal(viewFor("/story/INE000A01001"), "desk");
  assert.equal(viewFor("/login"), "arrival");
  assert.equal(viewFor("/today/12"), "home");
  assert.equal(viewFor("/newsletter"), "home");
});

const image = { w: 1600, h: 900 };
const centre = { x: 0.45, y: 0.45, w: 0.1, h: 0.1 };

test("at the image's own size an anchor lands where it was measured", () => {
  assert.deepEqual(project({ x: 0.25, y: 0.5, w: 0.1, h: 0.2 }, image, image, 0.5, 0.5), { x: 400, y: 450, w: 160, h: 180 });
});

test("the middle stays in the middle whatever the crop", () => {
  for (const stage of [{ w: 390, h: 844 }, { w: 1440, h: 900 }, { w: 2560, h: 800 }]) {
    const b = project(centre, image, stage, 0.5, 0.5);
    assert.ok(b);
    assert.ok(Math.abs(b.x + b.w / 2 - stage.w / 2) < 1e-6);
    assert.ok(Math.abs(b.y + b.h / 2 - stage.h / 2) < 1e-6);
  }
});

test("a cropped anchor is hidden, and object position brings it back", () => {
  const left = { x: 0.02, y: 0.45, w: 0.05, h: 0.1 };
  const phone = { w: 390, h: 844 };
  assert.equal(project(left, image, phone, 0.5, 0.5), null);
  assert.ok(project(left, image, phone, 0, 0.5));
});

test("the scrollbar takes room at the side, not at the bottom", () => {
  const near = (x: number, y: number) => project({ x: x / 1600, y: y / 900, w: 0, h: 0 }, image, image, 0.5, 0.5);
  assert.ok(near(800, 900 - 40), "a fingertip above the bottom edge");
  assert.equal(near(800, 900 - 36), null);
  assert.equal(near(1600 - 40, 450), null, "under the scrollbar");
  assert.ok(near(1600 - 56, 450));
});

test("small targets grow to 44px; an unmeasured stage shows nothing", () => {
  const b = project({ x: 0.5, y: 0.5, w: 0.001, h: 0.001 }, image, image, 0.5, 0.5);
  assert.equal(b?.w, 44);
  assert.equal(b?.h, 44);
  assert.equal(project(centre, image, { w: 0, h: 0 }, 0.5, 0.5), null);
});

test("the greeting follows India's clock", () => {
  assert.equal(greeting(new Date("2026-12-23T02:00:00Z")), "Good morning"); // 07:30
  assert.equal(greeting(new Date("2026-12-23T08:00:00Z")), "Good afternoon"); // 13:30
  assert.equal(greeting(new Date("2026-12-23T15:00:00Z")), "Good evening"); // 20:30
  assert.equal(greeting(new Date("2026-12-23T20:00:00Z")), "Good evening"); // 01:30
});
