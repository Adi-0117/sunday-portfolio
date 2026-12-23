import { and, desc, eq, max } from "drizzle-orm";

import { db, schema } from "@/db";
import { shortDate } from "@/lib/format";

const MESSAGES: Record<string, string> = {
  ok: "Updated from Zerodha.",
  cancelled: "Zerodha login was cancelled; nothing changed.",
  "not-configured": "Zerodha isn't connected yet: add KITE_API_KEY and KITE_API_SECRET to .env and restart the app.",
  demo: "The demo portfolio has no Zerodha account to refresh.",
};

/** Last Zerodha refresh, the button, and what the last refresh changed. Server component. */
export async function ZerodhaBar({ slug, outcome, msg }: { slug: string; outcome?: string; msg?: string }) {
  const [p] = await db.select({ id: schema.portfolios.id }).from(schema.portfolios).where(eq(schema.portfolios.slug, slug));
  if (!p) return null;
  const [[last], [imp]] = await Promise.all([
    db
      .select({ day: max(schema.holdings.priceDate) })
      .from(schema.holdings)
      .where(and(eq(schema.holdings.portfolioId, p.id), eq(schema.holdings.heldVia, "kite"))),
    db
      .select({ warnings: schema.imports.warnings })
      .from(schema.imports)
      .where(eq(schema.imports.portfolioId, p.id))
      .orderBy(desc(schema.imports.id))
      .limit(1),
  ]);
  const notes = outcome === "ok" ? ((imp?.warnings as string[] | null) ?? []) : [];
  const today = new Date().toISOString().slice(0, 10);
  const fresh = last?.day === today;

  return (
    <section aria-label="Zerodha" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] px-4 py-3 text-sm">
        <span className="text-[var(--text-secondary)]">
          {last?.day ? (
            <>
              Zerodha stocks and Coin funds as of{" "}
              <strong className="text-[var(--text-primary)]">{fresh ? "today" : shortDate(last.day)}</strong>
            </>
          ) : (
            "Zerodha not refreshed yet"
          )}
        </span>
        {/* A plain link, not <Link>: it leaves the app for Zerodha's login and must never be prefetched. */}
        <a
          href="/api/kite/login"
          className="rounded-md border border-[var(--border)] bg-[var(--surface-1)] px-3 py-1.5 font-medium hover:bg-[var(--surface-2)]"
        >
          {fresh ? "Refresh again" : "Refresh from Zerodha"}
        </a>
      </div>
      {outcome && (
        <div
          role="status"
          className="rounded-lg bg-[var(--surface-2)] px-4 py-3 text-sm"
        >
          <p className={outcome === "error" ? "text-[var(--tone-down)]" : undefined}>
            {outcome === "error" ? `Couldn't refresh from Zerodha: ${msg ?? "unknown error"}` : MESSAGES[outcome] ?? ""}
          </p>
          {notes.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-[var(--text-secondary)]">
              {notes.map((n, i) => (
                <li key={i}>{n.replace(/^note: /, "")}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
