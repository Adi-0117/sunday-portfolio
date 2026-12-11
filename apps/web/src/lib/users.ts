import "server-only";

// Who may use Sunday, and whose portfolio they see. Invite-only: an admin adds an email;
// at that person's first sign-in their own empty portfolio is made. The first admin is
// AUTH_ALLOWED_EMAIL (Adi), whose portfolio is the existing "me". Only the Google email
// is stored.

import { randomBytes } from "node:crypto";

import { and, asc, eq, isNull } from "drizzle-orm";
import { cache } from "react";

import { db, schema } from "@/db";

import { mayEnter } from "./session";

const { users, portfolios } = schema;

export type SignedInUser = { id: number; email: string; isAdmin: boolean; slug: string };

const FIRST_ADMIN_SLUG = "me";
const newSlug = () => `p-${randomBytes(6).toString("hex")}`; // matches the worker's ^[a-z0-9-]{1,40}$

/** At sign-in. Makes the first admin and each person's portfolio on their first visit. Null = not invited. */
export async function enter(email: string, adminEmail: string): Promise<SignedInUser | null> {
  const [row] = await db.select().from(users).where(eq(users.email, email));
  const verdict = mayEnter(email, row, adminEmail);
  if (verdict === "no") return null;

  await db.transaction(async (tx) => {
    if (verdict === "first-admin") {
      await tx.insert(users).values({ email, isAdmin: true }).onConflictDoNothing();
    }
    const [u] = await tx.select().from(users).where(eq(users.email, email));
    let portfolioId = u.portfolioId;
    if (portfolioId == null) {
      const slug = email === adminEmail ? FIRST_ADMIN_SLUG : newSlug();
      await tx.insert(portfolios).values({ slug, name: "My portfolio" }).onConflictDoNothing();
      [{ id: portfolioId }] = await tx.select({ id: portfolios.id }).from(portfolios).where(eq(portfolios.slug, slug));
    }
    await tx.update(users).set({ portfolioId, lastSeenAt: new Date() }).where(eq(users.id, u.id));
  });
  return userFor(email);
}

/** The signed-in person, if still invited. Once per request. */
export const userFor = cache(async (email: string): Promise<SignedInUser | null> => {
  const [r] = await db
    .select({ id: users.id, email: users.email, isAdmin: users.isAdmin, slug: portfolios.slug })
    .from(users)
    .innerJoin(portfolios, eq(users.portfolioId, portfolios.id))
    .where(and(eq(users.email, email), isNull(users.revokedAt)));
  return r ?? null;
});

export type Person = {
  id: number;
  email: string;
  isAdmin: boolean;
  joined: boolean; // has signed in at least once
  lastSeenAt: Date | null;
  revokedAt: Date | null;
};

export async function listPeople(): Promise<Person[]> {
  const rows = await db.select().from(users).orderBy(asc(users.createdAt));
  return rows.map((u) => ({
    id: u.id,
    email: u.email,
    isAdmin: u.isAdmin,
    joined: u.portfolioId != null,
    lastSeenAt: u.lastSeenAt,
    revokedAt: u.revokedAt,
  }));
}

export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Add someone to the list (or let them back in). Returns false for a bad email. */
export async function invite(email: string, by: number): Promise<boolean> {
  const e = email.trim().toLowerCase();
  if (!EMAIL_RE.test(e) || e.length > 254) return false;
  await db
    .insert(users)
    .values({ email: e, invitedBy: by })
    .onConflictDoUpdate({ target: users.email, set: { revokedAt: null } });
  return true;
}

/** Stop someone signing in. Their portfolio stays (deleting data is a separate step). Admins can't be removed here. */
export async function revoke(id: number): Promise<void> {
  await db
    .update(users)
    .set({ revokedAt: new Date() })
    .where(and(eq(users.id, id), eq(users.isAdmin, false)));
}
