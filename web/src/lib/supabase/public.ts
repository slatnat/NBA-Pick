import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";

/**
 * Logged-out Supabase client (publishable key, no session). It can only do
 * what the database grants `anon`: call get_public_teaser() and add an email
 * to the waitlist. Every ledger table refuses it.
 */
export function publicClient() {
  return createClient(publicEnv.supabaseUrl(), publicEnv.supabaseAnonKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export type Teaser = {
  date: string;
  games: number;
  lines: number;
  updated: string | null;
  movers: { player: string; stat: string; team: string | null; line: number; open_line: number }[];
};

/** Tonight's counts and biggest moves. Returns null rather than throwing, so
 *  the landing page always renders even if the database is unreachable. */
export async function fetchTeaser(): Promise<Teaser | null> {
  try {
    const { data, error } = await publicClient().rpc("get_public_teaser");
    if (error || !data) return null;
    return data as Teaser;
  } catch {
    return null;
  }
}
