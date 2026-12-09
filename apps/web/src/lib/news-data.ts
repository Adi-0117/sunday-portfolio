import "server-only";

import { sql } from "drizzle-orm";

import { db } from "@/db";

import { getLookThrough } from "./lookthrough-data";
import { rankStories, type Exposure, type RankedStory, type StoryInput } from "./news";
import { layoutSpread, type Spread } from "./spread";

export const NEWS_WINDOW_DAYS = 14;

export type StoryCardContent = {
  what_happened: string;
  why_it_matters: string;
  watch: string;
  terms: { term: string; meaning: string }[];
};

export type NewsView = {
  stories: RankedStory[];
  /** AI cards by cluster id; only cards that passed the numbers check. */
  cards: Record<number, { content: StoryCardContent; model: string }>;
  /** How each story reaches your money: companies it names -> your shares and funds. */
  spreads: Record<number, Spread>;
  /** Companies with a running story (story mode), by ISIN: how many stories it has. */
  threads: Record<string, number>;
  other: StoryInput[]; // market news that doesn't mention anything you own
  tipsHidden: number;
  newest: Date | null;
};

type Row = {
  id: number;
  cluster_id: number | null;
  title: string;
  url: string;
  source: string;
  snippet: string | null;
  published_at: Date | string;
  mentions: string[] | null;
};

export async function getNews(slug: string): Promise<NewsView | null> {
  const lt = await getLookThrough(slug);
  if (!lt) return null;
  const exposure = new Map<string, Exposure>(
    lt.companies.map((c) => [c.isin, { isin: c.isin, name: c.name, amount: c.total }]),
  );

  const rows = (await db.execute(sql`
    SELECT n.id, n.cluster_id, n.title, n.url, n.source, n.snippet, n.published_at,
           array_remove(array_agg(m.isin), NULL) AS mentions
    FROM news_items n
    LEFT JOIN news_mentions m ON m.item_id = n.id
    WHERE NOT n.is_tip AND n.published_at > now() - make_interval(days => ${NEWS_WINDOW_DAYS})
    GROUP BY n.id
    ORDER BY n.published_at DESC
  `)) as unknown as Row[];

  const [{ tips }] = (await db.execute(sql`
    SELECT count(*)::int AS tips FROM news_items
    WHERE is_tip AND published_at > now() - make_interval(days => ${NEWS_WINDOW_DAYS})
  `)) as unknown as { tips: number }[];

  const items: StoryInput[] = rows.map((r) => ({
    id: r.id,
    clusterId: r.cluster_id ?? r.id,
    title: r.title,
    url: r.url,
    source: r.source,
    snippet: r.snippet,
    publishedAt: new Date(r.published_at),
    mentions: r.mentions ?? [],
  }));

  const now = new Date();
  const stories = rankStories(items, exposure, now);
  const shown = new Set(stories.map((s) => s.clusterId));
  const seen = new Set<number>();
  const other = items.filter((i) => {
    if (shown.has(i.clusterId) || seen.has(i.clusterId)) return false;
    seen.add(i.clusterId);
    return true;
  });

  const ids = stories.map((s) => s.clusterId);
  const cardRows = ids.length
    ? ((await db.execute(sql`
        SELECT cluster_id, content, model FROM news_cards
        WHERE numbers_grounded AND cluster_id IN ${sql.raw(`(${ids.map(Number).join(",")})`)}
      `)) as unknown as { cluster_id: number; content: StoryCardContent; model: string }[])
    : [];
  const cards = Object.fromEntries(cardRows.map((c) => [c.cluster_id, { content: c.content, model: c.model }]));

  const byIsin = new Map(lt.companies.map((c) => [c.isin, c]));
  const spreads: Record<number, Spread> = {};
  for (const s of stories) {
    const sp = layoutSpread(s.touches.flatMap((t) => byIsin.get(t.isin) ?? []));
    if (sp) spreads[s.clusterId] = sp;
  }
  const threadRows = (await db.execute(sql`
    SELECT isin, cardinality(item_ids) AS n FROM story_threads
  `)) as unknown as { isin: string; n: number }[];
  const threads = Object.fromEntries(threadRows.filter((t) => byIsin.has(t.isin)).map((t) => [t.isin, Number(t.n)]));

  return {
    stories,
    cards,
    spreads,
    threads,
    other: other.slice(0, 12),
    tipsHidden: tips,
    newest: items[0]?.publishedAt ?? null,
  };
}
