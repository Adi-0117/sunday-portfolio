import assert from "node:assert/strict";
import { test } from "node:test";

import { GLOSSARY } from "./glossary.ts";
import { dayOf, shortDefinition, streak, termOfDay, termQuestion, termQuestions, weekOf } from "./habit.ts";

test("days are India dates", () => {
  // 20:00 UTC on Dec 9 is 01:30 on Dec 10 in India.
  assert.equal(dayOf(new Date("2026-12-09T20:00:00Z")), "2026-12-10");
  assert.equal(dayOf(new Date("2026-12-09T10:00:00Z")), "2026-12-09");
});

test("week starts on Monday", () => {
  assert.equal(weekOf("2026-12-09"), "2026-12-07"); // Wednesday
  assert.equal(weekOf("2026-12-07"), "2026-12-07"); // Monday
  assert.equal(weekOf("2026-12-13"), "2026-12-07"); // Sunday
  assert.equal(weekOf("2027-01-01"), "2026-12-28"); // across a year
});

test("streak counts back from today, or from yesterday if today isn't done yet", () => {
  assert.deepEqual(streak([], "2026-12-09"), { count: 0, todayDone: false });
  assert.deepEqual(streak(["2026-12-07", "2026-12-08", "2026-12-09"], "2026-12-09"), { count: 3, todayDone: true });
  assert.deepEqual(streak(["2026-12-07", "2026-12-08"], "2026-12-09"), { count: 2, todayDone: false });
  // A missed day breaks it.
  assert.deepEqual(streak(["2026-12-05", "2026-12-06", "2026-12-08", "2026-12-09"], "2026-12-09"), {
    count: 2,
    todayDone: true,
  });
  assert.deepEqual(streak(["2026-12-06"], "2026-12-09"), { count: 0, todayDone: false });
  // Across a month end.
  assert.equal(streak(["2026-11-30", "2026-12-01"], "2026-12-01").count, 2);
});

test("term of the day is stable and prefers unlearned terms", () => {
  const a = termOfDay(GLOSSARY, "2026-12-09", new Set());
  assert.equal(termOfDay(GLOSSARY, "2026-12-09", new Set()).slug, a.slug);
  const allButOne = new Set(GLOSSARY.slice(1).map((t) => t.slug));
  assert.equal(termOfDay(GLOSSARY, "2026-12-09", allButOne).slug, GLOSSARY[0].slug);
  // Everything learned: still picks something.
  assert.ok(termOfDay(GLOSSARY, "2026-12-09", new Set(GLOSSARY.map((t) => t.slug))));
});

test("short definition is the first sentence", () => {
  assert.equal(shortDefinition("One thing. Then more."), "One thing.");
  assert.equal(shortDefinition("No full stop"), "No full stop");
  assert.equal(shortDefinition("It costs 0.5% a year. More."), "It costs 0.5% a year.");
});

test("term questions: four distinct options, the right one in place, stable per week", () => {
  for (const t of GLOSSARY) {
    const q = termQuestion(t, GLOSSARY, "2026-12-07");
    assert.equal(q.options.length, 4);
    assert.equal(new Set(q.options).size, 4, t.slug);
    assert.equal(q.options[q.answerIndex], shortDefinition(t.definition));
    assert.deepEqual(termQuestion(t, GLOSSARY, "2026-12-07"), q);
  }
  const slots = new Set(GLOSSARY.map((t) => termQuestion(t, GLOSSARY, "2026-12-07").answerIndex));
  assert.equal(slots.size, 4);
});

test("this week's term questions put learned words first", () => {
  const learned = new Set(["nav", "sip"]);
  const qs = termQuestions(GLOSSARY, "2026-12-07", learned, 5);
  assert.equal(qs.length, 5);
  assert.deepEqual(new Set(qs.slice(0, 2).map((q) => q.slug)), learned);
  assert.equal(new Set(qs.map((q) => q.slug)).size, 5);
});
