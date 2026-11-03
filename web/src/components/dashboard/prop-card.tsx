import { EDGE_HIGHLIGHT_PP, STAT_LABEL, fmt, type LedgerRow } from "@/lib/ledger";
import Link from "next/link";
import { EdgeBadge, FairSplit, MovePill, ProTag, TeamBadge } from "./primitives";

/**
 * One player prop. The card's border glows volt only when a real model edge
 * clears EDGE_HIGHLIGHT_PP; nothing the book alone says can light it up.
 */
export function PropCard({ row, showPrices, locked = false }: { row: LedgerRow; showPrices: boolean; locked?: boolean }) {
  const hot = row.edge != null && Math.abs(row.edge * 100) >= EDGE_HIGHLIGHT_PP;
  const side = row.edge == null ? undefined : row.edge > 0 ? "over" : "under";
  // get_ledger has no player-team column yet, so the badge shows the home side
  // of the matchup until the collector records each player's team.
  const badge = row.home_team ?? "NBA";

  return (
    <article
      className={`lift flex animate-fade-up flex-col gap-3.5 rounded-card border bg-ink-850 p-4 ${
        hot ? "border-volt-500 shadow-[0_0_0_4px_rgb(61_245_160/0.08)]" : "border-ink-700"
      }`}
    >
      <header className="flex items-center gap-3">
        <TeamBadge team={badge} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-bold">{row.player}</h3>
          <p className="text-xs text-fg-3">
            <span translate="no" className="font-mono">{row.game ?? ""}</span> · {fmt.tip(row.tip_utc)}
          </p>
        </div>
        <span className="whitespace-nowrap rounded-md border border-ink-700 bg-ink-800 px-2 py-1 text-xs font-semibold text-fg-2">
          {STAT_LABEL[row.stat] ?? row.stat}
        </span>
      </header>

      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-fg-3">Line</p>
          <p className="font-mono text-[34px] font-bold leading-tight">{fmt.line(row.line)}</p>
        </div>
        <MovePill move={row.line_move} open={row.open_line} />
      </div>

      {locked ? (
        <Link
          href="/account?upgrade=1"
          aria-label="Fair price, book odds and model edge are Pro features"
          className="relative flex flex-col gap-2.5 overflow-hidden rounded-[10px] border border-dashed border-ink-600 p-3 hover:border-ink-500"
        >
          <span aria-hidden="true" className="flex justify-between font-mono text-xs text-ink-500"><span>O ██.█%</span><span>fair, no vig</span><span>U ██.█%</span></span>
          <span aria-hidden="true" className="block h-2 rounded bg-gradient-to-r from-ink-700 to-ink-600" />
          <span aria-hidden="true" className="grid grid-cols-3 gap-2"><span className="h-9 rounded-lg bg-ink-800" /><span className="h-9 rounded-lg bg-ink-800" /><span className="h-9 rounded-lg bg-ink-800" /></span>
          <span className="absolute inset-0 flex items-center justify-center gap-2 bg-ink-950/55 text-[13px] font-bold text-fg"><ProTag />Fair price, odds &amp; edge</span>
        </Link>
      ) : (
        <>
        <FairSplit fairOver={row.fair_over} />

        {showPrices && (
          <dl className="grid grid-cols-3 gap-2 text-center">
            <Price label="Over" value={row.over_price != null ? fmt.american(row.over_price) : "—"} />
            <Price label="Under" value={row.under_price != null ? fmt.american(row.under_price) : "—"} />
            <Price label="Hold" value={row.hold != null ? fmt.pct(row.hold) : "—"} muted />
          </dl>
        )}
        </>
      )}

      <footer className="flex items-center justify-between border-t border-ink-700/70 pt-2.5">
        {row.result ? (
          <span className="text-xs text-fg-2">
            Final <span className="font-mono font-bold text-fg">{row.actual}</span>{" "}
            <span className={row.result === "over" ? "text-over" : row.result === "under" ? "text-under" : "text-fg-3"}>
              {row.result}
            </span>
          </span>
        ) : (
          <span className="text-xs text-fg-3">Model edge</span>
        )}
        {locked ? <ProTag /> : <EdgeBadge edge={row.edge} side={side} />}
      </footer>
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
