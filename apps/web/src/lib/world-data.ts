import "server-only";

import { and, desc, eq, gt, inArray } from "drizzle-orm";

import { db, schema } from "@/db";
import type { WorldLink, WorldPhoto, WorldPlace, WorldStoryContent } from "@/db/schema";

import { outletName, rankWorld } from "./world";

const { worldItems, worldStories } = schema;

/** How long a story can stay on Today. Big ones fade by score long before this. */
export const WORLD_WINDOW_DAYS = 7;
const TOP = 7; // the lead + six cards; the rest go under "Earlier this week"

export type Report = { outlet: string; title: string; url: string; publishedAt: Date };

export type WorldStory = {
  id: number;
  category: string;
  region: string;
  importance: number;
  content: WorldStoryContent;
  places: WorldPlace[];
  photo: WorldPhoto | null;
  links: WorldLink[];
  firstSeenAt: Date;
  writtenAt: Date | null;
  outlets: string[];
  reports: Report[];
};

async function load(where: ReturnType<typeof and>): Promise<WorldStory[]> {
  const rows = await db.select().from(worldStories).where(where);
  const usable = rows.filter((r) => r.content?.headline && r.content.what_happened?.length);
  if (!usable.length) return [];
  const items = await db
    .select({ storyId: worldItems.storyId, source: worldItems.source, title: worldItems.title, url: worldItems.url, publishedAt: worldItems.publishedAt })
    .from(worldItems)
    .where(inArray(worldItems.storyId, usable.map((r) => r.id)))
    .orderBy(desc(worldItems.publishedAt));
  const by = Map.groupBy(items, (i) => i.storyId);
  return usable.map((r) => {
    const reports = (by.get(r.id) ?? []).map((i) => ({ outlet: outletName(i.source), title: i.title, url: i.url, publishedAt: i.publishedAt }));
    return {
      id: r.id,
      category: r.category,
      region: r.region,
      importance: r.importance,
      content: r.content!,
      places: r.places,
      photo: r.photo ?? null,
      links: r.links,
      firstSeenAt: r.firstSeenAt,
      writtenAt: r.writtenAt,
      outlets: [...new Set(reports.map((x) => x.outlet))],
      reports,
    };
  });
}

export async function getWorldStories(now = new Date()) {
  const since = new Date(now.getTime() - WORLD_WINDOW_DAYS * 86_400_000);
  const ranked = rankWorld(await load(and(eq(worldStories.shown, true), gt(worldStories.firstSeenAt, since))), now);
  const newest = ranked.reduce<Date | null>((m, s) => (!m || s.firstSeenAt > m ? s.firstSeenAt : m), null);
  return { top: ranked.slice(0, TOP), earlier: ranked.slice(TOP), newest };
}

export async function getWorldStory(id: number): Promise<WorldStory | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const [s] = await load(and(eq(worldStories.id, id), eq(worldStories.shown, true)));
  return s ?? null;
}
