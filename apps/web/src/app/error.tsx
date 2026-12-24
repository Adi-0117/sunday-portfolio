"use client";

import Link from "next/link";

/** A page that couldn't load. The bar and Menu stay, so every other page is still one step away. */
export default function PageError({ retry }: { error: Error; retry: () => void }) {
  return (
    <main data-page="message" className="mx-auto w-full max-w-2xl px-5 py-16 sm:px-8">
      <h1>This page couldn&apos;t load</h1>
      <p role="alert" className="lede mt-4">
        Nothing you&apos;ve saved is affected. Try again in a moment.
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={() => retry()}
          className="min-h-11 rounded-full bg-[var(--accent)] px-5 text-sm font-medium text-[var(--on-accent)]"
        >
          Try again
        </button>
        <Link href="/" className="underline">
          Go to Home
        </Link>
      </div>
    </main>
  );
}
