import Link from "next/link";

/**
 * The design principles as components (docs/DESIGN.md), so every page says things the same
 * way: a plain page title, one-word eyebrows, bold section headers with an action on the
 * right, sentence-case labels, icon + few-word meta lines, small coloured change chips.
 */

export function PageHeader({
  eyebrow,
  title,
  lede,
  aside,
  className = "mb-8",
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  lede?: React.ReactNode;
  aside?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={`flex flex-wrap items-end justify-between gap-4 ${className}`}>
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow mb-3">{eyebrow}</p>}
        <h1>{title}</h1>
        {lede && <p className="lede mt-3">{lede}</p>}
      </div>
      {aside}
    </header>
  );
}

export function SectionHeader({
  title,
  id,
  action,
  sub,
}: {
  title: React.ReactNode;
  id?: string;
  action?: { href: string; label: string };
  sub?: React.ReactNode;
}) {
  return (
    <div className="mb-4">
      <div className="section-head !mb-0">
        <h2 id={id}>{title}</h2>
        {action &&
          (action.href.startsWith("#") ? (
            <a href={action.href} className="section-action">
              {action.label}
            </a>
          ) : (
            <Link href={action.href} className="section-action">
              {action.label}
            </Link>
          ))}
      </div>
      {sub && <p className="label mt-1.5">{sub}</p>}
    </div>
  );
}

const ICONS = {
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  news: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <path d="M8 9h8M8 13h8M8 17h5" />
    </>
  ),
  book: (
    <>
      <path d="M5 4h10a4 4 0 0 1 4 4v12H9a4 4 0 0 1-4-4z" />
      <path d="M5 16a4 4 0 0 1 4-4h10" />
    </>
  ),
  calendar: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M4 10h16M9 3v4M15 3v4" />
    </>
  ),
};

export function Icon({ name, className = "size-[1.05em]" }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      {ICONS[name]}
    </svg>
  );
}

export function Meta({ icon, children, className = "" }: { icon?: keyof typeof ICONS; children: React.ReactNode; className?: string }) {
  return (
    <span className={`meta ${className}`}>
      {icon && <Icon name={icon} />}
      {children}
    </span>
  );
}

export function ChangeChip({ value, children }: { value: number; children: React.ReactNode }) {
  const tone = value > 0.00005 ? "up" : value < -0.00005 ? "down" : "flat";
  return (
    <span className="change-chip" data-tone={tone}>
      {children}
    </span>
  );
}
