import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { HOTEL } from "@/hotel/flag";
import { requireUser } from "@/lib/auth";

import { agree } from "./actions";

// Consent at first sign-in (DPDP Act): what Sunday keeps and why, before anything is kept.
// Every portfolio page sends you here until you agree (currentSlug in lib/auth.ts).
// Keep it in step with the privacy page.

export const metadata: Metadata = { title: "Before you start · Sunday" };

export default function WelcomePage() {
  return (
    <main data-page="welcome" className="mx-auto w-full max-w-2xl px-5 py-12 sm:px-8">
      <p className="eyebrow">Before you start</p>
      <h1 className="mt-3">What Sunday keeps</h1>
      <Suspense fallback={<div className="mt-8 h-60 animate-pulse rounded-xl bg-[var(--surface-2)]" aria-busy="true" />}>
        <Consent />
      </Suspense>
    </main>
  );
}

async function Consent() {
  const user = await requireUser();
  if (user.consented) redirect("/portfolio");
  return (
    <div className="mt-6 space-y-6">
      <p className="lede">
        Sunday shows your stocks and mutual funds in one place and explains the news around them. To do that it keeps a
        few things about you, for that purpose only:
      </p>
      <ul className="list-disc space-y-3 pl-5 text-[var(--text-secondary)]">
        <li>
          <strong className="text-[var(--text-primary)]">Your Google email</strong> ({user.email}), to know it&apos;s
          you.
        </li>
        <li>
          <strong className="text-[var(--text-primary)]">Your holdings and transactions</strong>, from statements you
          upload or (if you connect it) Sunday finds in your Gmail. PAN, folio and account numbers, address and phone
          are removed before anything is saved.
        </li>
        <li>
          <strong className="text-[var(--text-primary)]">What you do here</strong>: words learned, quiz answers, and
          your questions with their answers. Questions about your own money send your holdings to Anthropic&apos;s
          Claude to write the answer.
        </li>
      </ul>
      <p className="text-[var(--text-secondary)]">
        Nobody else using Sunday sees your portfolio. You can download everything or delete it at any time from{" "}
        <strong className="text-[var(--text-primary)]">Your data</strong> {HOTEL ? "in the Menu" : "at the top of every page"}. The full details
        are on the{" "}
        <Link href="/privacy" className="underline">
          privacy page
        </Link>
        .
      </p>
      <div className="flex flex-wrap items-center gap-3 pt-2">
        <form action={agree}>
          <button
            type="submit"
            className="rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[var(--on-accent)]"
          >
            I agree, let&apos;s start
          </button>
        </form>
        <form action="/api/auth/logout" method="post">
          <button
            type="submit"
            className="rounded-full border border-[var(--border)] px-4 py-2.5 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            No thanks, sign out
          </button>
        </form>
      </div>
    </div>
  );
}
