"use client";

import { useEffect, useRef, useSyncExternalStore, type CSSProperties } from "react";

import { depthActive, depthTranslate, onDepthChange } from "./depth";
import { backingSize, ferryAt } from "./harbour";
import { createHarbourRenderer } from "./harbour-gl";
import { joinMotion } from "./motion";
import { HARBOUR } from "./visual/harbour";
import { IMAGE } from "./visual/anchors";

const share = (n: number, of: number) => `${(n / of) * 100}%`;
const { crop } = HARBOUR;
const place: CSSProperties = {
  position: "absolute",
  left: share(crop.x, IMAGE.w),
  top: share(crop.y, IMAGE.h),
  width: share(crop.w, IMAGE.w),
  height: share(crop.h, IMAGE.h),
  translate: depthTranslate("far"),
};

async function decoded(src: string) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

/**
 * Moving water over the far plane of the Home view. Sits between the far and near layers, and shows
 * nothing until every image has decoded and one frame has been drawn; any failure leaves the painting.
 */
export function HarbourWater() {
  const host = useRef<HTMLDivElement>(null);
  const active = useSyncExternalStore(onDepthChange, depthActive, () => false);

  useEffect(() => {
    if (!active) return;
    const el = host.current!;
    const home = el.closest<HTMLElement>("[data-frame]");
    // A fresh canvas each time: one whose context was released can't be used again.
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "display:block;width:100%;height:100%";
    let water: ReturnType<typeof createHarbourRenderer> = null;
    let motion: ReturnType<typeof joinMotion> | null = null;
    let over = false;

    const draw = (elapsed: number) => water!.draw(elapsed, HARBOUR.ferry ? ferryAt(HARBOUR.ferry, elapsed) : null);
    const fit = () => {
      const { w, h } = backingSize(crop, (el.offsetWidth * IMAGE.w) / crop.w, window.devicePixelRatio);
      if (canvas.width === w && canvas.height === h) return;
      canvas.width = w;
      canvas.height = h;
      if (motion) draw(motion.elapsed()); // resizing clears it, and it may be paused
    };
    const sizes = new ResizeObserver(fit);
    const end = () => {
      if (over) return;
      over = true;
      motion?.leave();
      sizes.disconnect();
      canvas.remove();
      home?.removeAttribute("data-harbour-active");
    };
    canvas.addEventListener("webglcontextlost", end);

    async function begin() {
      const { plate, mask, ferry } = HARBOUR;
      const sources = [plate, mask, ...(ferry ? [ferry.hull.src, ferry.reflection.src, ferry.wake.src] : [])];
      const [p, m, hull, reflection, wake] = await Promise.all(sources.map(decoded));
      if (over) return;
      fit();
      water = createHarbourRenderer(canvas, HARBOUR, { plate: p, mask: m, hull, reflection, wake });
      if (!water || !draw(0) || !water.healthy()) return end();
      el.append(canvas);
      // The same picture, resampled: fading hides the fraction of a pixel between them.
      canvas.animate([{ opacity: 0 }, { opacity: 1 }], 600);
      home?.setAttribute("data-harbour-active", "");
      sizes.observe(el);
      motion = joinMotion(draw);
    }
    begin().catch(end);

    return () => {
      canvas.removeEventListener("webglcontextlost", end);
      end();
      water?.release();
    };
  }, [active]);

  return <div ref={host} style={place} />;
}
