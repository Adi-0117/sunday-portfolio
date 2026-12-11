import "server-only";

// A person's own data: export it, delete it, and what their AI questions cost.
// Every table that holds someone's rows is keyed by `portfolio_id` or `portfolio_slug`;
// the list is read from the database itself, so a table added later is exported and
// deleted without anyone remembering to add it here. Sealed columns (the Gmail token and
// PAN) are never exported: they're unreadable without the server key and would be useless.

import { eq, sql } from "drizzle-orm";

import { db, schema } from "@/db";

import { disconnectGmail } from "./gmail";

const { portfolios, users } = schema;

type Keyed = { table: string; column: "portfolio_id" | "portfolio_slug" };

async function personalTables(): Promise<Keyed[]> {
  const rows = (await db.execute(sql`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name IN ('portfolio_id', 'portfolio_slug')
      AND table_name <> 'users'
    ORDER BY table_name
  `)) as unknown as { table_name: string; column_name: Keyed["column"] }[];
  return rows.map((r) => ({ table: r.table_name, column: r.column_name }));
}

async function ownPortfolio(slug: string) {
  const [p] = await db.select().from(portfolios).where(eq(portfolios.slug, slug));
  return p && !p.isDemo ? p : null;
}

export type Export = {
  exportedAt: string;
  account: { email: string; invitedAt: string; consentedAt: string | null } | null;
  portfolio: { name: string } | null;
  tables: Record<string, Record<string, unknown>[]>;
};

/** Everything Sunday stores about one person, as plain JSON. */
export async function exportData(slug: string): Promise<Export> {
  const p = await ownPortfolio(slug);
  const out: Export = { exportedAt: new Date().toISOString(), account: null, portfolio: null, tables: {} };
  if (!p) return out;
  const [u] = await db.select().from(users).where(eq(users.portfolioId, p.id));
  if (u) {
    out.account = {
      email: u.email,
      invitedAt: u.createdAt.toISOString(),
      consentedAt: u.consentedAt?.toISOString() ?? null,
    };
  }
  out.portfolio = { name: p.name };
  for (const { table, column } of await personalTables()) {
    const key = column === "portfolio_id" ? p.id : p.slug;
    const rows = (await db.execute(
      sql`SELECT * FROM ${sql.identifier(table)} WHERE ${sql.identifier(column)} = ${key}`,
    )) as unknown as Record<string, unknown>[];
    if (rows.length === 0) continue;
    out.tables[table] = rows.map((r) =>
      Object.fromEntries(Object.entries(r).filter(([k]) => !k.endsWith("_sealed") && k !== column)),
    );
  }
  return out;
}

/**
 * Delete one person's portfolio and everything keyed to it, and revoke Gmail access at
 * Google. The invite (their email in `users`) is left for the caller to keep or delete.
 * Refuses the demo and admins' portfolios.
 */
export async function deleteData(slug: string): Promise<boolean> {
  const p = await ownPortfolio(slug);
  if (!p) return false;
  const [u] = await db.select().from(users).where(eq(users.portfolioId, p.id));
  if (u?.isAdmin) return false;
  await disconnectGmail(slug); // revokes the token at Google before the row goes
  const tables = await personalTables();
  await db.transaction(async (tx) => {
    for (const { table, column } of tables) {
      if (column === "portfolio_slug") {
        await tx.execute(sql`DELETE FROM ${sql.identifier(table)} WHERE portfolio_slug = ${p.slug}`);
      }
    }
    // If they're let back in later, they start empty and are asked to agree again.
    await tx.update(users).set({ consentedAt: null }).where(eq(users.portfolioId, p.id));
    // Everything keyed by portfolio_id goes with it (ON DELETE CASCADE); users.portfolio_id is set null.
    await tx.delete(portfolios).where(eq(portfolios.id, p.id));
  });
  return true;
}

// The daily cap on AI questions. The worker enforces it; this is for showing it.
export const DEFAULT_DAILY_QUESTIONS = 20;
export function dailyQuestionLimit(): number {
  const n = Number(process.env.AI_DAILY_QUESTIONS ?? DEFAULT_DAILY_QUESTIONS);
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_DAILY_QUESTIONS;
}

const TODAY_IN_INDIA = sql`date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`;

/** Questions asked today (India time) from this portfolio. */
export async function askedToday(slug: string): Promise<number> {
  const rows = (await db.execute(sql`
    SELECT count(*)::int AS n FROM ai_questions q JOIN portfolios p ON p.id = q.portfolio_id
    WHERE p.slug = ${slug} AND q.asked_at >= ${TODAY_IN_INDIA}
  `)) as unknown as { n: number }[];
  return rows[0]?.n ?? 0;
}

export type Usage = { today: number; month: number; costMonth: number };

/** AI use per portfolio over the last 30 days (key null = shared work for everyone, like Today). */
export async function aiUsage(): Promise<{ byPortfolio: Map<number, Usage>; sharedCostMonth: number }> {
  const [questions, costs] = await Promise.all([
    db.execute(sql`
      SELECT portfolio_id, count(*) FILTER (WHERE asked_at >= ${TODAY_IN_INDIA})::int AS today, count(*)::int AS month
      FROM ai_questions WHERE asked_at > now() - interval '30 days' GROUP BY 1
    `) as unknown as Promise<{ portfolio_id: number; today: number; month: number }[]>,
    db.execute(sql`
      SELECT portfolio_id, sum(cost_usd)::float8 AS cost FROM llm_traces
      WHERE created_at > now() - interval '30 days' AND eval_run IS NULL GROUP BY 1
    `) as unknown as Promise<{ portfolio_id: number | null; cost: number }[]>,
  ]);
  const byPortfolio = new Map<number, Usage>();
  for (const q of questions) byPortfolio.set(q.portfolio_id, { today: q.today, month: q.month, costMonth: 0 });
  let sharedCostMonth = 0;
  for (const c of costs) {
    if (c.portfolio_id == null) {
      sharedCostMonth = c.cost;
      continue;
    }
    const u = byPortfolio.get(c.portfolio_id) ?? { today: 0, month: 0, costMonth: 0 };
    u.costMonth = c.cost;
    byPortfolio.set(c.portfolio_id, u);
  }
  return { byPortfolio, sharedCostMonth };
}
