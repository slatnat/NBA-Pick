import Link from "next/link";
import { STAT_LABEL, fmt } from "@/lib/ledger";
import { headlineStats, type PlayerHit } from "@/lib/players";
import { PlayerAvatar } from "@/components/dashboard/primitives";

/**
 * Search results from the whole player database (every rostered NBA and NFL
 * player), shown above the line cards. Each opens the player's page.
 */
export function PlayerResults({ q, hits }: { q: string; hits: PlayerHit[] }) {
  return (
    <section aria-labelledby="player-results" className="mt-5">
      <h2 id="player-results" className="text-xs font-bold uppercase tracking-widest text-fg-3">
        Players matching &ldquo;{q}&rdquo;
      </h2>
      {hits.length ? (
        <ul className="mt-2.5 grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
          {hits.map((h) => (
            <li key={`${h.sport}-${h.espn_id}`}>
              <Link
                href={`/dashboard/player/${h.sport}/${h.espn_id}`}
                className="lift flex items-center gap-3 rounded-[14px] border border-ink-700 bg-ink-850 p-3.5 hover:border-ink-500"
              >
                <PlayerAvatar name={h.name} team={h.team} color={h.color} jersey={h.jersey} sport={h.sport} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{h.name}</span>
                  <span className="block truncate text-xs text-fg-3">
                    {h.sport} · {h.pos ?? "—"}
                    {h.next_game ? ` · next ${h.next_game}${h.next_tip ? `, ${h.sport === "NFL" ? fmt.kick(h.next_tip) : fmt.slate(h.next_tip.slice(0, 10))}` : ""}` : ""}
                  </span>
                  <span className="mt-1 flex flex-wrap gap-x-3 font-mono text-xs text-fg-2">
                    {h.last5 && h.games > 0 ? (
                      headlineStats(h.sport, h.pos)
                        .filter((s) => h.last5?.[s] != null && s !== "anytime_td")
                        .map((s) => (
                          <span key={s}>
                            <span className="text-fg-3">{STAT_LABEL[s]}</span> {fmt.line(h.last5![s]!)}
                          </span>
                        ))
                    ) : (
                      <span className="text-fg-3">No games yet this season</span>
                    )}
                  </span>
                </span>
                {h.upcoming_lines > 0 && (
                  <span className="whitespace-nowrap rounded-md bg-volt-950 px-2 py-1 text-[11px] font-bold text-volt-500">
                    {h.upcoming_lines} lines
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-fg-3">No player by that name on an NBA or NFL roster.</p>
      )}
      <p className="mt-2 text-xs text-fg-3">Averages are his last 5 games. Open a player for every category and how he&apos;s done against his lines.</p>
    </section>
  );
}
