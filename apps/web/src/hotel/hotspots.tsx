"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { createPortal } from "react-dom";

import { depthTranslate, planeOf } from "./depth";
import { ANCHORS, FRAMING, IMAGE } from "./scene";
import { project, STAGE_BLEED, type Size, type View } from "./views";

export const LAMP_EVENT = "sunday:lamp";
/** The id of the summary popover (portfolio-note.tsx). */
export const PORTFOLIO_NOTE = "portfolio-note";

export type Spot = { anchor: string; label: string; detail?: string } & (
  | { href: string }
  | { action: "lamp" | "portfolio" }
);

const never = () => () => {};
/** False on the server and while hydrating, so portals only appear in the browser. */
export const useInBrowser = () => useSyncExternalStore(never, () => true, () => false);

/**
 * Controls laid over objects in the artwork. Drawn next to <body>, under the page's own content,
 * on a stage with the same geometry as the scene.
 */
export function Hotspots({ view, spots, label }: { view: View; spots: Spot[]; label: string }) {
  return useInBrowser() ? createPortal(<Layer view={view} spots={spots} label={label} />, document.body) : null;
}

function Layer({ view, spots, label }: { view: View; spots: Spot[]; label: string }) {
  const ref = useRef<HTMLElement>(null);
  const [stage, setStage] = useState<Size>({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStage({ w: el.offsetWidth, h: el.offsetHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const f = FRAMING[view];
  const posX = stage.w < 768 ? f.mobilePosX : f.posX;
  return (
    <nav
      ref={ref}
      className="hotel-stage hotel-spots"
      aria-label={label}
      // Tabbing here from further down the page: bring the window back out from behind it.
      onFocus={(e) => e.target.matches(":focus-visible") && window.scrollTo({ top: 0 })}
    >
      {spots.map((s) => {
        const anchor = ANCHORS[view][s.anchor];
        const box = anchor && project(anchor, IMAGE, stage, posX, f.posY);
        if (!box) return null;
        // Labels near an edge open inwards, and start on screen even when the object is half cropped.
        const middle = box.x + box.w / 2;
        const side = middle > stage.w * 0.75 ? "left" : middle < stage.w * 0.25 ? "right" : "centre";
        const margin = STAGE_BLEED + 8;
        const inset = Math.max(0, side === "right" ? margin - box.x : box.x + box.w - (stage.w - margin - 17));
        const style = {
          left: box.x,
          top: box.y,
          width: box.w,
          height: box.h,
          translate: view === "home" ? depthTranslate(planeOf(s.anchor)) : undefined,
          "--inset": `${inset}px`,
        } as CSSProperties;
        const text = (
          <span className="hotel-spot-label">
            {s.label}
            {s.detail && <small>{s.detail}</small>}
          </span>
        );
        return "href" in s ? (
          <Link key={s.anchor} href={s.href} className="hotel-spot" data-anchor={s.anchor} data-side={side} style={style}>
            {text}
          </Link>
        ) : (
          <button
            key={s.anchor}
            type="button"
            className="hotel-spot"
            data-anchor={s.anchor}
            data-side={side}
            style={style}
            {...(s.action === "lamp"
              ? { onClick: () => window.dispatchEvent(new Event(LAMP_EVENT)) }
              : { popoverTarget: PORTFOLIO_NOTE, "aria-haspopup": "dialog" as const })}
          >
            {text}
          </button>
        );
      })}
    </nav>
  );
}
