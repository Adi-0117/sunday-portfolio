import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { CategoryChip, CategoryDot, StoryVisual } from "@/components/world-bits";
import { HOTEL } from "@/hotel/flag";
import { PaperMasthead } from "@/hotel/paper";
import { viewerSlug } from "@/lib/auth";
import { GLOSSARY } from "@/lib/glossary";
import { termOfDay } from "@/lib/habit";
import { timeAgo } from "@/lib/news";
import { getPortfolio } from "@/lib/portfolio";
import { habitState, learnedSlugs } from "@/lib/quiz-data";
import { outletsLabel, readMinutes } from "@/lib/world";
import { getWorldStories, type WorldStory } from "@/lib/world-data";
import { Meta, PageHeader, SectionHeader } from "@/components/ui";

import { DailyWord } from "./daily-word";

export const metadata: Metadata = { title: "Today · Sunday" };

export default function TodayPage() {
  return (
    <main data-page="today" className="mx-auto w-full max-w-6xl px-5 pb-16 sm:px-8">
      <Suspense
        fallback={
          <>
            {HOTEL && <PaperMasthead section="/today" />}
            <div className="h-[32rem] animate-pulse rounded-[1.75rem] bg-[var(--surface-2)]" />
          </>
        }
      >
        <TodayContent />
      </Suspense>
    </main>
  );
}

const dayFmt = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" });

function minutesFor(s: WorldStory) {
  const c = s.content;
  return readMinutes([c.one_line, ...c.what_happened, c.why_india, c.why_world, c.background, c.watch]);
}

async function TodayContent() {
  await connection();
  const slug = await viewerSlug();
  const p = await getPortfolio(slug);
  const demo = !p || p.isDemo;
  const now = new Date();
  const [world, habit, learned] = await Promise.all([getWorldStories(now), habitState(slug, demo), learnedSlugs(slug, demo)]);
  const term = termOfDay(GLOSSARY, habit.today, learned);
  const [lead, ...rest] = world.top;

  return (
    <>
      {HOTEL && <PaperMasthead section="/today" now={now} />}
      <PageHeader
        eyebrow={HOTEL ? undefined : dayFmt.format(now)}
        title={HOTEL ? "Today" : "The big picture"}
        lede={
          <>
            The biggest stories in India and the world, explained simply.
            {world.newest && (
              <Meta icon="clock" className="ml-2 align-middle">
                Newest {timeAgo(world.newest, now)}
              </Meta>
            )}
          </>
        }
      />

      {lead ? (
        <LeadStory story={lead} now={now} />
      ) : (
        <section className="panel quiet-edition text-[var(--text-secondary)]">
          {HOTEL ? "A quiet edition." : "Nothing big yet."} Stories appear here once they&apos;re confirmed by more than one outlet and pass the fact checks.
        </section>
      )}

      <div className="mt-10 grid gap-6 lg:grid-cols-12">
        {(!HOTEL || rest.length > 0) && (
        <section aria-labelledby="also-h" className="paper-column lg:col-span-8">
          {rest.length > 0 && (
            <>
              <SectionHeader id="also-h" title="Also today" action={world.earlier.length ? { href: "#more-h", label: "More stories" } : undefined} />
              <div className="grid content-start gap-4 sm:grid-cols-2">
                {rest.map((s, i) => (
                  <StoryCard key={s.id} story={s} now={now} wide={rest.length % 2 === 1 && i === rest.length - 1} />
                ))}
              </div>
            </>
          )}
        </section>
        )}
        {/* With nothing beside it, the side column opens out instead of leaving a blank one. */}
        <aside className={HOTEL && !rest.length ? "paper-column grid gap-x-12 lg:col-span-12 lg:grid-cols-2" : "paper-column space-y-6 lg:col-span-4"}>
          <DailyWord term={{ slug: term.slug, term: term.term, definition: term.definition }} initial={habit} />
          {world.earlier.length > 0 && <Earlier stories={world.earlier} now={now} />}
          <HowItWorks />
        </aside>
      </div>
    </>
  );
}

function LeadStory({ story: s, now }: { story: WorldStory; now: Date }) {
  const c = s.content;
  return (
    <Link href={`/today/${s.id}`} className="lead-story paper-lead group">
      <div className="relative order-first min-h-60 overflow-hidden sm:min-h-72 lg:order-last lg:min-h-full">
        <StoryVisual story={s} sizes="(min-width: 1024px) 560px, 100vw" globeSize={360} preload />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-[var(--photo-fade,rgb(16_13_24))] via-transparent to-transparent lg:bg-gradient-to-r" />
        <CategoryChip category={s.category} region={s.region} className="absolute left-4 top-4 lg:hidden" />
      </div>
      <div className="relative flex flex-col p-6 sm:p-8">
        <p className="eyebrow hidden lg:block">
          Top story · {s.category}
        </p>
        <h2 className="story-lead lg:mt-4">{c.headline}</h2>
        <p className="mt-4 max-w-prose text-[1.05rem] leading-relaxed text-[var(--text-secondary)]">{c.one_line}</p>
        {c.key_numbers.length > 0 && (
          <dl className="mt-6 grid grid-cols-3 gap-3">
            {c.key_numbers.slice(0, 3).map((k) => (
              <div key={k.value + k.label} className="rounded-2xl border border-[var(--edge,rgb(255_255_255/0.08))] bg-[var(--wash,rgb(255_255_255/0.04))] px-3 py-2.5">
                <dt className="sr-only">{k.label}</dt>
                <dd className="font-display text-xl text-[var(--text-primary)] sm:text-2xl">{k.value}</dd>
                <dd className="mt-1 text-[0.78rem] leading-snug text-[var(--text-secondary)]">{k.label}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-7">
          <Meta icon="clock">
            {timeAgo(s.firstSeenAt, now)} · {outletsLabel(s.outlets)}
          </Meta>
          <span className="text-sm font-semibold text-[var(--accent)]">
            {minutesFor(s)} min read <span className="inline-block transition-transform group-hover:translate-x-1">→</span>
          </span>
        </div>
      </div>
    </Link>
  );
}

function StoryCard({ story: s, now, wide }: { story: WorldStory; now: Date; wide: boolean }) {
  const c = s.content;
  return (
    <Link href={`/today/${s.id}`} className={`story-card group ${wide ? "sm:col-span-2" : ""}`}>
      <div className={`relative overflow-hidden ${wide ? "aspect-[21/9]" : "aspect-[16/9]"}`}>
        <StoryVisual story={s} sizes="(min-width: 1024px) 380px, (min-width: 640px) 50vw, 100vw" globeSize={200} />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-[var(--photo-fade,rgb(23_19_31))] via-transparent to-transparent" />
        <CategoryChip category={s.category} className="absolute left-3 top-3" />
      </div>
      <div className="flex flex-1 flex-col p-5 pt-3">
        <h3 className="text-balance">{c.headline}</h3>
        <p className="mt-2 line-clamp-3 text-[0.92rem] leading-relaxed text-[var(--text-secondary)]">{c.one_line}</p>
        <Meta icon="clock" className="mt-auto pt-4">
          {timeAgo(s.firstSeenAt, now)} · {outletsLabel(s.outlets, 1)}
        </Meta>
      </div>
    </Link>
  );
}

function Earlier({ stories, now }: { stories: WorldStory[]; now: Date }) {
  return (
    <section className="panel scroll-mt-24" aria-labelledby="more-h" id="more">
      <h2 id="more-h">More stories</h2>
      <ul className="mt-2 divide-y divide-[var(--border)]">
        {stories.map((s) => (
          <li key={s.id}>
            <Link href={`/today/${s.id}`} className="group block py-3">
              <span className="block text-[0.95rem] font-medium leading-snug group-hover:text-[var(--accent)]">{s.content.headline}</span>
              <span className="meta mt-1.5">
                <CategoryDot category={s.category} />
                {s.category} · {timeAgo(s.firstSeenAt, now)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function HowItWorks() {
  return (
    <details className="panel group text-sm text-[var(--text-secondary)]">
      <summary className="cursor-pointer list-none font-semibold text-[var(--text-primary)]">
        How stories get here <span className="float-right transition-transform group-open:rotate-180">⌄</span>
      </summary>
      <p className="mt-3 leading-relaxed">
        Sunday reads headlines from Indian and world outlets and Wikipedia&apos;s list of the biggest current events. A
        story makes it here only when it&apos;s big and confirmed by at least two outlets (or picked by Wikipedia&apos;s
        editors). The explainer is written from those reports and Wikipedia background, and every sentence and number
        is checked against them before it&apos;s shown.
      </p>
    </details>
  );
}
