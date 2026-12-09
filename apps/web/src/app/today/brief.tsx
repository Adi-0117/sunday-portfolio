"use client";

import Link from "next/link";
import { useState, useTransition } from "react";

import { finishBrief } from "@/app/actions/habit";
import { Freshness } from "@/components/freshness";
import { Glossed, Term } from "@/components/glossary";
import { StreakBadge, useHabit } from "@/components/habit";
import { displayName, rupees } from "@/lib/format";
import type { HabitState } from "@/lib/quiz-data";

export type BriefCard = {
  id: number;
  title: string;
  url: string;
  meta: string;
  whatHappened: string;
  whyItMatters: string | null;
  watch: string | null;
  touched: number;
  companies: string[];
  story: { isin: string; name: string } | null; // a running story (story mode) this card is part of
};

type TermOfDay = { slug: string; term: string; definition: string };

/** Five stories, one at a time, then the term of the day. Finishing counts for the streak. */
export function Brief({ cards, term, initial }: { cards: BriefCard[]; term: TermOfDay; initial: HabitState }) {
  const { habit, done } = useHabit(initial);
  const [step, setStep] = useState(0);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const steps = cards.length + 1; // + term of the day
  const doneToday = habit.days.some((d) => d.day === habit.today && d.brief);
  const card = cards[step];

  function finish() {
    setError(null);
    start(async () => {
      try {
        done("brief", await finishBrief());
      } catch {
        setError("Couldn't save that. Try again?");
      }
    });
  }

  return (
    <div>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Today</h1>
          <p className="mt-1 text-[var(--text-secondary)]">
            {cards.length ? `${cards.length} stories about your money, then one word. About two minutes.` : "One word for today."}
          </p>
          <Freshness />
        </div>
        <StreakBadge habit={habit} />
      </header>

      <ol className="mb-4 flex gap-1.5" aria-label={`Step ${step + 1} of ${steps}`}>
        {Array.from({ length: steps }, (_, i) => (
          <li
            key={i}
            className={`h-1.5 flex-1 rounded-full ${i <= step ? "bg-[var(--series-1)]" : "bg-[var(--surface-2)]"}`}
          />
        ))}
      </ol>

      <section
        aria-live="polite"
        className="min-h-80 rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-6"
      >
        {card ? (
          <article>
            <p className="text-xs text-[var(--text-secondary)]">
              {step + 1} of {cards.length} · {card.meta}
            </p>
            <h2 className="mt-2 text-xl font-semibold leading-snug">
              <a href={card.url} target="_blank" rel="noreferrer" className="hover:underline">
                {card.title}
              </a>
            </h2>
            {card.whatHappened && (
              <p className="mt-4 leading-relaxed">
                <Glossed text={card.whatHappened} />
              </p>
            )}
            {card.whyItMatters && (
              <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
                <span className="font-medium text-[var(--text-primary)]">Why it matters: </span>
                <Glossed text={card.whyItMatters} />
              </p>
            )}
            {card.watch && (
              <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
                <span className="font-medium text-[var(--text-primary)]">Worth watching: </span>
                <Glossed text={card.watch} />
              </p>
            )}
            <p className="mt-5 text-sm">
              Touches <span className="font-semibold tabular-nums">{rupees(card.touched)}</span> of yours
              {card.companies.length > 0 && <> through {card.companies.map(displayName).join(", ")}</>}.
            </p>
            {card.story && (
              <p className="mt-2 text-sm">
                <Link href={`/story/${card.story.isin}`} className="font-medium underline">
                  Follow the {displayName(card.story.name)} story →
                </Link>
              </p>
            )}
          </article>
        ) : (
          <article>
            <p className="text-xs uppercase tracking-wide text-[var(--text-secondary)]">Word of the day</p>
            <h2 className="mt-2 text-2xl font-semibold">
              <Term slug={term.slug} label={term.term} />
            </h2>
            <p className="mt-4 leading-relaxed">{term.definition}</p>
            <p className="mt-2 text-xs text-[var(--text-secondary)]">Tap the word to see it in your own money.</p>
            <div className="mt-8 border-t border-[var(--border)] pt-5">
              {doneToday ? (
                <p className="text-sm">
                  Done for today. <Link href="/quiz" className="underline">Try this week&apos;s quiz</Link> or come back
                  tomorrow.
                </p>
              ) : (
                <button
                  type="button"
                  onClick={finish}
                  disabled={pending}
                  className="rounded-md bg-[var(--text-primary)] px-4 py-2 text-sm font-medium text-[var(--surface-1)] disabled:opacity-60"
                >
                  {pending ? "Saving…" : "Done for today"}
                </button>
              )}
              {error && <p className="mt-2 text-sm text-[var(--tone-down)]">{error}</p>}
            </div>
          </article>
        )}
      </section>

      <div className="mt-4 flex justify-between">
        <button
          type="button"
          onClick={() => setStep((s) => Math.max(0, s - 1))}
          disabled={step === 0}
          className="rounded-md border border-[var(--border)] px-4 py-2 text-sm disabled:opacity-40"
        >
          Back
        </button>
        {step < steps - 1 && (
          <button
            type="button"
            onClick={() => setStep((s) => s + 1)}
            className="rounded-md border border-[var(--border)] px-4 py-2 text-sm font-medium"
          >
            Next
          </button>
        )}
      </div>
      {habit.mode === "local" && (
        <p className="mt-6 text-xs text-[var(--text-secondary)]">Demo mode: your streak is saved in this browser only.</p>
      )}
    </div>
  );
}
