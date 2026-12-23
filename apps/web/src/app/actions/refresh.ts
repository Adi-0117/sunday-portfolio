"use server";

// Refresh-on-open: if the daily refresh hasn't run for a while, ask the cloud worker to run
// it now. Checks the login first. Locally (no worker service) the laptop's own schedule
// does this, so nothing is triggered from here.

import { desc } from "drizzle-orm";

import { db, schema } from "@/db";
import { currentSlug, isGuest } from "@/lib/auth";
import { freshness, updatedLabel, type RefreshRun } from "@/lib/freshness";
import { callWorker, remoteWorker } from "@/lib/worker";

export type FreshnessState = { label: string; state: "fresh" | "stale" | "running" | "starting" };

async function lastRun(): Promise<RefreshRun | null> {
  const [r] = await db.select().from(schema.refreshRuns).orderBy(desc(schema.refreshRuns.id)).limit(1);
  return r ? { startedAt: r.startedAt, finishedAt: r.finishedAt, failed: (r.failed as string[]) ?? [] } : null;
}

export async function checkFreshness(): Promise<FreshnessState> {
  const guest = await isGuest(); // guests see how fresh the data is, but never start a refresh
  if (!guest) await currentSlug();
  const last = await lastRun();
  const now = new Date();
  const state = freshness(last, now);
  if (state === "stale" && !guest && remoteWorker()) {
    try {
      const r = await callWorker<{ started: boolean; running: boolean }>("/refresh", { trigger: "open" }, 15_000);
      return { label: updatedLabel(last, now), state: r.started || r.running ? "starting" : "stale" };
    } catch {
      return { label: updatedLabel(last, now), state: "stale" };
    }
  }
  return { label: updatedLabel(last, now), state };
}
