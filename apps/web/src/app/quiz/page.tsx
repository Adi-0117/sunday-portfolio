import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { HOTEL } from "@/hotel/flag";
import { NotebookTabs } from "@/hotel/paper";
import { viewerSlug } from "@/lib/auth";
import { getPortfolio } from "@/lib/portfolio";
import { answeredThisWeek, habitState, loadQuiz, publicView } from "@/lib/quiz-data";

import { Quiz } from "./quiz";

export const metadata: Metadata = { title: "Quiz · Sunday" };

export default function QuizPage() {
  return (
    <main data-page="quiz" className="mx-auto w-full max-w-2xl px-5 py-10 sm:px-8">
      {HOTEL && <NotebookTabs page="/quiz" />}
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-[var(--surface-2)]" />}>
        <QuizContent />
      </Suspense>
    </main>
  );
}

async function QuizContent() {
  await connection();
  const slug = await viewerSlug();
  const p = await getPortfolio(slug);
  const demo = !p || p.isDemo;
  const { week, questions } = await loadQuiz(slug, demo);
  const [answered, habit] = await Promise.all([
    demo ? Promise.resolve({}) : answeredThisWeek(slug, week, questions),
    habitState(slug, demo),
  ]);
  return <Quiz week={week} questions={questions.map(publicView)} answered={answered} initial={habit} />;
}
