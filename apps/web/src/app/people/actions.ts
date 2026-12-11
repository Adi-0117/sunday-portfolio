"use server";

// Inviting and removing people. Server Functions are reachable by any POST, so each one
// checks that the caller is an admin first.

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { deleteData } from "@/lib/account";
import { requireAdmin } from "@/lib/auth";
import { invite, revoke } from "@/lib/users";

export async function invitePerson(form: FormData) {
  const admin = await requireAdmin();
  const email = form.get("email");
  if (typeof email !== "string" || !(await invite(email, admin.id))) redirect("/people?bad=1");
  redirect("/people");
}

export async function removePerson(form: FormData) {
  await requireAdmin();
  const id = Number(form.get("id"));
  if (Number.isInteger(id) && id > 0) {
    const slug = await revoke(id); // stops sign-in; null for admins and people who never signed in
    if (slug) await deleteData(slug); // their portfolio, Gmail access and questions go too
  }
  refresh();
}
