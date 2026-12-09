import type { Metadata } from "next";
import { Suspense } from "react";

export const metadata: Metadata = { title: "Sign in · Sunday" };

const ERRORS: Record<string, string> = {
  expired: "That sign-in link expired. Try again.",
  cancelled: "Sign-in was cancelled.",
  github: "GitHub didn't answer as expected. Try again.",
  "not-allowed": "This is a private app, and that GitHub account isn't the one it's for.",
};

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-5 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Sunday Portfolio</h1>
      <p className="mt-2 text-sm text-[var(--text-secondary)]">A private app. Sign in to see your money.</p>
      <Suspense fallback={<SignIn next="" />}>
        <LoginBody searchParams={searchParams} />
      </Suspense>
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
      <SignIn next={next} />
    </>
  );
}

function SignIn({ next }: { next: string }) {
  return (
    <a
      href={`/api/auth/login${next ? `?next=${encodeURIComponent(next)}` : ""}`}
      className="mt-6 inline-flex items-center justify-center rounded-md bg-[var(--text-primary)] px-4 py-2.5 text-sm font-medium text-[var(--surface-1)]"
    >
      Sign in with GitHub
    </a>
  );
}
