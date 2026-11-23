/**
 * Ledger types, URL filter parsing and number formatting. No server imports,
 * so client components can use the types and formatters too.
 */

export const SPORTS = ["NBA", "NFL"] as const;
export type Sport = (typeof SPORTS)[number];

/** One row of public.get_ledger(p_from, p_to, p_sport). See the migrations for meanings. */
export type LedgerRow = {
  sport: Sport;
  slate_date: string;
  tip_utc: string;
  espn_event_id: string | null;
  fd_event_id: string;
  game: string | null;
  away_team: string | null;
  home_team: string | null;
  player: string;
  player_team: string | null;
  pos: string | null;
  team_color: string | null;
  opponent: string | null;
  /** Filled in by ledger.server (players table), not by get_ledger. */
  jersey?: string | null;
  /** Pro only, filled in by ledger.server for the grade explanation. */
  grade_ctx?: { league_avg: number; min: number; max: number; def_games: number | null } | null;
  form?: { games: number; season_avg: number; last5_avg: number | null; last10: number[] } | null;
  stat: Stat;
  line: number;
  over_price: number | null;
  under_price: number | null;
  open_line: number | null;
  line_move: number | null;
  polls: number;
  last_seen: string;
  fair_over: number | null;
  hold: number | null;
  model: string | null;
  model_prob_over: number | null;
  edge: number | null;
  matchup_rank: number | null;
  matchup_n: number | null;
  matchup_grade: Grade | null;
  matchup_score: number | null;
  matchup_allowed: number | null;
  kalshi_bid: number | null;
  kalshi_ask: number | null;
  kalshi_volume: number | null;
  graded_line: number | null;
  actual: number | null;
  result: "over" | "under" | "push" | null;
};

export const STATS = [
  "pts", "reb", "ast", "threes", "pra", "pa", "pr", "ra", "blk", "stl",
  "pass_yds", "pass_tds", "pass_att", "pass_comp", "rush_yds", "rush_att",
  "rec_yds", "rec", "rush_rec_yds", "anytime_td",
] as const;
export type Stat = (typeof STATS)[number];

export const STAT_LABEL: Record<Stat, string> = {
  pts: "Points",
  reb: "Rebounds",
  ast: "Assists",
  threes: "Threes",
  pra: "Pts+Reb+Ast",
  pa: "Pts+Ast",
  pr: "Pts+Reb",
  ra: "Reb+Ast",
  blk: "Blocks",
  stl: "Steals",
  pass_yds: "Passing Yds",
  pass_tds: "Passing TDs",
  pass_att: "Pass Attempts",
  pass_comp: "Completions",
  rush_yds: "Rushing Yds",
  rush_att: "Rush Attempts",
  rec_yds: "Receiving Yds",
  rec: "Receptions",
  rush_rec_yds: "Rush+Rec Yds",
  anytime_td: "Anytime TD",
};

/** Which stats belong to which sport (for validating the URL). */
export const SPORT_STATS: Record<Sport, readonly Stat[]> = {
  NBA: ["pts", "reb", "ast", "threes", "pra", "pa", "pr", "ra", "blk", "stl"],
  NFL: ["pass_yds", "pass_tds", "pass_att", "pass_comp", "rush_yds", "rush_att", "rec_yds", "rec", "rush_rec_yds", "anytime_td"],
};

/** The chips shown in the filter bar, in order. */
export const PROP_CHIPS: Record<Sport, { value: Stat | "all"; label: string }[]> = {
  NBA: [
    { value: "all", label: "All Props" },
    { value: "pts", label: "Points" },
    { value: "reb", label: "Rebounds" },
    { value: "ast", label: "Assists" },
    { value: "pra", label: "PRA" },
    { value: "threes", label: "Threes" },
  ],
  NFL: [
    { value: "all", label: "All Props" },
    { value: "pass_yds", label: "Passing Yds" },
    { value: "rush_yds", label: "Rushing Yds" },
    { value: "rec_yds", label: "Receiving Yds" },
    { value: "rec", label: "Receptions" },
    { value: "anytime_td", label: "Anytime TD" },
  ],
};

export type Grade = "A+" | "A" | "B" | "C" | "D" | "F";

/** Position group names, as the matchup rankings use them. */
export const POSITION_GROUP_LABEL: Record<string, string> = {
  G: "guards", F: "forwards", C: "centers",
  QB: "quarterbacks", RB: "running backs", WR: "receivers", TE: "tight ends",
};

export function positionGroup(sport: Sport, pos: string | null): string | null {
  if (!pos) return null;
  const p = pos.toUpperCase();
  if (sport === "NBA") {
    if (p === "SF") return "F";
    if (p.startsWith("G") || p === "PG" || p === "SG") return "G";
    if (p.startsWith("F")) return "F";
    if (p.startsWith("C")) return "C";
    return null;
  }
  if (p === "FB") return "RB";
  return ["QB", "RB", "WR", "TE"].includes(p) ? p : null;
}

/**
 * Kalshi is shown only when its book is tight enough to mean something:
 * both sides quoted and no more than this far apart (in dollars, i.e.
 * probability). A 3c / 18c book says nothing about the true price.
 */
export const KALSHI_MAX_SPREAD = 0.06;

export function kalshiMid(r: Pick<LedgerRow, "kalshi_bid" | "kalshi_ask">): number | null {
  if (r.kalshi_bid == null || r.kalshi_ask == null) return null;
  if (r.kalshi_ask - r.kalshi_bid > KALSHI_MAX_SPREAD) return null;
  return (r.kalshi_bid + r.kalshi_ask) / 2;
}

/**
 * A model edge is only called "value" at or above this many percentage points
 * over the book's fair probability. Below it, the card shows the number but no
 * glow, because small gaps are well inside a model's own error.
 */
export const EDGE_HIGHLIGHT_PP = 3;

export const PAGE_SIZE = 150;

// ---------------------------------------------------------------------------
// URL state. Every filter lives in the query string, so a view can be shared,
// bookmarked, and survives refresh.
// ---------------------------------------------------------------------------

export type Mode = "today" | "history";
export type Lean = "all" | "over" | "under";

export type DashboardParams = {
  sport: Sport;
  mode: Mode;
  date: string; // YYYY-MM-DD, US Eastern slate date
  team: string; // ESPN abbreviation or "all"
  prop: Stat | "all";
  lean: Lean;
  q: string;
  prices: boolean;
  limit: number;
};

type RawParams = Record<string, string | string[] | undefined>;

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/** Today's slate date: the US Eastern calendar date. */
export function todaySlate(now = new Date()): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now);
}

/** YYYY-MM-DD plus n days. */
export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Date range one dashboard view covers. NBA: one night. NFL: the coming
 * seven days, since a football week spans Thursday to Monday and lines go up
 * days ahead.
 */
export function slateRange(sport: Sport, date: string): { from: string; to: string } {
  return sport === "NFL" ? { from: date, to: addDays(date, 6) } : { from: date, to: date };
}

function teamParam(v: string | undefined): string {
  const t = (v ?? "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
  return !t || t === "ALL" ? "all" : t;
}

export function parseParams(raw: RawParams): DashboardParams {
  const date = one(raw.date);
  const prop = one(raw.prop);
  const lean = one(raw.lean);
  const limit = Number(one(raw.limit));
  const sport: Sport = one(raw.sport)?.toUpperCase() === "NFL" ? "NFL" : "NBA";
  return {
    sport,
    mode: one(raw.mode) === "history" ? "history" : "today",
    date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todaySlate(),
    // "all" (or nothing) means no team filter. Upper-casing first turned the
    // default into "ALL", which filtered every page down to zero rows.
    team: teamParam(one(raw.team)),
    prop: SPORT_STATS[sport].includes(prop as Stat) ? (prop as Stat) : "all",
    lean: lean === "over" || lean === "under" ? lean : "all",
    q: (one(raw.q) ?? "").slice(0, 60),
    prices: one(raw.prices) !== "0",
    limit: Number.isFinite(limit) && limit > 0 ? Math.min(limit, 600) : PAGE_SIZE,
  };
}

// ---------------------------------------------------------------------------
// Formatting. Intl everywhere, never hand-built strings.
// ---------------------------------------------------------------------------

const pctFmt = new Intl.NumberFormat("en-US", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
const lineFmt = new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const signedFmt = new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" });
const tipFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
const kickFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "2-digit" });
const slateFmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

export const fmt = {
  pct: (x: number) => pctFmt.format(x),
  line: (x: number) => lineFmt.format(x),
  signed: (x: number) => signedFmt.format(x),
  /** Percentage points, e.g. 0.041 -> "+4.1%" */
  edge: (x: number) => `${signedFmt.format(x * 100)}%`,
  tip: (iso: string) => `${tipFmt.format(new Date(iso))} ET`,
  /** Day + time, for NFL where a view spans the week. */
  kick: (iso: string) => `${kickFmt.format(new Date(iso))} ET`,
  slate: (ymd: string) => slateFmt.format(new Date(`${ymd}T12:00:00Z`)),
  /** Decimal odds -> American. U+2212 minus so it lines up with "+" in mono. */
  american: (d: number) => (d >= 2 ? `+${Math.round((d - 1) * 100)}` : `−${Math.round(100 / (d - 1))}`),
};
