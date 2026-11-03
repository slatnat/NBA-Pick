import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";

/**
 * Logged-out Supabase client (publishable key, no session). It can only do
 * what the database grants `anon`: call get_public_board() / get_public_teaser()
 * and add an email to the waitlist. Every ledger table refuses it.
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

export type BoardMover = {
  player: string;
  stat: string;
  team: string | null;
  color: string | null;
  jersey: string | null;
  opponent: string | null;
  line: number;
  open_line: number;
  move: number;
  tip_utc: string;
};

export type SportBoard = {
  live: boolean;          // true = the current view (NBA tonight, NFL this week) has lines
  from: string | null;    // dates the numbers below cover (last slate when not live)
  to: string | null;
  next: string | null;    // next scheduled slate date
  games: number;
  lines: number;
  updated: string | null; // last time the collector polled this sport
  movers: BoardMover[];
};

export type Board = {
  NBA: SportBoard;
  NFL: SportBoard;
  graded: { date: string | null; lines: number; overs: number; unders: number } | null;
  kalshi_matched: number;
  now: string;
};

/** Live home-page board for both sports. Null (not a throw) if the database
 *  is unreachable, so the page always renders. */
export async function fetchBoard(): Promise<Board | null> {
  try {
    const { data, error } = await publicClient().rpc("get_public_board");
    if (error || !data) return null;
    return data as Board;
  } catch {
    return null;
  }
}
