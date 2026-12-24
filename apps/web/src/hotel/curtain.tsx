"use client";

import { useEffect, useRef } from "react";

import { ARRIVAL, ARRIVAL_END, seamFor, type ArrivalKind } from "./arrival";
import { depthTranslate } from "./depth";

const end = () => void window.dispatchEvent(new Event(ARRIVAL_END));

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const harbourAwake = (home: HTMLElement) =>
  new Promise<void>((done) => {
    const look = () => {
      if (!home.hasAttribute("data-harbour-active")) return;
      seen.disconnect();
      done();
    };
    const seen = new MutationObserver(look);
    seen.observe(home, { attributeFilter: ["data-harbour-active"] });
    look();
  });

/** The curtains in the window plane. Drawn by visual/curtain.mjs on a canvas that only exists for an arrival. */
export function Curtain() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = document.documentElement;
    const host = ref.current!;
    const times = ARRIVAL[root.dataset.arrival as ArrivalKind];
    if (!times) return;
    const canvas = document.createElement("canvas");
    host.append(canvas);
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over = false;
    const stop = () => {
      if (over) return;
      over = true;
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      ended.disconnect();
      // Skipped half way: a short fade instead of a cut.
      const clear = () => canvas.remove();
      canvas.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: "forwards" }).finished.then(clear, clear);
    };
    const ended = new MutationObserver(() => root.dataset.arrival || stop());
    ended.observe(root, { attributeFilter: ["data-arrival"] });

    async function begin() {
      const home = host.parentElement!;
      const stage = home.parentElement!;
      const painting = home.querySelector("img")!;
      const seam = seamFor({ w: stage.clientWidth, h: stage.clientHeight }, { left: home.offsetLeft, w: home.offsetWidth });
      const { createCurtain } = await import("./visual/curtain.mjs");
      const [render] = await Promise.all([createCurtain(canvas, { seam }), painting.decode()]);
      if (over) return;
      render(0);
      root.dataset.arrivalOn = "";
      // The harbour wakes up behind closed curtains, where the stutter can't be seen.
      if (times.hold) await Promise.race([harbourAwake(home), pause(times.hold)]);
      if (over) return;
      // Real time, and a timer besides: a slow machine sees fewer frames, never a longer wait.
      const start = performance.now();
      timer = setTimeout(end, times.end);
      const step = (now: number) => {
        const elapsed = Math.max(0, now - start);
        try {
          render(Math.min(elapsed / times.open, 1));
        } catch {
          return end();
        }
        if (elapsed >= times.welcome && !("arrivalWelcome" in root.dataset)) root.dataset.arrivalWelcome = "";
        frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }
    begin().catch(end);
    return end; // also in development, where effects run twice: check arrivals on a build
  }, []);
  return <div ref={ref} className="hotel-curtain" style={{ translate: depthTranslate("room") }} />;
}
