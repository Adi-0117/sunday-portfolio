"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { joinMotion } from "../motion";

/**
 * The city beyond the harbour: train, traffic, aircraft and the neighbouring suites. A transparent
 * canvas in the artwork's own coordinates; any failure leaves the painting.
 */
export function CityMotion({ style }: { style?: CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    let over = false;
    let motion: ReturnType<typeof joinMotion> | null = null;
    const end = () => {
      over = true;
      motion?.leave();
      canvas.style.visibility = "hidden";
    };

    import("./city-motion.mjs")
      .then(({ createCityMotion }) => createCityMotion(canvas))
      .then(render => {
        if (over) return;
        render(0);
        canvas.style.visibility = "";
        canvas.animate([{ opacity: 0 }, { opacity: 1 }], 600);
        motion = joinMotion(elapsed => {
          try {
            render(elapsed / 1000);
          } catch {
            end();
          }
        });
      })
      .catch(end);
    return end;
  }, []);

  return <canvas ref={ref} className="hotel-city" style={style} />;
}
