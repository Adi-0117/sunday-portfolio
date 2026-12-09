"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";

const LINKS = [
  { href: "/today", label: "Today" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/news", label: "News" },
  { href: "/companies", label: "Companies" },
  { href: "/ask", label: "Ask" },
  { href: "/what-if", label: "What if" },
  { href: "/learn", label: "Learn" },
  { href: "/quiz", label: "Quiz" },
];

const isActive = (href: string, path: string) =>
  path.startsWith(href) || (href === "/companies" && path.startsWith("/company/"));

function NavLinks({ path }: { path: string | null }) {
  return (
    <ul className="flex gap-1 text-sm">
      {LINKS.map((l) => {
        const active = path !== null && isActive(l.href, path);
        return (
          <li key={l.href}>
            <Link
              href={l.href}
              aria-current={active ? "page" : undefined}
              className={`rounded-md px-3 py-1.5 ${
                active
                  ? "bg-[var(--surface-2)] font-medium text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {l.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function ActiveNavLinks() {
  return <NavLinks path={usePathname()} />;
}

/** The bar is static; only the "you are here" highlight depends on the URL, so it streams. */
export function SiteNav({ right }: { right?: React.ReactNode }) {
  return (
    <header className="border-b border-[var(--border)] bg-[var(--surface-1)]">
      <nav className="mx-auto flex w-full max-w-5xl items-center gap-6 px-5 py-3 sm:px-8">
        <Link href="/portfolio" className="text-sm font-semibold tracking-wide">
          SUNDAY
        </Link>
        <Suspense fallback={<NavLinks path={null} />}>
          <ActiveNavLinks />
        </Suspense>
        {right && <div className="ml-auto">{right}</div>}
      </nav>
    </header>
  );
}
