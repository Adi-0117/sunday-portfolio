import type { Metadata } from "next";
import Link from "next/link";

// Public (no sign-in): Google's consent screen links here. Keep it true to what the code
// does: lib/sealed.ts, gmail_sync.py, cas_import.py, llm.py. Update the date when it changes.

export const metadata: Metadata = { title: "Privacy · Sunday" };

const UPDATED = "11 December 2026";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="font-display text-xl">{title}</h2>
      <div className="space-y-3 text-[var(--text-secondary)]">{children}</div>
    </section>
  );
}

export default function PrivacyPage() {
  return (
    <main data-page="privacy" className="mx-auto w-full max-w-2xl space-y-10 px-5 py-12 sm:px-8">
      <header>
        <p className="eyebrow">Sunday Portfolio</p>
        <h1 className="mt-3">Privacy</h1>
        <p className="lede mt-3">
          Sunday is a small, invite-only app that shows you your stocks and mutual funds in one place and explains the
          news around them. This page says what it keeps, why, and how to make it forget you. Last updated {UPDATED}.
        </p>
      </header>

      <Section title="What Sunday keeps">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong className="text-[var(--text-primary)]">Your Google email</strong>, to know who you are when you sign
            in. Nothing else from your Google account (no name, photo or contacts).
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">What you hold and what you bought</strong>: each stock and
            fund, quantities, values and transaction dates and amounts, read from the statements you upload or that
            Sunday finds in your email. Your PAN, folio numbers, demat account numbers, address and phone number are
            removed before anything is saved.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">If you connect Gmail</strong>: your PAN (your statements are
            locked with it) and Google&apos;s access token, both encrypted; the address of the connected mailbox; and,
            for each statement email handled, only its Gmail message id and whether it was imported.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">What you do in the app</strong>: words you&apos;ve learned,
            quiz answers, and the questions you ask with the answers given (kept 90 days to check quality and cost,
            then deleted), plus a count of questions per day for the daily limit.
          </li>
        </ul>
        <p>Statement PDFs and their passwords are read in memory and never stored.</p>
      </Section>

      <Section title="Gmail: exactly what Sunday reads">
        <p>Connecting Gmail is optional; you can always upload statements yourself instead. If you connect it:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Sunday asks Google for read-only access, and uses it only to search for emails from CDSL, NSDL, CAMS and
            KFintech (statements), Groww (its monthly &ldquo;Transaction and Holding Statement&rdquo; only) and Zerodha
            (contract notes, sent on days you trade) that have a PDF attached,
            about once a day and when you press &ldquo;Check now&rdquo;.
          </li>
          <li>
            An email is used only if Google confirms it really came from one of those senders. Its PDF is opened with
            your PAN; from a statement the holdings and transactions are saved as above, and from a contract note only
            each trade (stock, buy or sell, quantity, price, date). The email itself (subject, text, addresses,
            attachments) is not stored.
          </li>
          <li>No other email is opened, read, stored or shared. Sunday never sends, changes or deletes email.</li>
          <li>
            Disconnect any time from the Portfolio page: Sunday asks Google to remove its access and deletes the token,
            your PAN and the list of handled emails. You can also remove access from your Google account&apos;s
            security settings.
          </li>
        </ul>
        <p>
          Sunday&apos;s use and transfer of information received from Google APIs adheres to the{" "}
          <a className="underline" href="https://developers.google.com/terms/api-services-user-data-policy">
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements. Data from Gmail is used only to show you your own portfolio; it is
          never used for advertising, never sold, and never used to train AI models.
        </p>
      </Section>

      <Section title="Who else sees it">
        <p>Nobody else using Sunday can see your portfolio. Sunday doesn&apos;t sell data or show ads. It runs on:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li>Vercel (the website) and Google Cloud (the background work), both of which process data only to run Sunday;</li>
          <li>Neon (the database), where everything above is stored;</li>
          <li>
            Anthropic&apos;s Claude, which writes answers when you ask a question. Questions about your own money include
            your holdings in what&apos;s sent. Anthropic doesn&apos;t train its models on this data.
          </li>
        </ul>
      </Section>

      <Section title="Keeping it safe">
        <p>
          Everything travels over HTTPS. Your PAN and Gmail token are encrypted with a key kept apart from the
          database. Signing in uses Google; Sunday never sees your Google password.
        </p>
      </Section>

      <Section title="Seeing and deleting your data">
        <p>
          You&apos;re asked to agree to the above the first time you sign in. After that, <strong
          className="text-[var(--text-primary)]">Your data</strong> at the top of every page lets you download
          everything Sunday keeps about you as one file, or delete your account and all of it at once. Deleting
          happens straight away, revokes Sunday&apos;s Gmail access at Google, and can&apos;t be undone.
        </p>
        <p>
          Disconnecting Gmail on its own deletes what was kept for it straight away. If the person who invited you
          removes you, your data is deleted the same way.
        </p>
      </Section>

      <Section title="Not advice">
        <p>
          Sunday explains and shows; it doesn&apos;t tell you what to buy or sell, and it doesn&apos;t predict prices.
        </p>
      </Section>

      <p className="text-sm">
        <Link href="/login" className="underline">
          Back to Sunday
        </Link>
      </p>
    </main>
  );
}
