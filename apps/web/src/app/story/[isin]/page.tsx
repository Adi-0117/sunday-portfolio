import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { HOTEL } from "@/hotel/flag";
import { PaperMasthead } from "@/hotel/paper";
import { viewerSlug } from "@/lib/auth";
import { Glossed } from "@/components/glossary";
import { SpreadGraph } from "@/components/spread-graph";
import { displayName, rupees } from "@/lib/format";
import { sourceLabel } from "@/lib/news";
import { getStory } from "@/lib/story-data";
import { Meta } from "@/components/ui";
import { StoryAsk } from "@/components/story-ask";

export const metadata: Metadata = { title: "Story · Sunday" };

const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

export default function StoryPage({ params }: PageProps<"/story/[isin]">) {
  return (
    <main data-page="company-story" className="mx-auto w-full max-w-3xl px-5 py-10 sm:px-8">
      <Link href="/news" className="text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
        ← News
      </Link>
      <Suspense fallback={<div className="mt-6 h-96 animate-pulse rounded-xl bg-[var(--surface-2)]" />}>
        <StoryContent params={params} />
      </Suspense>
    </main>
  );
}

async function StoryContent({ params }: { params: PageProps<"/story/[isin]">["params"] }) {
  const { isin } = await params;
  await connection();
  const slug = await viewerSlug();
  const story = await getStory(slug, isin);
  if (!story) {
    return <p className="mt-6 text-[var(--text-secondary)]">No running story for this company right now.</p>;
  }
  const name = displayName(story.name);

  return (
    <>
      {HOTEL && <PaperMasthead section="/news" now={new Date()} />}
      <article className="mt-6 space-y-10">
      <header>
        <p className="eyebrow">Story mode</p>
        <h1 className="mt-3">{name}: the story so far</h1>
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
          <Meta icon="news">{story.chapters} stories in two weeks</Meta>
          <Link href={`/company/${isin}`} className="meta hover:text-[var(--text-primary)]">
            {rupees(story.yours)} of yours →
          </Link>
        </div>
      </header>

      <section aria-label="The story so far" className="rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-6">
        <div className="space-y-3 text-[17px] leading-relaxed">
          {story.soFar.map((s, i) => (
            <p key={i}>
              <Glossed text={s} />
            </p>
          ))}
        </div>
        {story.openQuestion && (
          <p className="mt-5 border-t border-[var(--border)] pt-4 text-sm">
            <span className="font-medium">Still open: </span>
            <Glossed text={story.openQuestion} />
          </p>
        )}
      </section>

      {story.spread && (
        <section aria-labelledby="spread-h">
          <h2 id="spread-h" className="mb-1">
            How it reaches your money
          </h2>
          <p className="mb-4 text-sm text-[var(--text-secondary)]">
            Whatever happens to {name} touches {rupees(story.yours)} of yours, through these holdings.
          </p>
          <SpreadGraph
            spread={story.spread}
            caption={`${rupees(story.yours)} of your money is in ${name}. Band thickness is rupees.`}
          />
        </section>
      )}

      <section aria-labelledby="chapters-h">
        <h2 id="chapters-h" className="mb-4">
          Chapter by chapter
        </h2>
        <ol className="relative space-y-6 border-l border-[var(--border)] pl-6">
          {story.chapterList.map((c, i) => (
            <li key={c.id} className="relative">
              <span
                aria-hidden
                className="absolute -left-[29px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--surface-1)] bg-[var(--series-1)]"
              />
              <p className="text-xs text-[var(--text-secondary)]">
                Chapter {i + 1} · {day.format(c.publishedAt)} · {sourceLabel(c.source)}
              </p>
              <a href={c.url} target="_blank" rel="noreferrer" className="mt-0.5 block font-medium leading-snug hover:underline">
                {c.title}
              </a>
              {(c.card?.what_happened || c.snippet) && (
                <p className="mt-1 text-sm leading-relaxed text-[var(--text-secondary)]">
                  <Glossed text={c.card?.what_happened || c.snippet || ""} />
                </p>
              )}
            </li>
          ))}
        </ol>
      </section>

      <StoryAsk
        kind="company"
        refId={isin}
        suggestions={["Why does this matter for the company?", "How did this start?", "How could this affect my funds?"]}
      />

      <p className="border-t border-[var(--border)] pt-4 text-xs text-[var(--text-secondary)]">
        Written by AI ({story.model}) from these headlines and the feeds&apos; summaries only, in date order. Every
        sentence was checked against them
        {story.dropped > 0 ? `, and ${story.dropped} that didn't hold up ${story.dropped === 1 ? "was" : "were"} removed` : ""}.
        Events are only linked as cause and effect where a story says so. The amounts are worked out on your computer.
      </p>
      </article>
    </>
  );
}
