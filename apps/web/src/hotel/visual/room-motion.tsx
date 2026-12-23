"use client";

import { useEffect, useRef } from "react";
import { useMotion } from "../motion";

export function RoomMotion() {
  const ref = useRef<HTMLCanvasElement>(null);
  const status = useMotion();
  const elapsed = useRef(0);
  const draw = useRef<((t: number) => void) | null>(null);
  const active = status === "playing";

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !active) return;
    let disposed = false;
    let frame = 0;
    let previous: number | undefined;
    function tick(now: number) {
      if (disposed || document.hidden || !draw.current) return;
      if (previous === undefined || now - previous >= 32) {
        if (previous !== undefined) elapsed.current += Math.min(now - previous, 100) / 1000;
        previous = now;
        try {
          draw.current(elapsed.current);
        } catch {
          if (ref.current) ref.current.style.visibility = "hidden";
          return;
        }
      }
      frame = requestAnimationFrame(tick);
    }
    function start() {
      cancelAnimationFrame(frame);
      previous = undefined;
      if (!disposed && !document.hidden && draw.current) frame = requestAnimationFrame(tick);
    }
    document.addEventListener("visibilitychange", start);
    if (draw.current) start();
    else {
      import("./city-motion.mjs")
        .then(({ createCityMotion }) => disposed ? null : createCityMotion(canvas))
        .then(render => {
          if (!disposed && render) {
            draw.current = render;
            start();
          }
        })
        .catch(() => { /* Original Home image remains in place. */ });
    }
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", start);
    };
  }, [active]);

  return <canvas ref={ref} aria-hidden="true" className="hotel-motion" hidden={status === "still"} />;
}
