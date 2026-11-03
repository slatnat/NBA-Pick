import "server-only";
import { createClient } from "@/lib/supabase/server";
import { type DashboardParams, type LedgerRow } from "@/lib/ledger";

/** How many Hot Seat moves a Free member sees before the Pro lock. */
export const FREE_MOVERS = 3;

/**
 * Pro members read get_ledger() (everything). Free members read
 * get_ledger_free(), which the DATABASE limits to lines, movement and
 * results. Pro numbers are never sent to a free member's browser, so they
 * can't be dug out of the page source.
 */
function source(pro: boolean) {
  return pro ? "get_ledger" : "get_ledger_free";
}

/** Fill the Pro-only fields as null so free rows fit the same card. */
function asRows(data: unknown): LedgerRow[] {
  return ((data ?? []) as Partial<LedgerRow>[]).map((r) => ({
    espn_event_id: null,
    over_price: null,
    under_price: null,
    fair_over: null,
    hold: null,
    model: null,
    model_prob_over: null,
    edge: null,
    graded_line: null,
    ...r,
  })) as LedgerRow[];
}

/**
 * Filtering happens in the database, not the browser: a full slate is ~1,300
 * markets, so the URL's filters are applied by PostgREST and one page returns.
 */
export async function fetchLedger(p: DashboardParams, pro: boolean) {
  const supabase = await createClient();
  let query = supabase.rpc(source(pro), { p_from: p.date, p_to: p.date }, { count: "exact" }).select("*");

  if (p.prop !== "all") query = query.eq("stat", p.prop);
  if (p.team !== "all") query = query.or(`away_team.eq.${p.team},home_team.eq.${p.team}`);
  if (pro && p.lean === "over") query = query.gt("fair_over", 0.5);
  if (pro && p.lean === "under") query = query.lt("fair_over", 0.5);
  if (p.q) query = query.ilike("player", `%${p.q.replace(/[%_,()]/g, "")}%`);

  const { data, error, count } = await query
    .order("tip_utc", { ascending: true })
    .order("player", { ascending: true })
    .range(0, p.limit - 1);

  if (error) throw new Error(`${source(pro)} failed: ${error.message}`);
  return { rows: asRows(data), total: count ?? 0 };
}

/**
 * Hot Seat inputs for the whole slate, ignoring the user's filters.
 *   movers = biggest absolute line moves (Free: top FREE_MOVERS, plus a count)
 *   plays  = largest model edges (Pro only; empty until a model writes to
 *            public.projections)
 */
export async function fetchHotSeat(date: string, pro: boolean) {
  const supabase = await createClient();
  const ledger = (columns: string) => supabase.rpc(source(pro), { p_from: date, p_to: date }).select(columns);

  // PostgREST can't sort by abs(), so fetch every moved line and rank here.
  const [moves, plays, teams] = await Promise.all([
    ledger("*").neq("line_move", 0).limit(1000),
    pro ? supabase.rpc("get_ledger", { p_from: date, p_to: date }).select("*").not("edge", "is", null).limit(1000) : Promise.resolve({ data: [] }),
    ledger("away_team,home_team").limit(3000),
  ]);

  const ranked = asRows(moves.data).sort((a, b) => Math.abs(b.line_move ?? 0) - Math.abs(a.line_move ?? 0));
  const teamSet = new Set<string>();
  for (const r of (teams.data ?? []) as unknown as Pick<LedgerRow, "away_team" | "home_team">[]) {
    if (r.away_team) teamSet.add(r.away_team);
    if (r.home_team) teamSet.add(r.home_team);
  }

  return {
    movers: ranked.slice(0, pro ? 10 : FREE_MOVERS),
    hiddenMovers: pro ? 0 : Math.max(0, ranked.length - FREE_MOVERS),
    plays: asRows(plays.data)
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

/** Over/under counts by market from graded results. RLS: Pro only. */
export async function fetchHistory(): Promise<HistorySummary[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_history_summary", { p_from: null, p_to: null });
  if (error) throw new Error(`get_history_summary failed: ${error.message}`);
  return (data ?? []) as HistorySummary[];
}
