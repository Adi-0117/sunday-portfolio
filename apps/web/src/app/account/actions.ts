"use server";

// Deleting your own account. Reachable by any POST: requireUser checks the login and the
// invite, and the slug comes from the session, never from the form.

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { deleteData } from "@/lib/account";
import { requireUser } from "@/lib/auth";
import { SESSION_COOKIE } from "@/lib/session";
import { forget } from "@/lib/users";

export async function deleteMyAccount(form: FormData) {
  const user = await requireUser();
  if (user.isAdmin) redirect("/account");
  if (form.get("confirm") !== "DELETE") redirect("/account?confirm=1");
  await deleteData(user.slug);
  await forget(user.id);
  (await cookies()).delete({ name: SESSION_COOKIE, path: "/" });
  redirect("/login?deleted=1");
}
