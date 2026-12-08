"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/portfolio", label: "Portfolio" },
  { href: "/companies", label: "Companies" },
];

export function SiteNav() {
  const path = usePathname();
  return (
    <header className="border-b border-[var(--border)] bg-[var(--surface-1)]">
      <nav className="mx-auto flex w-full max-w-5xl items-center gap-6 px-5 py-3 sm:px-8">
        <Link href="/portfolio" className="text-sm font-semibold tracking-wide">
          SUNDAY
        </Link>
        <ul className="flex gap-1 text-sm">
          {LINKS.map((l) => {
            const active = path.startsWith(l.href);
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
      </nav>
    </header>
  );
}
