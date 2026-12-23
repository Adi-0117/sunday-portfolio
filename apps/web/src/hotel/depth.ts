// Depth at the window: how far each plane of the settled Home view shifts as the guest leans.
// No DOM and no React here, so it can be tested without a browser.

export type Point = { x: number; y: number };
export type Plane = "far" | "near" | "room";

/** CSS pixels at full lean. Must stay inside STAGE_BLEED (views.ts) or the room shows its edge. */
export const DEPTH_LIMITS: Record<Plane, Point> = {
  far: { x: 1, y: 0.5 },
  near: { x: 3, y: 1 },
  room: { x: 8, y: 3 },
};
const PLANES = Object.keys(DEPTH_LIMITS) as Plane[];

/** The view out of the window rides with the far plane; everything you can touch is in the room. */
export const planeOf = (anchor: string): Plane => (anchor === "window" ? "far" : "room");

/** A mouse on a wide enough screen, for someone who hasn't asked for less motion. */
export const DEPTH_MEDIA =
  "(min-width: 1024px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)";

/** The CSS `translate` for something on a plane. Zero whenever depth is off. */
export const depthTranslate = (plane: Plane) => `var(--depth-${plane}-x, 0px) var(--depth-${plane}-y, 0px)`;

export function depthVars(lean: Point): Record<string, string> {
  const px = (n: number) => `${(Math.round(n * 100) / 100 || 0).toFixed(2)}px`;
  return Object.fromEntries(
    PLANES.flatMap((p) => [
      [`--depth-${p}-x`, px(lean.x * DEPTH_LIMITS[p].x)],
      [`--depth-${p}-y`, px(lean.y * DEPTH_LIMITS[p].y)],
    ]),
  );
}
export const DEPTH_VARS = Object.keys(depthVars({ x: 0, y: 0 }));

const clamp = (n: number) => Math.min(1, Math.max(-1, n));
/** -1 to 1 on each axis, opposite to the pointer: lean right and the room slides left. */
export const leanFor = (pointer: Point, size: { w: number; h: number }): Point =>
  size.w > 0 && size.h > 0
    ? { x: clamp(1 - (2 * pointer.x) / size.w), y: clamp(1 - (2 * pointer.y) / size.h) }
    : { x: 0, y: 0 };

const FOLLOW_MS = 270;
const LEAVE_MS = 70;
const CLOSE = 0.003; // 0.02px on the nearest plane

type Host = {
  /** Null clears the variables. */
  write: (lean: Point | null) => void;
  request: (step: (now: number) => void) => number;
  cancel: (frame: number) => void;
};

/** One eased position. Asks for frames only while it has somewhere to go. */
export function createLean({ write, request, cancel }: Host) {
  let at: Point = { x: 0, y: 0 };
  let to: Point = at;
  let ease = FOLLOW_MS;
  let frame = 0;
  let last: number | null = null;
  let arrived: (() => void) | undefined;

  const step = (now: number) => {
    // By elapsed time, so it feels the same at 60Hz and 144Hz; capped so a stall isn't a leap.
    const k = 1 - Math.exp(-Math.min(last === null ? 16 : now - last, 50) / ease);
    last = now;
    at = { x: at.x + (to.x - at.x) * k, y: at.y + (to.y - at.y) * k };
    const close = Math.abs(to.x - at.x) < CLOSE && Math.abs(to.y - at.y) < CLOSE;
    if (close) at = to;
    write(at);
    frame = 0;
    if (!close) frame = request(step);
    else {
      last = null;
      const done = arrived;
      arrived = undefined;
      done?.();
    }
  };
  const go = (target: Point, ms: number, done?: () => void) => {
    to = target;
    ease = ms;
    arrived = done;
    if (!frame) frame = request(step);
  };
  const reset = () => {
    if (frame) cancel(frame);
    frame = 0;
    last = null;
    arrived = undefined;
    at = to = { x: 0, y: 0 };
    write(null);
  };
  return {
    aim: (target: Point) => go(target, FOLLOW_MS),
    /** Stay exactly here: something is being pointed at or read. */
    hold: () => {
      if (frame) to = at;
    },
    /** Back to neutral at once. */
    reset,
    /** Back to neutral quickly but without a snap, then clear up. */
    leave: (done: () => void) => {
      const finish = () => {
        reset();
        done();
      };
      if (at.x === 0 && at.y === 0) finish();
      else go({ x: 0, y: 0 }, LEAVE_MS, finish);
    },
  };
}

// The handshake. The shell says when depth is wanted; the scene answers once every layer has
// decoded. Nothing moves until both are true, so a missing image leaves the still original.
const listeners = new Set<() => void>();
const state = { wanted: false, ready: false };
const set = (key: keyof typeof state) => (value: boolean) => {
  if (state[key] === value) return;
  state[key] = value;
  listeners.forEach((l) => l());
};
export const setDepthWanted = set("wanted");
export const setDepthReady = set("ready");
export const depthWanted = () => state.wanted;
export const depthActive = () => state.wanted && state.ready;
export const onDepthChange = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
