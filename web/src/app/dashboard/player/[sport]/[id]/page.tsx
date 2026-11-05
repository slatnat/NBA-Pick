import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { STAT_LABEL, fmt, kalshiMid, type Sport, type Stat } from "@/lib/ledger";
import { categoriesFor, split, statValue, type LogGame, type ProfileLine } from "@/lib/players";
import { playerProfile, resolvePlayer } from "@/lib/players.server";
import { getMembership } from "@/lib/membership";
import { PlayerAvatar, ProTag } from "@/components/dashboard/primitives";
import { StatTrend } from "@/components/players/stat-trend";

export const metadata: Metadata = { title: "Player", robots: { index: false } };

const dayFmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "numeric", day: "numeric" });
const short = (ymd: string) => dayFmt.format(new Date(`${ymd}T12:00:00Z`));

/**
 * /dashboard/player/NBA/4278039         by ESPN id
 * /dashboard/player/NBA/name?n=...&t=..  from a prop card (resolved, then redirected)
 */
export default async function PlayerPage({
  params,
  searchParams,
}: {
  params: Promise<{ sport: string; id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const m = await getMembership();
  if (!m) redirect("/login?next=/dashboard");
  const { sport: rawSport, id } = await params;
  const sport: Sport = rawSport.toUpperCase() === "NFL" ? "NFL" : "NBA";

  if (id === "name") {
    const sp = await searchParams;
    const espnId = sp.n ? await resolvePlayer(sport, sp.n, sp.t ?? null) : null;
    if (!espnId) notFound();
    redirect(`/dashboard/player/${sport}/${espnId}`);
  }

  const prof = await playerProfile(sport, id);
  if (!prof) notFound();
  const { player, log } = prof;
  const lineFor = new Map(prof.lines.map((l) => [l.stat, l]));
  const cats = categoriesFor(sport, player.pos).filter((c) => lineFor.has(c) || log.some((g) => statValue(g, c, sport) != null));
  const back = sport === "NFL" ? "/dashboard?sport=NFL" : "/dashboard?sport=NBA";
  const when = (iso: string) => (sport === "NFL" ? fmt.kick(iso) : `${fmt.slate(iso.slice(0, 10))} ${fmt.tip(iso)}`);

  return (
    <main id="main" className="mx-auto max-w-[1320px] px-4 pb-16 pt-6 sm:px-6">
      <Link href={back} className="text-sm font-semibold text-fg-3 hover:text-fg">← Back to the {sport} board</Link>

      {/* header */}
      <section className="mt-4 flex flex-wrap items-center gap-5 rounded-[18px] border border-ink-700 bg-ink-850 p-5">
        <div className="scale-[1.6] px-4 py-3">
          <PlayerAvatar name={player.name} team={player.team} color={player.color} jersey={player.jersey} sport={sport} />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-4xl font-extrabold uppercase leading-none">{player.name}</h1>
          <p className="mt-1.5 text-fg-2">
            {player.team_name ?? player.team ?? "Free agent"}
            {player.pos ? ` · ${player.pos}` : ""}
            {player.jersey ? ` · #${player.jersey}` : ""}
            {` · ${log.length} ${log.length === 1 ? "game" : "games"} this season`}
          </p>
          <p className="mt-1 text-sm text-fg-3">
            {prof.next_game ? (
              <>
                Next: <strong className="text-fg">{prof.next_game.home ? "vs" : "@"} {prof.next_game.opponent}</strong> ·{" "}
                {when(prof.next_game.tip_utc)}
              </>
            ) : (
              "No game on the schedule yet."
            )}
          </p>
        </div>
      </section>

      {/* upcoming lines */}
      <section aria-labelledby="lines" className="mt-8">
        <h2 id="lines" className="font-display text-2xl font-extrabold uppercase">Lines for his next game</h2>
        {prof.lines.length ? (
          <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3.5">
            {prof.lines.map((l) => (
              <LineCard key={`${l.stat}-${l.tip_utc}`} l={l} log={log} sport={sport} pro={prof.pro} />
            ))}
          </div>
        ) : (
          <p className="mt-2 rounded-[14px] border border-dashed border-ink-600 px-4 py-5 text-sm text-fg-3">
            FanDuel hasn&apos;t posted props for his next game yet. His numbers below are ready when they do.
          </p>
        )}
      </section>

      {/* categories */}
      <section aria-labelledby="cats" className="mt-10">
        <h2 id="cats" className="font-display text-2xl font-extrabold uppercase">By category</h2>
        <p className="mt-1 text-sm text-fg-3">
          Last 10 games, oldest to newest. Dashed line = his current line, when one is posted. Cyan cleared it, coral fell short.
        </p>
        <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-3.5">
          {cats.map((c) => (
            <CategoryCard key={c} stat={c} log={log} sport={sport} line={lineFor.get(c)?.line ?? null} />
          ))}
        </div>
      </section>

      {/* game log */}
      <section aria-labelledby="log" className="mt-10">
        <h2 id="log" className="font-display text-2xl font-extrabold uppercase">Game log</h2>
        {log.length ? <GameLog log={log} cats={cats} sport={sport} /> : <p className="mt-2 text-sm text-fg-3">No games this season yet.</p>}
      </section>

      <p className="mt-8 text-xs leading-relaxed text-fg-3">
        Box scores from ESPN. &ldquo;Cleared&rdquo; counts games above the current line. Lines from FanDuel. Past results are not a
        prediction. Not betting advice. 21+. Gambling problem? Call 1-800-GAMBLER.
      </p>
    </main>
  );
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}

function rate(over: number | null, n: number) {
  return over == null || !n ? "—" : `${over}/${n}`;
}

function LineCard({ l, log, sport, pro }: { l: ProfileLine; log: LogGame[]; sport: Sport; pro: boolean }) {
  const td = l.stat === "anytime_td";
  const l5 = split(log, l.stat, sport, 5, l.line);
  const l10 = split(log, l.stat, sport, 10, l.line);
  const all = split(log, l.stat, sport, null, l.line);
  const k = kalshiMid(l);
  return (
    <article className="flex flex-col gap-3 rounded-card border border-ink-700 bg-ink-850 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-fg-3">{STAT_LABEL[l.stat] ?? l.stat}</p>
          <p className="font-mono text-3xl font-bold">{td ? "Yes" : fmt.line(l.line)}</p>
          {!td && l.line_move ? (
            <p className={`font-mono text-xs ${l.line_move > 0 ? "text-over" : "text-under"}`}>
              {l.line_move > 0 ? "▲" : "▼"} {fmt.signed(l.line_move)} from {fmt.line(l.open_line ?? l.line)}
            </p>
          ) : null}
        </div>
        {pro ? (
          l.matchup_grade ? (
            <span className="rounded-lg bg-ink-800 px-2.5 py-1.5 text-center font-display text-xl font-extrabold" title="Matchup grade">
              {l.matchup_grade}
            </span>
          ) : null
        ) : (
          <ProTag />
        )}
      </div>
      <dl className="grid grid-cols-3 gap-2 text-center">
        <Hit label="Last 5" v={rate(l5.over, l5.n)} />
        <Hit label="Last 10" v={rate(l10.over, l10.n)} />
        <Hit label="Season" v={rate(all.over, all.n)} />
      </dl>
      <p className="text-xs text-fg-3">
        {td ? "Games he scored" : `Games he cleared ${fmt.line(l.line)}`}
        {all.avg != null && !td && <> · season avg <span className="font-mono text-fg-2">{fmt.line(all.avg)}</span></>}
      </p>
      {pro && (
        <p className="border-t border-ink-700 pt-2 font-mono text-xs text-fg-2">
          {l.fair_over != null && <>Fair over {fmt.pct(l.fair_over)}</>}
          {k != null && <> · Kalshi {fmt.pct(k)}</>}
          {l.matchup_rank != null && l.matchup_n != null && l.opponent && (
            <span className="block font-sans text-fg-3">
              {l.opponent} allows the {ordinal(l.matchup_n - l.matchup_rank + 1)} most to his position ({l.matchup_allowed != null ? fmt.line(l.matchup_allowed) : "—"} a game)
            </span>
          )}
        </p>
      )}
    </article>
  );
}

function Hit({ label, v }: { label: string; v: string }) {
  return (
    <div className="rounded-lg border border-ink-700 bg-ink-950 p-2">
      <dt className="text-[11px] text-fg-3">{label}</dt>
      <dd className="font-mono font-bold">{v}</dd>
    </div>
  );
}

function CategoryCard({ stat, log, sport, line }: { stat: Stat; log: LogGame[]; sport: Sport; line: number | null }) {
  const last10 = log.slice(0, 10).reverse();
  const values = last10.map((g) => statValue(g, stat, sport) ?? 0);
  const all = split(log, stat, sport, null, line);
  const l5 = split(log, stat, sport, 5, line);
  const l10 = split(log, stat, sport, 10, line);
  const td = stat === "anytime_td";
  const f = (v: number | null) => (v == null ? "—" : td ? fmt.pct(v) : fmt.line(v));
  return (
    <article className="flex flex-col gap-3 rounded-card border border-ink-700 bg-ink-850 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-bold">{STAT_LABEL[stat] ?? stat}</h3>
        {line != null && !td && <span className="font-mono text-xs text-caution">line {fmt.line(line)}</span>}
      </div>
      <StatTrend
        values={values}
        labels={last10.map((g) => g.opponent)}
        line={td ? (line != null ? 0.5 : null) : line}
        title={STAT_LABEL[stat] ?? stat}
      />
      <dl className="grid grid-cols-4 gap-1.5 text-center">
        <Hit label={td ? "Season" : "Season avg"} v={f(all.avg)} />
        <Hit label="Last 5" v={f(l5.avg)} />
        <Hit label="Last 10" v={f(l10.avg)} />
        <Hit label={td ? "TD games" : "High"} v={td ? `${log.filter((g) => (statValue(g, stat, sport) ?? 0) >= 1).length}/${log.length}` : f(all.high)} />
      </dl>
    </article>
  );
}

function GameLog({ log, cats, sport }: { log: LogGame[]; cats: Stat[]; sport: Sport }) {
  const cols = cats.filter((c) => c !== "anytime_td");
  return (
    <div className="mt-3 overflow-x-auto rounded-[14px] border border-ink-700">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <thead className="bg-ink-900 text-left text-xs uppercase tracking-wider text-fg-3">
          <tr>
            <th scope="col" className="px-3 py-2.5">Date</th>
            <th scope="col" className="px-3 py-2.5">Opp</th>
            {sport === "NBA" && <th scope="col" className="px-3 py-2.5 text-right">Min</th>}
            {cols.map((c) => (
              <th key={c} scope="col" className="px-3 py-2.5 text-right">{STAT_LABEL[c] ?? c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {log.map((g) => (
            <tr key={g.espn_event_id} className="border-t border-ink-700/70">
              <td className="px-3 py-2 font-mono text-fg-2">{short(g.game_date)}</td>
              <td className="px-3 py-2 font-mono">{g.opponent}</td>
              {sport === "NBA" && <td className="px-3 py-2 text-right font-mono text-fg-3">{g.minutes != null ? Math.round(g.minutes) : "—"}</td>}
              {cols.map((c) => {
                const v = statValue(g, c, sport);
                const gl = g.lines?.[c];
                return (
                  <td key={c} className="px-3 py-2 text-right font-mono">
                    <span className={gl ? (gl.result === "over" ? "text-over" : gl.result === "under" ? "text-under" : "") : ""}>
                      {v == null ? "—" : Number.isInteger(v) ? v : v.toFixed(1)}
                    </span>
                    {gl && <span className="ml-1 text-[10px] text-fg-3">/{fmt.line(gl.line)}</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-ink-700 bg-ink-900 px-3 py-2 text-xs text-fg-3">
        A small number after a stat (/24.5) is the line we recorded that night; cyan beat it, coral fell short.
      </p>
    </div>
  );
}
