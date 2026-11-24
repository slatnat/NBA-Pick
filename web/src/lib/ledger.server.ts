import "server-only";
import { createClient } from "@/lib/supabase/server";
import { positionGroup, slateRange, type DashboardParams, type LedgerRow, type Sport } from "@/lib/ledger";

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
    matchup_rank: null,
    matchup_n: null,
    matchup_grade: null,
    matchup_score: null,
    matchup_allowed: null,
    kalshi_bid: null,
    kalshi_ask: null,
    kalshi_volume: null,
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
/** Attach jersey numbers (one query for the whole page). Best effort. */
async function withJerseys(rows: LedgerRow[]): Promise<LedgerRow[]> {
  if (!rows.length) return rows;
  const supabase = await createClient();
  const bySport = new Map<Sport, LedgerRow[]>();
  for (const r of rows) bySport.set(r.sport, [...(bySport.get(r.sport) ?? []), r]);
  const found = new Map<string, string>();
  await Promise.all(
    [...bySport].map(async ([sport, rs]) => {
      const players = [...new Set(rs.map((r) => r.player))];
      const teams = [...new Set(rs.map((r) => r.player_team).filter((t): t is string => !!t))];
      const { data } = await supabase.rpc("player_jerseys", { p_sport: sport, p_players: players, p_teams: teams });
      for (const j of (data ?? []) as { player: string; jersey: string }[]) found.set(`${sport}|${j.player}`, j.jersey);
    }),
  );
  return rows.map((r) => ({ ...r, jersey: found.get(`${r.sport}|${r.player}`) ?? null }));
}

/**
 * Pro: what the card needs beyond the ledger row. League average/range for
 * each (position, stat) on the page and the opponent's sample size (for the
 * grade explanation), and each player's season / last-5 average and last 10
 * results for the stat (for "cleared this line N of 10"). Only games before
 * the slate count, so a past slate isn't graded against itself.
 * Best effort: a failure just shortens the card.
 */
async function withContext(rows: LedgerRow[], before: string): Promise<Map<string, Pick<LedgerRow, "grade_ctx" | "form">>> {
  const out = new Map<string, Pick<LedgerRow, "grade_ctx" | "form">>();
  if (!rows.length) return out;
  const supabase = await createClient();
  const sport = rows[0]!.sport;
  const stats = [...new Set(rows.map((r) => r.stat))];
  const gradedStats = [...new Set(rows.filter((r) => r.matchup_grade).map((r) => r.stat))];
  const [dvp, form] = await Promise.all([
    gradedStats.length
      ? supabase.from("defense_vs_position").select("defense,position,stat,allowed_pg,games").eq("sport", sport).in("stat", gradedStats).limit(5000)
      : Promise.resolve({ data: [] }),
    supabase.rpc("player_form", { p_sport: sport, p_players: [...new Set(rows.map((r) => r.player))], p_stats: stats, p_before: before }),
  ]);
  const agg = new Map<string, { sum: number; n: number; min: number; max: number }>();
  const games = new Map<string, number>();
  for (const d of (dvp.data ?? []) as { defense: string; position: string; stat: string; allowed_pg: number; games: number }[]) {
    const k = `${d.position}|${d.stat}`;
    const a = agg.get(k) ?? { sum: 0, n: 0, min: Infinity, max: -Infinity };
    a.sum += d.allowed_pg;
    a.n += 1;
    a.min = Math.min(a.min, d.allowed_pg);
    a.max = Math.max(a.max, d.allowed_pg);
    agg.set(k, a);
    games.set(`${d.defense}|${k}`, d.games);
  }
  type Form = { player: string; stat: string; games: number; season_avg: number; last5_avg: number | null; last10: number[] | null };
  const forms = new Map<string, NonNullable<LedgerRow["form"]>>();
  for (const f of (form.data ?? []) as Form[]) {
    forms.set(`${f.player}|${f.stat}`, { games: f.games, season_avg: f.season_avg, last5_avg: f.last5_avg, last10: f.last10 ?? [] });
  }
  for (const r of rows) {
    const g = positionGroup(r.sport, r.pos);
    const a = r.matchup_grade && g ? agg.get(`${g}|${r.stat}`) : undefined;
    out.set(rowKey(r), {
      grade_ctx: a ? { league_avg: a.sum / a.n, min: a.min, max: a.max, def_games: games.get(`${r.opponent}|${g}|${r.stat}`) ?? null } : null,
      form: forms.get(`${r.player}|${r.stat}`) ?? null,
    });
  }
  return out;
}

const rowKey = (r: LedgerRow) => `${r.fd_event_id}|${r.player}|${r.stat}`;

/** Every game in the view, with how many props FanDuel has posted for it. */
export async function fetchSlateGames(sport: Sport, date: string) {
  const supabase = await createClient();
  const { from, to } = slateRange(sport, date);
  const { data } = await supabase.rpc("slate_games", { p_sport: sport, p_from: from, p_to: to });
  return (data ?? []) as { espn_event_id: string; short_name: string; tip_utc: string; home_team: string; away_team: string; lines: number }[];
}

function args(sport: Sport, date: string) {
  const { from, to } = slateRange(sport, date);
  return { p_from: from, p_to: to, p_sport: sport };
}

export async function fetchLedger(p: DashboardParams, pro: boolean) {
  const supabase = await createClient();
  let query = supabase.rpc(source(pro), args(p.sport, p.date), { count: "exact" }).select("*");

  if (p.prop !== "all") query = query.eq("stat", p.prop);
  if (p.team !== "all") query = query.or(`away_team.eq.${p.team},home_team.eq.${p.team}`);
  if (pro && p.lean === "over") query = query.gt("fair_over", 0.5);
  if (pro && p.lean === "under") query = query.lt("fair_over", 0.5);
  if (p.q) query = query.ilike("player", `%${p.q.replace(/[%_,()]/g, "")}%`);

  const { data, error, count } = await query
    .order("tip_utc", { ascending: true })
    .order("game", { ascending: true })
    .order("player", { ascending: true })
    .range(0, p.limit - 1);

  if (error) throw new Error(`${source(pro)} failed: ${error.message}`);
  // Jerseys and the Pro context only need the rows, so fetch them together.
  const base = asRows(data);
  const [withJ, ctx] = await Promise.all([
    withJerseys(base),
    pro ? withContext(base, slateRange(p.sport, p.date).from) : Promise.resolve(null),
  ]);
  const rows = ctx ? withJ.map((r) => ({ ...r, ...ctx.get(rowKey(r)) })) : withJ;
  return { rows, total: count ?? 0 };
}

/**
 * Hot Seat inputs for the whole slate, ignoring the user's filters.
 *   movers = biggest absolute line moves (Free: top FREE_MOVERS, plus a count)
 *   plays  = largest model edges (Pro only; empty until a model writes to
 *            public.projections)
 */
export async function fetchHotSeat(sport: Sport, date: string, pro: boolean) {
  const supabase = await createClient();
  // One ledger call: every moved line, plus (Pro) every line with a model
  // edge. PostgREST can't sort by abs(), so rank here.
  const query = supabase.rpc(source(pro), args(sport, date)).select("*");
  const { data } = await (pro ? query.or("line_move.neq.0,edge.not.is.null") : query.neq("line_move", 0)).limit(3000);
  const all = asRows(data);

  const ranked = all.filter((r) => (r.line_move ?? 0) !== 0).sort((a, b) => Math.abs(b.line_move ?? 0) - Math.abs(a.line_move ?? 0));
  return {
    movers: await withJerseys(ranked.slice(0, pro ? 10 : FREE_MOVERS)),
    hiddenMovers: pro ? 0 : Math.max(0, ranked.length - FREE_MOVERS),
    plays: all
      .filter((r) => r.edge != null)
      .sort((a, b) => Math.abs(b.edge ?? 0) - Math.abs(a.edge ?? 0))
      .slice(0, 8),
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

/**
 * For an empty board: the most recent slate that had lines (to show its
 * results instead of a blank page) and the next scheduled one.
 */
export async function fetchSlateNeighbors(sport: Sport, date: string) {
  const supabase = await createClient();
  const dayBefore = new Date(`${date}T12:00:00Z`);
  dayBefore.setUTCDate(dayBefore.getUTCDate() - 1);
  const [last, next] = await Promise.all([
    supabase.rpc("last_slate_date", { p_sport: sport, p_before: dayBefore.toISOString().slice(0, 10) }),
    supabase.rpc("next_slate_date", { p_sport: sport, p_after: date }),
  ]);
  return { last: (last.data as string | null) ?? null, next: (next.data as string | null) ?? null };
}

export type InjuryRow = {
  out_player: string; out_team: string; status: string; status_since: string; detail: string | null;
  out_min_avg: number; out_games: number; missed_streak: number;
  teammate: string; teammate_pos: string | null; stat: string; fd_event_id: string; tip_utc: string;
  open_line: number | null; line_at_news: number | null; line_now: number | null;
  over_price: number | null; under_price: number | null;
  avg_with: number | null; avg_without: number | null; games_without: number;
};

/** Pro: regulars ruled Out/Doubtful tonight and their teammates' props. NBA only for now. */
export async function fetchInjuryWatch(sport: Sport, date: string, pro: boolean): Promise<InjuryRow[]> {
  if (!pro || sport !== "NBA") return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("injury_watch", { p_sport: sport, p_date: date });
  if (error) return [];
  return (data ?? []) as InjuryRow[];
}
