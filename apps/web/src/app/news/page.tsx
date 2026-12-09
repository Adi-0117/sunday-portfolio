import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { currentSlug } from "@/lib/auth";
import { Glossed, Term } from "@/components/glossary";
import { SpreadGraph } from "@/components/spread-graph";
import { displayName, rupees } from "@/lib/format";
import { glossarySlugFor } from "@/lib/glossary-match";
import { sourceLabel, timeAgo, type RankedStory } from "@/lib/news";
import { getNews, NEWS_WINDOW_DAYS, type NewsView } from "@/lib/news-data";
import { getThreads, type ThreadSummary } from "@/lib/story-data";

export const metadata: Metadata = { title: "News · Sunday" };

export default function NewsPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-10 sm:px-8">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">What&apos;s happening to my money?</h1>
        <p className="mt-2 text-[var(--text-secondary)]">
          News about the companies you own, directly or through your funds, ranked by how much of your money
          each story touches and how recent it is.
        </p>
      </header>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-[var(--surface-2)]" />}>
        <NewsContent />
      </Suspense>
    </main>
  );
}

async function NewsContent() {
  await connection();
  const slug = await currentSlug();
  const [news, threads] = await Promise.all([getNews(slug), getThreads(slug)]);
  if (!news) return <p className="text-[var(--text-secondary)]">No portfolio loaded.</p>;
  const now = new Date();

  return (
    <div className="space-y-12">
      {threads.length > 0 && <RunningStories threads={threads} />}
      {news.stories.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--border)] p-6 text-sm text-[var(--text-secondary)]">
          No recent stories mention companies you own. Run <code className="font-mono text-xs">sunday news</code> to
          fetch the latest.
        </p>
      ) : (
        <ol className="space-y-4">
          {news.stories.map((s) => (
            <StoryCard
              key={s.clusterId}
              s={s}
              now={now}
              card={news.cards[s.clusterId]}
              spread={news.spreads[s.clusterId]}
              thread={s.touches.find((t) => news.threads[t.isin])}
            />
          ))}
        </ol>
      )}

      {news.other.length > 0 && (
        <section aria-labelledby="other-h">
          <h2 id="other-h" className="mb-3 text-lg font-semibold">
            Other market news
          </h2>
          <ul className="divide-y divide-[var(--border)] text-sm">
            {news.other.map((o) => (
              <li key={o.id} className="py-2.5">
                <a href={o.url} target="_blank" rel="noreferrer" className="hover:underline">
                  {o.title}
                </a>
                <span className="text-xs text-[var(--text-secondary)]">
                  {" "}
                  · {sourceLabel(o.source)} · {timeAgo(o.publishedAt, now)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="border-t border-[var(--border)] pt-4 text-xs text-[var(--text-secondary)]">
        Last {NEWS_WINDOW_DAYS} days from Economic Times, Mint, Moneycontrol and BusinessLine feeds: headlines and the
        feeds&apos; own summaries only, linking to the full article. Story cards are written by AI from the headline
        and summary alone; every number in them is checked against that text, and the amounts are added on your
        computer.{" "}
        {news.tipsHidden > 0 &&
          `${news.tipsHidden} stock tips, brokerage calls and chart-pattern lists are hidden: they're opinions, not news about what a company did.`}
      </p>
    </div>
  );
}

/** Story mode entry: companies you own that keep coming up, with the first line of their story. */
function RunningStories({ threads }: { threads: ThreadSummary[] }) {
  return (
    <section aria-labelledby="running-h">
      <h2 id="running-h" className="mb-1 text-lg font-semibold">
        Running stories
      </h2>
      <p className="mb-3 text-sm text-[var(--text-secondary)]">
        Companies you own that have been in the news more than once: read them as one story.
      </p>
      <ul className="grid gap-3 sm:grid-cols-2">
        {threads.slice(0, 6).map((t) => (
          <li key={t.isin}>
            <Link
              href={`/story/${t.isin}`}
              className="block h-full rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-4 hover:bg-[var(--surface-2)]"
            >
              <span className="flex items-baseline justify-between gap-2">
                <span className="font-medium">{displayName(t.name)}</span>
                <span className="shrink-0 text-xs text-[var(--text-secondary)]">{t.chapters} stories</span>
              </span>
              <span className="mt-1 line-clamp-2 text-sm text-[var(--text-secondary)]">{t.soFar[0]}</span>
              <span className="mt-2 block text-xs tabular-nums text-[var(--text-secondary)]">{rupees(t.yours)} of yours</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function StoryCard({
  s,
  now,
  card,
  spread,
  thread,
}: {
  s: RankedStory;
  now: Date;
  card?: NewsView["cards"][number];
  spread?: NewsView["spreads"][number];
  thread?: { isin: string; name: string };
}) {
  const total = s.touches.reduce((sum, t) => sum + t.amount, 0);
  return (
    <li className="rounded-xl border border-[var(--border)] bg-[var(--surface-1)] p-4">
      <a href={s.url} target="_blank" rel="noreferrer" className="font-medium leading-snug hover:underline">
        {s.title}
      </a>
      <div className="mt-1 text-xs text-[var(--text-secondary)]">
        {sourceLabel(s.source)} · {timeAgo(s.publishedAt, now)}
        {s.alsoIn.length > 0 && ` · also in ${[...new Set(s.alsoIn.map(sourceLabel))].join(", ")}`}
      </div>
      {card ? (
        <dl className="mt-3 space-y-2 text-sm">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-[var(--text-secondary)]">What happened</dt>
            <dd>
              <Glossed text={card.content.what_happened} />
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-[var(--text-secondary)]">Why it matters</dt>
            <dd>
              <Glossed text={card.content.why_it_matters} />
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-[var(--text-secondary)]">Worth watching</dt>
            <dd>
              <Glossed text={card.content.watch} />
            </dd>
          </div>
          <CardTerms terms={card.content.terms} />
        </dl>
      ) : (
        s.snippet && <p className="mt-2 text-sm text-[var(--text-secondary)]">{s.snippet}</p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-[var(--text-secondary)]">Touches {rupees(total)} of yours:</span>
        {s.touches.map((t) => (
          <Link
            key={t.isin}
            href={`/company/${t.isin}`}
            className="rounded-full bg-[var(--surface-2)] px-2.5 py-1 hover:underline"
          >
            {displayName(t.name)} · <span className="tabular-nums">{rupees(t.amount)}</span>
          </Link>
        ))}
      </div>
      {(spread || thread) && (
        <div className="mt-3 flex flex-wrap items-start gap-x-4 gap-y-2 text-xs">
          {spread && (
            <details className="w-full sm:w-auto sm:flex-1 [&[open]]:w-full">
              <summary className="cursor-pointer text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                How this reaches your money
              </summary>
              <div className="mt-3">
                <SpreadGraph
                  spread={spread}
                  caption={`This story names companies holding ${rupees(total)} of your money. Band thickness is rupees.`}
                />
              </div>
            </details>
          )}
          {thread && (
            <Link href={`/story/${thread.isin}`} className="font-medium underline">
              Follow the {displayName(thread.name)} story →
            </Link>
          )}
        </div>
      )}
    </li>
  );
}

/** Words too ordinary to teach; AI cards sometimes suggest them. */
const TRIVIAL = new Set(["executive", "company", "companies", "shares", "share", "stock", "stocks", "market",
  "investor", "investors", "profit", "revenue", "ceo", "management", "deal", "price"]);

/** Terms an AI card suggested: glossary ones become tappable; trivial ones are dropped. */
function CardTerms({ terms }: { terms: { term: string; meaning: string }[] }) {
  const shown = terms.filter((t) => !TRIVIAL.has(t.term.trim().toLowerCase()));
  if (!shown.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
      <span className="text-[var(--text-secondary)]">Words worth knowing:</span>
      {shown.map((t) => {
        const slug = glossarySlugFor(t.term);
        return slug ? (
          <span key={t.term} className="rounded-md border border-[var(--border)] px-2 py-0.5">
            <Term slug={slug} label={t.term} />
          </span>
        ) : (
          <span key={t.term} title={t.meaning} className="cursor-help rounded-md border border-dashed border-[var(--border)] px-2 py-0.5">
            {t.term}
            <span className="sr-only">: {t.meaning}</span>
          </span>
        );
      })}
    </div>
  );
}
