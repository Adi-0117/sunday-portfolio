// When is the data old enough to refresh on open? The daily job normally keeps it fresh;
// this is the backstop when that run failed or the worker was asleep.

export type RefreshRun = { startedAt: Date; finishedAt: Date | null; failed: string[] };

export const STALE_HOURS = 20;
const RUNNING_LIMIT_HOURS = 2; // same as the worker: older unfinished runs crashed

export function freshness(last: RefreshRun | null, now: Date): "fresh" | "stale" | "running" {
  if (!last) return "stale";
  const hours = (now.getTime() - last.startedAt.getTime()) / 3_600_000;
  if (!last.finishedAt && hours < RUNNING_LIMIT_HOURS) return "running";
  return hours >= STALE_HOURS || !last.finishedAt ? "stale" : "fresh";
}

export function updatedLabel(last: RefreshRun | null, now: Date): string {
  const done = last?.finishedAt;
  if (!done) return "Not refreshed yet";
  const h = (now.getTime() - done.getTime()) / 3_600_000;
  const ago = h < 1 ? "less than an hour ago" : h < 24 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} d ago`;
  return `Updated ${ago}${last.failed.length ? ` (${last.failed.join(", ")} didn't update)` : ""}`;
}
