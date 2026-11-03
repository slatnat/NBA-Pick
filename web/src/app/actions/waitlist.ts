"use server";

import { publicClient } from "@/lib/supabase/public";

export type WaitlistState =
  | { status: "idle" }
  | { status: "ok"; message: string }
  | { status: "error"; message: string };

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export async function joinWaitlist(_prev: WaitlistState, form: FormData): Promise<WaitlistState> {
  const email = String(form.get("email") ?? "").trim();
  const source = String(form.get("source") ?? "landing").slice(0, 40);

  if (!email || email.length > 254 || !EMAIL.test(email)) {
    return { status: "error", message: "That email doesn't look right. Check it and try again." };
  }

  try {
    // No .select(): visitors can add a row but are never allowed to read the list.
    const { error } = await publicClient().from("waitlist").insert({ email, source });
    if (error) {
      if (error.code === "23505") return { status: "ok", message: "You're already on the list. We'll email you at launch." };
      if (error.code === "23514") return { status: "error", message: "That email doesn't look right. Check it and try again." };
      console.error("waitlist insert failed", error);
      return { status: "error", message: "Something went wrong on our end. Try again in a minute." };
    }
    return { status: "ok", message: "You're in. We'll email you the day LineDrift opens." };
  } catch (e) {
    console.error("waitlist insert threw", e);
    return { status: "error", message: "Something went wrong on our end. Try again in a minute." };
  }
}
