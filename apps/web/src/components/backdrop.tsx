"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";
import { Suspense } from "react";

import { artFor, type Art } from "@/lib/art";

/**
 * The cinematic photograph behind the top of every page: it drifts slowly, fades into the
 * night colour of the page, and carries film grain. It scrolls away with the page (no fixed
 * backgrounds, which stutter on phones). Decorative (empty alt). Credits live in lib/art.ts:
 * the Unsplash License doesn't require them on the page.
 */
function Scene({ art }: { art: Art }) {
  return (
    <div className="backdrop">
      <div className="backdrop-frame" key={art.src}>
        <Image
          src={art.src}
          alt=""
          fill
          sizes="100vw"
          loading="eager"
          fetchPriority="high"
          className="backdrop-img"
          style={{ objectPosition: art.focus }}
        />
      </div>
      <div className="backdrop-shade" />
      <div className="grain" />
    </div>
  );
}

function RouteScene() {
  return <Scene art={artFor(usePathname())} />;
}

export function Backdrop() {
  return (
    <Suspense fallback={null}>
      <RouteScene />
    </Suspense>
  );
}
