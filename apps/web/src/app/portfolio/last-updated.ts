import { and, eq, max } from "drizzle-orm";

import { db, schema } from "@/db";

/**
 * The newest data behind a portfolio, across every source: the last Zerodha refresh and the
 * newest uploaded or emailed statement. Null when nothing has come in yet. Server only.
 */
export async function lastUpdated(slug: string): Promise<string | null> {
  const { portfolios, holdings, portfolioImports } = schema;
  const [p] = await db.select({ id: portfolios.id }).from(portfolios).where(eq(portfolios.slug, slug));
  if (!p) return null;
  const [[kite], [statement]] = await Promise.all([
    db
      .select({ day: max(holdings.priceDate) })
      .from(holdings)
      .where(and(eq(holdings.portfolioId, p.id), eq(holdings.heldVia, "kite"))),
    db.select({ day: max(portfolioImports.asOf) }).from(portfolioImports).where(eq(portfolioImports.portfolioId, p.id)),
  ]);
  const days = [kite?.day, statement?.day].filter((d): d is string => typeof d === "string");
  return days.sort().pop() ?? null;
}
