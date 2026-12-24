import { desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { viewerSlug } from "@/lib/auth";
import { Glossed } from "@/components/glossary";
import { db, schema } from "@/db";
import { displayName, rupees, share } from "@/lib/format";
import { getLookThrough } from "@/lib/lookthrough-data";
import { HOTEL } from "@/hotel/flag";
import { TOWERS } from "@/hotel/skyline";
import { Skyline } from "@/hotel/skyline-view";
import { sortCalls, toneRows, type Stance, type ToneCall, type ToneTopic } from "@/lib/tone";

export const metadata: Metadata = { title: "Company · Sunday" };

export default function CompanyPage({ params }: PageProps<"/company/[isin]">) {
  return (
    <main data-page="company" className="mx-auto w-full max-w-3xl px-5 py-10 sm:px-8">
      <Link href="/companies" className="text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
        ← All companies
      </Link>
      <Suspense fallback={<div className="mt-6 h-96 animate-pulse rounded-xl bg-[var(--surface-2)]" />}>
        <CompanyContent params={params} />
      </Suspense>
    </main>
  );
}

async function CompanyContent({ params }: { params: PageProps<"/company/[isin]">["params"] }) {
  const { isin } = await params;
  await connection();
  const slug = await viewerSlug();
  const [lt, [profile], [explainer], tones, [thread]] = await Promise.all([
    getLookThrough(slug),
    db.select().from(schema.companyProfiles).where(eq(schema.companyProfiles.isin, isin)),
    db.select().from(schema.companyExplainers).where(eq(schema.companyExplainers.isin, isin)),
    db
      .select()
      .from(schema.transcriptTones)
      .where(eq(schema.transcriptTones.companyIsin, isin))
      .orderBy(desc(schema.transcriptTones.createdAt)),
    db.select({ itemIds: schema.storyThreads.itemIds }).from(schema.storyThreads).where(eq(schema.storyThreads.isin, isin)),
  ]);
  const calls: ToneCall[] = tones.map((t) => ({
    period: t.period,
    topics: t.topics as ToneTopic[],
    cautionPer1k: t.cautionPer1k,
  }));
  const company = lt?.companies.find((c) => c.isin === isin);
  if (!lt || !company) {
    return <p className="mt-6 text-[var(--text-secondary)]">You don&apos;t own this company, directly or through a fund.</p>;
  }
  const fundValue = new Map(lt.portfolio.funds.map((f) => [f.isin, f.value]));
  const stock = lt.portfolio.stocks.find((s) => s.isin === isin);

  const stake = (
    <section aria-labelledby="stake-h">
      <h2 id="stake-h" className="mb-3">
        Your stake
      </h2>
      <p className="mb-4 text-sm">
        You have <strong className="tabular-nums">{rupees(company.total)}</strong> in {company.name} (
        {share(company.total / lt.portfolio.totalValue)} of everything you own)
        {company.routes.length > 1 ? `, reaching it ${company.routes.length} ways:` : "."}
      </p>
      <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] text-sm">
        {company.routes.map((r, i) => {
          const fv = r.fundIsin ? fundValue.get(r.fundIsin) : undefined;
          return (
            <li key={i} className="flex items-baseline justify-between gap-4 px-4 py-3">
              <span>
                {r.via === "direct" ? (
                  <>
                    <span className="font-medium">Shares you hold directly</span>
                    {stock && (
                      <span className="text-[var(--text-secondary)]"> · {stock.units} shares</span>
                    )}
                  </>
                ) : (
                  <>
                    <span className="font-medium">Through {r.label}</span>
                    {fv ? (
                      <span className="text-[var(--text-secondary)]">
                        {" "}
                        · {share(r.amount / fv)} of the fund
                      </span>
                    ) : null}
                  </>
                )}
              </span>
              <span className="tabular-nums">{rupees(r.amount)}</span>
            </li>
          );
        })}
      </ul>
      {company.routes.some((r) => r.via === "fund") && (
        <p className="mt-2 text-xs text-[var(--text-secondary)]">
          Through a fund you own a slice of the fund&apos;s stake, worked out from its latest monthly portfolio.
        </p>
      )}
    </section>
  );
  const about = (
    <section aria-labelledby="about-h">
      <h2 id="about-h" className="mb-3">
        What the company does
      </h2>
      {profile?.status === "found" && profile.extract && explainer ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-[var(--text-secondary)]">
            {profile.description ?? "Source text"} · from Wikipedia
          </summary>
          <div className="mt-3 space-y-3 leading-relaxed">
            <p>{profile.extract}</p>
            <p className="text-xs text-[var(--text-secondary)]">
              From the Wikipedia article{" "}
              <a href={profile.url ?? "#"} className="underline" target="_blank" rel="noreferrer">
                {profile.title}
              </a>
              , licensed CC BY-SA 4.0.
            </p>
          </div>
        </details>
      ) : profile?.status === "found" && profile.extract ? (
        <div className="space-y-3 text-sm leading-relaxed">
          {profile.description && <p className="text-[var(--text-secondary)]">{profile.description}</p>}
          <p>{profile.extract}</p>
          <p className="text-xs text-[var(--text-secondary)]">
            From the Wikipedia article{" "}
            <a href={profile.url ?? "#"} className="underline" target="_blank" rel="noreferrer">
              {profile.title}
            </a>
            , licensed CC BY-SA 4.0.
          </p>
        </div>
      ) : (
        <p className="text-sm text-[var(--text-secondary)]">
          {profile
            ? "No Wikipedia article matched this company confidently. Showing nothing beats showing the wrong company."
            : HOTEL
              ? "No description of this company yet."
              : "Not looked up yet. Run `sunday profiles` in services/worker."}
        </p>
      )}
    </section>
  );
  const inPlainEnglish = explainer ? (
    <Explainer
      content={explainer.content as ExplainerContent}
      model={explainer.model}
      createdAt={explainer.createdAt}
      sourceTitle={profile?.title ?? "the source"}
    />
  ) : (
    <section className="rounded-xl border border-dashed border-[var(--border)] p-5 text-sm text-[var(--text-secondary)]">
      <h2 className="mb-1 font-medium text-[var(--text-primary)]">Plain-English explainer</h2>
      {profile?.status === "found"
        ? HOTEL
          ? "Not written yet. The source article is above."
          : "Not written yet. Run `sunday explain` in services/worker."
        : "Needs a source article first: there's nothing to explain from without making things up."}
    </section>
  );
  // The hotel starts with what the business does, whenever there is something to say about it.
  const businessFirst = HOTEL && (explainer || profile?.status === "found");

  return (
    <article className="mt-6 space-y-10">
      {HOTEL && (
        <Skyline
          companies={lt.companies.slice(0, TOWERS.length).map((c) => ({ isin: c.isin, name: displayName(c.name), industry: c.industry }))}
          current={isin}
          named={isin}
        />
      )}
      <header>
        <p className="eyebrow">{[company.industry, stock?.symbol].filter(Boolean).join(" · ") || "Company"}</p>
        <h1 className="mt-3">{company.name}</h1>
        {thread && (
          <p className="mt-4">
            <Link href={`/story/${isin}`} className="section-action !text-[var(--accent)]">
              In the news: read the story so far ({thread.itemIds.length} stories) →
            </Link>
          </p>
        )}
      </header>

      {!businessFirst && stake}
      {businessFirst && explainer && inPlainEnglish}
      {about}
      {businessFirst && stake}
      {!(businessFirst && explainer) && inPlainEnglish}

      <ManagementTone calls={calls} />
    </article>
  );
}

const STANCE_STYLE: Record<Stance, string> = {
  positive: "bg-[var(--surface-2)] text-[var(--tone-up)]",
  steady: "bg-[var(--surface-2)] text-[var(--text-primary)]",
  cautious: "bg-[var(--surface-2)] text-[var(--tone-warn)]",
  negative: "bg-[var(--surface-2)] text-[var(--tone-down)]",
};

function StanceChip({ stance }: { stance: Stance | null }) {
  if (!stance) {
    return <span className="rounded px-1.5 py-0.5 text-xs text-[var(--text-secondary)]">not covered</span>;
  }
  return <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${STANCE_STYLE[stance]}`}>{stance}</span>;
}

function ManagementTone({ calls }: { calls: ToneCall[] }) {
  if (calls.length === 0) {
    return (
      <section className="rounded-xl border border-dashed border-[var(--border)] p-5 text-sm text-[var(--text-secondary)]">
        <h2 className="mb-1 font-medium text-[var(--text-primary)]">How management sounded</h2>
        {HOTEL
          ? "No earnings-call transcripts for this company yet."
          : "No earnings-call transcripts yet. Save one into data/corpus/inbox/, then run `sunday ingest-docs` and `sunday tone` in services/worker."}
      </section>
    );
  }
  const ordered = sortCalls(calls);
  const rows = toneRows(ordered);
  const periods = ordered.map((c) => c.period ?? "Undated call");
  const [first, last] = [ordered[0], ordered[ordered.length - 1]];
  return (
    <section aria-labelledby="tone-h" className="space-y-4">
      <div>
        <h2 id="tone-h">
          How management sounded
        </h2>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          {ordered.length === 1
            ? `From the ${periods[0]} earnings call. With a second call, this shows what changed.`
            : `${periods.join(" → ")} earnings calls. Words like "headwinds" or "challenging": ${first.cautionPer1k} per 1,000 words then, ${last.cautionPer1k} now.`}
        </p>
      </div>
      <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] text-sm">
        {rows.map((r) => (
          <li key={r.topic} className="space-y-1 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-24 font-medium capitalize">{r.topic}</span>
              {r.stances.map((s, i) => (
                <span key={i} className="flex items-center gap-2">
                  {i > 0 && <span className="text-[var(--text-secondary)]">→</span>}
                  <StanceChip stance={s} />
                </span>
              ))}
              {r.shift && r.shift !== "same" && (
                <span className="text-xs text-[var(--text-secondary)]">({r.shift} than before)</span>
              )}
            </div>
            <p>
              <Glossed text={r.latest.summary} />
            </p>
            <Quote text={r.latest.quote} />
          </li>
        ))}
      </ul>
      <p className="text-xs text-[var(--text-secondary)]">
        Labelled by AI from the transcripts. Each label comes with a sentence found word for word in the call and passed
        a second check against the whole transcript; labels that failed either check were removed. This describes how
        management sounded, not where the share price is going.
      </p>
    </section>
  );
}

type ExplainerContent = {
  summary: string;
  business: { point: string; evidence: string }[];
  peers?: { name: string; relation: string; evidence: string }[];
  terms: { term: string; meaning: string }[];
  watch: string[];
};

function Quote({ text }: { text: string }) {
  return (
    <details className="mt-1 text-xs text-[var(--text-secondary)]">
      <summary className="cursor-pointer select-none">Source quote</summary>
      <blockquote className="mt-1 border-l-2 border-[var(--border)] pl-3 italic">&ldquo;{text}&rdquo;</blockquote>
    </details>
  );
}

function Explainer({
  content,
  model,
  createdAt,
  sourceTitle,
}: {
  content: ExplainerContent;
  model: string;
  createdAt: Date;
  sourceTitle: string;
}) {
  return (
    <section aria-labelledby="ex-h" className="space-y-6">
      <div>
        <h2 id="ex-h">
          In plain English
        </h2>
        <p className="mt-2 text-sm leading-relaxed">
          <Glossed text={content.summary} />
        </p>
      </div>

      {content.business.length > 0 && (
        <div>
          <h3 className="mb-3">How it makes money</h3>
          <ul className="space-y-3 text-sm">
            {content.business.map((b, i) => (
              <li key={i}>
                <Glossed text={b.point} />
                <Quote text={b.evidence} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {(content.peers?.length ?? 0) > 0 && (
        <div>
          <h3 className="mb-3">Compared with</h3>
          <ul className="space-y-3 text-sm">
            {content.peers!.map((p, i) => (
              <li key={i}>
                <span className="font-medium">{p.name}</span>
                <span className="text-[var(--text-secondary)]">: {p.relation}</span>
                <Quote text={p.evidence} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {content.terms.length > 0 && (
        <div>
          <h3 className="mb-3">Words worth knowing</h3>
          <dl className="space-y-2 text-sm">
            {content.terms.map((t, i) => (
              <div key={i} className="rounded-lg bg-[var(--surface-2)] px-3 py-2">
                <dt className="font-medium">{t.term}</dt>
                <dd className="text-[var(--text-secondary)]">{t.meaning}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {content.watch.length > 0 && (
        <div>
          <h3 className="mb-3">Things to keep an eye on</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {content.watch.map((w, i) => (
              <li key={i}>
                <Glossed text={w} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="border-t border-[var(--border)] pt-3 text-xs text-[var(--text-secondary)]">
        Written by AI ({model}) on {createdAt.toISOString().slice(0, 10)} from the Wikipedia article &ldquo;
        {sourceTitle}&rdquo; only. Every point above comes with a quote that was checked word for word against that
        article; points without one were removed. General background, not investment advice.
      </p>
    </section>
  );
}
