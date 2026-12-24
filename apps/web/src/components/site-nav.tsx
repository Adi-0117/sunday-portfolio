"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useRef } from "react";

import { HOTEL } from "@/hotel/flag";
import { SheetLink } from "@/hotel/sheet-link";

type Item = { href: string; label: string; icon: keyof typeof ICONS };

const LINKS: Item[] = [
  { href: "/today", label: "Today", icon: "sun" },
  { href: "/portfolio", label: "Portfolio", icon: "pie" },
  { href: "/news", label: "News", icon: "news" },
  { href: "/companies", label: "Companies", icon: "building" },
  { href: "/ask", label: "Ask", icon: "chat" },
  { href: "/what-if", label: "What if", icon: "branch" },
  { href: "/learn", label: "Learn", icon: "book" },
  { href: "/quiz", label: "Quiz", icon: "spark" },
];
// On phones the bottom bar holds four; the rest sit behind "More".
const TABS = ["/today", "/portfolio", "/news", "/ask"];

const isActive = (href: string, path: string | null) =>
  path !== null &&
  (path.startsWith(href) ||
    (href === "/companies" && path.startsWith("/company/")) ||
    (href === "/news" && path.startsWith("/story/")));

/* Line icons, drawn for this app (24px grid, 1.6 stroke, currentColor). */
const ICONS = {
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" /></>,
  pie: <><path d="M12 3a9 9 0 1 0 9 9h-9z" /><path d="M15 3.5A9 9 0 0 1 20.5 9H15z" /></>,
  news: <><rect x="3.5" y="4.5" width="13" height="15" rx="2" /><path d="M16.5 8.5h2a2 2 0 0 1 2 2v7a2 2 0 0 1-4 0M7 9h6M7 12.5h6M7 16h4" /></>,
  building: <><path d="M4 20.5V8l6-3.5V20.5M10 20.5V9.5l10 3v8M2.5 20.5h19" /><path d="M7 10v.01M7 13.5v.01M7 17v.01M14 14.5v.01M17 15.5v.01" /></>,
  chat: <><path d="M20.5 11.5a7.5 7 0 0 1-10.9 6.3L4 19.5l1.6-4.3a7.5 7 0 1 1 14.9-3.7z" /></>,
  branch: <><circle cx="6" cy="5.5" r="2" /><circle cx="6" cy="18.5" r="2" /><circle cx="18" cy="8.5" r="2" /><path d="M6 7.5v9M18 10.5c0 4-6 3-11 6.5" /></>,
  book: <><path d="M4 5.5A2 2 0 0 1 6 3.5h13.5v14H6a2 2 0 0 0-2 2z" /><path d="M4 19.5a2 2 0 0 0 2 2h13.5v-4" /></>,
  spark: <><path d="M12 3.5l1.8 5 5 1.8-5 1.8-1.8 5-1.8-5-5-1.8 5-1.8zM18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" /></>,
  more: <><circle cx="5.5" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="18.5" cy="12" r="1.2" /></>,
};

function Icon({ name, className = "size-5" }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      {ICONS[name]}
    </svg>
  );
}

/** The wordmark: SUNDAY in spaced display capitals, lit like late sun. */
function Wordmark() {
  return (
    <Link href={HOTEL ? "/home" : "/today"} className="wordmark" aria-label="Sunday, home">
      SUNDAY
    </Link>
  );
}

function DesktopLinks({ path }: { path: string | null }) {
  return (
    <ul className="flex items-center gap-1.5 text-[0.84rem] lg:gap-3">
      {LINKS.map((l) => {
        const active = isActive(l.href, path);
        return (
          <li key={l.href}>
            <Link
              href={l.href}
              aria-current={active ? "page" : undefined}
              className={`block rounded-full px-3.5 py-1.5 transition-colors ${
                active
                  ? "bg-[var(--accent)] font-medium text-[var(--on-accent)]"
                  : "text-[var(--text-secondary)] hover:bg-white/5 hover:text-[var(--text-primary)]"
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

function MobileTabs({ path, right }: { path: string | null; right?: React.ReactNode }) {
  const sheet = useRef<HTMLDivElement>(null);
  const close = () => sheet.current?.hidePopover();
  const extra = LINKS.filter((l) => !TABS.includes(l.href));
  const extraActive = extra.some((l) => isActive(l.href, path));
  return (
    <>
      <nav aria-label="Main" className="tabbar md:hidden">
        <ul className="grid grid-cols-5">
          {LINKS.filter((l) => TABS.includes(l.href)).map((l) => {
            const active = isActive(l.href, path);
            return (
              <li key={l.href}>
                <Link href={l.href} aria-current={active ? "page" : undefined} className="tab" data-active={active}>
                  <Icon name={l.icon} />
                  <span>{l.label}</span>
                </Link>
              </li>
            );
          })}
          <li>
            <button type="button" popoverTarget="more-sheet" className="tab" data-active={extraActive}>
              <Icon name="more" />
              <span>More</span>
            </button>
          </li>
        </ul>
      </nav>
      <div id="more-sheet" popover="auto" ref={sheet} className="sheet md:hidden">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
        <ul className="grid grid-cols-2 gap-2">
          {extra.map((l) => (
            <li key={l.href}>
              <Link
                href={l.href}
                onClick={close}
                aria-current={isActive(l.href, path) ? "page" : undefined}
                className="sheet-link"
              >
                <Icon name={l.icon} className="size-5 text-[var(--accent)]" />
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
        {right && <div className="mt-4 flex justify-center border-t border-[var(--border)] pt-4">{right}</div>}
      </div>
    </>
  );
}

/** The hotel's one menu, on Home and on every reading page. */
function RoomMenu({ path, right }: { path: string | null; right?: React.ReactNode }) {
  const menu = useRef<HTMLDivElement>(null);
  return (
    <div
      id="home-menu"
      popover="auto"
      ref={menu}
      className="home-menu"
      // The bar stays between reading pages, so choosing a page has to put the menu away.
      onClick={(e) => (e.target as Element).closest("a") && menu.current?.hidePopover()}
    >
      <nav aria-label="Main">
        <ul>
          {LINKS.map((l) => (
            <li key={l.href}>
              <Link href={l.href} aria-current={isActive(l.href, path) ? "page" : undefined} className="home-menu-link">
                <Icon name={l.icon} />
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {right && <div className="home-menu-account">{right}</div>}
    </div>
  );
}

/** Home keeps the window clear: the mark, and everything else behind one labelled Menu. */
function HomeBar({ right }: { right?: React.ReactNode }) {
  return (
    <header className="home-bar">
      <Wordmark />
      <button type="button" popoverTarget="home-menu" className="hotel-viewtoggle">
        Menu
      </button>
      <RoomMenu path="/home" right={right} />
    </header>
  );
}

const ELSEWHERE: Record<string, string> = {
  "/account": "Your data",
  "/people": "People",
  "/privacy": "Privacy",
  "/welcome": "Before you start",
  "/login": "Sign in",
};

/** Every other hotel page: the mark, the way back to Home, where you are, and the same Menu. */
function RoomBar({ path, right }: { path: string | null; right?: React.ReactNode }) {
  // Leaving the full Portfolio puts the sheet back in its folder.
  const HomeLink = path === "/portfolio" ? SheetLink : Link;
  const here = LINKS.find((l) => isActive(l.href, path))?.label ?? ELSEWHERE[path ?? ""];
  return (
    <header className="room-bar">
      <Wordmark />
      <HomeLink href="/home" className="room-home">
        Home
      </HomeLink>
      {here && <span className="room-here">{here}</span>}
      {path !== "/login" && (
        <>
          <button type="button" popoverTarget="home-menu" className="room-menu-button">
            Menu
          </button>
          <RoomMenu path={path} right={right} />
        </>
      )}
    </header>
  );
}

function Bars({ path, right }: { path: string | null; right?: React.ReactNode }) {
  if (HOTEL) return path === "/home" ? <HomeBar right={right} /> : <RoomBar path={path} right={right} />;
  // Signed out there is nowhere to go yet: the sign-in page shows only the mark.
  if (path === "/login") {
    return (
      <header className="topbar">
        <div className="topbar-inner">
          <Wordmark />
        </div>
      </header>
    );
  }
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Wordmark />
          <nav aria-label="Main" className="hidden md:block">
            <DesktopLinks path={path} />
          </nav>
          {right && <div className="topbar-right hidden md:block">{right}</div>}
        </div>
      </header>
      <MobileTabs path={path} right={right} />
    </>
  );
}

function ActiveBars({ right }: { right?: React.ReactNode }) {
  return <Bars path={usePathname()} right={right} />;
}

/** The bars are static; only the "you are here" highlight depends on the URL, so it streams. */
export function SiteNav({ right }: { right?: React.ReactNode }) {
  return (
    <Suspense fallback={<Bars path={null} right={right} />}>
      <ActiveBars right={right} />
    </Suspense>
  );
}
