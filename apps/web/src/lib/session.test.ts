import assert from "node:assert/strict";
import { test } from "node:test";

import { guestView, openToGuests, authConfig, emailFromIdToken, isPublicPath, makeSession, mayEnter, readSession, safeNext, sessionEmail } from "./session.ts";

const SECRET = "s".repeat(40);
const cfg = { clientId: "id", clientSecret: "sec", secret: SECRET, adminEmail: "me@example.com" };

test("a session round-trips and expires", () => {
  const now = 1_800_000_000_000;
  const c = makeSession("12345", SECRET, now);
  assert.equal(readSession(c, SECRET, now + 1000), "12345");
  assert.equal(readSession(c, SECRET, now + 31 * 86_400_000), null);
});

test("tampered, re-signed or garbage cookies are refused", () => {
  const c = makeSession("12345", SECRET);
  const [payload, mac] = c.split(".");
  const forged = Buffer.from(JSON.stringify({ uid: "12345", exp: Date.now() + 1e12 })).toString("base64url");
  assert.equal(readSession(`${forged}.${mac}`, SECRET), null);
  assert.equal(readSession(`${payload}.${mac}x`, SECRET), null);
  assert.equal(readSession(c, "t".repeat(40)), null);
  for (const junk of [undefined, "", ".", "abc", "a.b.c", `${payload}.`]) assert.equal(readSession(junk, SECRET), null);
});

test("a session names whoever signed in; a forged one names nobody", () => {
  assert.equal(sessionEmail(makeSession("friend@example.com", SECRET), cfg), "friend@example.com");
  assert.equal(sessionEmail(makeSession("friend@example.com", "x".repeat(40)), cfg), null);
});

test("only invited, unrevoked people get in; the admin email starts the list", () => {
  const admin = "me@example.com";
  assert.equal(mayEnter("friend@example.com", { revokedAt: null }, admin), "yes");
  assert.equal(mayEnter("friend@example.com", { revokedAt: new Date() }, admin), "no");
  assert.equal(mayEnter("stranger@example.com", undefined, admin), "no");
  assert.equal(mayEnter(admin, undefined, admin), "first-admin");
  assert.equal(mayEnter(admin, { revokedAt: new Date() }, admin), "no");
});

test("login is off locally with nothing set, and refused on Vercel unless fully set", () => {
  assert.equal(authConfig({}).mode, "off");
  assert.equal(authConfig({ VERCEL: "1" }).mode, "misconfigured");
  assert.equal(authConfig({ AUTH_GOOGLE_ID: "x" }).mode, "misconfigured");
  const full = { AUTH_GOOGLE_ID: "a", AUTH_GOOGLE_SECRET: "b", AUTH_SECRET: SECRET, AUTH_ALLOWED_EMAIL: " Me@Example.com " };
  assert.equal(authConfig(full).mode, "on");
  assert.equal(authConfig({ ...full, VERCEL: "1" }).mode, "on");
  assert.equal(authConfig({ ...full, AUTH_SECRET: "short" }).mode, "misconfigured");
  assert.equal(authConfig({ ...full, AUTH_ALLOWED_EMAIL: "not-an-email" }).mode, "misconfigured");
  const on = authConfig(full);
  assert.ok(on.mode === "on" && on.config.adminEmail === "me@example.com");
});

const NOW = 1_800_000_000_000;
const jwt = (claims: object) =>
  ["e30", Buffer.from(JSON.stringify(claims)).toString("base64url"), "sig"].join(".");
const good = {
  iss: "https://accounts.google.com",
  aud: "id",
  exp: NOW / 1000 + 600,
  nonce: "n0nce",
  email: "Me@Example.com",
  email_verified: true,
};
const want = { clientId: "id", nonce: "n0nce" };

test("a Google ID token gives its email only when every claim checks out", () => {
  assert.equal(emailFromIdToken(jwt(good), want, NOW), "me@example.com");
  assert.equal(emailFromIdToken(jwt({ ...good, iss: "accounts.google.com" }), want, NOW), "me@example.com");
  const bad: object[] = [
    { ...good, iss: "https://evil.example" },
    { ...good, aud: "another-app" },
    { ...good, exp: NOW / 1000 - 1 },
    { ...good, nonce: "other" },
    { ...good, nonce: undefined },
    { ...good, email_verified: false },
    { ...good, email_verified: "true" },
    { ...good, email: undefined },
  ];
  for (const claims of bad) assert.equal(emailFromIdToken(jwt(claims), want, NOW), null, JSON.stringify(claims));
  assert.equal(emailFromIdToken(jwt(good), { clientId: "id", nonce: "" }, NOW), null);
  for (const junk of [undefined, "", "a.b", "a.b.c", "a.!!!.c"]) assert.equal(emailFromIdToken(junk, want, NOW), null);
});

test("after login, only go to paths on this site", () => {
  assert.equal(safeNext("/portfolio"), "/portfolio");
  assert.equal(safeNext("/story/INE040A01034?x=1"), "/story/INE040A01034?x=1");
  for (const bad of [null, undefined, "", "https://evil.example", "//evil.example", "/\\evil.example", "/api/auth/login"]) {
    assert.equal(safeNext(bad), "/today");
  }
});

test("guest view opens pages, never the API, and only when set to demo", () => {
  assert.ok(guestView({ SUNDAY_GUEST_VIEW: "demo" }));
  for (const v of [undefined, "", "me", "1", "true"]) assert.ok(!guestView({ SUNDAY_GUEST_VIEW: v }), String(v));
  for (const p of ["/", "/home", "/portfolio", "/company/X"]) {
    assert.ok(openToGuests(p, true), p);
    assert.ok(!openToGuests(p, false), p);
  }
  for (const p of ["/api", "/api/statement", "/api/ask-story", "/api/account/export"]) assert.ok(!openToGuests(p, true), p);
  assert.ok(openToGuests("/api/auth/login", false));
});

test("public paths are only the login page and the auth routes", () => {
  assert.ok(isPublicPath("/login"));
  assert.ok(isPublicPath("/api/auth/callback"));
  assert.ok(isPublicPath("/privacy"));
  assert.ok(!isPublicPath("/privacy/x"));
  assert.ok(isPublicPath("/hotel/arrival-836.webp")); // the sign-in page's picture
  assert.ok(!isPublicPath("/hotel/../portfolio.webp"));
  assert.ok(!isPublicPath("/hotel"));
  for (const p of ["/", "/portfolio", "/api/kite/login", "/login/x", "/api/authx", "/art/portfolio.webp"])
    assert.ok(!isPublicPath(p), p);
});
