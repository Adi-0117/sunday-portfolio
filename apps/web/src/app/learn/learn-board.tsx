"use client";

import { useState } from "react";

import { Term, useGlossary } from "@/components/glossary";
import { CATEGORY_LABEL, GLOSSARY, type Category } from "@/lib/glossary";

/** Progress, today's reviews (flashcards) and the whole glossary by topic. */
export function LearnBoard() {
  const { state, review } = useGlossary();
  const [revealed, setRevealed] = useState<string | null>(null);
  const learned = GLOSSARY.filter((t) => state.terms[t.slug]?.learnedAt);
  const due = learned.filter((t) => state.terms[t.slug]?.due);
  const card = due[0];
  const byCat = Map.groupBy(GLOSSARY, (t) => t.category);

  return (
    <div className="space-y-10">
      <section aria-label="Progress" className="rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-5">
        <div className="flex items-baseline justify-between">
          <span className="text-2xl font-semibold tabular-nums">
            {learned.length} <span className="text-base font-normal text-[var(--text-secondary)]">of {GLOSSARY.length} terms learned</span>
          </span>
          <span className="text-sm text-[var(--text-secondary)]">{due.length} due for review</span>
        </div>
        <div className="mt-3 h-2 rounded-full bg-[var(--surface-2)]" role="img" aria-label={`${learned.length} of ${GLOSSARY.length} learned`}>
          <div className="h-full rounded-full bg-[var(--series-1)]" style={{ width: `${(learned.length / GLOSSARY.length) * 100}%` }} />
        </div>
        {state.mode === "local" && (
          <p className="mt-2 text-xs text-[var(--text-secondary)]">Demo mode: progress is saved in this browser only.</p>
        )}
      </section>

      <section aria-labelledby="review-h">
        <h2 id="review-h" className="mb-3 text-lg font-semibold">
          Review
        </h2>
        {!card ? (
          <p className="text-sm text-[var(--text-secondary)]">
            {learned.length
              ? "Nothing due. Terms come back after 1, 3, 7, 16, 35 and 90 days: each time you remember one, it waits longer."
              : "Tap any underlined term in the app and press “Got it” to start learning it."}
          </p>
        ) : (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-6 text-center">
            <p className="text-xs uppercase tracking-wide text-[var(--text-secondary)]">Do you remember what this means?</p>
            <p className="mt-2 text-2xl font-semibold">{card.term}</p>
            {revealed === card.slug ? (
              <>
                <p className="mx-auto mt-4 max-w-md text-sm leading-relaxed">{card.definition}</p>
                <div className="mt-5 flex justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => { review(card.slug, false); setRevealed(null); }}
                    className="rounded-md border border-[var(--border)] px-4 py-2 text-sm"
                  >
                    Still fuzzy
                  </button>
                  <button
                    type="button"
                    onClick={() => { review(card.slug, true); setRevealed(null); }}
                    className="rounded-md bg-[var(--text-primary)] px-4 py-2 text-sm font-medium text-[var(--surface-1)]"
                  >
                    I knew it
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setRevealed(card.slug)}
                className="mt-4 rounded-md border border-[var(--border)] px-4 py-2 text-sm"
              >
                Show the answer
              </button>
            )}
            <p className="mt-4 text-xs text-[var(--text-secondary)]">{due.length - 1} more due today</p>
          </div>
        )}
      </section>

      <section aria-labelledby="all-h">
        <h2 id="all-h" className="mb-3 text-lg font-semibold">
          All terms
        </h2>
        <div className="grid gap-6 sm:grid-cols-2">
          {[...byCat.entries()].map(([cat, terms]) => (
            <div key={cat}>
              <h3 className="mb-2 text-sm font-medium text-[var(--text-secondary)]">{CATEGORY_LABEL[cat as Category]}</h3>
              <ul className="space-y-1.5 text-sm">
                {terms.map((t) => (
                  <li key={t.slug} className="flex items-center gap-2">
                    <span aria-hidden className="w-4 text-xs text-[var(--text-secondary)]">
                      {state.terms[t.slug]?.learnedAt ? "✓" : ""}
                    </span>
                    <Term slug={t.slug} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
