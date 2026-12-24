import type { Metadata } from "next";
import { Suspense } from "react";

export const metadata: Metadata = { title: "Sign in · Sunday" };

const ERRORS: Record<string, string> = {
  expired: "That sign-in link expired. Try again.",
  cancelled: "Sign-in was cancelled.",
  google: "Google didn't answer as expected. Try again.",
  "not-allowed": "Sunday is invite-only for now, and that Google account isn't on the list. Ask Adi for an invite.",
};

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main data-page="login" className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-5 py-16">
      <p className="eyebrow">Sunday Portfolio</p>
      <h1 className="mt-3">Welcome back</h1>
      <p className="lede mt-3">A private app. Sign in to see your money.</p>
      <Suspense fallback={<SignIn next="" />}>
        <LoginBody searchParams={searchParams} />
      </Suspense>
      <p className="mt-8 text-sm text-[var(--text-secondary)]">
        <a href="/privacy" className="underline">
          Privacy
        </a>
      </p>
    </main>
  );
}

async function LoginBody({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const q = await searchParams;
  const next = typeof q.next === "string" ? q.next : "";
  const error = typeof q.error === "string" ? ERRORS[q.error] : undefined;
  return (
    <>
      {error && (
        <p role="alert" className="mt-4 rounded-md border border-[var(--border)] p-3 text-sm text-[var(--tone-down)]">
          {error}
        </p>
      )}
      {q.deleted && (
        <p role="status" className="mt-4 rounded-md border border-[var(--border)] p-3 text-sm text-[var(--text-secondary)]">
          Your account and data have been deleted.
        </p>
      )}
      <SignIn next={next} />
    </>
  );
}

function SignIn({ next }: { next: string }) {
  return (
    <a
      href={`/api/auth/login${next ? `?next=${encodeURIComponent(next)}` : ""}`}
      className="mt-6 inline-flex items-center justify-center rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--on-accent)]"
    >
      Sign in with Google
    </a>
  );
}
