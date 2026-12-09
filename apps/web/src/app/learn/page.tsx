import type { Metadata } from "next";

import { LearnBoard } from "./learn-board";

export const metadata: Metadata = { title: "Learn · Sunday" };

export default function LearnPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-10 sm:px-8">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">Finance words, learned on my own money</h1>
        <p className="mt-2 text-[var(--text-secondary)]">
          Every underlined term in the app opens a plain explanation and an example from your own portfolio. Mark the
          ones you&apos;ve got; they come back for a quick review just before you&apos;d forget them.
        </p>
      </header>
      <LearnBoard />
    </main>
  );
}
