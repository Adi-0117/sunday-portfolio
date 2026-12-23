// From apps/web: node src/hotel/visual/studio/depth.mjs
// Use the WebP decoder/encoder already installed with Next.
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";

const require = createRequire(import.meta.url);
const sharp = require(require.resolve("sharp", { paths: [require.resolve("next")] }));
const out = "public/hotel/depth";
await mkdir(out, { recursive: true });
const { data: original, info: { width, height } } = await sharp("public/hotel/home-1672.webp")
  .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
if (width !== 1672 || height !== 941) throw Error("Retrace masks for new Home master");

const offset = (x, y) => 4 * (width * y + x);
const clamp = n => Math.min(1, Math.max(0, n));
const byte = n => Math.round(255 * clamp(n / 255));
const room = Buffer.from(original);
const exterior = Buffer.from(original);

// Editable window opening. Follow the lamp shoulder, sill and tumbler rim.
const opening = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1672" height="941">
  <path d="M212 70 L922 0 H1557.5 Q1535 333 1520 733
    L1200 716 L939 702 L940 680
    C938 669 864 669 859.5 679.5 L860.5 698
    L600 686.5 L440 678.5 L234.5 669
    Q226 654 212 646 Z"/>
</svg>`)).extractChannel("alpha").raw().toBuffer();

// Estimate the translucent amber dome from local red excess. Undo source-over
// on BOTH exterior surfaces so their detail can slide under a single reflection.
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const i = offset(x, y);
    room[i+3] = 255 - opening[i/4];
    if (x < 400 || x > 540 || y < 565 || y > 650) continue;
    const radius = Math.hypot(x - 470, (y - 627) * 1.07);
    const dome = clamp((68 - radius) / 5) * clamp((632 - y - .045 * (x-470)) / 6);
    const excess = original[i] - original[i+2] - (x < 441 ? 31 : 8);
    const strength = clamp(excess / 155);
    const water = x >= 441 && y < (x < 495 ? 610 : 597);
    const a = water ? Math.min(.93*dome, clamp((original[i]-92)/163)) : Math.min(.76*dome, .76*strength, original[i]/255, original[i+1]/141);
    const amber = [255, 141, 54];
    if (!a) continue;
    room[i+3] = byte(a * 255);
    for (let c = 0; c < 3; c++) {
      room[i+c] = water ? byte((original[i+c] - (1-a)*[92, 77, 85][c])/a) : Math.min(amber[c], Math.floor(original[i+c]/a));
      exterior[i+c] = byte((original[i+c] - a * room[i+c]) / (1-a));
    }
  }
}

// Soften variations in the inferred glow where the underlying materials meet.
const glow = await sharp(room, { raw: {width, height, channels:4} }).blur(4).raw().toBuffer();
for (let y = 566; y < 637; y++) {
  for (let x = 407; x < 535; x++) {
    const i = offset(x, y);
    const mix = Math.max(clamp(1-Math.abs(x-441)/10),
      clamp(1-Math.abs(y-607)/17), clamp(1-Math.abs(x-495)/8)*clamp((y-590)/8));
    for (let c = 0; c < 4; c++) room[i+c] = byte(room[i+c]*(1-mix)+glow[i+c]*mix);
  }
}

const near = Buffer.alloc(original.length);
const far = Buffer.alloc(original.length);
// Continue siding and city into a hidden apron. Even at 1056/1672 scale
// the largest relative motion uses only 11.1 horizontal and 4 vertical pixels.
const roof = x => 91 - .098 * x;
const sill = x => 659 + .048 * x;
const curtain = y => 1557.5 - .067*y + .000022*y*y;
function hotel(y) {
  if (y < 216) return 350;
  if (y < 250) return 441;
  if (y < 288) return 447;
  if (y < 524) return 441;
  if (y < 556) return 445;
  return 441;
}
for (let y = 0; y < 760; y++) {
  for (let x = 184; x < 1590; x++) {
    if (y < roof(x)-26 || y > sill(x)+26 || x > curtain(y)+26) continue;
    const i = offset(x, y);
    let u = Math.max(214, Math.min(x, Math.floor(curtain(y)-4)));
    let v = Math.max(0, Math.ceil(roof(u)+2), Math.min(y, Math.floor(sill(u)-2)));
    if (u < 240 && v > 643) v = 643;
    if (x < 213) u = 213;
    // Hide the whole glass, including its transparent bowl, behind the rim.
    if (u >= 858 && u <= 941 && v >= 670) {
      u = u < 900 ? 856 - (u-858)%12 : 943 + (941-u)%12;
    }
    const j = offset(u, v);
    const edge = hotel(v);
    if (x < edge) exterior.copy(near, i, j, j+4);
    if (x < (v < 244 ? 350 : edge) - 26) continue;
    // Key fine branches against clear sky on the same scanline.
    if (v >= 114 && v < 216 && x >= 350 && x < 463) {
      const sky = offset(467, v);
      const a = clamp((exterior[sky+2] - exterior[j+2] - 5) / 78);
      for (let c = 0; c < 3; c++) {
        near[i+c] = a ? byte((exterior[j+c] - (1-a)*exterior[sky+c])/a) : 0;
      }
      near[i+3] = byte(a*255);
      exterior.copy(far, i, sky, sky+4);
      continue;
    }
    const sample = v < 216 ? 466 : edge + 2;
    const k = offset(Math.max(u, sample), v);
    exterior.copy(far, i, k, k+4);
  }
}
for (const [name, data] of Object.entries({ far, near, room })) {
  for (const size of [1100, 1672]) {
    const result = await sharp(data, { raw: { width, height, channels: 4 } })
      .resize(size).webp({ quality: 93, effort: 4, smartSubsample: true })
      .toFile(`${out}/home-${name}-${size}.webp`);
    console.log(name, size, result.size);
  }
}
