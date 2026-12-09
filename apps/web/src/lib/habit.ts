// The daily habit loop: streaks, term of the day, and glossary quiz questions.
// Pure functions (no DB, no clock): the server and the browser (demo mode) both use them.

import type { GlossaryTerm } from "./glossary";

/** Dates are "YYYY-MM-DD" in India time, so a day ends at midnight IST wherever the server runs. */
export function dayOf(now: Date): string {
  return now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function shift(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Monday of the day's week. */
export function weekOf(day: string): string {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return shift(day, -((dow + 6) % 7));
}

/**
 * Days in a row with something done, counting back from today. If today isn't done yet,
 * the streak still stands from yesterday: it only breaks once a whole day is missed.
 */
export function streak(doneDays: Iterable<string>, today: string): { count: number; todayDone: boolean } {
  const done = new Set(doneDays);
  const todayDone = done.has(today);
  let day = todayDone ? today : shift(today, -1);
  let count = 0;
  while (done.has(day)) {
    count++;
    day = shift(day, -1);
  }
  return { count, todayDone };
}

/** FNV-1a: a small stable hash, so "random" picks are the same for everyone on the same day. */
export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Sort by a seeded hash: a shuffle that's stable for a given seed. */
export function seededOrder<T>(items: T[], seed: string, key: (t: T) => string): T[] {
  return [...items].sort((a, b) => hash(`${seed}:${key(a)}`) - hash(`${seed}:${key(b)}`));
}

/** One term a day, preferring ones not learned yet; cycles through the glossary. */
export function termOfDay(glossary: GlossaryTerm[], day: string, learned: Set<string>): GlossaryTerm {
  const fresh = glossary.filter((t) => !learned.has(t.slug));
  const pool = fresh.length ? fresh : glossary;
  return seededOrder(pool, `term-of-day:${day}`, (t) => t.slug)[0];
}

export type TermQuestion = {
  key: string; // "term:<slug>"
  slug: string;
  question: string;
  options: string[];
  answerIndex: number;
  explanation: string;
};

/** First sentence of a definition: enough to recognise, short enough to compare four. */
export function shortDefinition(definition: string): string {
  const m = definition.match(/^.+?[.!?](?=\s|$)/);
  return (m ? m[0] : definition).trim();
}

/**
 * "What does X mean?" with four definitions. Wrong options come from the same topic where
 * possible, so they're close enough to make you think. Deterministic for a given week.
 */
export function termQuestion(term: GlossaryTerm, glossary: GlossaryTerm[], week: string): TermQuestion {
  const seed = `quiz:${week}:${term.slug}`;
  const others = glossary.filter((t) => t.slug !== term.slug);
  const near = seededOrder(others.filter((t) => t.category === term.category), seed, (t) => t.slug);
  const far = seededOrder(others.filter((t) => t.category !== term.category), seed, (t) => t.slug);
  const right = shortDefinition(term.definition);
  const wrong: string[] = [];
  for (const t of [...near, ...far]) {
    const d = shortDefinition(t.definition);
    if (d !== right && !wrong.includes(d)) wrong.push(d);
    if (wrong.length === 3) break;
  }
  const answerIndex = hash(seed) % 4;
  const options = [...wrong];
  options.splice(answerIndex, 0, right);
  return {
    key: `term:${term.slug}`,
    slug: term.slug,
    question: `What does “${term.term}” mean?`,
    options,
    answerIndex,
    explanation: term.definition,
  };
}

/** This week's term questions: words you've learned first (worth testing), then others. */
export function termQuestions(glossary: GlossaryTerm[], week: string, learned: Set<string>, n = 5): TermQuestion[] {
  const mine = seededOrder(glossary.filter((t) => learned.has(t.slug)), `pick:${week}`, (t) => t.slug);
  const rest = seededOrder(glossary.filter((t) => !learned.has(t.slug)), `pick:${week}`, (t) => t.slug);
  return [...mine, ...rest].slice(0, n).map((t) => termQuestion(t, glossary, week));
}
