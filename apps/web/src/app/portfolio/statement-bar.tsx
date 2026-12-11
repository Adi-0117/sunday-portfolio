import { and, asc, desc, eq, inArray } from "drizzle-orm";

import { db, schema } from "@/db";
import { displayName, rupees, shortDate } from "@/lib/format";

import { StatementUpload } from "./statement-upload";

/** Groww funds: the latest statement, SIP instalments estimated since, and the upload. Server component. */
export async function StatementBar({ slug }: { slug: string }) {
  const [p] = await db.select({ id: schema.portfolios.id }).from(schema.portfolios).where(eq(schema.portfolios.slug, slug));
  if (!p) return null;
  const [[statement], estimates] = await Promise.all([
    db
      .select({ asOf: schema.portfolioImports.asOf })
      .from(schema.portfolioImports)
      .where(inArray(schema.portfolioImports.source, ["cams", "kfintech"]))
      .orderBy(desc(schema.portfolioImports.asOf))
      .limit(1),
    db
      .select({
        date: schema.transactions.date,
        amount: schema.transactions.amount,
        name: schema.instruments.name,
      })
      .from(schema.transactions)
      .innerJoin(schema.instruments, eq(schema.instruments.isin, schema.transactions.isin))
      .where(and(eq(schema.transactions.portfolioId, p.id), eq(schema.transactions.estimated, true)))
      .orderBy(asc(schema.transactions.date)),
  ]);
  const ageDays = statement ? Math.floor((new Date().getTime() - new Date(statement.asOf).getTime()) / 86_400_000) : null;
  const stale = ageDays === null || ageDays > 35;

  return (
    <section aria-label="Fund statement" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] px-4 py-3 text-sm">
        <span className="text-[var(--text-secondary)]">
          {statement ? (
            <>
              Groww funds from your statement of{" "}
              <strong className="text-[var(--text-primary)]">{shortDate(statement.asOf)}</strong>
              {estimates.length > 0 && (
                <>
                  {" "}
                  · {estimates.length} SIP instalment{estimates.length === 1 ? "" : "s"} estimated since
                </>
              )}
            </>
          ) : (
            "No fund statement yet"
          )}
        </span>
        <StatementUpload nudge={stale} />
      </div>
      {estimates.length > 0 && (
        <details className="rounded-lg px-4 text-sm">
          <summary className="meta cursor-pointer select-none py-1">What&apos;s estimated</summary>
          <ul className="mt-2 space-y-1.5 pb-2">
            {estimates.map((e, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-x-4 text-[var(--text-secondary)]">
                <span>
                  {shortDate(e.date)} · {displayName(e.name)}
                </span>
                <span className="tabular-nums">{rupees(Number(e.amount ?? 0))} · estimated</span>
              </li>
            ))}
          </ul>
          <p className="pb-2 text-xs text-[var(--text-secondary)]">
            Your usual SIP amount at that day&apos;s official price, until a statement confirms it. A new statement
            replaces these with the real instalments.
          </p>
        </details>
      )}
    </section>
  );
}
