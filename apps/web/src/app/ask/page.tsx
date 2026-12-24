import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AskBox } from "./ask-box";
import { PageHeader } from "@/components/ui";
import { askedToday, dailyQuestionLimit } from "@/lib/account";
import { HOTEL } from "@/hotel/flag";
import { currentSlug, currentUser, isGuest } from "@/lib/auth";

export const metadata: Metadata = { title: "Ask · Sunday" };

export default function AskPage() {
  return (
    <main data-page="ask" className="mx-auto w-full max-w-3xl px-5 py-10 sm:px-8">
      <PageHeader
        title={HOTEL ? "Ask" : "Ask anything"}
        lede={
          HOTEL
            ? "Leave a question about the companies you own or your own portfolio. Every answer comes back with its sources, checked."
            : "About the companies you own or your own portfolio. Every answer is cited and checked."
        }
      />
      {HOTEL && (
        <Suspense fallback={null}>
          <GuestNote />
        </Suspense>
      )}
      <AskBox />
      <Suspense fallback={null}>
        <QuestionsLeft />
      </Suspense>
    </main>
  );
}

/** Asking costs money, so it needs an invite: say so before someone types a question. */
async function GuestNote() {
  if (!(await isGuest())) return null;
  return (
    <p className="concierge-limits mb-6 text-sm">
      You&apos;re looking around as a guest. Asking a question needs an invite:{" "}
      <Link href="/login" className="underline">
        sign in
      </Link>{" "}
      first.
    </p>
  );
}

/** "12 of 20 questions left today": only with the login on, and not for admins (no cap). */
async function QuestionsLeft() {
  const user = await currentUser();
  if (!user || user.isAdmin) return null;
  const limit = dailyQuestionLimit();
  const left = Math.max(0, limit - (await askedToday(await currentSlug())));
  return (
    <p className="concierge-limits mt-6 text-sm text-[var(--text-secondary)]">
      {left} of {limit} questions left today (questions about stories count too). A fresh {limit} at midnight India
      time.
    </p>
  );
}
