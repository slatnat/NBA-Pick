/**
 * Ledger types, URL filter parsing and number formatting. No server imports,
 * so client components can use the types and formatters too.
 */

/** One row of public.get_ledger(p_from, p_to). See the migration for meanings. */
export type LedgerRow = {
  slate_date: string;
  tip_utc: string;
  espn_event_id: string | null;
  fd_event_id: string;
  game: string | null;
  away_team: string | null;
  home_team: string | null;
  player: string;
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
  graded_line: number | null;
  actual: number | null;
  result: "over" | "under" | "push" | null;
};

export const STATS = ["pts", "reb", "ast", "threes", "pra", "pa", "pr", "ra", "blk", "stl"] as const;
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
};

/** The chips shown in the filter bar, in order. */
export const PROP_CHIPS: { value: Stat | "all"; label: string }[] = [
  { value: "all", label: "All Props" },
  { value: "pts", label: "Points" },
  { value: "reb", label: "Rebounds" },
  { value: "ast", label: "Assists" },
  { value: "threes", label: "Threes" },
  { value: "pra", label: "PRA" },
];

/**
 * A model edge is only called "value" at or above this many percentage points
 * over the book's fair probability. Below it, the card shows the number but no
 * glow, because small gaps are well inside a model's own error.
 */
export const EDGE_HIGHLIGHT_PP = 3;

export const PAGE_SIZE = 60;

// ---------------------------------------------------------------------------
// URL state. Every filter lives in the query string, so a view can be shared,
// bookmarked, and survives refresh.
// ---------------------------------------------------------------------------

export type Mode = "today" | "history";
export type Lean = "all" | "over" | "under";

export type DashboardParams = {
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

/** Today's NBA slate date: the US Eastern calendar date. */
export function todaySlate(now = new Date()): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now);
}

export function parseParams(raw: RawParams): DashboardParams {
  const date = one(raw.date);
  const prop = one(raw.prop);
  const lean = one(raw.lean);
  const limit = Number(one(raw.limit));
  return {
    mode: one(raw.mode) === "history" ? "history" : "today",
    date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todaySlate(),
    team: (one(raw.team) ?? "all").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4) || "all",
    prop: (STATS as readonly string[]).includes(prop ?? "") ? (prop as Stat) : "all",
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
const slateFmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

export const fmt = {
  pct: (x: number) => pctFmt.format(x),
  line: (x: number) => lineFmt.format(x),
  signed: (x: number) => signedFmt.format(x),
  /** Percentage points, e.g. 0.041 -> "+4.1%" */
  edge: (x: number) => `${signedFmt.format(x * 100)}%`,
  tip: (iso: string) => `${tipFmt.format(new Date(iso))} ET`,
  slate: (ymd: string) => slateFmt.format(new Date(`${ymd}T12:00:00Z`)),
  /** Decimal odds -> American. U+2212 minus so it lines up with "+" in mono. */
  american: (d: number) => (d >= 2 ? `+${Math.round((d - 1) * 100)}` : `−${Math.round(100 / (d - 1))}`),
};
