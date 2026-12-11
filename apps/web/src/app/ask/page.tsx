import type { Metadata } from "next";
import { Suspense } from "react";

import { AskBox } from "./ask-box";
import { PageHeader } from "@/components/ui";
import { askedToday, dailyQuestionLimit } from "@/lib/account";
import { currentSlug, currentUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Ask · Sunday" };

export default function AskPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-10 sm:px-8">
      <PageHeader
        title="Ask anything"
        lede="About the companies you own or your own portfolio. Every answer is cited and checked."
      />
      <AskBox />
      <Suspense fallback={null}>
        <QuestionsLeft />
      </Suspense>
    </main>
  );
}

/** "12 of 20 questions left today": only with the login on, and not for admins (no cap). */
async function QuestionsLeft() {
  const user = await currentUser();
  if (!user || user.isAdmin) return null;
  const limit = dailyQuestionLimit();
  const left = Math.max(0, limit - (await askedToday(await currentSlug())));
  return (
    <p className="mt-6 text-sm text-[var(--text-secondary)]">
      {left} of {limit} questions left today (questions about stories count too). A fresh {limit} at midnight India
      time.
    </p>
  );
}
