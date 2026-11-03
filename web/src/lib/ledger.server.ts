import "server-only";
import { createClient } from "@/lib/supabase/server";
import { type DashboardParams, type LedgerRow } from "@/lib/ledger";

/**
 * Filtering happens in the database, not the browser. A full slate is ~1,300
 * markets; sending all of them to render as cards would be slow, so the URL's
 * filters are applied to the get_ledger() result by PostgREST and only one
 * page comes back.
 */
export async function fetchLedger(p: DashboardParams) {
  const supabase = await createClient();

  let query = supabase
    .rpc("get_ledger", { p_from: p.date, p_to: p.date }, { count: "exact" })
    .select("*");

  if (p.prop !== "all") query = query.eq("stat", p.prop);
  if (p.team !== "all") query = query.or(`away_team.eq.${p.team},home_team.eq.${p.team}`);
  if (p.lean === "over") query = query.gt("fair_over", 0.5);
  if (p.lean === "under") query = query.lt("fair_over", 0.5);
  if (p.q) query = query.ilike("player", `%${p.q.replace(/[%_,()]/g, "")}%`);

  const { data, error, count } = await query
    .order("tip_utc", { ascending: true })
    .order("player", { ascending: true })
    .range(0, p.limit - 1);

  if (error) throw new Error(`get_ledger failed: ${error.message}`);
  return { rows: (data ?? []) as LedgerRow[], total: count ?? 0 };
}

/**
 * Hot Seat inputs for the whole slate, ignoring the user's filters:
 *   movers  = biggest absolute line moves since the first snapshot
 *   plays   = largest positive model edges (empty until a model writes
 *             to public.projections)
 */
export async function fetchHotSeat(date: string) {
  const supabase = await createClient();
  const ledger = (columns: string) => supabase.rpc("get_ledger", { p_from: date, p_to: date }).select(columns);

  // PostgREST can't sort by abs(), so fetch every moved line (a few hundred at
  // most on a full slate) and rank them here.
  const [moves, plays, teams] = await Promise.all([
    ledger("*").neq("line_move", 0).limit(1000),
    // edge > 0 favours the over, < 0 the under; rank by size either way.
    ledger("*").not("edge", "is", null).limit(1000),
    ledger("away_team,home_team").limit(3000),
  ]);

  const movers = ((moves.data ?? []) as unknown as LedgerRow[])
    .sort((a, b) => Math.abs(b.line_move ?? 0) - Math.abs(a.line_move ?? 0))
    .slice(0, 10);

  const teamSet = new Set<string>();
  for (const r of (teams.data ?? []) as unknown as Pick<LedgerRow, "away_team" | "home_team">[]) {
    if (r.away_team) teamSet.add(r.away_team);
    if (r.home_team) teamSet.add(r.home_team);
  }

  return {
    movers,
    plays: ((plays.data ?? []) as unknown as LedgerRow[])
      .sort((a, b) => Math.abs(b.edge ?? 0) - Math.abs(a.edge ?? 0))
      .slice(0, 8),
    teams: [...teamSet].sort(),
  };
}

export type HistorySummary = {
  stat: string;
  n: number;
  overs: number;
  unders: number;
  pushes: number;
};

/** Over/under counts by market from graded results (public.get_history_summary). */
export async function fetchHistory(): Promise<HistorySummary[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_history_summary", { p_from: null, p_to: null });
  if (error) throw new Error(`get_history_summary failed: ${error.message}`);
  return (data ?? []) as HistorySummary[];
}
