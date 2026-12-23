"use client";

import { useEffect, useRef } from "react";

import { startTopo } from "./topo";

/**
 * Portfolio's background: a still topographic map of stepped terraces and carved contour lines
 * (topo.ts), under a grain-and-mottle texture and a warm light on the highest hill. Sits behind
 * the page's content.
 */
export function TopoBackdrop() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => (ref.current ? startTopo(ref.current) : undefined), []);
  return (
    <div className="page-art" aria-hidden>
      <div className="backdrop backdrop-topo">
        <canvas ref={ref} className="topo-canvas" />
        <div className="topo-texture" />
        <div className="topo-light" />
      </div>
    </div>
  );
}
