// Someone across the way, in the upper suite of the hotel opposite. Once in a long while they cross
// the room, switch off the bedside lamp and go; later they come back for it. They have nothing to
// do with the guest, and nothing the guest does changes their evening.
// Pure timing, so it can be tested without a browser. Pixels are those of the 1672 x 941 painting.

/** Out of sight behind the curtain on the right, and in reach of the lamp. */
const DOOR = 293;
const LAMP = 251;
/** Seconds. An ordinary walk across a room, seen from another building. */
const WALK = 4.6;
const REACH = 1.5;
const VISIT = WALK * 2 + REACH;
export const SUITE = { period: 223, off: 41, on: 137 } as const;

export type Suite = {
  /** The person: where, which way they face, and how far through a stride. Null when out of sight. */
  guest: { x: number; facing: -1 | 1; stride: number; reach: number } | null;
  /** The bedside lamp, 1 on to 0 off. */
  lamp: number;
};

// Sets off and arrives gently; the feet keep time with the distance covered.
const ease = (u: number) => (u < 0.2 ? (u * u) / 0.32 : u > 0.8 ? 1 - ((1 - u) * (1 - u)) / 0.32 : u * 1.25 - 0.125);
const STEP = 13;

function visit(t: number): Suite["guest"] {
  if (t < 0 || t >= VISIT) return null;
  if (t < WALK) {
    const x = DOOR + (LAMP - DOOR) * ease(t / WALK);
    return { x, facing: -1, stride: (DOOR - x) / STEP, reach: 0 };
  }
  if (t < WALK + REACH) return { x: LAMP, facing: -1, stride: 0, reach: Math.sin(((t - WALK) / REACH) * Math.PI) };
  const x = LAMP + (DOOR - LAMP) * ease((t - WALK - REACH) / WALK);
  return { x, facing: 1, stride: (x - LAMP) / STEP, reach: 0 };
}

export function suiteAt(seconds: number): Suite {
  const t = seconds % SUITE.period;
  const switched = (at: number) => Math.min(1, Math.max(0, (t - at - WALK - REACH / 2) / 0.12));
  return { guest: visit(t - SUITE.off) ?? visit(t - SUITE.on), lamp: 1 - switched(SUITE.off) + switched(SUITE.on) };
}
