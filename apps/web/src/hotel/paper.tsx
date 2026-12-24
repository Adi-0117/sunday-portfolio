import Link from "next/link";

// The small printed parts that pages share: the newspaper's masthead and the notebook's tabs.

const editionDate = new Intl.DateTimeFormat("en-IN", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});

function Tabs({ label, className, tabs, current }: { label: string; className: string; tabs: [string, string][]; current?: string }) {
  return (
    <nav aria-label={label} className={className}>
      {tabs.map(([href, name]) => (
        <Link key={href} href={href} aria-current={href === current ? "page" : undefined}>
          {name}
        </Link>
      ))}
    </nav>
  );
}

/** Today and News are two sections of one paper. `now` is missing only while the page loads. */
export function PaperMasthead({ section, now }: { section: "/today" | "/news"; now?: Date }) {
  return (
    <div className="paper-masthead">
      <p className="paper-name">The Sunday Edition</p>
      <p className="paper-date">{now ? <time dateTime={now.toISOString()}>{editionDate.format(now)}</time> : "\u00a0"}</p>
      <Tabs label="Sections" className="paper-sections" current={section} tabs={[["/today", "Today"], ["/news", "News"]]} />
    </div>
  );
}

/** Lessons and the quiz are two pages of one notebook. */
export function NotebookTabs({ page }: { page: "/learn" | "/quiz" }) {
  return <Tabs label="Notebook" className="notebook-tabs" current={page} tabs={[["/learn", "Learn"], ["/quiz", "Quiz"]]} />;
}
