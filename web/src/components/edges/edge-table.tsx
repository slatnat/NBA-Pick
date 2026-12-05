import { STAT_LABEL, fmt } from "@/lib/ledger";
import type { EdgeRow } from "@/lib/edges.server";
import { MODEL_INFO } from "./scorecards";

const label = (s: string) => (STAT_LABEL as Record<string, string>)[s] ?? s;

function price(r: EdgeRow) {
  if (!r.pick_venue || r.pick_price == null) return null;
  return r.pick_venue === "FanDuel" ? fmt.american(r.pick_price) : `${Math.round(r.pick_price * 100)}¢`;
}

/**
 * Bet size in units (1u = 1% of bankroll): quarter-Kelly, capped at 3u,
 * rounded to 0.25u. Only an EDGE gets a stake. Sizing decides how much to
 * bet on an edge you have; it can't turn a negative-EV bet into a winner,
 * so anything that isn't an EDGE is 0u.
 */
export function stakeUnits(r: EdgeRow): number {
  if (r.verdict !== "EDGE" || !r.pick_side || r.pick_price == null || r.model_prob_over == null) return 0;
  const p = r.pick_side === "over" ? r.model_prob_over : 1 - r.model_prob_over;
  const b = r.pick_venue === "Kalshi" ? (1 - r.pick_price) / r.pick_price : r.pick_price - 1;
  if (b <= 0) return 0;
  const kelly = (b * p - (1 - p)) / b;
  if (kelly <= 0) return 0;
  return Math.min(3, Math.round(((kelly / 4) * 100) * 4) / 4);
}

function ago(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 60) return `${m}m ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)}h ago`;
  return `${Math.round(m / 1440)}d ago`;
}

/**
 * Every model prediction on the slate. EDGE rows (validated model, +EV
 * after vig) come first, then unproven candidates, then NO EDGE. Each row
 * carries the reason so a NO EDGE is never a blank.
 */
export function EdgeTable({ rows }: { rows: EdgeRow[] }) {
  if (!rows.length) {
    return <p className="rounded-[14px] border border-ink-700 bg-ink-850 p-5 text-sm text-fg-3">No predictions match. Lines for this slate may not be posted yet.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-[14px] border border-ink-700">
      <table className="w-full min-w-[1260px] text-left text-sm">
        <thead className="bg-ink-850 text-[11px] uppercase tracking-wide text-fg-3">
          <tr>
            <th className="px-3 py-2.5 font-semibold">Player</th>
            <th className="px-3 py-2.5 font-semibold">Market</th>
            <th className="px-3 py-2.5 font-semibold">Model</th>
            <th className="px-3 py-2.5 font-semibold" title="The model's expected value for the stat, with its 80% range">Proj. (80%)</th>
            <th className="px-3 py-2.5 font-semibold" title="Projection minus the line">Diff</th>
            <th className="px-3 py-2.5 font-semibold" title="Model probability of the over / the under (pushes excluded)">Model P(o / u)</th>
            <th className="px-3 py-2.5 font-semibold" title="FanDuel's probability with the vig removed">Fair P(o)</th>
            <th className="px-3 py-2.5 font-semibold">Best bet</th>
            <th className="px-3 py-2.5 font-semibold" title="Model probability of that side minus the break-even probability at that price">Edge</th>
            <th className="px-3 py-2.5 font-semibold" title="Expected profit per $1 after FanDuel's vig or Kalshi's fee">EV</th>
            <th className="px-3 py-2.5 font-semibold" title="Quarter-Kelly stake, 1u = 1% of bankroll. Only EDGE rows get a stake.">Stake</th>
            <th className="px-3 py-2.5 font-semibold">Conf.</th>
            <th className="px-3 py-2.5 font-semibold">Verdict</th>
            <th className="px-3 py-2.5 font-semibold">Updated</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const k = r.kalshi_bid != null && r.kalshi_ask != null && r.kalshi_ask - r.kalshi_bid <= 0.06 ? (r.kalshi_bid + r.kalshi_ask) / 2 : null;
            return (
              <tr key={r.id} className={`border-t border-ink-800 align-top ${r.verdict === "EDGE" ? "bg-volt-950/40" : ""}`}>
                <td className="px-3 py-2.5">
                  <div className="font-semibold">{r.player}</div>
                  <div className="font-mono text-[11px] text-fg-3">
                    {r.team ?? "—"} vs {r.opponent ?? "—"} · {r.sport === "NFL" ? fmt.kick(r.tip_utc) : fmt.tip(r.tip_utc)}
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  <div>{label(r.stat)}</div>
                  <div className="font-mono text-xs text-fg-2">{fmt.line(r.line)} <span className="text-fg-3">FanDuel</span></div>
                </td>
                <td className="px-3 py-2.5 text-xs">
                  <div>{MODEL_INFO[r.model_version]?.name ?? r.model_version}</div>
                  <div className="font-mono text-[11px] text-fg-3">{r.model_version} · {r.model_status}</div>
                </td>
                <td className="px-3 py-2.5 font-mono">
                  {r.projection != null ? fmt.line(Math.round(r.projection * 10) / 10) : "—"}
                  {r.inputs?.ci80 && <div className="text-[11px] text-fg-3">{r.inputs.ci80[0]}–{r.inputs.ci80[1]}</div>}
                </td>
                <td className={`px-3 py-2.5 font-mono ${r.projection != null ? (r.projection > r.line ? "text-over" : "text-under") : ""}`}>
                  {r.projection != null ? fmt.signed(Math.round((r.projection - r.line) * 10) / 10) : "—"}
                </td>
                <td className="px-3 py-2.5 font-mono">
                  {r.model_prob_over != null ? (
                    <>
                      {fmt.pct(r.model_prob_over)}
                      <div className="text-[11px] text-fg-3">u {fmt.pct(1 - r.model_prob_over)}</div>
                    </>
                  ) : "—"}
                </td>
                <td className="px-3 py-2.5 font-mono">
                  {r.fair_over != null ? fmt.pct(r.fair_over) : "—"}
                  {k != null && <div className="text-[11px] text-fg-3">Kalshi {fmt.pct(k)}</div>}
                </td>
                <td className="px-3 py-2.5 font-mono text-xs">
                  {r.pick_side ? (
                    <>
                      <span className={r.pick_side === "over" ? "text-over" : "text-under"}>{r.pick_side === "over" ? "Over" : "Under"}</span>{" "}
                      {price(r)}
                      <div className="font-sans text-[11px] text-fg-3">{r.pick_venue}</div>
                    </>
                  ) : (
                    <span className="text-fg-3">—</span>
                  )}
                </td>
                <td className="px-3 py-2.5 font-mono">{r.edge != null && r.pick_side ? fmt.edge(r.edge) : "—"}</td>
                <td className={`px-3 py-2.5 font-mono ${r.ev != null && r.pick_side ? (r.ev > 0 ? "text-over" : "text-under") : ""}`}>
                  {r.ev != null && r.pick_side ? fmt.edge(r.ev) : "—"}
                </td>
                <td className={`px-3 py-2.5 font-mono ${stakeUnits(r) > 0 ? "font-bold text-volt-500" : "text-fg-3"}`}>{stakeUnits(r)}u</td>
                <td className="px-3 py-2.5 text-xs text-fg-2">{r.confidence ?? "—"}</td>
                <td className="max-w-[260px] px-3 py-2.5">
                  <span
                    className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-bold ${
                      r.verdict === "EDGE" ? "bg-volt-500 text-ink-950" : r.candidate ? "bg-caution/15 text-caution" : "bg-ink-800 text-fg-3"
                    }`}
                  >
                    {r.verdict === "EDGE" ? "EDGE" : r.candidate ? "NO EDGE · unproven" : "NO EDGE"}
                  </span>
                  <div className="mt-1 text-[11px] leading-snug text-fg-3">{r.reason}</div>
                  {r.result && (
                    <div className="mt-1 font-mono text-[11px] text-fg-2">
                      Final {r.actual ?? "—"} · {r.result}
                      {r.profit != null && <span className={r.profit > 0 ? " text-over" : r.profit < 0 ? " text-under" : ""}> {fmt.signed(Math.round(r.profit * 100) / 100)}u</span>}
                    </div>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-xs text-fg-3">{ago(r.created_at)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
