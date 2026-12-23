import type { Harbour } from "../harbour";

// At painted position the three sprites register on (632, 523).
// Leave the hotel, cross the channel and pass behind the apartments.
const path = [
  { x: 395, y: 534, scale: 1.03 },
  { x: 632, y: 523, scale: 1 },
  { x: 672, y: 528, scale: 1.01 },
  { x: 748, y: 555, scale: 1.07 },
  { x: 822, y: 574, scale: 1.11 },
];
const lengths = path.slice(1).map((p, i) => Math.hypot(p.x - path[i].x, p.y - path[i].y));

export const HARBOUR: Harbour = {
  crop: { x: 424, y: 440, w: 640, h: 176 },
  horizon: 452,
  plate: "/hotel/harbour/plate.webp",
  mask: "/hotel/harbour/mask.webp",
  ferry: {
    hull: { src: "/hotel/harbour/ferry.webp", w: 70, h: 30, anchor: { x: 34, y: 24 } },
    wake: { src: "/hotel/harbour/wake.webp", w: 258, h: 39, anchor: { x: 204, y: 16 } },
    reflection: { src: "/hotel/harbour/reflection.webp", w: 84, h: 62, anchor: { x: 42, y: 6 } },
    path,
    start: lengths[0] / lengths.reduce((sum, length) => sum + length),
    passMs: 96000,
    gapMs: 31000,
  },
};
