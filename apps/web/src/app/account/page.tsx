import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PageHeader } from "@/components/ui";
import { askedToday, dailyQuestionLimit } from "@/lib/account";
import { currentSlug, requireUser } from "@/lib/auth";

import { deleteMyAccount } from "./actions";

export const metadata: Metadata = { title: "Your data · Sunday" };

export default function AccountPage({ searchParams }: PageProps<"/account">) {
  return (
    <main data-page="account" className="mx-auto w-full max-w-2xl px-5 py-10 sm:px-8">
      <PageHeader title="Your data" lede="Everything Sunday keeps about you: download it, or delete it." />
      <Suspense fallback={<div className="h-60 animate-pulse rounded-xl bg-[var(--surface-2)]" aria-busy="true" />}>
        <AccountContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function AccountContent({ searchParams }: { searchParams: PageProps<"/account">["searchParams"] }) {
  const slug = await currentSlug(); // also sends people who haven't agreed yet to /welcome
  const [user, asked, q] = await Promise.all([requireUser(), askedToday(slug), searchParams]);
  const limit = dailyQuestionLimit();

  return (
    <div className="space-y-10">
      <section className="space-y-2">
        <h2 className="text-lg font-medium">Signed in as</h2>
        <p className="text-[var(--text-secondary)]">{user.email}</p>
        <p className="text-sm text-[var(--text-secondary)]">
          AI questions today:{" "}
          {user.isAdmin ? `${asked} (no daily limit for admins)` : `${asked} of ${limit}, a fresh ${limit} at midnight India time`}
          .
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-medium">Download everything</h2>
        <p className="text-[var(--text-secondary)]">
          One file (JSON) with your holdings, transactions, statement summaries, words learned, quiz answers, your
          questions with their answers, and your Gmail connection&apos;s details. Your PAN and Gmail access are stored
          encrypted and aren&apos;t included.
        </p>
        <a
          href="/api/account/export"
          className="inline-flex rounded-full border border-[var(--border)] px-4 py-2 text-sm hover:border-[var(--edge-hover,rgb(255_255_255/0.2))]"
        >
          Download my data
        </a>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-medium">Delete everything</h2>
        {user.isAdmin ? (
          <p className="text-[var(--text-secondary)]">
            You&apos;re the admin, so your own portfolio can&apos;t be deleted from here.
          </p>
        ) : (
          <>
            <p className="text-[var(--text-secondary)]">
              Deletes your portfolio, statements, Gmail connection (Google&apos;s access is revoked too), learning
              progress, questions and your account. It happens straight away and can&apos;t be undone; you&apos;ll be
              signed out and won&apos;t be able to sign in again without a new invite.
            </p>
            <form action={deleteMyAccount} className="flex flex-wrap items-end gap-3">
              <label className="space-y-1.5">
                <span className="label">Type DELETE to confirm</span>
                <input
                  name="confirm"
                  required
                  autoComplete="off"
                  pattern="DELETE"
                  className="block w-40 rounded-md border border-[var(--border)] bg-[var(--well,rgb(0_0_0/0.2))] px-3 py-1.5 text-sm outline-none focus:border-[var(--tone-down)]"
                />
              </label>
              <button
                type="submit"
                className="rounded-full border border-[var(--tone-down)] px-4 py-1.5 text-sm text-[var(--tone-down)]"
              >
                Delete my account and data
              </button>
            </form>
            {q.confirm && <p className="text-sm text-[var(--tone-down)]">Type DELETE in capitals to confirm.</p>}
          </>
        )}
      </section>

      <p className="text-sm text-[var(--text-secondary)]">
        What&apos;s kept and why:{" "}
        <Link href="/privacy" className="underline">
          privacy page
        </Link>
        .
      </p>
    </div>
  );
}
