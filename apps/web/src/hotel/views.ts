// Which composition each route sits in, and how a point in the artwork lands on screen.
// Pure, so it can be tested without a browser.

export type View = "arrival" | "home" | "window" | "desk";

const ROUTES: [prefix: string, view: View][] = [
  ["/portfolio", "window"],
  ["/companies", "window"],
  ["/company", "window"],
  ["/what-if", "window"],
  ["/news", "desk"],
  ["/story", "desk"],
  ["/ask", "desk"],
  ["/learn", "desk"],
  ["/quiz", "desk"],
  ["/login", "arrival"],
];

export function viewFor(path: string): View {
  return ROUTES.find(([p]) => path === p || path.startsWith(p + "/"))?.[1] ?? "home";
}

export type Size = { w: number; h: number };
export type Box = { x: number; y: number; w: number; h: number };

/** The stage overhangs the window by this much on every side, so leaning never shows an edge. */
export const STAGE_BLEED = 16;
const MIN_TARGET = 44;
const SCROLLBAR = 17;

/**
 * Where a box given in image fractions lands on a stage showing that image with
 * `object-fit: cover`. Null when its centre is cropped out of the window: the menu still has it.
 */
export function project(anchor: Box, image: Size, stage: Size, posX: number, posY: number): Box | null {
  if (stage.w <= 0 || stage.h <= 0) return null;
  const scale = Math.max(stage.w / image.w, stage.h / image.h);
  const cx = (stage.w - image.w * scale) * posX + (anchor.x + anchor.w / 2) * image.w * scale;
  const cy = (stage.h - image.h * scale) * posY + (anchor.y + anchor.h / 2) * image.h * scale;
  // A whole fingertip must fit on screen, and clear of the scrollbar at the side.
  const edgeY = STAGE_BLEED + MIN_TARGET / 2;
  const edgeX = edgeY + SCROLLBAR;
  const inside = cx >= edgeX && cx <= stage.w - edgeX && cy >= edgeY && cy <= stage.h - edgeY;
  if (!inside) return null;
  const w = Math.max(anchor.w * image.w * scale, MIN_TARGET);
  const h = Math.max(anchor.h * image.h * scale, MIN_TARGET);
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** "Good evening" by the clock in India, where the app's dates live. */
export function greeting(now: Date): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(now),
  );
  return hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 17 ? "Good afternoon" : "Good evening";
}
