"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";

export type AuthState = { status: "idle" } | { status: "error"; message: string } | { status: "check-email"; email: string };

/** Only allow redirects to our own pages, never to another site. */
function safeNext(raw: FormDataEntryValue | null): string {
  const v = typeof raw === "string" ? raw : "";
  return v.startsWith("/") && !v.startsWith("//") ? v : "/dashboard";
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export async function signUp(_prev: AuthState, form: FormData): Promise<AuthState> {
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const next = safeNext(form.get("next"));

  if (!EMAIL.test(email)) return { status: "error", message: "Enter a valid email address." };
  if (password.length < 8) return { status: "error", message: "Use a password of at least 8 characters." };
  if (form.get("age") !== "on") return { status: "error", message: "You need to confirm you're 21 or older and accept the Terms." };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: name },
      emailRedirectTo: `${publicEnv.siteUrl()}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });

  if (error) {
    return { status: "error", message: error.message.includes("registered") ? "That email already has an account. Log in instead." : error.message };
  }
  // With email confirmation on (Supabase's default), there's no session yet.
  if (!data.session) return { status: "check-email", email };
  redirect(next);
}

export async function signIn(_prev: AuthState, form: FormData): Promise<AuthState> {
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const next = safeNext(form.get("next"));

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.message.toLowerCase().includes("confirm")) {
      return { status: "error", message: "Confirm your email first. Check your inbox for the link we sent." };
    }
    return { status: "error", message: "That email and password don't match. Try again." };
  }
  redirect(next);
}

export async function sendMagicLink(_prev: AuthState, form: FormData): Promise<AuthState> {
  const email = String(form.get("email") ?? "").trim();
  const next = safeNext(form.get("next"));
  if (!EMAIL.test(email)) return { status: "error", message: "Enter your email above first." };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: `${publicEnv.siteUrl()}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  // Same message whether or not the account exists, so the form can't be used
  // to find out who has an account.
  if (error && !error.message.toLowerCase().includes("signups not allowed")) {
    return { status: "error", message: "Couldn't send the link. Try again in a minute." };
  }
  return { status: "check-email", email };
}
