"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps, MouseEvent } from "react";

import { motionPaused } from "./motion";
import { putSheetAway, unfoldSheet } from "./sheet";

/**
 * A link between Home and the full Portfolio that carries the sheet of paper with it. An ordinary
 * link in a new tab, and for anyone who has asked for less motion or paused it. Direct visits,
 * refresh and Back never come through here.
 */
export function SheetLink({ href, ...props }: Omit<ComponentProps<typeof Link>, "href" | "onClick"> & { href: "/portfolio" | "/home" }) {
  const router = useRouter();

  function carry(e: MouseEvent<HTMLAnchorElement>) {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (motionPaused() || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    e.preventDefault();
    (href === "/portfolio" ? unfoldSheet : putSheetAway)(() => router.push(href));
  }

  return <Link href={href} onClick={carry} {...props} />;
}
