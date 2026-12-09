"use client";

import { useMemo, useState, useSyncExternalStore } from "react";

import { streak } from "@/lib/habit";
import type { HabitState, QuizAnswer } from "@/lib/quiz-data";

// Demo mode keeps the habit loop in this browser: { days: {day: {brief, quiz}}, answers: {week: {key: answer}} }.
const KEY = "sunday:habit:v1";
type Local = { days: Record<string, { brief?: boolean; quiz?: boolean }>; answers: Record<string, Record<string, QuizAnswer>> };

const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

const snapshot = () => {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
};

function parse(raw: string): Local {
  try {
    const v = JSON.parse(raw || "null");
    if (v && typeof v === "object") return { days: v.days ?? {}, answers: v.answers ?? {} };
  } catch {}
  return { days: {}, answers: {} };
}

function update(change: (l: Local) => void) {
  const l = parse(snapshot());
  change(l);
  try {
    localStorage.setItem(KEY, JSON.stringify(l));
  } catch {
    /* private mode: progress just won't persist */
  }
  listeners.forEach((f) => f());
}

/** This browser's saved progress; null while rendering on the server. */
function useLocal(): Local | null {
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  return useMemo(() => (raw === null ? null : parse(raw)), [raw]);
}

function fromLocal(today: string, l: Local): HabitState {
  const days = Object.entries(l.days)
    .filter(([, d]) => d.brief || d.quiz)
    .map(([day, d]) => ({ day, brief: !!d.brief, quiz: !!d.quiz }))
    .sort((a, b) => b.day.localeCompare(a.day));
  const s = streak(days.map((d) => d.day), today);
  return { mode: "local", today, days, streak: s.count, todayDone: s.todayDone };
}

/** Habit state from the server, or from this browser on the demo portfolio. */
export function useHabit(initial: HabitState) {
  const [server, setServer] = useState(initial);
  const local = useLocal();
  const habit = initial.mode === "local" && local ? fromLocal(initial.today, local) : server;

  /** After a server action: take its state, or record the day locally in demo mode. */
  function done(what: "brief" | "quiz", next: HabitState) {
    if (next.mode === "db") return setServer(next);
    update((l) => {
      l.days[next.today] = { ...l.days[next.today], [what]: true };
    });
  }
  return { habit, done };
}

/** Demo mode: this week's answers saved in the browser (null on the server). */
export function useLocalAnswers(week: string): Record<string, QuizAnswer> | null {
  const local = useLocal();
  return local ? (local.answers[week] ?? {}) : null;
}

export function saveLocalAnswer(week: string, key: string, answer: QuizAnswer) {
  update((l) => {
    l.answers[week] = { [key]: answer, ...l.answers[week] }; // the first answer counts
  });
}

export function StreakBadge({ habit }: { habit: HabitState }) {
  const n = habit.streak;
  return (
    <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-1)] px-3 py-1 text-sm">
      <span className="font-semibold tabular-nums">{n}</span>
      <span className="text-[var(--text-secondary)]">
        {n === 1 ? "day" : "days"} in a row
        {!habit.todayDone && n > 0 && " · today still to do"}
      </span>
    </div>
  );
}
