import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { Globe } from "@/components/globe";
import { Glossed } from "@/components/glossary";
import { CategoryChip, PhotoCredit } from "@/components/world-bits";
import { currentSlug } from "@/lib/auth";
import { timeAgo } from "@/lib/news";
import { fromDelhi, readMinutes } from "@/lib/world";
import { getWorldStory } from "@/lib/world-data";

export const metadata: Metadata = { title: "Story · Sunday" };

export default function WorldStoryPage({ params }: PageProps<"/today/[id]">) {
  return (
    <main className="mx-auto w-full max-w-3xl px-5 pb-20 sm:px-8">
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
      <h2 className="flex items-center gap-2.5 text-[var(--text-primary)]">
        <span aria-hidden className="h-4 w-1 rounded-full bg-[var(--accent)]" />
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

async function StoryContent({ params }: { params: PageProps<"/today/[id]">["params"] }) {
  const { id } = await params;
  await connection();
  await currentSlug(); // signed-in only, like every page
  const s = await getWorldStory(Number(id));
  if (!s) return <p className="mt-8 text-[var(--text-secondary)]">This story isn&apos;t available any more.</p>;
  const c = s.content;
  const now = new Date();
  const minutes = readMinutes([c.one_line, ...c.what_happened, c.why_india, c.why_world, c.background, c.watch]);

  return (
    <article className="mt-6">
      <header>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[0.8rem] text-[var(--text-secondary)]">
          <CategoryChip category={s.category} region={s.region} />
          <span>Updated {timeAgo(s.writtenAt ?? s.firstSeenAt, now)}</span>
          <span aria-hidden>·</span>
          <span>{minutes} min read</span>
        </div>
        <h1 className="mt-5">{c.headline}</h1>
        <p className="mt-5 text-[1.2rem] leading-relaxed text-[var(--text-primary)] opacity-90">{c.one_line}</p>
      </header>

      {s.photo && (
        <figure className="mt-8">
          <div className="relative aspect-[16/9] overflow-hidden rounded-[1.5rem] border border-[var(--border)]">
            <Image src={s.photo.src} alt="" fill unoptimized preload sizes="(min-width: 768px) 720px, 100vw" className="object-cover" />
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
              <dd className="mt-2 text-[0.8rem] leading-snug text-[var(--text-secondary)]">{k.label}</dd>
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
              <p className="mt-4 text-xs text-[var(--text-secondary)]">India is outlined in lavender for scale.</p>
            </div>
          </div>
        </Section>
      )}

      {(c.why_india || c.why_world) && (
        <Section title="Why it matters">
          <div className={`grid gap-4 ${c.why_india && c.why_world ? "sm:grid-cols-2" : ""}`}>
            {c.why_india && (
              <div className="panel">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">For India</p>
                <p className="mt-2 leading-relaxed">
                  <Glossed text={c.why_india} />
                </p>
              </div>
            )}
            {c.why_world && (
              <div className="panel">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#9db4ff]">For the world</p>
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
                  className="rounded-full border border-[var(--border)] px-3 py-1.5 text-[0.8rem] text-[var(--text-secondary)] hover:border-white/25 hover:text-[var(--text-primary)]"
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
          <p className="rounded-2xl border-l-2 border-[var(--accent)] bg-white/[0.035] px-5 py-4 text-[1.08rem] leading-relaxed">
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

      <Section title="Reported by">
        <ul className="space-y-2.5">
          {s.reports.slice(0, 8).map((r) => (
            <li key={r.url}>
              <a href={r.url} target="_blank" rel="noreferrer" className="group block rounded-xl px-1 py-1">
                <span className="text-[0.75rem] font-semibold text-[var(--text-secondary)]">
                  {r.outlet} · {timeAgo(r.publishedAt, now)}
                </span>
                <span className="block text-[0.95rem] leading-snug group-hover:text-[var(--accent)]">{r.title} ↗</span>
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
  );
}
