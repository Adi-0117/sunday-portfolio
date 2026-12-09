import assert from "node:assert/strict";
import { test } from "node:test";

import { GLOSSARY } from "./glossary.ts";
import { glossarySlugFor, segment } from "./glossary-match.ts";

const slugs = (text: string) => segment(text).filter((s) => s.slug).map((s) => s.slug);

test("finds terms, longest alias first, once per text", () => {
  assert.deepEqual(slugs("Your SIP buys units at the NAV. Another SIP next month."), ["sip", "units", "nav"]);
  assert.deepEqual(slugs("Its net asset value rose"), ["nav"]);
});

test("acronyms match exactly; ordinary words don't trigger them", () => {
  assert.deepEqual(slugs("gossip about the navy"), []); // not SIP, not NAV
  assert.deepEqual(slugs("nav and sip in lowercase"), []);
});

test("multi-word terms tolerate spacing and case; plain text is preserved", () => {
  const segs = segment("A Liquid   Fund parks cash.");
  assert.equal(segs.map((s) => s.text).join(""), "A Liquid   Fund parks cash.");
  assert.deepEqual(segs.filter((s) => s.slug).map((s) => s.slug), ["liquid_fund"]);
});

test("small-cap variants", () => {
  assert.deepEqual(slugs("smallcap and mid-cap stocks"), ["small_cap", "mid_cap"]);
});

test("every glossary entry has a definition and a way to be found", () => {
  for (const t of GLOSSARY) {
    assert.ok(t.definition.length > 20, t.slug);
    assert.ok(t.aliases.length + (t.exact?.length ?? 0) > 0, t.slug);
  }
  assert.equal(new Set(GLOSSARY.map((t) => t.slug)).size, GLOSSARY.length); // unique slugs
});

test("AI-suggested terms map to glossary entries only when they really are the entry", () => {
  assert.equal(glossarySlugFor("Market capitalisation"), "market_cap");
  assert.equal(glossarySlugFor("QIP"), "qip");
  assert.equal(glossarySlugFor("executive"), undefined);
  assert.equal(glossarySlugFor("Systemically important bank status"), undefined);
});
