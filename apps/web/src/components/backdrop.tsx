"use client";

import { usePathname } from "next/navigation";
import { Suspense } from "react";

/**
 * The backdrop behind the top of every page: a fine dot grid lit by one warm spotlight from
 * above. Pure CSS, decorative. It scrolls away with the page (no fixed backgrounds, which
 * stutter on phones). Pages listed in OWN_ART draw their own (Portfolio: a topographic map,
 * app/portfolio/topo-backdrop.tsx).
 */
const OWN_ART = ["/portfolio"];

function Dots() {
  return (
    <div className="backdrop" aria-hidden>
      <div className="spotlight" />
      <div className="dots" />
      <div className="dots dots-lit" />
    </div>
  );
}

function RouteBackdrop() {
  const path = usePathname() ?? "";
  return OWN_ART.some((p) => path.startsWith(p)) ? null : <Dots />;
}

export function Backdrop() {
  return (
    <Suspense fallback={null}>
      <RouteBackdrop />
    </Suspense>
  );
}
