"use client";

import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

import { useInBrowser } from "./hotspots";

/** Clears the words off the window. The button stays put, and Escape works too. */
export function ViewToggle() {
  const [bare, setBare] = useState(false);
  useLayoutEffect(() => {
    if (!bare) return;
    const root = document.documentElement;
    root.dataset.bare = "";
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setBare(false);
    window.addEventListener("keydown", esc);
    return () => {
      delete root.dataset.bare;
      window.removeEventListener("keydown", esc);
    };
  }, [bare]);
  // Leaving the page (it is hidden, not unmounted) brings the words back for next time.
  useLayoutEffect(() => () => setBare(false), []);

  if (!useInBrowser()) return null;
  return createPortal(
    <button type="button" className="hotel-viewtoggle" onClick={() => setBare((b) => !b)}>
      {bare ? "Back to overview" : "Just the view"}
    </button>,
    document.body,
  );
}
