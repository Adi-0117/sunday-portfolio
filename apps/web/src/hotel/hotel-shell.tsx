"use client";

import { usePathname } from "next/navigation";
import { Suspense, useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { HotelScene } from "./scene";
import { LAMP_EVENT } from "./hotspots";
import { useDepth } from "./use-depth";
import { viewFor } from "./views";

const ARRIVED = "sunday-arrived";
const ARRIVAL_MS = 1500;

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

  useDepth(atHome && settled);

  const view = atHome && !settled ? "arrival" : viewFor(path);
  return (
    <div className="hotel-stage" data-view={view} data-dim={path.startsWith("/portfolio")} aria-hidden>
      <HotelScene view={view} reducedMotion={reducedMotion} lampOn={lampOn} settledHome={atHome && settled} />
    </div>
  );
}
