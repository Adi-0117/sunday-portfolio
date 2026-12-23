"use client";

import { useSyncExternalStore } from "react";

// Everything that moves on Home shares this: one clock, one loop, one pause.
// The browser is only touched once a layer joins, so the timing can be tested without one.

/** Small movement in a distant view needs no more than this. Leaning with the mouse is separate. */
export const FRAME_MS = 1000 / 30;

/**
 * Time that only passes while someone can see it. `tick` returns the new elapsed time when a frame
 * is due, else null. A stall or a return to the tab never skips the scene ahead.
 */
export function createClock(frameMs = FRAME_MS) {
  let elapsed = 0;
  let last: number | null = null;
  return {
    get elapsed() {
      return elapsed;
    },
    tick(now: number): number | null {
      if (last === null) {
        last = now;
        return elapsed;
      }
      const passed = now - last;
      if (passed < frameMs - 2) return null; // displays rarely divide evenly
      last = now;
      elapsed += Math.min(passed, frameMs * 3);
      return elapsed;
    },
    /** Call when hidden or paused. */
    stop() {
      last = null;
    },
  };
}

type Layer = { draw: (elapsedMs: number) => void; joined: number };

const PAUSED = "sunday-motion-paused";
const clock = createClock();
const layers = new Set<Layer>();
const listeners = new Set<() => void>();
let paused: boolean | undefined;
let frame = 0;

const watch = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const tell = () => listeners.forEach((l) => l());

function step(now: number) {
  frame = requestAnimationFrame(step);
  const elapsed = clock.tick(now);
  if (elapsed !== null) for (const layer of layers) layer.draw(elapsed - layer.joined);
}

function flow() {
  const go = layers.size > 0 && !document.hidden && !motionPaused();
  if (go && !frame) frame = requestAnimationFrame(step);
  if (!go && frame) {
    cancelAnimationFrame(frame);
    frame = 0;
  }
  if (!go) clock.stop();
}

/**
 * Join the loop once there is something to show. `draw` gets the visible, unpaused time since this
 * layer joined, so each starts from its own first picture. It must not throw.
 */
export function joinMotion(draw: Layer["draw"]) {
  const layer = { draw, joined: clock.elapsed };
  if (!layers.size) document.addEventListener("visibilitychange", flow);
  layers.add(layer);
  flow();
  tell();
  return {
    elapsed: () => clock.elapsed - layer.joined,
    leave() {
      if (!layers.delete(layer)) return;
      if (!layers.size) document.removeEventListener("visibilitychange", flow);
      flow();
      tell();
    },
  };
}

/** Remembered on this device. Storage can be blocked; the choice then lasts for the page. */
export function motionPaused(): boolean {
  if (paused === undefined) {
    try {
      paused = localStorage.getItem(PAUSED) !== null;
    } catch {
      paused = false;
    }
  }
  return paused;
}
export function toggleMotion() {
  paused = !motionPaused();
  try {
    if (paused) localStorage.setItem(PAUSED, "1");
    else localStorage.removeItem(PAUSED);
  } catch {}
  flow();
  tell();
}

const status = () => (!layers.size ? "still" : motionPaused() ? "paused" : "playing");
/** "still" when nothing on the page moves, or could. */
export const useMotion = () => useSyncExternalStore(watch, status, () => "still" as const);

const MEDIA = "(min-width: 768px) and (prefers-reduced-motion: no-preference)";
const watchMedia = (cb: () => void) => {
  const m = window.matchMedia(MEDIA);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
/** Wide enough to be worth it, and the guest has not asked for stillness. */
export const useMotionAllowed = () =>
  useSyncExternalStore(watchMedia, () => window.matchMedia(MEDIA).matches, () => false);
