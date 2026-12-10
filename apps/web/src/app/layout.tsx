import type { Metadata, Viewport } from "next";
import { Geist_Mono, Manrope } from "next/font/google";
import { Suspense } from "react";

import { Backdrop } from "@/components/backdrop";
import { GlossaryProvider } from "@/components/glossary";
import { SiteNav } from "@/components/site-nav";
import { signedIn } from "@/lib/auth";

import "./globals.css";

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
    <html lang="en" className={`${sans.variable} ${mono.variable} h-full antialiased`}>
      <body className="relative flex min-h-full flex-col font-sans">
        <Backdrop />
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

/** Shown only when the login is on and you're signed in. POST, so no link can sign you out. */
async function SignOut() {
  if (!(await signedIn())) return null;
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
