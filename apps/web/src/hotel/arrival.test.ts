import assert from "node:assert/strict";
import { test } from "node:test";

import { ARRIVAL, ARRIVAL_SCRIPT, seamFor } from "./arrival.ts";

type World = { path?: string; session?: Record<string, string>; local?: Record<string, string>; nav?: string; hidden?: boolean; still?: boolean; blocked?: boolean };
/** The inline script in a make-believe page. Returns what it left on <html>, and its storage. */
function load({ path = "/home", session = {}, local = {}, nav = "navigate", hidden = false, still = false, blocked = false }: World = {}) {
  const attrs: Record<string, string> = {};
  const root = {
    hasAttribute: (k: string) => k in attrs,
    setAttribute: (k: string, v: string) => void (attrs[k] = v),
    removeAttribute: (k: string) => void delete attrs[k],
  };
  const store = (o: Record<string, string>) => ({
    getItem: (k: string) => o[k] ?? null,
    setItem: (k: string, v: string) => {
      if (blocked) throw new Error("blocked");
      o[k] = v;
    },
  });
  const timers: (() => void)[] = [];
  const keys: ((e: unknown) => void)[] = [];
  const page: Record<string, unknown> = {
    document: { documentElement: root, hidden, activeElement: null, addEventListener: (n: string, f: never) => n === "keydown" && keys.push(f), removeEventListener() {} },
    sessionStorage: store(session),
    localStorage: store(local),
    location: { pathname: path },
    performance: { now: () => 0, getEntriesByType: () => [{ type: nav }] },
    matchMedia: () => ({ matches: still }),
    addEventListener() {},
    setTimeout: (f: () => void) => timers.push(f),
  };
  new Function(...Object.keys(page), ARRIVAL_SCRIPT)(...Object.values(page));
  return { attrs, session, local, timers, keys };
}

test("the first visit gets the full arrival, a later one the short one", () => {
  const first = load();
  assert.equal(first.attrs["data-arrival"], "first");
  assert.equal(load({ local: first.local }).attrs["data-arrival"], "again");
  assert.ok(ARRIVAL.first.hold + ARRIVAL.first.end + 400 <= 4100 && ARRIVAL.again.end <= 600);
});

test("refresh, back, other pages and quiet settings go straight to the room", () => {
  const { session, local } = load();
  assert.deepEqual(load({ session, local }).attrs, {}, "same session");
  assert.deepEqual(load({ nav: "reload" }).attrs, {});
  assert.deepEqual(load({ nav: "back_forward" }).attrs, {});
  assert.deepEqual(load({ still: true }).attrs, {}, "reduced motion");
  assert.deepEqual(load({ local: { "sunday-motion-paused": "1" } }).attrs, {});
  assert.deepEqual(load({ blocked: true }).attrs, {}, "no storage");
  const deep = load({ path: "/portfolio" });
  assert.deepEqual(deep.attrs, {});
  assert.deepEqual(load({ session: deep.session }).attrs, {}, "Home after another page");
});

test("a page opened in the background keeps its arrival for later", () => {
  const { attrs, session, local } = load({ hidden: true });
  assert.deepEqual([attrs, session, local], [{}, {}, {}]);
});

test("Escape ends it; slow pictures end it; a running one is left alone", () => {
  const a = load();
  a.keys[0]({ key: "Escape", preventDefault() {}, stopPropagation() {} });
  assert.ok(!("data-arrival" in a.attrs));
  const slow = load();
  slow.timers[0]();
  assert.ok(!("data-arrival" in slow.attrs));
  const running = load();
  running.attrs["data-arrival-on"] = "";
  running.timers[0]();
  assert.equal(running.attrs["data-arrival"], "first");
});

test("the curtains meet mid-window, or mid-screen when that is cropped away", () => {
  assert.equal(seamFor({ w: 1440, h: 900 }, { left: -32, w: 1600 }), 0.52);
  const phone = seamFor({ w: 422, h: 876 }, { left: -283, w: 1557 });
  assert.ok(Math.abs(phone - 0.317) < 0.01, String(phone));
});
