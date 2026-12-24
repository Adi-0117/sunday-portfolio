import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { ChangeChip } from "@/components/ui";
import { HOTEL } from "@/hotel/flag";
import { Hotspots, type Spot } from "@/hotel/hotspots";
import { PortfolioNote } from "@/hotel/portfolio-note";
import { ViewToggle } from "@/hotel/view-toggle";
import { greeting } from "@/hotel/views";
import { viewerSlug, currentUser } from "@/lib/auth";
import { pct, rupees, shortDate } from "@/lib/format";
import { getPortfolio } from "@/lib/portfolio";

export const metadata: Metadata = { title: "Sunday" };

/** The hotel's home view: the room, the window, and one Portfolio control. Only exists with the hotel shell on. */
export default function HomePage() {
  if (!HOTEL) redirect("/portfolio");
  return (
    <main className="hotel-home">
      <Suspense fallback={null}>
        <Room />
      </Suspense>
      <section className="hotel-desk" aria-label="On the desk">
        <PortfolioNote>
          <Suspense fallback={<p className="label">One moment…</p>}>
            <Summary />
          </Suspense>
        </PortfolioNote>
        <Suspense fallback={null}>
          <Greeting />
        </Suspense>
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

async function Greeting() {
  await connection();
  return <h1>{greeting(new Date())}</h1>;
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
  return (
    <>
      <p className="label">{p.isDemo ? "Demo portfolio, made-up numbers" : "Total value"}</p>
      <p className="mt-1 text-3xl tabular-nums">{rupees(p.totalValue)}</p>
      {p.fundsInvested > 0 && (
        <p className="mt-2">
          <ChangeChip value={p.fundsValue - p.fundsInvested}>
            {pct((p.fundsValue - p.fundsInvested) / p.fundsInvested)} on funds, all time
          </ChangeChip>
        </p>
      )}
      <p className="label mt-2">
        {p.fundsPriceDate && <span className="mr-4 inline-block">Funds priced {shortDate(p.fundsPriceDate)}</span>}
        {p.stocksPriceDate && <span className="inline-block">Stocks priced {shortDate(p.stocksPriceDate)}</span>}
      </p>
      <Link href="/portfolio" className="hotel-note-open mt-3">
        Open full Portfolio
      </Link>
    </>
  );
}
