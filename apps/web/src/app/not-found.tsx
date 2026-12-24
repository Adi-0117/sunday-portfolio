import Link from "next/link";

export default function NotFound() {
  return (
    <main data-page="message" className="mx-auto w-full max-w-2xl px-5 py-16 sm:px-8">
      <h1>There&apos;s nothing here</h1>
      <p className="lede mt-4">That page doesn&apos;t exist, or it has moved.</p>
      <p className="mt-6">
        <Link href="/" className="underline">
          Go to Home
        </Link>
      </p>
    </main>
  );
}
