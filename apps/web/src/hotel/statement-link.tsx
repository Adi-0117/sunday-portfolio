"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { MouseEvent, ReactNode } from "react";

import { motionPaused } from "./motion";

const PORTFOLIO = "/portfolio";
/** If the page takes longer than this, it simply appears. The picture is frozen meanwhile. */
const PATIENCE_MS = 500;

/** Resolves true once the figures, not just the empty sheet, are there. Timers, because nothing paints meanwhile. */
function opened(): Promise<boolean> {
  const started = performance.now();
  return new Promise((resolve) => {
    (function look() {
      const page = document.querySelector('main[data-page="portfolio"]');
      if (page?.checkVisibility() && !page.querySelector("[aria-busy=true]")) return resolve(true);
      if (performance.now() - started > PATIENCE_MS) return resolve(false);
      setTimeout(look, 16);
    })();
  });
}

/**
 * Open full Portfolio: the summary sheet grows into the page. An ordinary link otherwise, and for
 * anyone who has asked for less motion. Direct visits never come through here.
 */
export function StatementLink({ className, children }: { className?: string; children: ReactNode }) {
  const router = useRouter();

  function unfold(e: MouseEvent<HTMLAnchorElement>) {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (!document.startViewTransition || motionPaused()) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    e.preventDefault();
    const root = document.documentElement;
    root.dataset.unfold = "";
    const change = document.startViewTransition(async () => {
      router.push(PORTFOLIO);
      if (!(await opened())) change.skipTransition();
    });
    change.ready.catch(() => {}); // skipped: the page is simply there
    change.finished.finally(() => delete root.dataset.unfold);
  }

  return (
    <Link href={PORTFOLIO} onClick={unfold} className={className}>
      {children}
    </Link>
  );
}
