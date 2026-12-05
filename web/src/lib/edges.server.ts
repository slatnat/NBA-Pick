import "server-only";
import { createClient } from "@/lib/supabase/server";
import { slateRange, type Sport } from "@/lib/ledger";

export type EdgeRow = {
  id: number; created_at: string; model: "form" | "injury" | "kalshi" | "bias" | "ml"; model_version: string; sport: Sport;
  slate_date: string; tip_utc: string; fd_event_id: string; player: string; team: string | null; opponent: string | null;
  stat: string; line: number; projection: number | null; model_prob_over: number | null; fair_over: number | null;
  over_price: number | null; under_price: number | null; kalshi_bid: number | null; kalshi_ask: number | null;
  pick_side: "over" | "under" | null; pick_venue: "FanDuel" | "Kalshi" | null; pick_price: number | null;
  edge: number | null; ev: number | null; candidate: boolean; verdict: "EDGE" | "NO EDGE"; reason: string | null;
  confidence: string | null; actual: number | null; result: string | null; profit: number | null;
  model_status: "validated" | "experimental" | "failed";
  inputs: { ci80?: [number, number]; p_under?: number; diff?: number; dist?: string; family?: string } | null;
};

export type ModelPerf = {
  model_version: string; sport: Sport; source: "backtest" | "live" | "all"; computed_at: string;
  first_date: string | null; last_date: string | null; n_graded: number;
  brier_model: number | null; brier_market: number | null; logloss_model: number | null; logloss_market: number | null;
  n_picks: number; wins: number; losses: number; pushes: number; units: number | null; roi: number | null;
  roi_lo90: number | null; roi_hi90: number | null; clv: number | null; independent: number | null;
  calibration: { bucket: number; n: number; said: number; hit: number }[] | null;
  status: "validated" | "experimental" | "failed"; status_reason: string | null;
};

/** Pro: each model's latest prediction for every prop on the slate. */
export async function fetchEdgeBoard(sport: Sport, date: string, pro: boolean): Promise<EdgeRow[]> {
  if (!pro) return [];
  const supabase = await createClient();
  const { from, to } = slateRange(sport, date);
  const { data, error } = await supabase.rpc("edge_board", { p_sport: sport, p_from: from, p_to: to }).limit(10000);
  if (error) throw new Error(`edge_board failed: ${error.message}`);
  return (data ?? []) as EdgeRow[];
}

/** Public: every model's scorecard (backtest, live, combined). */
export async function fetchModelPerformance(sport: Sport): Promise<ModelPerf[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("model_performance").select("*").eq("sport", sport);
  return (data ?? []) as ModelPerf[];
}
