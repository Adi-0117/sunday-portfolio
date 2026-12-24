import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { HOTEL } from "@/hotel/flag";
import { Hotspots, type Spot } from "@/hotel/hotspots";
import { PortfolioNote } from "@/hotel/portfolio-note";
import { SheetLink } from "@/hotel/sheet-link";
import { ViewToggle } from "@/hotel/view-toggle";
import { viewerSlug, currentUser } from "@/lib/auth";
import { pct, rupees, signedRupees } from "@/lib/format";
import { getPortfolio } from "@/lib/portfolio";

import { TotalParts } from "../portfolio/statement";

export const metadata: Metadata = { title: "Sunday" };

/** The hotel's home view: the room, the window, and one Portfolio control. Only exists with the hotel shell on. */
export default function HomePage() {
  if (!HOTEL) redirect("/portfolio");
  return (
    <main className="hotel-home">
      <h1 className="sr-only">Home</h1>
      <button type="button" data-arrival-skip="" className="hotel-viewtoggle">
        Skip
      </button>
      <p className="hotel-welcome">Welcome to Sunday.</p>
      <Suspense fallback={null}>
        <Room />
      </Suspense>
      <section className="hotel-desk" aria-label="On the desk">
        <PortfolioNote>
          <Suspense fallback={<p className="label">One moment…</p>}>
            <Summary />
          </Suspense>
        </PortfolioNote>
      </section>
      <ViewToggle />
    </main>
  );
}

const SPOTS: Spot[] = [
  { anchor: "window", label: "Companies", detail: "Look out of the window", href: "/companies" },
  { anchor: "notebook", label: "Learn", detail: "Open the notebook", href: "/learn" },
  { anchor: "folder", label: "Portfolio", detail: "Open the folder", action: "portfolio" },
  { anchor: "lamp", label: "Lamp", action: "lamp" },
];
// Only with the login on: there is no account page to open without one.
const KEYCARD: Spot = { anchor: "keycard", label: "Your data", detail: "Account and sources", href: "/account" };

async function Room() {
  const user = await currentUser();
  return <Hotspots view="home" label="In the room" spots={user ? [...SPOTS, KEYCARD] : SPOTS} />;
}

async function Summary() {
  await connection();
  const p = await getPortfolio(await viewerSlug());
  if (!p || p.funds.length + p.stocks.length === 0) {
    return (
      <p>
        Nothing here yet. <Link href="/portfolio" className="underline">Add your investments</Link> whenever you&apos;re ready.
      </p>
    );
  }
  const gain = p.fundsValue - p.fundsInvested;
  return (
    <>
      {p.isDemo && <p className="statement-date">Demo portfolio, made-up numbers</p>}
      <p className="label">Total value</p>
      <p className="statement-total tabular-nums">{rupees(p.totalValue)}</p>
      <TotalParts p={p} />
      {p.fundsInvested > 0 && (
        <p className="statement-change" data-tone={gain < 0 ? "down" : "up"}>
          <span className="label">Funds only, {gain < 0 ? "loss" : "gain"} since you started</span>
          <strong className="tabular-nums">
            {signedRupees(gain)} ({pct(gain / p.fundsInvested)})
          </strong>
        </p>
      )}
      <SheetLink href="/portfolio" className="hotel-note-open statement-open">
        Open full Portfolio
      </SheetLink>
    </>
  );
}
