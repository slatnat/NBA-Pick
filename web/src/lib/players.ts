/**
 * Player database types and the per-sport stat categories the player page
 * shows. Client-safe (no server imports).
 */
import type { Sport, Stat } from "@/lib/ledger";

export type PlayerHit = {
  sport: Sport;
  espn_id: string;
  name: string;
  team: string | null;
  pos: string | null;
  jersey: string | null;
  color: string | null;
  games: number;
  next_game: string | null;
  next_tip: string | null;
  upcoming_lines: number;
  last5: Record<string, number> | null;
};

export type ProfileLine = {
  stat: Stat;
  line: number;
  open_line: number | null;
  line_move: number | null;
  tip_utc: string;
  game: string | null;
  opponent: string | null;
  fair_over: number | null;
  over_price: number | null;
  under_price: number | null;
  kalshi_bid: number | null;
  kalshi_ask: number | null;
  matchup_grade: string | null;
  matchup_rank: number | null;
  matchup_n: number | null;
  matchup_allowed: number | null;
};

export type LogGame = {
  game_date: string;
  espn_event_id: string;
  team: string;
  opponent: string;
  minutes: number | null;
  stats: Record<string, number>;
  /** The line we graded that night, per stat, if we had one. */
  lines: Record<string, { line: number; result: "over" | "under" | "push" }> | null;
};

export type Profile = {
  pro: boolean;
  player: {
    sport: Sport;
    espn_id: string;
    name: string;
    team: string | null;
    pos: string | null;
    jersey: string | null;
    color: string | null;
    team_name: string | null;
  };
  next_game: { game: string; tip_utc: string; opponent: string; home: boolean } | null;
  lines: ProfileLine[];
  log: LogGame[];
};

/** Stat categories shown on a player's page, by sport and position. */
export function categoriesFor(sport: Sport, pos: string | null): Stat[] {
  if (sport === "NBA") return ["pts", "reb", "ast", "threes", "pra", "pa", "pr", "ra", "stl", "blk"];
  switch ((pos ?? "").toUpperCase()) {
    case "QB":
      return ["pass_yds", "pass_tds", "pass_comp", "pass_att", "rush_yds", "anytime_td"];
    case "RB":
    case "FB":
      return ["rush_yds", "rush_att", "rec", "rec_yds", "rush_rec_yds", "anytime_td"];
    case "WR":
    case "TE":
      return ["rec", "rec_yds", "rush_rec_yds", "anytime_td"];
    default:
      return ["rec", "rec_yds", "rush_yds", "pass_yds", "anytime_td"];
  }
}

/** The 3 numbers a search result shows for a player. */
export function headlineStats(sport: Sport, pos: string | null): Stat[] {
  return categoriesFor(sport, pos).slice(0, 3);
}

/** NFL box scores omit a stat block a player didn't record (no catches -> no
 *  receiving block), so a missing NFL stat is a real zero. NBA rows are full. */
export function statValue(g: LogGame, stat: Stat, sport: Sport): number | null {
  const v = g.stats[stat];
  if (typeof v === "number") return v;
  return sport === "NFL" ? 0 : null;
}

export type Split = { n: number; avg: number | null; over: number | null; high: number | null; low: number | null };

/** Average, high/low and how many games cleared `line` over the last n games. */
export function split(log: LogGame[], stat: Stat, sport: Sport, n: number | null, line: number | null): Split {
  const games = (n ? log.slice(0, n) : log)
    .map((g) => statValue(g, stat, sport))
    .filter((v): v is number => v != null);
  if (!games.length) return { n: 0, avg: null, over: null, high: null, low: null };
  return {
    n: games.length,
    avg: games.reduce((a, b) => a + b, 0) / games.length,
    over: line == null ? null : games.filter((v) => v > line).length,
    high: Math.max(...games),
    low: Math.min(...games),
  };
}
