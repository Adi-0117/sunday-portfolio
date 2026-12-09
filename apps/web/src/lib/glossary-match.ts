// Find glossary terms inside a piece of text, so they can be underlined and tapped.
// Pure functions; shared by server and client.

import { GLOSSARY, type GlossaryTerm } from "./glossary.ts";

export type Segment = { text: string; slug?: string };

type Pattern = { re: RegExp; slug: string; len: number };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function compile(terms: GlossaryTerm[]): Pattern[] {
  const pats: Pattern[] = [];
  for (const t of terms) {
    for (const a of t.aliases) {
      // Letters/digits must not touch the match on either side ("SIP" not inside "GOSSIP").
      pats.push({ re: new RegExp(`(?<![\\w-])${escape(a).replace(/\s+/g, "\\s+")}(?![\\w-])`, "gi"), slug: t.slug, len: a.length });
    }
    for (const a of t.exact ?? []) {
      pats.push({ re: new RegExp(`(?<![\\w-])${escape(a)}(?![\\w-])`, "g"), slug: t.slug, len: a.length });
    }
  }
  return pats.sort((a, b) => b.len - a.len); // longest first: "net asset value" before "value"
}

let cached: Pattern[] | null = null;

/**
 * Split text into plain and term segments. Each term is marked at most once per text
 * (its first occurrence) so a paragraph doesn't turn into a sea of underlines.
 */
export function segment(text: string, terms: GlossaryTerm[] = GLOSSARY, skip: Set<string> = new Set()): Segment[] {
  const pats = terms === GLOSSARY ? (cached ??= compile(GLOSSARY)) : compile(terms);
  const hits: { start: number; end: number; slug: string }[] = [];
  const used = new Set(skip);
  for (const p of pats) {
    if (used.has(p.slug)) continue;
    p.re.lastIndex = 0;
    for (const m of text.matchAll(p.re)) {
      const start = m.index!;
      const end = start + m[0].length;
      if (hits.some((h) => start < h.end && h.start < end)) continue; // longer term already here
      hits.push({ start, end, slug: p.slug });
      used.add(p.slug);
      break;
    }
  }
  hits.sort((a, b) => a.start - b.start);
  const out: Segment[] = [];
  let pos = 0;
  for (const h of hits) {
    if (h.start > pos) out.push({ text: text.slice(pos, h.start) });
    out.push({ text: text.slice(h.start, h.end), slug: h.slug });
    pos = h.end;
  }
  if (pos < text.length) out.push({ text: text.slice(pos) });
  return out;
}

/** The glossary slug a free-form term (e.g. one an AI card suggested) corresponds to, if any. */
export function glossarySlugFor(term: string): string | undefined {
  const segs = segment(term);
  const hit = segs.find((s) => s.slug);
  // Only when the term is essentially the glossary entry, not a longer phrase containing it.
  return hit && hit.text.length >= term.trim().length * 0.6 ? hit.slug : undefined;
}
