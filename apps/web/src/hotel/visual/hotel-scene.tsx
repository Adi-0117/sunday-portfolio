"use client";

import { useId, useState, type CSSProperties } from "react";
import type { View } from "../views";
import { RoomMotion } from "./room-motion";
import { FRAMING } from "./anchors";

type Props = { view: View; reducedMotion: boolean; lampOn: boolean; activeHome: boolean };

export function HotelScene({ view, reducedMotion, lampOn, activeHome }: Props) {
  const reflection = useId();
  const [shown, setShown] = useState(view);
  const [visited, setVisited] = useState<View[]>([view]);
  const frames = shown === view || reducedMotion ? [view] : [shown, view];

  function settle() {
    setShown(view);
    setVisited(previous => previous.includes(view) ? previous : [...previous, view]);
  }

  return (
    <div aria-hidden="true" className="hotel-art" data-lit={lampOn}>
      {/* Amber contributes mostly to red and green. Reconstruct the cool
          window from the remaining blue and the local green-red difference. */}
      <svg width="0" height="0">
        <filter id={reflection} colorInterpolationFilters="sRGB">
          <feColorMatrix values="-.42 .72 .47 0 .035
                                 -.43 .78 .53 0 .02
                                 -.16 .25 .85 0 .02
                                  0   0   0   1 0" />
        </filter>
      </svg>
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
              "--deglow": `url("#${reflection}")`,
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
            {id === "home" && activeHome && <RoomMotion />}
            <div className="hotel-spill">
              <div className="hotel-opal" />
            </div>
          </div>
        );
      })}
    </div>
  );
}
