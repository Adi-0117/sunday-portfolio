"use client";

import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

import { RoomSound } from "./room-sound";
import { toggleMotion, useMotion } from "./motion";
import { useInBrowser } from "./hotspots";

/** Clears the words off the window. The button stays put, and Escape works too. */
export function ViewToggle() {
  const motion = useMotion();
  const [bare, setBare] = useState(false);
  useLayoutEffect(() => {
    if (!bare) return;
    const root = document.documentElement;
    root.dataset.bare = "";
    // One Escape, one step back: an open summary closes first.
    const esc = (e: KeyboardEvent) =>
      e.key === "Escape" && !document.querySelector(":popover-open") && setBare(false);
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
    <div className="hotel-viewcontrols">
      {bare && <RoomSound />}
      {motion !== "still" && (
        <button type="button" className="hotel-viewtoggle" onClick={toggleMotion}>
          {motion === "paused" ? "Resume motion" : "Pause motion"}
        </button>
      )}
      <button type="button" className="hotel-viewtoggle" onClick={() => setBare((b) => !b)}>
        {bare ? "Back to overview" : "Just the view"}
      </button>
    </div>,
    document.body,
  );
}
