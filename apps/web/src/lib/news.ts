// News ranking: pure functions, so they run under `node --test`.
// Everything personal (your exposure) is applied here, on your machine. The news itself
// came from general market feeds, so no site learned what you own.

export type Exposure = { isin: string; name: string; amount: number };

export type StoryInput = {
  id: number;
  clusterId: number;
  title: string;
  url: string;
  source: string;
  snippet: string | null;
  publishedAt: Date;
  mentions: string[]; // ISINs
};

export type RankedStory = StoryInput & {
  score: number;
  /** Your money in each mentioned company, largest first. Only companies you own. */
  touches: Exposure[];
  alsoIn: string[]; // other sources carrying the same story
};

/** Live blogs and market wraps name many companies in passing: rank them lower. */
const MARKET_WRAP = /\b(stock market (live|highlights|today)|sensex today|markets? live|closing bell|opening bell|market wrap)\b|^(sensex|nifty|stocks)\b[^:]{0,60}\b(points|pts|flat|higher|lower|drift)/i;
export const isMarketWrap = (title: string) => MARKET_WRAP.test(title);
export const MARKET_WRAP_WEIGHT = 0.3;

/** Half the weight every 36 hours: today's news beats last week's at equal exposure. */
export const HALF_LIFE_HOURS = 36;

/**
 * Score = log(1 + ₹ exposure across mentioned companies) × recency decay.
 * Log, so a story about your ₹20,000 stock doesn't drown out everything about a ₹2,000 one.
 */
export function storyScore(exposureRupees: number, ageHours: number): number {
  return Math.log1p(Math.max(0, exposureRupees)) * 0.5 ** (Math.max(0, ageHours) / HALF_LIFE_HOURS);
}

/** One card per story cluster (the earliest item), ranked by how much of your money it touches. */
export function rankStories(items: StoryInput[], exposure: Map<string, Exposure>, now: Date): RankedStory[] {
  const clusters = Map.groupBy(items, (i) => i.clusterId);
  const out: RankedStory[] = [];
  for (const group of clusters.values()) {
    const first = [...group].sort((a, b) => a.publishedAt.getTime() - b.publishedAt.getTime())[0];
    const isins = new Set(group.flatMap((g) => g.mentions));
    const touches = [...isins]
      .map((i) => exposure.get(i))
      .filter((e): e is Exposure => !!e && e.amount > 0)
      .sort((a, b) => b.amount - a.amount);
    if (!touches.length) continue;
    const total = touches.reduce((s, t) => s + t.amount, 0);
    const ageHours = (now.getTime() - first.publishedAt.getTime()) / 3_600_000;
    out.push({
      ...first,
      mentions: [...isins],
      touches,
      score: storyScore(total, ageHours) * (isMarketWrap(first.title) ? MARKET_WRAP_WEIGHT : 1),
      alsoIn: [...new Set(group.filter((g) => g.id !== first.id).map((g) => g.source))].filter(
        (s) => s !== first.source,
      ),
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

const SOURCE_LABEL: Record<string, string> = {
  et_markets: "Economic Times",
  et_stocks: "Economic Times",
  livemint_markets: "Mint",
  livemint_companies: "Mint",
  moneycontrol_latest: "Moneycontrol",
  businessline_markets: "BusinessLine",
};
export const sourceLabel = (s: string) => SOURCE_LABEL[s] ?? s;

export function timeAgo(d: Date, now: Date): string {
  const h = (now.getTime() - d.getTime()) / 3_600_000;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min ago`;
  if (h < 24) return `${Math.round(h)} h ago`;
  const days = Math.round(h / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}
