"use server";

// Server Functions for the daily brief and weekly quiz. Reachable by any POST to this app,
// so inputs are checked against this week's questions, and the login is checked first
// (currentSlug). On the demo portfolio nothing is written; the browser keeps progress.

import { count, and, eq } from "drizzle-orm";
import { connection } from "next/server";

import { currentSlug } from "@/lib/auth";
import { db, schema } from "@/db";
import { getPortfolio } from "@/lib/portfolio";
import { habitState, loadQuiz, markDay, type HabitState, type QuizAnswer } from "@/lib/quiz-data";

async function portfolioSlug() {
  await connection();
  const slug = await currentSlug();
  const p = await getPortfolio(slug);
  return { slug, demo: !p || p.isDemo };
}

export async function finishBrief(): Promise<HabitState> {
  const { slug, demo } = await portfolioSlug();
  if (!demo) await markDay(slug, "brief");
  return habitState(slug, demo);
}

export type AnswerResult = QuizAnswer & { finished: boolean; habit: HabitState };

/** Check one answer. The first answer to a question counts; later ones are only checked. */
export async function answerQuestion(key: string, choice: number): Promise<AnswerResult> {
  if (typeof key !== "string" || !Number.isInteger(choice) || choice < 0 || choice > 3) {
    throw new Error("Bad answer");
  }
  const { slug, demo } = await portfolioSlug();
  const { week, questions } = await loadQuiz(slug, demo);
  const q = questions.find((x) => x.key === key);
  if (!q) throw new Error("Not a question this week");
  const correct = choice === q.answerIndex;

  let finished = false;
  if (!demo) {
    await db
      .insert(schema.quizAnswers)
      .values({ portfolioSlug: slug, week, questionKey: key, correct })
      .onConflictDoNothing();
    const [{ n }] = await db
      .select({ n: count() })
      .from(schema.quizAnswers)
      .where(and(eq(schema.quizAnswers.portfolioSlug, slug), eq(schema.quizAnswers.week, week)));
    finished = n >= questions.length;
    if (finished) await markDay(slug, "quiz");
  }
  return { correct, answerIndex: q.answerIndex, explanation: q.explanation, finished, habit: await habitState(slug, demo) };
}
