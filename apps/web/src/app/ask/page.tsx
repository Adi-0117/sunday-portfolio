import type { Metadata } from "next";

import { AskBox } from "./ask-box";

export const metadata: Metadata = { title: "Ask · Sunday" };

export default function AskPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-10 sm:px-8">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">Ask anything</h1>
        <p className="mt-2 text-[var(--text-secondary)]">
          Questions about the companies you own or your own portfolio. Answers come from company articles, news and
          your statements, with every claim cited and checked.
        </p>
      </header>
      <AskBox />
    </main>
  );
}
