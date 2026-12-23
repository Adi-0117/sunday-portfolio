// The "Topo" background's rendering (run in a Web Worker, topo.worker.ts; painted by topo.ts):
// a cut-paper relief map lit from the top right:
//   - terraces: the terrain cut into stacked sheets, each casting a soft shadow away from the
//     light onto the sheet below, with steep walls that catch the light or fall into shade;
//   - material: a leathery surface (pebbling, fine wrinkles, a few soft creases) modelled as
//     tiny bumps lit by the same light, so it reads as texture, not a flat overlay;
//   - crisp white contour lines with a thin carved shadow.

type Hill = { x: number; y: number; r: number; a: number };

// Positions in 0..1 of the canvas width/height. Negative a makes a basin.
const HILLS: Hill[] = [
  { x: 0.8, y: 0.24, r: 0.17, a: 1.0 },
  { x: 0.58, y: 0.06, r: 0.11, a: 0.5 },
  { x: 0.16, y: 0.3, r: 0.16, a: 0.7 },
  { x: 0.42, y: 0.62, r: 0.2, a: -0.5 },
  { x: 0.96, y: 0.78, r: 0.15, a: 0.6 },
  { x: 0.04, y: 0.86, r: 0.13, a: 0.45 },
];

const LEVELS = 30; // sheets / contour levels
const INDEX_EVERY = 5; // a stronger "index" line every fifth level
const GRID = 2; // terrain sampled every 2 CSS px (it is smooth), shading done per CSS px

// Light from the top right, 35° above the page. Screen y points down.
export const LIGHT_2D = [0.6, -0.8] as const; // toward the light, on the page
const ELEV = (35 * Math.PI) / 180;
const L3 = [LIGHT_2D[0] * Math.cos(ELEV), LIGHT_2D[1] * Math.cos(ELEV), Math.sin(ELEV)] as const;
const SHADOW_RUN = 12; // CSS px of shadow each sheet casts
const SHADOW_REACH = 30; // how far to look for shadow casters, CSS px
const WALL_PX = 1.3; // width of each sheet's wall, CSS px
const SHEET = 5; // height of one sheet, for lighting the walls (CSS px)
const BUMP = 1.1; // height of the surface texture, for lighting (CSS px)

/** Terrain height at u, v in 0..1. */
function terrain(u: number, v: number, aspect: number): number {
  let h = 0;
  for (const k of HILLS) {
    const dx = (u - k.x) * aspect; // keep hills round on a wide canvas
    const dy = v - k.y;
    h += k.a * Math.exp(-(dx * dx + dy * dy) / (2 * k.r * k.r));
  }
  // gentle ridges so the lines never sit in perfect rings
  return h + 0.12 * Math.sin(u * 7 + v * 3) + 0.08 * Math.sin(v * 9 - u * 4) + 0.04 * Math.sin(u * 13 + v * 11);
}

/** A small seeded random generator (mulberry32), so the texture is the same every visit. */
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth value noise with lattice cells of `cell` px over a W×H area: returns sample(x, y) in 0..1. */
function valueNoise(W: number, H: number, cell: number, seed: number) {
  const cw = Math.ceil(W / cell) + 2;
  const ch = Math.ceil(H / cell) + 2;
  const r = rng(seed);
  const t = new Float32Array(cw * ch);
  for (let i = 0; i < t.length; i++) t[i] = r();
  return (x: number, y: number) => {
    const fx = x / cell;
    const fy = y / cell;
    const i = fx | 0;
    const j = fy | 0;
    let sx = fx - i;
    let sy = fy - j;
    sx = sx * sx * (3 - 2 * sx);
    sy = sy * sy * (3 - 2 * sy);
    const o = j * cw + i;
    const top = t[o] + (t[o + 1] - t[o]) * sx;
    const bot = t[o + cw] + (t[o + cw + 1] - t[o + cw]) * sx;
    return top + (bot - top) * sy;
  };
}

// Marching squares: for each corner pattern, which cell edges (0 top, 1 right, 2 bottom,
// 3 left) the line joins.
const CASES: number[][][] = [
  [], [[3, 2]], [[2, 1]], [[3, 1]], [[0, 1]], [[3, 0], [2, 1]], [[0, 2]], [[3, 0]],
  [[3, 0]], [[0, 2]], [[3, 2], [0, 1]], [[0, 1]], [[3, 1]], [[2, 1]], [[3, 2]], [],
];

export type TopoFrame = {
  W: number; // CSS px of the lit surface
  H: number;
  pixels: Uint8ClampedArray; // W×H RGBA
  normal: Float32Array; // contour segments x1, y1, x2, y2 in CSS px
  index: Float32Array; // the stronger every-fifth lines, same layout
};

/** Render the map for a W×H CSS px area. Pure maths, no DOM: runs in a Web Worker. */
export function renderTopo(W: number, H: number): TopoFrame {
  const aspect = W / H;

  // ---- terrain, as a level number (0..LEVELS) on a 2 px grid ----
  const gw = Math.ceil(W / GRID) + 2;
  const gh = Math.ceil(H / GRID) + 2;
  const grid = new Float32Array(gw * gh);
  let lo = Infinity;
  let hi = -Infinity;
  for (let j = 0; j < gh; j++)
    for (let i = 0; i < gw; i++) {
      const h = terrain((i * GRID) / W, (j * GRID) / H, aspect);
      grid[j * gw + i] = h;
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
  const pad = (hi - lo) * 0.06;
  lo -= pad;
  hi += pad;
  for (let k = 0; k < grid.length; k++) grid[k] = ((grid[k] - lo) / (hi - lo)) * LEVELS;
  const level = (x: number, y: number) => {
    const fx = Math.min(gw - 1.001, Math.max(0, x / GRID));
    const fy = Math.min(gh - 1.001, Math.max(0, y / GRID));
    const i = fx | 0;
    const j = fy | 0;
    const sx = fx - i;
    const sy = fy - j;
    const o = j * gw + i;
    const top = grid[o] + (grid[o + 1] - grid[o]) * sx;
    const bot = grid[o + gw] + (grid[o + gw + 1] - grid[o + gw]) * sx;
    return top + (bot - top) * sy;
  };

  // ---- per pixel: which sheet, and the surface height used for lighting ----
  const N = W * H;
  const sheet = new Float32Array(N); // sheet number, with a steep wall ramp up to the next
  const surf = new Float32Array(N); // sheet * SHEET + texture bumps, CSS px
  const pebble = valueNoise(W, H, 2.2, 11);
  const grain = valueNoise(W, H, 5, 23);
  const leather = valueNoise(W, H, 11, 37);
  const wrinkle = valueNoise(W, H, 42, 41);
  const crease = valueNoise(W, H, 280, 53);
  const lv = new Float32Array(N); // the level at each pixel, looked up once
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) lv[y * W + x] = level(x + 0.5, y + 0.5);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const k0 = y * W + x;
      const n = lv[k0];
      const gx = (lv[x < W - 1 ? k0 + 1 : k0] - lv[x > 0 ? k0 - 1 : k0]) / 2;
      const gy = (lv[y < H - 1 ? k0 + W : k0] - lv[y > 0 ? k0 - W : k0]) / 2;
      const g = Math.hypot(gx, gy) || 1e-6;
      const step = Math.floor(n);
      const frac = n - step;
      const ramp = Math.min(1, WALL_PX * g); // the wall's width, in levels
      let t = (frac - (1 - ramp)) / ramp;
      t = t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
      const s = step + t;
      // leather: fine pebbling, a little grain, soft wrinkles, and a few broad creases
      const wr = 1 - Math.abs(2 * wrinkle(x, y) - 1);
      const cr = 1 - Math.abs(2 * crease(x, y) - 1);
      const bump = 0.3 * pebble(x, y) + 0.25 * grain(x, y) + 0.25 * leather(x, y) + 0.35 * wr * wr + 0.9 * cr ** 6;
      const k = y * W + x;
      sheet[k] = s;
      surf[k] = s * SHEET + bump * BUMP;
    }
  }

  // ---- light it ----
  const pixels = new Uint8ClampedArray(N * 4);
  const flat = L3[2]; // how lit a flat surface is
  const STEP = 2.5; // px between shadow probes; the shadow is soft, so this is plenty
  const steps = Math.ceil(SHADOW_REACH / STEP);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const k = y * W + x;
      const xl = x > 0 ? k - 1 : k;
      const xr = x < W - 1 ? k + 1 : k;
      const yu = y > 0 ? k - W : k;
      const yd = y < H - 1 ? k + W : k;
      // surface normal from the slope
      let nx = -(surf[xr] - surf[xl]) / 2;
      let ny = -(surf[yd] - surf[yu]) / 2;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      nx *= inv;
      ny *= inv;
      const lambert = Math.max(0, nx * L3[0] + ny * L3[1] + inv * L3[2]) / flat;

      // soft cast shadow: is a higher sheet in the way, toward the light?
      const s0 = sheet[k];
      let occ = 0;
      for (let i = 1; i <= steps; i++) {
        const d = i * STEP;
        const qx = Math.round(x + LIGHT_2D[0] * d);
        const qy = Math.round(y + LIGHT_2D[1] * d);
        if (qx < 0 || qy < 0 || qx >= W || qy >= H) break;
        const over = sheet[qy * W + qx] - s0 - d / SHADOW_RUN;
        if (over > occ) occ = over;
      }
      const shadow = 1 - 0.62 * Math.min(1, occ * 1.6);

      const albedo = 15 + (s0 / LEVELS) * 30; // higher sheets a touch lighter
      const v = albedo * (0.28 + 0.72 * lambert) * shadow;
      const o = k * 4;
      pixels[o] = v; // a violet undertone, like the night colour (clamped by the array)
      pixels[o + 1] = v * 0.94;
      pixels[o + 2] = v * 1.12;
      pixels[o + 3] = 255;
    }
  }

  // ---- contour lines, traced on the terrain grid ----
  const normal: number[] = [];
  const index: number[] = [];
  for (let j = 0; j < gh - 1; j++) {
    for (let i = 0; i < gw - 1; i++) {
      const a = grid[j * gw + i];
      const b = grid[j * gw + i + 1];
      const c = grid[(j + 1) * gw + i + 1];
      const d = grid[(j + 1) * gw + i];
      const mx = Math.max(a, b, c, d);
      for (let L = Math.floor(Math.min(a, b, c, d)) + 1; L <= mx && L < LEVELS; L++) {
        const pairs = CASES[(a > L ? 8 : 0) | (b > L ? 4 : 0) | (c > L ? 2 : 0) | (d > L ? 1 : 0)];
        if (!pairs.length) continue;
        const x = i * GRID;
        const y = j * GRID;
        const f = (p: number, q: number) => (L - p) / (q - p);
        const ex = [x + GRID * f(a, b), x + GRID, x + GRID * f(d, c), x];
        const ey = [y, y + GRID * f(b, c), y + GRID, y + GRID * f(a, d)];
        const out = L % INDEX_EVERY === 0 ? index : normal;
        for (const [e1, e2] of pairs) out.push(ex[e1], ey[e1], ex[e2], ey[e2]);
      }
    }
  }

  return { W, H, pixels, normal: Float32Array.from(normal), index: Float32Array.from(index) };
}

