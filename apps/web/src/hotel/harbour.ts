// The harbour outside the window: what the artwork supplies, and how time moves through it.
// No DOM, WebGL or React here, so it can be tested without a browser.
// Every coordinate is a pixel of the 1672 x 941 far plane, from its top left.

export type Sprite = {
  /** Straight alpha, one image pixel to one far-plane pixel. */
  src: string;
  w: number;
  h: number;
  /** The point of this image that sits on the ferry's path: amidships, on the waterline. */
  anchor: { x: number; y: number };
};

export type Waypoint = { x: number; y: number; scale: number };
/** `trail`: how visible the wake is. 1, falling to 0 as a crossing ends. */
export type Sailing = Waypoint & { trail: number };

export type Harbour = {
  /** The part of the far plane that is redrawn. `plate` and `mask` are exactly this size. */
  crop: { x: number; y: number; w: number; h: number };
  /** Opaque: the far plane with the ferry, its reflection and its wake painted out. */
  plate: string;
  /** Opaque and lossless. Red: water, soft inside its edge. Green: where the ferry may be seen. */
  mask: string;
  /** Where the water meets the far shore; ripples shrink towards it. */
  horizon: number;
  /** Leave out to keep the painted ferry still (and leave it in `plate`): ripples only. */
  ferry?: {
    hull: Sprite;
    /** Drawn on water only, under the hull, moving and scaling with it. */
    reflection: Sprite;
    wake: Sprite;
    /** Nearly straight, in sailing order. Both ends must be hidden by scenery. */
    path: Waypoint[]; // left to right, at most MAX_WAYPOINTS
    /** 0 to 1 along the path: where the ferry sits in the original, so the swap can't be seen. */
    start: number;
    /** One crossing, and the empty water before the next. */
    passMs: number;
    gapMs: number;
  };
};

export const MAX_WAYPOINTS = 8;

type Ferry = NonNullable<Harbour["ferry"]>;

/** A share of the way along the path, at one speed throughout. */
function pointAt(path: Waypoint[], share: number): Waypoint {
  const legs = path.slice(1).map((p, i) => Math.hypot(p.x - path[i].x, p.y - path[i].y));
  let along = Math.max(0, Math.min(1, share)) * legs.reduce((a, b) => a + b, 0);
  for (let i = 0; i < legs.length; i++) {
    if (along <= legs[i] || i === legs.length - 1) {
      const k = legs[i] ? Math.min(1, along / legs[i]) : 0;
      const [a, b] = [path[i], path[i + 1]];
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, scale: a.scale + (b.scale - a.scale) * k };
    }
    along -= legs[i];
  }
  return path[0];
}

/** Rise over run of the leg the ferry was painted on, which the painted wake already follows. */
export function paintedSlope({ path, start }: Ferry): number {
  const x = pointAt(path, start).x;
  const i = Math.max(1, path.findIndex((p) => p.x >= x - 0.01));
  return (path[i].y - path[i - 1].y) / (path[i].x - path[i - 1].x);
}

/** Where the ferry is after so much visible time; null between crossings. */
export function ferryAt({ path, start, passMs, gapMs }: Ferry, elapsedMs: number): Sailing | null {
  const share = ((start * passMs + elapsedMs) % (passMs + gapMs)) / passMs;
  if (share > 1) return null;
  return { ...pointAt(path, share), trail: Math.min(1, (1 - share) / 0.12) };
}

/** Backing pixels for the canvas: sharp on screen, but never finer than 1.5x the artwork. */
export function backingSize(crop: { w: number; h: number }, planeCssWidth: number, dpr: number) {
  const scale = Math.min((planeCssWidth / 1672) * Math.min(dpr, 2), 1.5);
  return { w: Math.max(1, Math.round(crop.w * scale)), h: Math.max(1, Math.round(crop.h * scale)) };
}
