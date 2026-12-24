import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { HOTEL } from "@/hotel/flag";
import { PaperMasthead } from "@/hotel/paper";
import { viewerSlug } from "@/lib/auth";
import { Glossed, Term } from "@/components/glossary";
import { SpreadGraph } from "@/components/spread-graph";
import { displayName, rupees } from "@/lib/format";
import { glossarySlugFor } from "@/lib/glossary-match";
import { sourceLabel, timeAgo, type RankedStory } from "@/lib/news";
import { getNews, NEWS_WINDOW_DAYS, type NewsView } from "@/lib/news-data";
import { getThreads, type ThreadSummary } from "@/lib/story-data";
import { Meta, PageHeader, SectionHeader } from "@/components/ui";

export const metadata: Metadata = { title: "News · Sunday" };

export default function NewsPage() {
  return (
    <main data-page="news" className="mx-auto w-full max-w-4xl px-5 py-10 sm:px-8">
      {HOTEL && (
        <Suspense fallback={<PaperMasthead section="/news" />}>
          <Masthead />
        </Suspense>
      )}
      <PageHeader
        title={HOTEL ? "News" : "Your news"}
        lede="Stories about the companies you own, directly or through your funds. The more of your money a story touches, the higher it sits."
      />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-[var(--surface-2)]" />}>
        <NewsContent />
      </Suspense>
    </main>
  );
}

async function Masthead() {
  await connection();
  return <PaperMasthead section="/news" now={new Date()} />;
}

async function NewsContent() {
  await connection();
  const slug = await viewerSlug();
  const [news, threads] = await Promise.all([getNews(slug), getThreads(slug)]);
  if (!news) return <p className="text-[var(--text-secondary)]">No portfolio loaded.</p>;
  const now = new Date();

  return (
    <div className="space-y-12">
      {threads.length > 0 && <RunningStories threads={threads} />}
      {news.stories.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--border)] p-6 text-sm text-[var(--text-secondary)]">
          {HOTEL ? (
            "No stories about companies you own in the last 14 days."
          ) : (
            <>
              No recent stories mention companies you own. Run <code className="font-mono text-xs">sunday news</code> to
              fetch the latest.
            </>
          )}
        </p>
      ) : (
        <section aria-labelledby="top-h" className="paper-lead">
        <SectionHeader id="top-h" title="Top stories" action={news.other.length ? { href: "#other-h", label: "Other market news" } : undefined} />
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
        </section>
      )}

      {news.other.length > 0 && (
        <section aria-labelledby="other-h" className="paper-column">
          <SectionHeader id="other-h" title="Other market news" sub="Market news that doesn't mention anything you own." />
          <ul className="panel divide-y divide-[var(--border)] !py-1">
            {news.other.map((o) => (
              <li key={o.id} className="py-3">
                <a href={o.url} target="_blank" rel="noreferrer" className="block font-medium leading-snug hover:text-[var(--accent)]">
                  {o.title}
                </a>
                <Meta icon="clock" className="mt-1">
                  {sourceLabel(o.source)} · {timeAgo(o.publishedAt, now)}
                </Meta>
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
      <SectionHeader id="running-h" title="Running stories" sub="Companies you own that keep coming up: read them as one story." />
      <ul className="grid gap-3 sm:grid-cols-2">
        {threads.slice(0, 6).map((t) => (
          <li key={t.isin}>
            <Link
              href={`/story/${t.isin}`}
              className="panel block h-full transition-colors hover:border-[var(--edge-hover,rgb(255_255_255/0.2))]"
            >
              <span className="eyebrow">{t.chapters} stories</span>
              <span className="mt-2 block text-[1.05rem] font-semibold tracking-tight">{displayName(t.name)}</span>
              <span className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-[var(--text-secondary)]">{t.soFar[0]}</span>
              <span className="label mt-3 block tabular-nums">{rupees(t.yours)} of yours</span>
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
    <li className="panel">
      <h3>
        <a href={s.url} target="_blank" rel="noreferrer" className="hover:text-[var(--accent)]">
          {s.title}
        </a>
      </h3>
      <Meta icon="clock" className="mt-1.5">
        {sourceLabel(s.source)} · {timeAgo(s.publishedAt, now)}
        {s.alsoIn.length > 0 && ` · also in ${[...new Set(s.alsoIn.map(sourceLabel))].join(", ")}`}
      </Meta>
      {card ? (
        <dl className="mt-4 space-y-3 text-[0.95rem] leading-relaxed">
          <div>
            <dt className="label font-semibold">What happened</dt>
            <dd>
              <Glossed text={card.content.what_happened} />
            </dd>
          </div>
          <div>
            <dt className="label font-semibold">Why it matters</dt>
            <dd>
              <Glossed text={card.content.why_it_matters} />
            </dd>
          </div>
          <div>
            <dt className="label font-semibold">Worth watching</dt>
            <dd>
              <Glossed text={card.content.watch} />
            </dd>
          </div>
        </dl>
      ) : (
        s.snippet && <p className="mt-2 text-sm text-[var(--text-secondary)]">{s.snippet}</p>
      )}
      {card && <CardTerms terms={card.content.terms} />}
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
    <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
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
