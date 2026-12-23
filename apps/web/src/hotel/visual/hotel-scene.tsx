"use client";

import { useState, type CSSProperties } from "react";
import type { View } from "../views";
import { FRAMING } from "./anchors";

type Props = { view: View; reducedMotion: boolean; lampOn: boolean };

export function HotelScene({ view, reducedMotion, lampOn }: Props) {
  const [shown, setShown] = useState(view);
  const [visited, setVisited] = useState<View[]>([view]);
  const frames = shown === view || reducedMotion ? [view] : [shown, view];

  function settle() {
    setShown(view);
    setVisited(previous => previous.includes(view) ? previous : [...previous, view]);
  }

  return (
    <div aria-hidden="true" className="hotel-art" data-lit={lampOn}>
      {frames.map(id => {
        const f = FRAMING[id];
        const entering = id === view && shown !== view;
        const src = `/hotel/${id}`;
        return (
          <div
            key={id}
            data-frame={id}
            className="hotel-frame"
            style={{
              "--landscape": f.posX,
              "--portrait": f.mobilePosX,
              "--vertical": f.posY,
              "--dissolve": visited.includes(id) ? "300ms" : "800ms",
            } as CSSProperties}
            onAnimationEnd={event => {
              if (entering && event.animationName === "sunday-arrive") settle();
            }}
          >
            {/* Pre-encoded local sizes, with no server-side image transformation. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              alt=""
              src={src + "-1672.webp"}
              fetchPriority="high"
              srcSet={`${src}-836.webp 836w, ${src}-1100.webp 1100w, ${src}-1672.webp 1672w`}
              sizes="max(calc(100vw + 32px), calc(178vh + 57px))"
              onLoad={event => {
                event.currentTarget.style.visibility = "";
                if (!entering) return;
                if (reducedMotion || matchMedia("(prefers-reduced-motion: reduce)").matches) settle();
                else event.currentTarget.parentElement!.dataset.enter = "true";
              }}
              onError={event => {
                event.currentTarget.style.visibility = "hidden";
                if (entering) settle();
              }}
            />
            <i className="hotel-spill" />
          </div>
        );
      })}
    </div>
  );
}
