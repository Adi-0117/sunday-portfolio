import assert from "node:assert/strict";
import { test } from "node:test";

import { TOWERS, towersFor } from "./skyline.ts";
import { project, STAGE_BLEED } from "./views.ts";
import { ANCHORS, FRAMING, IMAGE } from "./visual/anchors.ts";

const company = (n: number, industry: string | null = "Banks") => ({ isin: `INE${n}`, name: `Company ${n}`, industry });

test("every tower is a real building in the window artwork", () => {
  for (const tower of TOWERS) assert.ok(ANCHORS.window[tower], tower);
  assert.equal(new Set(TOWERS).size, TOWERS.length);
});

test("one tower each for the largest companies, and no more than there are buildings", () => {
  const many = Array.from({ length: 30 }, (_, i) => company(i));
  const shown = towersFor(many);
  assert.equal(shown.length, TOWERS.length);
  assert.deepEqual(new Set(shown.map((s) => s.company.isin)), new Set(many.slice(0, TOWERS.length).map((c) => c.isin)));
  assert.equal(towersFor(many.slice(0, 2)).length, 2);
  assert.deepEqual(towersFor([]), []);
});

test("a change in value alone never moves a company to another tower", () => {
  const list = [company(1, "Power"), company(2, "Banks"), company(3, null), company(4, "Banks")];
  const at = (l: typeof list) => Object.fromEntries(towersFor(l).map((s) => [s.company.isin, s.tower]));
  assert.deepEqual(at(list), at([...list].reverse()));
});

test("wherever page and city stand side by side, every tower is on screen and clear of the page", () => {
  for (const w of [1280, 1366, 1440, 1536, 1680, 1920, 2560, 3440])
    for (const ratio of [14 / 9, 1.6, 16 / 9, 2.1, 2.4]) {
      const h = Math.round(w / ratio);
      // visual/finish.css: main[data-page="companies"]
      const pageRight = Math.min(Math.max(24, w * 0.033), 64) + Math.min(832, w * 0.53);
      const stage = { w: w + STAGE_BLEED * 2, h: h + STAGE_BLEED * 2 };
      for (const tower of TOWERS) {
        const { posX, posY } = FRAMING.window;
        const box = project(ANCHORS.window[tower], IMAGE, stage, posX, posY);
        assert.ok(box, `${tower} is cropped away at ${w}x${h}`);
        assert.ok(box.x - STAGE_BLEED > pageRight, `${tower} is behind the page at ${w}x${h}`);
      }
    }
});
