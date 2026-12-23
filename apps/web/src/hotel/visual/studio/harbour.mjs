// Run from apps/web with node src/hotel/visual/studio/harbour.mjs.
// All outlines use original Home pixels, y down. Keep the depth fallback intact.
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";

const require = createRequire(import.meta.url);
const sharp = require(require.resolve("sharp", { paths: [require.resolve("next")] }));
const dir = "public/hotel/harbour";
await mkdir(dir, { recursive: true });
const crop = { left: 424, top: 440, width: 640, height: 176 };
const { width, height } = crop;
const original = await sharp("public/hotel/depth/home-far-1672.webp")
  .extract(crop).removeAlpha().raw().toBuffer();
const pixel = (x, y) => (y - crop.top) * width + x - crop.left;
const clamp = n => Math.max(0, Math.min(1, n));
const byte = n => Math.round(255 * clamp(n / 255));

async function trace(path) {
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="176" viewBox="424 440 640 176">
    <path fill="white" d="${path}"/>
  </svg>`)).extractChannel("alpha").raw().toBuffer();
}

// Near plane conceals the left edge. The far plate contains the apartments,
// aerials, shipyard and cranes on the other three sides of the channel.
const skyline = `M424 600 H490 L494 597 H528 V591 H548 V596 H580 V580
  H604 L605 574 H611 V578 L631 576 L648 579 V590 H670 V581 H696 V589
  H708 V540 H710 V539 H726 V534 H728 V529 H729 V534 H741 V540
  H760 V526 H769 V522 H774 V515 H775 V522 H780 V527 H809 V524 H813
  V518 H814 V525 H816 V520 H817 V527 H826 V540 H834 V538 H840 V542
  H858 V576 H863 V568 H865 V575 H890 V559 H895 V568 H910 L916 541
  H921 L924 569 H948 V557 H961 V539 H968 V530 H1064`;
const visible = await trace(skyline + " V440 H424 Z");
const channel = await trace(`M424 488 L526 489 L600 490 L692 488 L790 481
  V469 H830 V467 H870 V469 H889 V479 H881 V490 H871 V509
  L944 512 V520 H948 V523 H945 V532 H962 V606 H424 Z`);
const mask = Buffer.alloc(original.length);
const plate = Buffer.from(original);
for (let y = 446; y < 610; y++) {
  for (let x = 430; x < 1000; x++) {
    const p = pixel(x, y);
    mask[3*p + 1] = visible[p];
    if (!channel[p] || !visible[p]) continue;
    // A hard guard of two texels, then a three-texel inward feather.
    let edge = 5;
    for (let dy = -5; dy <= 5; dy++) {
      for (let dx = -5; dx <= 5; dx++) {
        const q = pixel(x+dx, y+dy);
        if (visible[q] < 255 || channel[q] < 255) edge = Math.min(edge, Math.hypot(dx, dy));
      }
    }
    const glass = clamp((Math.hypot(x-470, y-626) - 72) / 9);
    const moored = clamp((Math.hypot(x-854, (y-478)*1.4) - 14) / 5);
    mask[3*p] = byte(255 * clamp((edge-2)/3) * glass * moored);
  }
}

// Replace the diagonal wake with the same scan of water just above and below.
// Use neighbouring columns for the taller reflection, preserving luminance
// gradients across the harbour rather than stretching a single line of pixels.
for (let y = 496; y < 578; y++) {
  for (let x = 430; x < 687; x++) {
    const p = pixel(x, y);
    const wakeY = 522 - .064 * (x-608);
    const wake = clamp((9 - Math.abs(y-wakeY))/5) * clamp((683-x)/20);
    const body = clamp((Math.min(672-x, x-(y<507 ? 601 : 592)))/10) * clamp((y-499)/7) * clamp((577-y)/7);
    const amount = Math.max(wake, body) * mask[p*3]/255;
    if (!amount) continue;
    for (let c = 0; c < 3; c++) {
      const sample = (u, v) => original[3*pixel(u, v)+c];
      const local = .5*(sample(x,y-9)+sample(x,y+9));
      const t = clamp((x-596)/70);
      const right = sample(698-Math.round((x-592)*.39), y);
      const left = sample(552+Math.round((x-592)*.46), y);
      const lateral = right + (left-right)*(1-t)*clamp((y-531)/12);
      const fill = x < 590 ? local : local + (lateral-local)*clamp((x-590)/10);
      plate[p*3+c] = byte(sample(x,y)*(1-amount) + fill*amount);
    }
  }
}
async function save(name, data, w=width, h=height, channels=3) {
  const info = await sharp(data, { raw: { width:w, height:h, channels } })
    .webp({ lossless: true, effort: 4 }).toFile(`${dir}/${name}.webp`);
  console.log(name, w, h, info.size);
}
await save("mask", mask);
await save("plate", plate);

// Source-over inverse. Use the least opacity that can reproduce the observed
// colour over the repaired water. Only the hull itself is solid.
const hull = await trace(`M608 525 L608 518 L611 516 L611 512 L615 512
  L616 509 H619 V511 H642 L644 507 L650 506 L651 510 H655 L657 516
  L656 521 L625 524 Z`);
const sprites = {
  ferry: [598, 499, 70, 30],
  reflection: [590, 517, 84, 62],
  wake: [428, 507, 258, 39],
};
for (const [name, [left, top, w, h]] of Object.entries(sprites)) {
  const rgba = Buffer.alloc(w*h*4);
  for (let y = top; y < top+h; y++) {
    for (let x = left; x < left+w; x++) {
      const p = pixel(x, y);
      const line = 524 - (x-620)*.085;
      const owner = y >= 538 && x >= 592 ? "reflection"
        : x < 601 || x > 664 ? "wake" : y < line ? "ferry" : "reflection";
      if (name !== owner) continue;
      const i = ((y-top)*w + x-left)*4;
      let alpha = name === "ferry" ? hull[p]/255 : 0;
      for (let c = 0; c < 3; c++) {
        const bg = plate[3*p+c];
        const delta = original[3*p+c] - bg;
        if (delta) alpha = Math.max(alpha, delta / (delta > 0 ? 255-bg : -bg));
      }
      if (!alpha) continue;
      rgba[i+3] = Math.ceil(255*alpha);
      for (let c = 0; c < 3; c++) {
        const bg = plate[3*p+c];
        rgba[i+c] = byte(bg + (original[3*p+c]-bg)*255/rgba[i+3]);
      }
      // The left end is behind the hotel at first, then enters open water.
      // Let the disturbance dissipate along its length and across its edges.
      if (name === "wake") {
        const tail = clamp((x-left-4)/56);
        const distance = Math.abs(y - (522-.064*(x-608)));
        const edge = clamp((8-distance)/4);
        rgba[i+3] = byte(rgba[i+3]*tail*tail*(3-2*tail)*edge);
      }
    }
  }
  await save(name, rgba, w, h, 4);
}
