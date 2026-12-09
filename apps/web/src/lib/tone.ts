// Earnings-call tone over time, for the company page. Mirrors period_key/changes in
// services/worker/src/sunday_worker/tone.py (that side prints, this side renders).

export const TOPICS = ["demand", "margins", "outlook", "costs", "expansion", "risks"] as const;
export type Topic = (typeof TOPICS)[number];
export type Stance = "positive" | "steady" | "cautious" | "negative";

export type ToneTopic = { topic: Topic; stance: Stance; summary: string; quote: string };
export type ToneCall = { period: string | null; topics: ToneTopic[]; cautionPer1k: number };

export type TopicRow = {
  topic: Topic;
  /** One entry per call, oldest first; null where the call didn't cover the topic. */
  stances: (Stance | null)[];
  latest: ToneTopic;
  /** Compared with the previous call that covered the topic. */
  shift: "warmer" | "cooler" | "same" | null;
};

const ORDER: Record<Stance, number> = { negative: 0, cautious: 1, steady: 2, positive: 3 };

/** "Q2 FY27" -> [27, 2]; "FY26" -> [26, 5] (after Q4); unknown sorts first. */
export function periodKey(period: string | null): [number, number] {
  const m = /^(?:Q([1-4]) )?FY(\d{2})$/.exec(period ?? "");
  if (!m) return [0, 0];
  return [Number(m[2]), m[1] ? Number(m[1]) : 5];
}

export function sortCalls(calls: ToneCall[]): ToneCall[] {
  return [...calls].sort((a, b) => {
    const [ya, qa] = periodKey(a.period);
    const [yb, qb] = periodKey(b.period);
    return ya - yb || qa - qb;
  });
}

export function toneRows(calls: ToneCall[]): TopicRow[] {
  const ordered = sortCalls(calls);
  const rows: TopicRow[] = [];
  for (const topic of TOPICS) {
    const found = ordered.map((c) => c.topics.find((t) => t.topic === topic) ?? null);
    const present = found.filter((t): t is ToneTopic => t !== null);
    if (present.length === 0) continue;
    const latest = present[present.length - 1];
    let shift: TopicRow["shift"] = null;
    if (present.length > 1) {
      const d = ORDER[latest.stance] - ORDER[present[present.length - 2].stance];
      shift = d > 0 ? "warmer" : d < 0 ? "cooler" : "same";
    }
    rows.push({ topic, stances: found.map((t) => t?.stance ?? null), latest, shift });
  }
  return rows;
}
