import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { currentSlug } from "@/lib/auth";
import { GLOSSARY } from "@/lib/glossary";
import { termOfDay } from "@/lib/habit";
import { sourceLabel, timeAgo } from "@/lib/news";
import { getNews } from "@/lib/news-data";
import { getPortfolio } from "@/lib/portfolio";
import { habitState, learnedSlugs } from "@/lib/quiz-data";

import { Brief, type BriefCard } from "./brief";

export const metadata: Metadata = { title: "Today · Sunday" };

const CARDS = 5;

export default function TodayPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-5 py-10 sm:px-8">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-[var(--surface-2)]" />}>
        <TodayContent />
      </Suspense>
    </main>
  );
}

async function TodayContent() {
  await connection();
  const slug = await currentSlug();
  const p = await getPortfolio(slug);
  const demo = !p || p.isDemo;
  const [news, habit, learned] = await Promise.all([getNews(slug), habitState(slug, demo), learnedSlugs(slug, demo)]);
  const now = new Date();

  // Stories with a checked AI card first (they explain themselves), then plain headlines.
  const stories = news?.stories ?? [];
  const picked = [...stories.filter((s) => news?.cards[s.clusterId]), ...stories.filter((s) => !news?.cards[s.clusterId])]
    .slice(0, CARDS);
  const cards: BriefCard[] = picked.map((s) => {
    const c = news?.cards[s.clusterId]?.content;
    return {
      id: s.clusterId,
      title: s.title,
      url: s.url,
      meta: `${sourceLabel(s.source)} · ${timeAgo(s.publishedAt, now)}`,
      whatHappened: c?.what_happened || s.snippet || "",
      whyItMatters: c?.why_it_matters ?? null,
      watch: c?.watch ?? null,
      touched: s.touches.reduce((sum, t) => sum + t.amount, 0),
      companies: s.touches.slice(0, 3).map((t) => t.name),
      story: (() => {
        const t = s.touches.find((x) => news?.threads[x.isin]);
        return t ? { isin: t.isin, name: t.name } : null;
      })(),
    };
  });
  const term = termOfDay(GLOSSARY, habit.today, learned);

  return <Brief cards={cards} term={{ slug: term.slug, term: term.term, definition: term.definition }} initial={habit} />;
}
