"use client";

import { usePathname } from "next/navigation";
import { Suspense, useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { HotelScene } from "./scene";
import { LAMP_EVENT } from "./hotspots";
import { viewFor } from "./views";

const ARRIVED = "sunday-arrived";
const ARRIVAL_MS = 1500;
const PAN = { x: 14, y: 6 };

const query = "(prefers-reduced-motion: reduce)";
const watchMotion = (cb: () => void) => {
  const m = window.matchMedia(query);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
const useReducedMotion = () =>
  useSyncExternalStore(watchMotion, () => window.matchMedia(query).matches, () => false);

let seenBefore: boolean | undefined; // asked once per page load, as effects can run twice
/** Storage can be blocked (private windows); the scene must not care. */
function arrivedBefore(): boolean {
  if (seenBefore !== undefined) return seenBefore;
  try {
    seenBefore = sessionStorage.getItem(ARRIVED) !== null;
    sessionStorage.setItem(ARRIVED, "1");
  } catch {
    seenBefore = true;
  }
  return seenBefore;
}

/** The one hotel room behind every page. Decorative: every action also exists in the menu. */
export function HotelShell() {
  return (
    <Suspense fallback={<div className="hotel-stage" aria-hidden />}>
      <Stage />
    </Suspense>
  );
}

function Stage() {
  const path = usePathname() ?? "/home";
  const reducedMotion = useReducedMotion();
  const [settled, setSettled] = useState(false);
  const [lampOn, setLampOn] = useState(true);
  const atHome = path === "/home";
  const settle = useCallback(() => setSettled(true), []);

  // Arrival: a moment in the room, once per session, cut short by any input.
  useEffect(() => {
    if (!atHome || settled) return;
    const wait = arrivedBefore() || reducedMotion ? 0 : ARRIVAL_MS;
    const t = setTimeout(settle, wait);
    const inputs = ["pointerdown", "keydown", "wheel"] as const;
    inputs.forEach((e) => window.addEventListener(e, settle, { once: true, passive: true }));
    return () => {
      clearTimeout(t);
      inputs.forEach((e) => window.removeEventListener(e, settle));
    };
  }, [atHome, settled, reducedMotion, settle]);

  useEffect(() => {
    const toggle = () => setLampOn((on) => !on);
    window.addEventListener(LAMP_EVENT, toggle);
    return () => window.removeEventListener(LAMP_EVENT, toggle);
  }, []);

  usePan(atHome && !reducedMotion);

  const view = atHome && !settled ? "arrival" : viewFor(path);
  return (
    <div className="hotel-stage" data-view={view} data-dim={path.startsWith("/portfolio")} aria-hidden>
      <HotelScene view={view} reducedMotion={reducedMotion} lampOn={lampOn} activeHome={atHome && settled} />
    </div>
  );
}

/**
 * A degree or so of parallax on the home view, for a mouse only. Written to CSS variables so the
 * scene and its hotspots move as one; stops while a control is under the pointer or focused, and
 * sleeps once it has caught up.
 */
function usePan(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const root = document.documentElement;
    const at = { x: 0, y: 0 };
    let to = { x: 0, y: 0 };
    let frame = 0;
    const step = () => {
      at.x += (to.x - at.x) * 0.06;
      at.y += (to.y - at.y) * 0.06;
      root.style.setProperty("--pan-x", `${at.x.toFixed(2)}px`);
      root.style.setProperty("--pan-y", `${at.y.toFixed(2)}px`);
      const moving = Math.abs(to.x - at.x) + Math.abs(to.y - at.y) > 0.05;
      frame = moving ? requestAnimationFrame(step) : 0;
    };
    const aim = (x: number, y: number) => {
      to = { x, y };
      if (!frame) frame = requestAnimationFrame(step);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest("a, button, input, .hotel-overview") || document.activeElement?.matches(".hotel-spot, input")) {
        to = { ...at };
        return;
      }
      aim((0.5 - e.clientX / window.innerWidth) * 2 * PAN.x, (0.5 - e.clientY / window.innerHeight) * 2 * PAN.y);
    };
    const leave = () => aim(0, 0);
    window.addEventListener("pointermove", move, { passive: true });
    root.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      root.removeEventListener("pointerleave", leave);
      root.style.removeProperty("--pan-x");
      root.style.removeProperty("--pan-y");
    };
  }, [on]);
}
