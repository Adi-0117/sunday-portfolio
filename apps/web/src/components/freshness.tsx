"use client";

import { useEffect, useState } from "react";

import { checkFreshness, type FreshnessState } from "@/app/actions/refresh";
import { Meta } from "@/components/ui";

/** "Updated 5 h ago". On open, starts a refresh in the cloud if the data is old. */
export function Freshness() {
  const [s, setS] = useState<FreshnessState | null>(null);
  useEffect(() => {
    let live = true;
    checkFreshness()
      .then((r) => live && setS(r))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  if (!s) return null;
  const extra =
    s.state === "starting" || s.state === "running"
      ? " · refreshing now; reload in a few minutes"
      : s.state === "stale"
        ? " · will refresh with the next daily run"
        : "";
  return (
    <Meta icon="clock" className="align-middle">
      <span aria-live="polite">
        {s.label}
        {extra}
      </span>
    </Meta>
  );
}
