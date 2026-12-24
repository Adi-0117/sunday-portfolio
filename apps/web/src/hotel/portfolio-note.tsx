"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

import { PORTFOLIO_NOTE } from "./hotspots";

/**
 * The Portfolio control on the desk and the summary it opens. A native popover: Escape and a press
 * outside close it, focus goes back to whatever opened it, and the folder on the desk opens it too.
 */
export function PortfolioNote({ children }: { children: ReactNode }) {
  const note = useRef<HTMLDivElement>(null);
  // Leaving the page hides it without unmounting: don't come back to an open summary.
  useLayoutEffect(() => {
    const el = note.current;
    return () => el?.hidePopover();
  }, []);
  return (
    <>
      <button type="button" popoverTarget={PORTFOLIO_NOTE} aria-haspopup="dialog" className="hotel-viewtoggle hotel-portfolio">
        Portfolio
      </button>
      <div ref={note} id={PORTFOLIO_NOTE} popover="auto" role="dialog" aria-labelledby="portfolio-note-title" className="hotel-note statement">
        <div className="hotel-note-head">
          <div>
            <p className="statement-mark">Sunday</p>
            <h2 id="portfolio-note-title" className="statement-title">
              Portfolio
            </h2>
          </div>
          <button type="button" popoverTarget={PORTFOLIO_NOTE} popoverTargetAction="hide" aria-label="Close" className="hotel-note-close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </>
  );
}
