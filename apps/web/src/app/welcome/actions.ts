"use server";

// Reachable by any POST: requireUser checks the login and the invite first.

import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth";
import { recordConsent } from "@/lib/users";

export async function agree() {
  const user = await requireUser();
  await recordConsent(user.id);
  redirect("/portfolio");
}
