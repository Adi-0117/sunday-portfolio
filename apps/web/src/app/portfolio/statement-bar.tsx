import { and, desc, eq, inArray } from "drizzle-orm";

import { db, schema } from "@/db";
import { shortDate } from "@/lib/format";

import { StatementUpload } from "./statement-upload";

const FUNDS = ["cams", "kfintech"];
const DEMAT = ["cdsl", "nsdl", "demat_statement"]; // demat_statement: a broker's own (Groww's monthly)

/** The latest statements behind the portfolio (funds and demat), and the upload. Server component. */
export async function StatementBar({ slug }: { slug: string }) {
  const { portfolioImports: pi, portfolios } = schema;
  const rows = await db
    .select({ source: pi.source, asOf: pi.asOf })
    .from(pi)
    .innerJoin(portfolios, eq(portfolios.id, pi.portfolioId))
    .where(and(eq(portfolios.slug, slug), inArray(pi.source, [...FUNDS, ...DEMAT])))
    .orderBy(desc(schema.portfolioImports.asOf));
  const funds = rows.find((r) => FUNDS.includes(r.source))?.asOf;
  const demat = rows.find((r) => DEMAT.includes(r.source))?.asOf;
  const newest = [funds, demat].filter(Boolean).sort().pop();
  const ageDays = newest ? Math.floor((new Date().getTime() - new Date(newest).getTime()) / 86_400_000) : null;

  return (
    <section aria-label="Statements" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] px-4 py-3 text-sm">
      <span className="text-[var(--text-secondary)]">
        {funds || demat ? (
          <>
            Statements:{" "}
            {funds && (
              <>
                funds <strong className="text-[var(--text-primary)]">{shortDate(funds)}</strong>
              </>
            )}
            {funds && demat && " · "}
            {demat && (
              <>
                demat <strong className="text-[var(--text-primary)]">{shortDate(demat)}</strong>
              </>
            )}
          </>
        ) : (
          "No statement yet"
        )}
      </span>
      <StatementUpload nudge={ageDays === null || ageDays > 35} />
    </section>
  );
}
