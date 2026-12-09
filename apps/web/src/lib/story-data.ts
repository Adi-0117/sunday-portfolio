import "server-only";

import { sql } from "drizzle-orm";

import { db } from "@/db";

import { getLookThrough } from "./lookthrough-data";
import type { StoryCardContent } from "./news-data";
import { layoutSpread, type Spread } from "./spread";

export type ThreadContent = { so_far: string[]; open_question: string | null };

export type ThreadSummary = {
  isin: string;
  name: string;
  yours: number; // your money in this company, all routes
  chapters: number;
  soFar: string[];
  updated: Date;
};

export type Chapter = {
  id: number;
  title: string;
  url: string;
  source: string;
  snippet: string | null;
  publishedAt: Date;
  card: StoryCardContent | null;
};

export type StoryView = ThreadSummary & {
  openQuestion: string | null;
  chapterList: Chapter[]; // oldest first
  spread: Spread | null;
  dropped: number;
  model: string;
};

type Row = { isin: string; item_ids: number[]; content: ThreadContent; dropped: number; model: string; created_at: Date | string };

/**
 * Running stories for companies this portfolio owns. Threads are written for one portfolio's
 * holdings, so each portfolio sees only the companies it holds itself.
 */
export async function getThreads(slug: string): Promise<ThreadSummary[]> {
  const lt = await getLookThrough(slug);
  if (!lt) return [];
  const byIsin = new Map(lt.companies.map((c) => [c.isin, c]));
  const rows = (await db.execute(sql`
    SELECT isin, item_ids, content, dropped, model, created_at FROM story_threads
  `)) as unknown as Row[];
  return rows
    .filter((r) => byIsin.has(r.isin) && r.content.so_far.length > 0)
    .map((r) => {
      const c = byIsin.get(r.isin)!;
      return {
        isin: r.isin,
        name: c.name,
        yours: c.total,
        chapters: r.item_ids.length,
        soFar: r.content.so_far,
        updated: new Date(r.created_at),
      };
    })
    .sort((a, b) => b.yours - a.yours);
}

export async function getStory(slug: string, isin: string): Promise<StoryView | null> {
  const lt = await getLookThrough(slug);
  const company = lt?.companies.find((c) => c.isin === isin);
  if (!company) return null;
  const [row] = (await db.execute(sql`
    SELECT isin, item_ids, content, dropped, model, created_at FROM story_threads WHERE isin = ${isin}
  `)) as unknown as Row[];
  if (!row || !row.content.so_far.length) return null;

  const ids = row.item_ids.map(Number);
  const items = (await db.execute(sql`
    SELECT n.id, n.title, n.url, n.source, n.snippet, n.published_at, k.content AS card
    FROM news_items n
    LEFT JOIN news_cards k ON k.cluster_id = coalesce(n.cluster_id, n.id) AND k.numbers_grounded
    WHERE n.id IN ${sql.raw(`(${ids.join(",")})`)}
    ORDER BY n.published_at
  `)) as unknown as {
    id: number; title: string; url: string; source: string; snippet: string | null; published_at: Date | string;
    card: StoryCardContent | null;
  }[];

  return {
    isin,
    name: company.name,
    yours: company.total,
    chapters: ids.length,
    soFar: row.content.so_far,
    openQuestion: row.content.open_question,
    updated: new Date(row.created_at),
    dropped: row.dropped,
    model: row.model,
    spread: layoutSpread([company]),
    chapterList: items.map((i) => ({
      id: i.id,
      title: i.title,
      url: i.url,
      source: i.source,
      snippet: i.snippet,
      publishedAt: new Date(i.published_at),
      card: i.card,
    })),
  };
}
