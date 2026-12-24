import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { Globe } from "@/components/globe";
import { Glossed } from "@/components/glossary";
import { Meta, SectionHeader } from "@/components/ui";
import { PhotoCredit } from "@/components/world-bits";
import { HOTEL } from "@/hotel/flag";
import { PaperMasthead } from "@/hotel/paper";
import { viewerSlug } from "@/lib/auth";
import { timeAgo } from "@/lib/news";
import { fromDelhi, readMinutes } from "@/lib/world";
import { getWorldStory } from "@/lib/world-data";
import { StoryPhoto } from "@/components/story-photo";
import { StoryAsk } from "@/components/story-ask";

export const metadata: Metadata = { title: "Story · Sunday" };

export default function WorldStoryPage({ params }: PageProps<"/today/[id]">) {
  return (
    <main data-page="story" className="mx-auto w-full max-w-3xl px-5 pb-20 sm:px-8">
      <Link href="/today" className="text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
        ← Today
      </Link>
      <Suspense fallback={<div className="mt-6 h-[36rem] animate-pulse rounded-[1.5rem] bg-[var(--surface-2)]" />}>
        <StoryContent params={params} />
      </Suspense>
    </main>
  );
}

function Section({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`mt-12 ${className}`}>
      <SectionHeader title={title} />
      {children}
    </section>
  );
}

async function StoryContent({ params }: { params: PageProps<"/today/[id]">["params"] }) {
  const { id } = await params;
  await connection();
  await viewerSlug(); // signed in, or a guest, like every page
  const s = await getWorldStory(Number(id));
  if (!s) return <p className="mt-8 text-[var(--text-secondary)]">This story isn&apos;t available any more.</p>;
  const c = s.content;
  const now = new Date();
  const minutes = readMinutes([c.one_line, ...c.what_happened, c.why_india, c.why_world, c.background, c.watch]);

  return (
    <>
      {HOTEL && <PaperMasthead section="/today" now={now} />}
      <article className="mt-6">
      <header>
        <p className="eyebrow">
          {s.category}
          {s.region && s.region !== s.category && s.region !== "Global" ? ` · ${s.region}` : ""}
        </p>
        <h1 className="mt-3">{c.headline}</h1>
        <p className="mt-5 text-[1.2rem] leading-relaxed text-[var(--text-primary)] opacity-90">{c.one_line}</p>
        <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2">
          <Meta icon="clock">Updated {timeAgo(s.writtenAt ?? s.firstSeenAt, now)}</Meta>
          <Meta icon="book">{minutes} min read</Meta>
          <Meta icon="news">
            {s.outlets.length} {s.outlets.length === 1 ? "outlet" : "outlets"}
          </Meta>
        </div>
      </header>

      {s.photo && (
        <figure className="mt-8">
          <div className="relative aspect-[16/9] overflow-hidden rounded-[1.5rem] bg-[var(--surface-2)] border border-[var(--border)]">
            <StoryPhoto
              src={s.photo.src}
              fallback={<Globe places={s.places} size={300} labels={false} id={`photo${s.id}`} className="mx-auto h-full w-auto" />}
              fill
              unoptimized
              preload
              sizes="(min-width: 768px) 720px, 100vw"
              className="object-cover"
            />
          </div>
          <figcaption className="mt-2">
            <PhotoCredit photo={s.photo} />
          </figcaption>
        </figure>
      )}

      {c.key_numbers.length > 0 && (
        <dl className={`mt-8 grid gap-3 ${c.key_numbers.length === 1 ? "grid-cols-1" : c.key_numbers.length === 2 ? "grid-cols-2" : "grid-cols-3"}`}>
          {c.key_numbers.map((k) => (
            <div key={k.value + k.label} className="panel !p-4">
              <dt className="sr-only">{k.label}</dt>
              <dd className="font-display text-[1.7rem] leading-none text-[var(--accent)] sm:text-[2.1rem]">{k.value}</dd>
              <dd className="label mt-2 leading-snug">{k.label}</dd>
            </div>
          ))}
        </dl>
      )}

      <Section title="What happened">
        <ol className="space-y-4">
          {c.what_happened.map((line, i) => (
            <li key={i} className="flex gap-4">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-[0.8rem] font-semibold text-[var(--accent)]">
                {i + 1}
              </span>
              <p className="prose-story pt-0.5">
                <Glossed text={line} />
              </p>
            </li>
          ))}
        </ol>
      </Section>

      {s.places.length > 0 && (
        <Section title="Where in the world">
          <div className="panel grid items-center gap-6 sm:grid-cols-[minmax(0,300px)_1fr]">
            <Globe places={s.places} size={300} id={`story${s.id}`} className="mx-auto w-full max-w-[300px]" />
            <div>
              <ul className="space-y-3">
                {s.places.map((p) => (
                  <li key={p.name} className="flex items-baseline justify-between gap-4 border-b border-[var(--border)] pb-3 last:border-0">
                    <span className="flex items-center gap-2 font-medium">
                      <span aria-hidden className="size-2 rounded-full bg-[var(--accent)]" />
                      {p.name}
                    </span>
                    <span className="text-sm tabular-nums text-[var(--text-secondary)]">{fromDelhi(p)}</span>
                  </li>
                ))}
              </ul>
              <p className="label mt-4">India is outlined in {HOTEL ? "green" : "lavender"} for scale.</p>
            </div>
          </div>
        </Section>
      )}

      {(c.why_india || c.why_world) && (
        <Section title="Why it matters">
          <div className={`grid gap-4 ${c.why_india && c.why_world ? "sm:grid-cols-2" : ""}`}>
            {c.why_india && (
              <div className="panel">
                <p className="eyebrow !text-[var(--accent)]">For India</p>
                <p className="mt-2 leading-relaxed">
                  <Glossed text={c.why_india} />
                </p>
              </div>
            )}
            {c.why_world && (
              <div className="panel">
                <p className="eyebrow !text-[var(--world-ink,#9db4ff)]">For the world</p>
                <p className="mt-2 leading-relaxed">
                  <Glossed text={c.why_world} />
                </p>
              </div>
            )}
          </div>
        </Section>
      )}

      {c.background && (
        <Section title="The backstory">
          <p className="prose-story text-[var(--text-secondary)]">
            <Glossed text={c.background} />
          </p>
          {s.links.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {s.links.map((l) => (
                <a
                  key={l.url}
                  href={l.url}
                  target="_blank"
                  rel="noreferrer"
                  title={l.description}
                  className="rounded-full border border-[var(--border)] px-3 py-1.5 text-[0.8rem] text-[var(--text-secondary)] hover:border-[var(--edge-hover,rgb(255_255_255/0.25))] hover:text-[var(--text-primary)]"
                >
                  {l.title} on Wikipedia ↗
                </a>
              ))}
            </div>
          )}
        </Section>
      )}

      {c.watch && (
        <Section title="Worth watching">
          <p className="rounded-2xl border-l-2 border-[var(--accent)] bg-[var(--wash,rgb(255_255_255/0.035))] px-5 py-4 text-[1.08rem] leading-relaxed">
            {c.watch}
          </p>
        </Section>
      )}

      {c.terms.length > 0 && (
        <Section title="Words to know">
          <dl className="panel divide-y divide-[var(--border)] !py-1">
            {c.terms.map((t) => (
              <div key={t.term} className="py-3.5">
                <dt className="font-semibold">{t.term}</dt>
                <dd className="mt-1 text-[0.95rem] leading-relaxed text-[var(--text-secondary)]">{t.meaning}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}

      <StoryAsk
        kind="world"
        refId={String(Number(id))}
        suggestions={["How did this happen?", "What could this mean for India?", "Could this affect my funds?"]}
      />

      <Section title="Reported by">
        <ul className="space-y-2.5">
          {s.reports.slice(0, 8).map((r) => (
            <li key={r.url}>
              <a href={r.url} target="_blank" rel="noreferrer" className="group block rounded-xl px-1 py-1">
                <span className="block text-[0.98rem] font-medium leading-snug group-hover:text-[var(--accent)]">{r.title} ↗</span>
                <Meta icon="clock" className="mt-1">
                  {r.outlet} · {timeAgo(r.publishedAt, now)}
                </Meta>
              </a>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-xs leading-relaxed text-[var(--text-secondary)]">
          Written by Sunday from these headlines and Wikipedia background (CC BY-SA). Every sentence and number was
          checked against them; anything they didn&apos;t support was left out.
        </p>
      </Section>
      </article>
    </>
  );
}
