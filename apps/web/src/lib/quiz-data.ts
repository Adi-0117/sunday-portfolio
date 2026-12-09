import "server-only";

import { and, eq, gte, sql } from "drizzle-orm";

import { db, schema } from "@/db";

import { GLOSSARY } from "./glossary";
import { dayOf, streak, termQuestions, weekOf } from "./habit";
import { getNews } from "./news-data";

/** A quiz question as the browser sees it before answering: no answer inside. */
export type QuizQuestionView = {
  key: string; // "news:<id>" | "term:<slug>"
  kind: "news" | "term";
  question: string;
  options: string[];
  story?: { title: string; url: string };
  termSlug?: string;
};

export type QuizAnswer = { correct: boolean; answerIndex: number; explanation: string };

type FullQuestion = QuizQuestionView & { answerIndex: number; explanation: string };

export type HabitState = {
  mode: "db" | "local"; // "local": demo portfolio, progress lives in the browser
  today: string;
  /** Days with something done, newest first (last 60 days). */
  days: { day: string; brief: boolean; quiz: boolean }[];
  streak: number;
  todayDone: boolean;
};

export async function learnedSlugs(slug: string, demo: boolean): Promise<Set<string>> {
  if (demo) return new Set();
  const rows = await db
    .select({ term: schema.learnedTerms.term })
    .from(schema.learnedTerms)
    .where(and(eq(schema.learnedTerms.portfolioSlug, slug), sql`${schema.learnedTerms.learnedAt} IS NOT NULL`));
  return new Set(rows.map((r) => r.term));
}

/**
 * This week's quiz: checked news questions (from the worker), then glossary questions.
 * News questions are shown only for stories that touch the portfolio being viewed, so one
 * portfolio's quiz never hints at what another one holds.
 */
export async function loadQuiz(slug: string, demo: boolean, now = new Date()) {
  const week = weekOf(dayOf(now));
  const [rows, view] = await Promise.all([
    db.execute(sql`
      SELECT q.id, q.question, q.options, q.answer_index, q.explanation, n.title, n.url,
             coalesce(n.cluster_id, n.id) AS cluster
      FROM quiz_questions q JOIN news_items n ON n.id = q.item_id
      WHERE q.week = ${week} ORDER BY q.id
    `),
    getNews(slug),
  ]);
  const mine = new Set(view?.stories.map((s) => s.clusterId) ?? []);
  const news = (rows as unknown as {
    id: number; question: string; options: string[]; answer_index: number; explanation: string; title: string; url: string;
    cluster: number;
  }[]).filter((n) => mine.has(n.cluster));
  const terms = termQuestions(GLOSSARY, week, await learnedSlugs(slug, demo));
  const questions: FullQuestion[] = [
    ...news.map((n) => ({
      key: `news:${n.id}`,
      kind: "news" as const,
      question: n.question,
      options: n.options,
      answerIndex: n.answer_index,
      explanation: n.explanation,
      story: { title: n.title, url: n.url },
    })),
    ...terms.map((t) => ({
      key: t.key,
      kind: "term" as const,
      question: t.question,
      options: t.options,
      answerIndex: t.answerIndex,
      explanation: t.explanation,
      termSlug: t.slug,
    })),
  ];
  return { week, questions };
}

export function publicView(q: FullQuestion): QuizQuestionView {
  return { key: q.key, kind: q.kind, question: q.question, options: q.options, story: q.story, termSlug: q.termSlug };
}

/** Answers already given this week, with the right answer revealed for those only. */
export async function answeredThisWeek(slug: string, week: string, questions: FullQuestion[]) {
  const rows = await db
    .select()
    .from(schema.quizAnswers)
    .where(and(eq(schema.quizAnswers.portfolioSlug, slug), eq(schema.quizAnswers.week, week)));
  const byKey = new Map(questions.map((q) => [q.key, q]));
  const out: Record<string, QuizAnswer> = {};
  for (const r of rows) {
    const q = byKey.get(r.questionKey);
    if (q) out[r.questionKey] = { correct: r.correct, answerIndex: q.answerIndex, explanation: q.explanation };
  }
  return out;
}

export async function habitState(slug: string, demo: boolean, now = new Date()): Promise<HabitState> {
  const today = dayOf(now);
  if (demo) return { mode: "local", today, days: [], streak: 0, todayDone: false };
  const since = new Date(`${today}T00:00:00Z`);
  since.setUTCDate(since.getUTCDate() - 60);
  const rows = await db
    .select()
    .from(schema.dailyActivity)
    .where(and(eq(schema.dailyActivity.portfolioSlug, slug), gte(schema.dailyActivity.day, since.toISOString().slice(0, 10))));
  const days = rows
    .filter((r) => r.briefDone || r.quizDone)
    .map((r) => ({ day: r.day, brief: r.briefDone, quiz: r.quizDone }))
    .sort((a, b) => b.day.localeCompare(a.day));
  const s = streak(days.map((d) => d.day), today);
  return { mode: "db", today, days, streak: s.count, todayDone: s.todayDone };
}

export async function markDay(slug: string, what: "brief" | "quiz", now = new Date()) {
  const day = dayOf(now);
  const set = what === "brief" ? { briefDone: true } : { quizDone: true };
  await db
    .insert(schema.dailyActivity)
    .values({ portfolioSlug: slug, day, ...set })
    .onConflictDoUpdate({ target: [schema.dailyActivity.portfolioSlug, schema.dailyActivity.day], set });
}
