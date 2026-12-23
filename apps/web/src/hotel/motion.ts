"use client";

import { useSyncExternalStore } from "react";

const allowed = "(min-width: 768px) and (prefers-reduced-motion: no-preference)";
const changed = "sunday:motion";

function subscribe(notify: () => void) {
  const media = window.matchMedia(allowed);
  media.addEventListener("change", notify);
  window.addEventListener(changed, notify);
  return () => {
    media.removeEventListener("change", notify);
    window.removeEventListener(changed, notify);
  };
}

function snapshot() {
  if (!window.matchMedia(allowed).matches) return "still";
  return document.documentElement.hasAttribute("data-sunday-paused") ? "paused" : "playing";
}

export function useMotion() {
  return useSyncExternalStore(subscribe, snapshot, () => "still" as const);
}

export function toggleMotion() {
  document.documentElement.toggleAttribute("data-sunday-paused");
  window.dispatchEvent(new Event(changed));
}
