"use client";

import { Fragment, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Curtain } from "../curtain";
import { depthActive, depthTranslate, onDepthChange, setDepthReady } from "../depth";
import { HarbourWater } from "../harbour-water";
import { useMotionAllowed } from "../motion";
import { useDepthWanted } from "../use-depth";
import type { View } from "../views";
import { FRAMING } from "./anchors";
import { CityMotion } from "./room-motion";
import { SuiteCanvas } from "./suite-canvas";

type Props = { view: View; reducedMotion: boolean; settledHome: boolean };

const sizes = "max(calc(100vw + 32px), calc(178vh + 57px))";
const planes = ["far", "near", "room"] as const;

function HomeDepth() {
  const layers = useRef<HTMLDivElement>(null);
  const active = useSyncExternalStore(onDepthChange, depthActive, () => false);
  useLayoutEffect(() => {
    const frame = layers.current!.parentElement!;
    const images = Array.from(layers.current!.querySelectorAll("img"));
    let revision = 0;
    function show(active: boolean) {
      frame.toggleAttribute("data-depth-active", active);
      setDepthReady(active);
    }
    function fallback() {
      revision++;
      show(false);
    }
    // A responsive source can change during decode. Ignore stale completions.
    async function check() {
      const current = ++revision;
      if (!images.every(image => image.complete && image.naturalWidth)) return;
      try {
        await Promise.all(images.map(image => image.decode()));
        if (current === revision) show(true);
      } catch {
        if (current === revision) fallback();
      }
    }
    for (const image of images) {
      image.addEventListener("error", fallback);
      image.addEventListener("load", check);
    }
    void check();
    return () => {
      fallback();
      for (const image of images) {
        image.removeEventListener("error", fallback);
        image.removeEventListener("load", check);
      }
    };
  }, []);

  return (
    <div ref={layers} className="hotel-depth">
      {planes.map(plane => {
        const src = `/hotel/depth/home-${plane}`;
        return (
          <Fragment key={plane}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img alt="" style={{ translate: depthTranslate(plane) }}
              src={src + "-1672.webp"} sizes={sizes}
              srcSet={`${src}-1100.webp 1100w, ${src}-1672.webp 1672w`} />
            {plane === "far" && <HarbourWater />}
            {plane === "far" && active && <CityMotion style={{ translate: depthTranslate("far") }} />}
            {plane === "near" && active && <SuiteCanvas style={{ translate: depthTranslate("near") }} />}
          </Fragment>
        );
      })}
    </div>
  );
}

export function HotelScene({ view, reducedMotion, settledHome }: Props) {
  const wanted = useDepthWanted();
  const motionAllowed = useMotionAllowed();
  const reflection = useId();
  const [shown, setShown] = useState(view);
  const [visited, setVisited] = useState<View[]>([view]);
  const frames = shown === view || reducedMotion ? [view] : [shown, view];

  function settle() {
    setShown(view);
    setVisited(previous => previous.includes(view) ? previous : [...previous, view]);
  }

  return (
    <div aria-hidden="true" className="hotel-art">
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
            data-entering={entering || undefined}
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
              sizes={sizes}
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
            {id === "home" && !entering && wanted && <HomeDepth />}
            {/* Tablets and touch: the city still moves, over the flat painting. */}
            {id === "home" && settledHome && motionAllowed && !wanted && (
              <>
                <CityMotion />
                <SuiteCanvas />
              </>
            )}
            {id === "home" && <Curtain />}
            {id === "home" && <div className="hotel-folder" />}
            <div className="hotel-spill">
              <div className="hotel-opal" />
            </div>
          </div>
        );
      })}
    </div>
  );
}
