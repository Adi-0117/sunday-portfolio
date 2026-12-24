"use client";

import { usePathname } from "next/navigation";
import { Suspense, useSyncExternalStore } from "react";

import { HotelScene } from "./scene";
import { useDepth } from "./use-depth";
import { viewFor } from "./views";

const query = "(prefers-reduced-motion: reduce)";
const watchMotion = (cb: () => void) => {
  const m = window.matchMedia(query);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
const useReducedMotion = () =>
  useSyncExternalStore(watchMotion, () => window.matchMedia(query).matches, () => false);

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
  const atHome = path === "/home";

  useDepth(atHome);

  const view = viewFor(path);
  return (
    <div className="hotel-stage" data-view={view} data-dim={path.startsWith("/portfolio")} aria-hidden>
      <HotelScene view={view} reducedMotion={reducedMotion} settledHome={atHome} />
    </div>
  );
}
