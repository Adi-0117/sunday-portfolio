"use client";

import { useEffect, useSyncExternalStore } from "react";

import {
  createLean,
  DEPTH_MEDIA,
  DEPTH_VARS,
  depthActive,
  depthVars,
  depthWanted,
  leanFor,
  onDepthChange,
  setDepthWanted,
} from "./depth";

const never = () => false;
/** For the scene: mount and decode the Home layers while this is true. */
export const useDepthWanted = () => useSyncExternalStore(onDepthChange, depthWanted, never);

const watchMedia = (cb: () => void) => {
  const m = window.matchMedia(DEPTH_MEDIA);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
const mediaAllows = () => window.matchMedia(DEPTH_MEDIA).matches;

// One guest, one position. On <html>, above both the scene and the hotspots' portal.
const lean = createLean({
  write: (at) => {
    const { style } = document.documentElement;
    if (at) Object.entries(depthVars(at)).forEach(([name, value]) => style.setProperty(name, value));
    else DEPTH_VARS.forEach((name) => style.removeProperty(name));
  },
  request: (step) => requestAnimationFrame(step),
  cancel: (frame) => cancelAnimationFrame(frame),
});

const CONTROLS = "a, button, input, select, textarea, [popover]";
/** A summary or the menu is being read: the room holds still behind it. */
const reading = () => document.querySelector(".hotel-note:popover-open, .home-menu:popover-open") !== null;
/** Someone is on the keyboard. A mouse click also leaves focus behind, but must not freeze the room. */
const keyboardOnControl = () => document.activeElement?.matches(":is(.hotel-spot, input):focus-visible") ?? false;

/** Lean with the mouse while `settledHome`, and return to neutral on the way out. */
export function useDepth(settledHome: boolean) {
  const allowed = useSyncExternalStore(watchMedia, mediaAllows, never);
  const on = settledHome && allowed;
  useEffect(() => {
    if (!on) return;
    const root = document.documentElement;
    lean.reset(); // a quick return can catch the last visit still gliding home
    setDepthWanted(true);

    const move = (e: PointerEvent) => {
      // The room keeps still until the curtains are open.
      if (e.pointerType !== "mouse" || !depthActive() || root.dataset.arrival) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(CONTROLS) || keyboardOnControl() || reading()) lean.hold();
      else lean.aim(leanFor({ x: e.clientX, y: e.clientY }, { w: window.innerWidth, h: window.innerHeight }));
    };
    const exit = () => depthActive() && !reading() && lean.aim({ x: 0, y: 0 });
    const focus = () => keyboardOnControl() && lean.hold();
    const hide = () => document.hidden && lean.reset();
    const lost = () => !depthActive() && lean.reset();
    const unwatch = onDepthChange(lost);
    window.addEventListener("pointermove", move, { passive: true });
    root.addEventListener("pointerleave", exit);
    document.addEventListener("focusin", focus);
    document.addEventListener("visibilitychange", hide);
    return () => {
      unwatch();
      window.removeEventListener("pointermove", move);
      root.removeEventListener("pointerleave", exit);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("visibilitychange", hide);
      // Leaving Home: ease back while the views dissolve. No longer allowed: stop now.
      if (mediaAllows()) lean.leave(() => setDepthWanted(false));
      else {
        lean.reset();
        setDepthWanted(false);
      }
    };
  }, [on]);
}
