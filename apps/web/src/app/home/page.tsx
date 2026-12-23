import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { ChangeChip } from "@/components/ui";
import { HOTEL } from "@/hotel/flag";
import { Hotspots, type Spot } from "@/hotel/hotspots";
import { ViewToggle } from "@/hotel/view-toggle";
import { greeting } from "@/hotel/views";
import { currentSlug, currentUser } from "@/lib/auth";
import { pct, rupees, shortDate } from "@/lib/format";
import { getPortfolio } from "@/lib/portfolio";
import { getWorldStories } from "@/lib/world-data";

export const metadata: Metadata = { title: "Sunday" };

/** The hotel's home view: one figure, one story, and the window. Only exists with the hotel shell on. */
export default function HomePage() {
  if (!HOTEL) redirect("/portfolio");
  return (
    <main className="hotel-home w-full px-5 sm:px-8 lg:px-12">
      <section className="hotel-overview" aria-label="Overview">
        <Suspense fallback={<div className="h-56 w-80 max-w-full" />}>
          <Overview />
        </Suspense>
      </section>
      <ViewToggle />
    </main>
  );
}

const SPOTS: Spot[] = [
  { anchor: "window", label: "Companies", detail: "Look out of the window", href: "/companies" },
  { anchor: "notebook", label: "Learn", detail: "Open the notebook", href: "/learn" },
  { anchor: "lamp", label: "Lamp", action: "lamp" },
];
// Only with the login on: there is no account page to open without one.
const KEYCARD: Spot = { anchor: "keycard", label: "Your data", detail: "Account and sources", href: "/account" };

async function Overview() {
  await connection();
  const slug = await currentSlug();
  const now = new Date();
  const [p, world, user] = await Promise.all([getPortfolio(slug), getWorldStories(now), currentUser()]);
  const lead = world.top[0];
  const empty = !p || p.funds.length + p.stocks.length === 0;
  return (
    <>
      <Hotspots view="home" label="In the room" spots={user ? [...SPOTS, KEYCARD] : SPOTS} />
      <h1>{greeting(now)}</h1>
      {empty ? (
        <p className="mt-4">
          Nothing here yet. <Link href="/portfolio" className="underline">Add your investments</Link> whenever you&apos;re ready.
        </p>
      ) : (
        <Link href="/portfolio" className="mt-5 block">
          <span className="label block">{p.isDemo ? "Demo portfolio, made-up numbers" : "Total value"}</span>
          <span className="mt-1 flex flex-wrap items-center gap-3">
            <span className="font-display text-4xl tabular-nums">{rupees(p.totalValue)}</span>
            {p.fundsInvested > 0 && (
              <ChangeChip value={p.fundsValue - p.fundsInvested}>
                {pct((p.fundsValue - p.fundsInvested) / p.fundsInvested)} on funds, all time
              </ChangeChip>
            )}
          </span>
          <span className="label mt-2 block">
            {[
              p.fundsPriceDate && `Funds priced ${shortDate(p.fundsPriceDate)}`,
              p.stocksPriceDate && `Stocks priced ${shortDate(p.stocksPriceDate)}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </Link>
      )}
      {lead && (
        <Link href={`/today/${lead.id}`} className="mt-5 block border-t border-[var(--border)] pt-4">
          <span className="label block">Today&apos;s top story</span>
          <span className="mt-1 block font-medium leading-snug">{lead.content.headline}</span>
        </Link>
      )}
    </>
  );
}
