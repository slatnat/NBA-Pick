import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Sport } from "@/lib/ledger";
import type { PlayerHit, Profile } from "@/lib/players";

/** Every rostered player whose name matches, both sports unless one is given. */
export async function searchPlayers(q: string, sport: Sport | null = null, limit = 12): Promise<PlayerHit[]> {
  if (q.trim().length < 2) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("search_players", { p_q: q, p_sport: sport, p_limit: limit });
  if (error) throw new Error(`search_players failed: ${error.message}`);
  return (data ?? []) as PlayerHit[];
}

export async function playerProfile(sport: Sport, espnId: string): Promise<Profile | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("player_profile", { p_sport: sport, p_espn_id: espnId });
  if (error) throw new Error(`player_profile failed: ${error.message}`);
  return (data as Profile | null) ?? null;
}

/** Card links carry a name (get_ledger has no ESPN id): resolve it, preferring the team. */
export async function resolvePlayer(sport: Sport, name: string, team: string | null): Promise<string | null> {
  const hits = await searchPlayers(name, sport, 10);
  const exact = hits.filter((h) => h.name.toLowerCase() === name.toLowerCase());
  const pool = exact.length ? exact : hits;
  return (pool.find((h) => team && h.team === team) ?? pool[0])?.espn_id ?? null;
}
