"use server";

// Server Functions for the jargon layer. They're reachable by any POST to this app, so
// every input is validated against the glossary. The app has no login yet: it's meant to
// run on Adi's own machine. On the public demo portfolio nothing is written; the browser
// keeps learning progress instead.

import { and, eq, sql } from "drizzle-orm";
import { connection } from "next/server";

import { db, schema } from "@/db";
import { GLOSSARY_BY_SLUG } from "@/lib/glossary";
import { loadExampleContext } from "@/lib/glossary-data";
import { exampleFor } from "@/lib/glossary-examples";
import { getPortfolio } from "@/lib/portfolio";

/** Days until the next review after each successful recall (Leitner-style boxes). */
const INTERVALS = [1, 3, 7, 16, 35, 90];

export type LearnedState = {
  mode: "db" | "local"; // "local": demo portfolio, progress lives in the browser
  terms: Record<string, { learnedAt: string | null; nextReviewAt: string | null; reviewCount: number; due: boolean }>;
};

function slugOk(term: string) {
  if (!GLOSSARY_BY_SLUG.has(term)) throw new Error("Unknown glossary term");
}

async function portfolioSlug() {
  await connection();
  const slug = process.env.PORTFOLIO_SLUG ?? "demo";
  const p = await getPortfolio(slug);
  return { slug, demo: !p || p.isDemo };
}

export async function getTermExample(term: string): Promise<string | null> {
  slugOk(term);
  const { slug } = await portfolioSlug();
  const ctx = await loadExampleContext(slug);
  return ctx ? exampleFor(term, ctx) : null;
}

export async function getLearned(): Promise<LearnedState> {
  const { slug, demo } = await portfolioSlug();
  if (demo) return { mode: "local", terms: {} };
  const rows = await db.select().from(schema.learnedTerms).where(eq(schema.learnedTerms.portfolioSlug, slug));
  return {
    mode: "db",
    terms: Object.fromEntries(
      rows.map((r) => [
        r.term,
        {
          learnedAt: r.learnedAt?.toISOString() ?? null,
          nextReviewAt: r.nextReviewAt?.toISOString() ?? null,
          reviewCount: r.reviewCount,
          due: !!r.learnedAt && !!r.nextReviewAt && r.nextReviewAt.getTime() <= Date.now(),
        },
      ]),
    ),
  };
}

/** "Got it": first time a term is learned; the first review comes the next day. */
export async function markLearned(term: string): Promise<LearnedState> {
  slugOk(term);
  const { slug, demo } = await portfolioSlug();
  if (!demo) {
    await db
      .insert(schema.learnedTerms)
      .values({
        portfolioSlug: slug,
        term,
        learnedAt: new Date(),
        nextReviewAt: sql`now() + interval '1 day'`,
      })
      .onConflictDoUpdate({
        target: [schema.learnedTerms.portfolioSlug, schema.learnedTerms.term],
        set: { learnedAt: sql`coalesce(${schema.learnedTerms.learnedAt}, now())` },
      });
  }
  return getLearned();
}

/** A review: "I knew it" moves the term to a longer interval; "fuzzy" brings it back tomorrow. */
export async function reviewTerm(term: string, knew: boolean): Promise<LearnedState> {
  slugOk(term);
  const { slug, demo } = await portfolioSlug();
  if (!demo) {
    const [row] = await db
      .select()
      .from(schema.learnedTerms)
      .where(and(eq(schema.learnedTerms.portfolioSlug, slug), eq(schema.learnedTerms.term, term)));
    const count = knew ? Math.min((row?.reviewCount ?? 0) + 1, INTERVALS.length - 1) : 0;
    const days = knew ? INTERVALS[count] : 1;
    await db
      .update(schema.learnedTerms)
      .set({
        reviewCount: count,
        lastResult: knew ? "knew" : "fuzzy",
        nextReviewAt: sql`now() + make_interval(days => ${days})`,
      })
      .where(and(eq(schema.learnedTerms.portfolioSlug, slug), eq(schema.learnedTerms.term, term)));
  }
  return getLearned();
}
