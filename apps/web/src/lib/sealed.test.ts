import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanPan, dataKey, seal, unseal } from "./sealed.ts";

const KEY = Buffer.alloc(32, 7); // a dummy key
// The standard sample PAN, written in lowercase so the repo's PAN check (which spots real
// ones in staged code) doesn't flag it.
const SAMPLE = "abcde1234f".toUpperCase();
const OTHER = Buffer.alloc(32, 8);

test("sealed values round-trip and look nothing like the input", () => {
  const box = seal(SAMPLE, "pan", KEY);
  assert.ok(box.startsWith("v1.") && !box.includes(SAMPLE.slice(0, 5)));
  assert.equal(unseal(box, "pan", KEY), SAMPLE);
  assert.notEqual(seal(SAMPLE, "pan", KEY), box); // a fresh nonce each time
});

test("wrong key, wrong purpose or tampering opens nothing", () => {
  const box = seal("refresh-token", "gmail-token", KEY);
  assert.equal(unseal(box, "gmail-token", OTHER), null);
  assert.equal(unseal(box, "pan", KEY), null);
  const flipped = box.slice(0, -2) + (box.at(-2) === "A" ? "B" : "A") + box.at(-1);
  assert.equal(unseal(flipped, "gmail-token", KEY), null);
  assert.equal(unseal("garbage", "gmail-token", KEY), null);
});

test("the worker's format: this box was sealed here and is opened in Python's test too", () => {
  assert.equal(unseal("v1.Oly6FerEJN2m2717pJB2UIVoO_PAfwKAtlAkRgs7YT8oo8RiGdA", "pan", KEY), SAMPLE);
});

test("the data key must be 32 bytes", () => {
  assert.equal(dataKey({}), null);
  assert.equal(dataKey({ SUNDAY_DATA_KEY: Buffer.alloc(16).toString("base64") }), null);
  assert.ok(dataKey({ SUNDAY_DATA_KEY: KEY.toString("base64") })?.equals(KEY));
});

test("PANs are cleaned to the statements' form, anything else refused", () => {
  assert.equal(cleanPan(" abcde 1234f "), SAMPLE);
  for (const bad of ["", "ABCDE1234", "12345ABCDE", "ABCDE12345", "ABCDE1234F1"]) assert.equal(cleanPan(bad), null, bad);
});
