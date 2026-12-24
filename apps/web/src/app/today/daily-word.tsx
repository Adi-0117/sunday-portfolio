"use client";

import Link from "next/link";
import { useState, useTransition } from "react";

import { finishBrief } from "@/app/actions/habit";
import { Term } from "@/components/glossary";
import { StreakBadge, useHabit } from "@/components/habit";
import { HOTEL } from "@/hotel/flag";
import type { HabitState } from "@/lib/quiz-data";

type TermOfDay = { slug: string; term: string; definition: string };

/** The word of the day, and marking the day as read. The classic look also counts days in a row. */
export function DailyWord({ term, initial }: { term: TermOfDay; initial: HabitState }) {
  const { habit, done } = useHabit(initial);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const doneToday = habit.days.some((d) => d.day === habit.today && d.brief);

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
    <section className="panel" aria-labelledby="word-of-day">
      <div className="flex items-center justify-between gap-3">
        <p id="word-of-day" className="eyebrow">
          Word of the day
        </p>
        {!HOTEL && <StreakBadge habit={habit} />}
      </div>
      <p className="mt-3 text-2xl font-semibold tracking-tight">
        <Term slug={term.slug} label={term.term} />
      </p>
      <p className="mt-2 text-[0.95rem] leading-relaxed text-[var(--text-secondary)]">{term.definition}</p>
      {HOTEL && (
        <p className="mt-2 text-sm">
          <Link href="/learn" className="text-[var(--accent)] underline underline-offset-4">All the words, in your notebook</Link>
        </p>
      )}
      <div className="mt-5 border-t border-[var(--border)] pt-4">
        {doneToday ? (
          <p className="text-sm text-[var(--text-secondary)]">
            {HOTEL ? "Read today." : "Done for today."} <Link href="/quiz" className="text-[var(--text-primary)] underline">Try this week&apos;s quiz</Link>.
          </p>
        ) : (
          <button
            type="button"
            onClick={finish}
            disabled={pending}
            className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-60"
          >
            {pending ? "Saving…" : HOTEL ? "Mark today as read" : "I'm caught up for today"}
          </button>
        )}
        {error && <p className="mt-2 text-sm text-[var(--tone-down)]">{error}</p>}
        {habit.mode === "local" && (
          <p className="mt-3 text-xs text-[var(--text-secondary)]">{HOTEL ? "Demo mode: saved in this browser only." : "Demo mode: your streak is saved in this browser only."}</p>
        )}
      </div>
    </section>
  );
}
