import "server-only";

// Connect Gmail, web side: who's connected, and disconnecting (Google's token revoked, our
// sealed copies deleted). The daily reading is the worker's (gmail_sync.py).

import { eq } from "drizzle-orm";

import { db, schema } from "@/db";

import { dataKey, unseal } from "./sealed";
import { authConfig } from "./session";

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
export const GMAIL_COOKIE = "sunday_gmail_oauth";

/** Only with the Google login on and a data key to seal secrets with. */
export function gmailAvailable(): boolean {
  return authConfig().mode === "on" && dataKey() !== null;
}

export type GmailStatus = {
  email: string;
  status: "ok" | "revoked" | "error";
  note: string | null;
  checkedAt: Date | null;
  newestStatement: string | null;
};

export async function gmailStatus(slug: string): Promise<GmailStatus | null> {
  const { gmailConnections: g, portfolios: p } = schema;
  const [row] = await db
    .select({ email: g.email, status: g.status, note: g.note, checkedAt: g.checkedAt, newestStatement: g.newestStatement })
    .from(g)
    .innerJoin(p, eq(p.id, g.portfolioId))
    .where(eq(p.slug, slug));
  return row ? { ...row, status: row.status as GmailStatus["status"] } : null;
}

/** Revoke Sunday's access at Google (best effort), then delete everything we kept for it. */
export async function disconnectGmail(slug: string): Promise<void> {
  const { gmailConnections: g, gmailSeen: s, portfolios: p } = schema;
  const [port] = await db.select({ id: p.id }).from(p).where(eq(p.slug, slug));
  if (!port) return;
  const [row] = await db.select({ token: g.refreshTokenSealed }).from(g).where(eq(g.portfolioId, port.id));
  const key = dataKey();
  const token = row && key ? unseal(row.token, "gmail-token", key) : null;
  if (token) {
    await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "sunday-portfolio/0.1" },
      body: new URLSearchParams({ token }),
      cache: "no-store",
    }).catch(() => undefined);
  }
  await db.delete(g).where(eq(g.portfolioId, port.id));
  await db.delete(s).where(eq(s.portfolioId, port.id));
}
