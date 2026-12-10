/** Today (the daily dose): ordering, outlets and distances. Pure, tested. */

/** Front-page order: bigger stories stay up longer. A 10 halves every 3 days, a 7 every day and a half. */
export function worldScore(importance: number, ageHours: number): number {
  const halfLife = 12 * Math.max(importance - 4, 1);
  return importance * 0.5 ** (Math.max(ageHours, 0) / halfLife);
}

export function rankWorld<T extends { importance: number; firstSeenAt: Date }>(stories: T[], now: Date): T[] {
  const age = (s: T) => (now.getTime() - s.firstSeenAt.getTime()) / 3_600_000;
  return [...stories].sort((a, b) => worldScore(b.importance, age(b)) - worldScore(a.importance, age(a)));
}

// Same names as OUTLETS in services/worker/.../world.py: two BBC feeds are one outlet.
const OUTLETS: Record<string, string> = {
  thehindu: "The Hindu",
  indianexpress: "Indian Express",
  livemint: "Mint",
  bbc: "BBC",
  guardian: "The Guardian",
  aljazeera: "Al Jazeera",
  npr: "NPR",
};
export const outletName = (source: string) => OUTLETS[source.split("_")[0]] ?? source;

/** "BBC, The Hindu and 3 more" */
export function outletsLabel(names: string[], show = 2): string {
  const u = [...new Set(names)];
  if (u.length <= show) return u.join(" and ");
  return `${u.slice(0, show).join(", ")} and ${u.length - show} more`;
}

export const DELHI = { name: "New Delhi", lat: 28.6139, lon: 77.209 };

/** Great-circle distance in km. */
export function kmBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "4,300 km from Delhi", rounded so it reads as a sense of scale, not a measurement. */
export function fromDelhi(p: { lat: number; lon: number }): string {
  const km = kmBetween(DELHI, p);
  if (km < 50) return "In Delhi";
  const step = km < 1000 ? 50 : 100;
  return `${(Math.round(km / step) * step).toLocaleString("en-IN")} km from Delhi`;
}

/** About how long the explainer takes to read, at a relaxed 200 words a minute. */
export function readMinutes(texts: string[]): number {
  const words = texts.join(" ").split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}
