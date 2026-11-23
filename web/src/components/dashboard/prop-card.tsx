import { EDGE_HIGHLIGHT_PP, STAT_LABEL, fmt, type LedgerRow } from "@/lib/ledger";
import Link from "next/link";
import { EdgeBadge, FairSplit, GradeLocked, HitRate, KalshiCompare, MovePill, PlayerAvatar, ProTag } from "./primitives";
import { GradeReason } from "./grade-reason";

/**
 * One player prop.
 *   left    player avatar (initials on team color) + team
 *   center  player, matchup, line + drift, fair price, Kalshi
 *   right   matchup grade
 * The border glows volt only when a real model edge clears EDGE_HIGHLIGHT_PP;
 * nothing the book or the matchup alone says can light it up.
 */
export function PropCard({ row, showPrices, locked = false }: { row: LedgerRow; showPrices: boolean; locked?: boolean }) {
  const hot = row.edge != null && Math.abs(row.edge * 100) >= EDGE_HIGHLIGHT_PP;
  const side = row.edge == null ? undefined : row.edge > 0 ? "over" : "under";
  const yesOnly = row.stat === "anytime_td";
  const when = row.sport === "NFL" ? fmt.kick(row.tip_utc) : fmt.tip(row.tip_utc);

  return (
    <article
      className={`lift relative flex animate-fade-up flex-col gap-3.5 rounded-card border bg-ink-850 p-4 has-[[aria-expanded=true]]:z-30 ${
        hot ? "border-volt-500 shadow-[0_0_0_4px_rgb(61_245_160/0.08)]" : "border-ink-700"
      }`}
    >
      <div className="flex items-start gap-3">
        <PlayerAvatar name={row.player} team={row.player_team} color={row.team_color} jersey={row.jersey} sport={row.sport} />

        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-bold">
            <Link
              href={`/dashboard/player/${row.sport}/name?${new URLSearchParams({ n: row.player, ...(row.player_team ? { t: row.player_team } : {}) })}`}
              className="hover:text-volt-500 hover:underline"
            >
              {row.player}
            </Link>
          </h3>
          <p className="truncate text-xs text-fg-3">
            {row.opponent ? (
              <>
                <span translate="no" className="font-mono">
                  {row.pos ? `${row.pos} · ` : ""}vs {row.opponent}
                </span>{" "}
                · {when}
              </>
            ) : (
              <>
                <span translate="no" className="font-mono">{row.game ?? ""}</span> · {when}
              </>
            )}
          </p>
          <span className="mt-1.5 inline-block whitespace-nowrap rounded-md border border-ink-700 bg-ink-800 px-2 py-0.5 text-xs font-semibold text-fg-2">
            {STAT_LABEL[row.stat] ?? row.stat}
          </span>
        </div>

        {locked ? <GradeLocked /> : <GradeReason row={row} />}
      </div>

      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-fg-3">{yesOnly ? "To score" : "Line"}</p>
          <p className="font-mono text-[34px] font-bold leading-tight">{yesOnly ? "Yes" : fmt.line(row.line)}</p>
        </div>
        {!yesOnly && <MovePill move={row.line_move} open={row.open_line} />}
      </div>

      {locked ? (
        <Link
          href="/account?upgrade=1"
          aria-label="Fair price, last-10 hit rate, Kalshi price, matchup grade and book odds are Pro features"
          className="relative flex flex-col gap-2.5 overflow-hidden rounded-[10px] border border-dashed border-ink-600 p-3 hover:border-ink-500"
        >
          <span aria-hidden="true" className="flex justify-between font-mono text-xs text-ink-500 blur-[2px]"><span>O ██.█%</span><span>fair, no vig</span><span>U ██.█%</span></span>
          <span aria-hidden="true" className="block h-2 rounded bg-gradient-to-r from-ink-700 to-ink-600 blur-[2px]" />
          <span aria-hidden="true" className="block h-7 rounded-lg bg-ink-800 blur-[2px]" />
          <span className="absolute inset-0 flex items-center justify-center gap-2 bg-ink-950/55 text-[13px] font-bold text-fg backdrop-blur-[1px]">
            <ProTag />
            Unlock Pro: fair price, hit rate, Kalshi &amp; matchup
          </span>
        </Link>
      ) : (
        <>
          {yesOnly ? (
            <p className="text-xs text-fg-3">
              {row.over_price != null ? <>FanDuel <span className="font-mono font-bold text-fg">{fmt.american(row.over_price)}</span>. </> : null}
              No fair price: FanDuel only prices the Yes side.
            </p>
          ) : (
            <FairSplit fairOver={row.fair_over} />
          )}
          <HitRate values={row.form?.last10} line={row.line} yesOnly={yesOnly} />
          <KalshiCompare row={row} />

          {showPrices && !yesOnly && (
            <dl className="grid grid-cols-3 gap-2 text-center">
              <Price label="Over" value={row.over_price != null ? fmt.american(row.over_price) : "—"} />
              <Price label="Under" value={row.under_price != null ? fmt.american(row.under_price) : "—"} />
              <Price label="Hold" value={row.hold != null ? fmt.pct(row.hold) : "—"} muted />
            </dl>
          )}
        </>
      )}

      {/* Footer only when there's something to say: a final result, or a
          published model edge. No placeholder "No projection" on every card. */}
      {(row.result || (!locked && row.edge != null)) && (
        <footer className="flex items-center justify-between border-t border-ink-700/70 pt-2.5">
          {row.result ? (
            <span className="text-xs text-fg-2">
              Final <span className="font-mono font-bold text-fg">{yesOnly ? (row.actual ? "Scored" : "No TD") : row.actual}</span>{" "}
              {!yesOnly && (
                <span className={row.result === "over" ? "text-over" : row.result === "under" ? "text-under" : "text-fg-3"}>
                  {row.result}
                </span>
              )}
            </span>
          ) : (
            <span className="text-xs text-fg-3">Model edge</span>
          )}
          {!locked && row.edge != null && <EdgeBadge edge={row.edge} side={side} />}
        </footer>
      )}
    </article>
  );
}

function Price({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="rounded-lg border border-ink-700 bg-ink-950 p-2">
      <dt className="text-[11px] text-fg-3">{label}</dt>
      <dd className={`font-mono font-bold ${muted ? "text-fg-2" : ""}`}>{value}</dd>
    </div>
  );
}
