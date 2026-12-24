import type { Metadata, Viewport } from "next";
import { Geist_Mono, Manrope } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";

import { Backdrop } from "@/components/backdrop";
import { GlossaryProvider } from "@/components/glossary";
import { SiteNav } from "@/components/site-nav";
import { ARRIVAL_SCRIPT } from "@/hotel/arrival";
import { HOTEL } from "@/hotel/flag";
import { HotelShell } from "@/hotel/hotel-shell";
import { LAMP_SCRIPT } from "@/hotel/lamp";
import { currentUser, isGuest } from "@/lib/auth";

import "./globals.css";
import "@/hotel/shell.css";
import "@/hotel/visual/theme.css";
import "@/hotel/visual/home.css";
import "@/hotel/visual/arrival.css";
import "@/hotel/visual/finish.css";

// One typeface throughout: Manrope, a clean grotesk with even-width figures for money.
const sans = Manrope({ variable: "--font-manrope", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Sunday Portfolio",
  description: "Learn finance through your own money.",
};

export const viewport: Viewport = {
  themeColor: "#0b0910",
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The hotel's scripts mark <html> before React starts.
    <html lang="en" suppressHydrationWarning data-shell={HOTEL ? "hotel" : undefined} className={`${sans.variable} ${mono.variable} h-full antialiased`}>
      <body className="relative flex min-h-full flex-col font-sans">
        {HOTEL && <script dangerouslySetInnerHTML={{ __html: LAMP_SCRIPT + ARRIVAL_SCRIPT }} />}
        {HOTEL ? <HotelShell /> : <Backdrop />}
        <GlossaryProvider>
          <SiteNav
            right={
              <Suspense fallback={null}>
                <SignOut />
              </Suspense>
            }
          />
          {children}
        </GlossaryProvider>
      </body>
    </html>
  );
}

/** Shown only when the login is on: your links when signed in, "Sign in" for a guest. POST, so no link can sign you out. */
async function SignOut() {
  const user = await currentUser();
  if (!user) {
    if (!(await isGuest())) return null;
    return (
      <Link
        href="/login"
        className="rounded-full border border-[var(--border)] px-3.5 py-1.5 text-[0.84rem] text-[var(--text-secondary)] transition-colors hover:border-white/20 hover:text-[var(--text-primary)]"
      >
        Sign in
      </Link>
    );
  }
  return (
    <div className="flex items-center gap-2">
      {user.isAdmin && (
        <Link
          href="/people"
          className="rounded-full px-3 py-1.5 text-[0.84rem] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
        >
          People
        </Link>
      )}
      <Link
        href="/account"
        className="rounded-full px-3 py-1.5 text-[0.84rem] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
      >
        Your data
      </Link>
      <SignOutButton />
    </div>
  );
}

function SignOutButton() {
  return (
    <form action="/api/auth/logout" method="post">
      <button
        type="submit"
        className="rounded-full border border-[var(--border)] px-3.5 py-1.5 text-[0.84rem] text-[var(--text-secondary)] transition-colors hover:border-white/20 hover:text-[var(--text-primary)]"
      >
        Sign out
      </button>
    </form>
  );
}
