"use client";

import { useSyncExternalStore } from "react";

import { Hotspots } from "./hotspots";
import { towersFor, type CompanyRef } from "./skyline";

// Room for the page and the city side by side (visual/finish.css uses the same width), and a mouse
// to point with. Everyone else has the directory, which lists every company either way.
const BESIDE = "(min-width: 80rem) and (min-aspect-ratio: 14/9) and (hover: hover) and (pointer: fine)";
const watch = (cb: () => void) => {
  const m = window.matchMedia(BESIDE);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
export const useSkyline = () => useSyncExternalStore(watch, () => window.matchMedia(BESIDE).matches, () => false);

/** Companies as buildings out of the window. `named` shows its name; `lit` ones have their lights up. */
export function Skyline({
  companies,
  current,
  named,
  lit,
  onPoint,
}: {
  companies: CompanyRef[];
  /** The company whose page this is. */
  current?: string;
  named?: string | null;
  lit?: (isin: string) => boolean;
  onPoint?: (isin: string | null) => void;
}) {
  if (!useSkyline()) return null;
  return (
    <Hotspots
      view="window"
      label="Companies in the window"
      spots={towersFor(companies).map(({ tower, company: c }) => ({
        anchor: tower,
        label: c.name,
        detail: c.industry ?? undefined,
        href: `/company/${c.isin}`,
        current: c.isin === current,
        named: c.isin === named,
        lit: c.isin === current || c.isin === named || lit?.(c.isin),
        onPoint: onPoint && ((on: boolean) => onPoint(on ? c.isin : null)),
      }))}
    />
  );
}
