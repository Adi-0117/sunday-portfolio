import { revalidatePath } from "next/cache";

import { currentSlug } from "@/lib/auth";
import { shortDate } from "@/lib/format";
import { disconnectGmail, gmailAvailable, gmailStatus } from "@/lib/gmail";

import { ConnectGmail, GmailCheck } from "./gmail-controls";

export const GMAIL_OUTCOMES: Record<string, string> = {
  "bad-pan": "That PAN doesn't look right: five letters, four digits, one letter.",
  expired: "That took too long or started elsewhere. Try Connect Gmail again.",
  cancelled: "Gmail wasn't connected; nothing changed.",
  "not-allowed": "Google didn't give Sunday read access (the Gmail box needs to stay ticked). Nothing was saved.",
  google: "Google didn't answer properly. Try again in a minute.",
  unavailable: "Email updates aren't set up on this server yet.",
};

async function disconnect() {
  "use server";
  await disconnectGmail(await currentSlug());
  revalidatePath("/portfolio");
}

/** The Gmail line on Portfolio: connect, or how the automatic updates are going. Server component. */
export async function GmailPanel({ slug, outcome }: { slug: string; outcome?: string }) {
  if (!gmailAvailable()) return null;
  const g = await gmailStatus(slug);
  const problem = outcome && GMAIL_OUTCOMES[outcome];

  if (!g) {
    return (
      <section aria-label="Gmail" className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] px-4 py-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[var(--text-secondary)]">
            <strong className="text-[var(--text-primary)]">Update automatically:</strong> connect Gmail and your monthly
            statements are picked up for you.
          </span>
          <ConnectGmail primary={false} />
        </div>
        {problem && <p className="text-[var(--tone-down)]">{problem}</p>}
      </section>
    );
  }

  const when = g.checkedAt ? shortDate(g.checkedAt.toISOString().slice(0, 10)) : null;
  return (
    <section aria-label="Gmail" className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="min-w-0 text-[var(--text-secondary)]">
          {g.status === "revoked" ? (
            <strong className="text-[var(--tone-down)]">Gmail access ended</strong>
          ) : (
            <>
              Updates from <strong className="text-[var(--text-primary)]">{g.email}</strong>
            </>
          )}
          {when && <> · checked {when}</>}
          {g.newestStatement && <> · latest statement {shortDate(g.newestStatement)}</>}
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {g.status !== "ok" && <ConnectGmail label="Reconnect Gmail" primary={g.status === "revoked"} />}
          {g.status !== "revoked" && <GmailCheck auto={outcome === "connected" && g.checkedAt === null} />}
          <form action={disconnect}>
            <button type="submit" className="px-2 py-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
              Disconnect
            </button>
          </form>
        </span>
      </div>
      {g.note && (g.status !== "ok" || !g.newestStatement) && <p className="text-[var(--tone-down)]">{g.note}</p>}
      {problem && <p className="text-[var(--tone-down)]">{problem}</p>}
    </section>
  );
}
