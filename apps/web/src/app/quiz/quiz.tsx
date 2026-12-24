"use client";

import Link from "next/link";
import { useState, useTransition } from "react";

import { answerQuestion } from "@/app/actions/habit";
import { Term } from "@/components/glossary";
import { saveLocalAnswer, StreakBadge, useHabit, useLocalAnswers } from "@/components/habit";
import { HOTEL } from "@/hotel/flag";
import { shortDate } from "@/lib/format";
import type { HabitState, QuizAnswer, QuizQuestionView } from "@/lib/quiz-data";
import { PageHeader } from "@/components/ui";

const LETTERS = ["A", "B", "C", "D"];

export function Quiz({
  week,
  questions,
  answered,
  initial,
}: {
  week: string;
  questions: QuizQuestionView[];
  answered: Record<string, QuizAnswer>;
  initial: HabitState;
}) {
  const { habit, done } = useHabit(initial);
  const [serverAnswers, setServerAnswers] = useState(answered);
  const localAnswers = useLocalAnswers(week);
  const answers = initial.mode === "local" && localAnswers ? localAnswers : serverAnswers;
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();

  const total = questions.length;
  const answeredCount = questions.filter((q) => answers[q.key]).length;
  const right = questions.filter((q) => answers[q.key]?.correct).length;
  const news = questions.filter((q) => q.kind === "news");
  const terms = questions.filter((q) => q.kind === "term");

  function choose(q: QuizQuestionView, choice: number) {
    if (answers[q.key] || busy) return;
    setBusy(q.key);
    setError(null);
    setPicked((p) => ({ ...p, [q.key]: choice }));
    start(async () => {
      try {
        const res = await answerQuestion(q.key, choice);
        const a = { correct: res.correct, answerIndex: res.answerIndex, explanation: res.explanation };
        const next = { ...answers, [q.key]: a };
        if (res.habit.mode === "local") {
          saveLocalAnswer(week, q.key, a);
          if (questions.every((x) => next[x.key])) done("quiz", res.habit);
        } else {
          setServerAnswers(next);
          done("quiz", res.habit);
        }
      } catch {
        setPicked((p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== q.key)));
        setError("Couldn't check that answer. Try again?");
      } finally {
        setBusy(null);
      }
    });
  }

  const list = (qs: QuizQuestionView[], offset: number) => (
    <ol className="space-y-5">
      {qs.map((q, i) => (
        <QuestionCard
          key={q.key}
          n={offset + i + 1}
          q={q}
          answer={answers[q.key]}
          picked={picked[q.key]}
          busy={busy === q.key}
          onChoose={(c) => choose(q, c)}
        />
      ))}
    </ol>
  );

  return (
    <div>
      <PageHeader
        eyebrow={`Week of ${shortDate(week)}`}
        title="This week's quiz"
        lede={`${answeredCount} of ${total} answered${answeredCount > 0 ? ` · ${right} right` : ""}`}
        aside={HOTEL ? undefined : <StreakBadge habit={habit} />}
      />

      {HOTEL && total > 0 && (
        <div className="notebook-progress" role="img" aria-label={`${answeredCount} of ${total} answered`}>
          <span style={{ width: `${(answeredCount / total) * 100}%` }} />
        </div>
      )}

      {answeredCount === total && total > 0 && (
        <p className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-4 text-sm">
          All done: {right} of {total} right. {!HOTEL && "That counts for today. "}New questions arrive on Monday
          {HOTEL ? (
            "."
          ) : (
            <>
              ; <Link href="/today" className="underline">today&apos;s brief</Link> keeps the streak going in between.
            </>
          )}
        </p>
      )}
      {error && <p className="mb-4 text-sm text-[var(--tone-down)]">{error}</p>}

      {news.length > 0 && (
        <section aria-labelledby="news-h" className="mb-10">
          <h2 id="news-h" className="mb-1">
            The news
          </h2>
          <p className="mb-4 text-sm text-[var(--text-secondary)]">
            About this week&apos;s stories on companies you own. Written by AI from each headline and summary, then
            checked: the right answer has to be in the story, and none of the wrong ones can be.
          </p>
          {list(news, 0)}
        </section>
      )}

      <section aria-labelledby="terms-h">
        <h2 id="terms-h" className="mb-1">
          The words
        </h2>
        <p className="mb-4 text-sm text-[var(--text-secondary)]">
          From the glossary, words you&apos;ve learned first.
        </p>
        {list(terms, news.length)}
      </section>

      {habit.mode === "local" && (
        <p className="mt-6 text-xs text-[var(--text-secondary)]">Demo mode: your answers are saved in this browser only.</p>
      )}
    </div>
  );
}

function QuestionCard({
  n,
  q,
  answer,
  picked,
  busy,
  onChoose,
}: {
  n: number;
  q: QuizQuestionView;
  answer?: QuizAnswer;
  picked?: number;
  busy: boolean;
  onChoose: (choice: number) => void;
}) {
  return (
    <li className="notebook-page rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-5">
      <p className="font-medium leading-snug">
        <span className="mr-1.5 tabular-nums text-[var(--text-secondary)]">{n}.</span>
        {q.question}
      </p>
      {q.story && (
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          From:{" "}
          <a href={q.story.url} target="_blank" rel="noreferrer" className="underline">
            {q.story.title}
          </a>
        </p>
      )}
      <div role="group" aria-label={`Answers to question ${n}`} className="mt-3 grid gap-2">
        {q.options.map((opt, i) => {
          const isRight = answer && i === answer.answerIndex;
          const isWrongPick = answer && !answer.correct && i === picked;
          const style = isRight
            ? "border-[var(--tone-up)] bg-[color-mix(in_oklab,var(--tone-up)_12%,transparent)]"
            : isWrongPick
              ? "border-[var(--tone-down)] bg-[color-mix(in_oklab,var(--tone-down)_10%,transparent)]"
              : "border-[var(--border)] enabled:hover:bg-[var(--surface-2)]";
          return (
            <button
              key={i}
              type="button"
              disabled={!!answer || busy}
              onClick={() => onChoose(i)}
              aria-pressed={picked === i}
              className={`flex items-start gap-3 rounded-lg border px-3 py-2 text-left text-sm ${style} ${
                busy && picked === i ? "opacity-60" : ""
              }`}
            >
              <span className="font-mono text-xs leading-5 text-[var(--text-secondary)]">{LETTERS[i]}</span>
              <span>{opt}</span>
              {isRight && <span className="sr-only"> (right answer)</span>}
              {isWrongPick && <span className="sr-only"> (your answer)</span>}
            </button>
          );
        })}
      </div>
      {answer && (
        <p className="mt-3 text-sm leading-relaxed" aria-live="polite">
          <span className={`font-medium ${answer.correct ? "text-[var(--tone-up)]" : "text-[var(--tone-down)]"}`}>
            {answer.correct ? "Right." : "Not quite."}
          </span>{" "}
          {q.termSlug ? (
            <>
              <Term slug={q.termSlug} />: {answer.explanation}
            </>
          ) : (
            answer.explanation
          )}
        </p>
      )}
    </li>
  );
}
