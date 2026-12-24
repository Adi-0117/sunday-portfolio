import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/ui";
import { aiUsage, dailyQuestionLimit, type Usage } from "@/lib/account";
import { requireAdmin } from "@/lib/auth";
import { shortDate } from "@/lib/format";
import { listPeople, type Person } from "@/lib/users";

import { invitePerson, removePerson } from "./actions";

export const metadata: Metadata = { title: "People · Sunday" };

export default function PeoplePage({ searchParams }: PageProps<"/people">) {
  return (
    <main data-page="people" className="mx-auto w-full max-w-3xl px-5 py-10 sm:px-8">
      <PageHeader
        title="People"
        lede="Sunday is invite-only. Add someone's Google email and they can sign in; their portfolio is their own, and starts empty."
      />
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-[var(--surface-2)]" aria-busy="true" />}>
        <PeopleContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function PeopleContent({ searchParams }: { searchParams: PageProps<"/people">["searchParams"] }) {
  const me = await requireAdmin();
  const [people, usage, q] = await Promise.all([listPeople(), aiUsage(), searchParams]);
  const limit = dailyQuestionLimit();
  const personal = [...usage.byPortfolio.values()].reduce((s, u) => s + u.costMonth, 0);

  return (
    <div className="space-y-8">
      <form action={invitePerson} className="flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 space-y-1.5">
          <span className="label">Invite by Google email</span>
          <input
            name="email"
            type="email"
            required
            maxLength={254}
            autoComplete="off"
            placeholder="name@gmail.com"
            className="w-full rounded-md border border-[var(--border)] bg-[var(--well,rgb(0_0_0/0.2))] px-3 py-1.5 text-sm outline-none focus:border-[var(--accent)]"
          />
        </label>
        <button type="submit" className="rounded-md bg-[var(--accent)] px-4 py-1.5 text-sm font-medium text-[var(--on-accent)]">
          Invite
        </button>
        {q.bad && <p className="w-full text-sm text-[var(--tone-down)]">That doesn&apos;t look like an email address.</p>}
      </form>

      <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
        {people.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
            <div className="min-w-0">
              <p className="truncate font-medium">{p.email}</p>
              <p className="label mt-0.5">{status(p)}</p>
              {p.portfolioId != null && !p.revokedAt && (
                <p className="mt-1 text-[0.8rem] text-[var(--text-secondary)]">
                  {aiLine(usage.byPortfolio.get(p.portfolioId), p.isAdmin ? null : limit)}
                </p>
              )}
            </div>
            {!p.isAdmin && !p.revokedAt && p.id !== me.id && (
              <details className="group text-right">
                <summary className="cursor-pointer list-none rounded-full border border-[var(--border)] px-3 py-1 text-[0.8rem] text-[var(--text-secondary)] hover:text-[var(--text-primary)] group-open:hidden">
                  Remove
                </summary>
                <form action={removePerson} className="flex items-center gap-2">
                  <input type="hidden" name="id" value={p.id} />
                  <span className="text-[0.8rem] text-[var(--text-secondary)]">Deletes their data too.</span>
                  <button
                    type="submit"
                    className="rounded-full border border-[var(--tone-down)] px-3 py-1 text-[0.8rem] text-[var(--tone-down)]"
                  >
                    Remove and delete
                  </button>
                </form>
              </details>
            )}
          </li>
        ))}
      </ul>
      <p className="text-sm text-[var(--text-secondary)]">
        Removing someone stops them signing in and deletes their portfolio, statements, Gmail access, learning progress
        and questions straight away. Their email stays on this list as removed; inviting them again starts them afresh.
      </p>

      <section className="space-y-2 rounded-xl border border-[var(--border)] p-4 text-sm">
        <h2 className="font-medium">AI spend, last 30 days</h2>
        <p className="text-[var(--text-secondary)]">
          People&apos;s questions: {usd(personal)} · Shared work for everyone (Today, story cards, quiz):{" "}
          {usd(usage.sharedCostMonth)} · Total: {usd(personal + usage.sharedCostMonth)}
        </p>
        <p className="text-[var(--text-secondary)]">
          Each person gets {limit} questions a day (set by AI_DAILY_QUESTIONS); admins have no limit. Evals are not
          counted here.
        </p>
      </section>
    </div>
  );
}

function usd(n: number): string {
  return "$" + n.toFixed(n < 1 ? 3 : 2);
}

function aiLine(u: Usage | undefined, limit: number | null): string {
  const asked = u?.today ?? 0;
  const today = limit == null ? `${asked} today` : `${asked} of ${limit} today`;
  return `AI questions: ${today}, ${u?.month ?? 0} in 30 days · ${usd(u?.costMonth ?? 0)}`;
}

function status(p: Person): string {
  if (p.revokedAt) return `Removed ${shortDate(p.revokedAt.toISOString().slice(0, 10))}`;
  const role = p.isAdmin ? "Admin · " : "";
  if (!p.joined) return `${role}Invited, hasn't signed in yet`;
  return `${role}Last signed in ${p.lastSeenAt ? shortDate(p.lastSeenAt.toISOString().slice(0, 10)) : "—"}`;
}
