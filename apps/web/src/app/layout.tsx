import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { GlossaryProvider } from "@/components/glossary";
import { SiteNav } from "@/components/site-nav";
import { signedIn } from "@/lib/auth";

import { Suspense } from "react";

import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Sunday Portfolio",
  description: "Learn finance through your own money.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-sans">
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
      <button type="submit" className="text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
        Sign out
      </button>
    </form>
  );
}
