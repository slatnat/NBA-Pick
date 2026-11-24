import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PAGE_SIZE, fmt, parseParams, slateRange, todaySlate, type LedgerRow } from "@/lib/ledger";
import { fetchHistory, fetchHotSeat, fetchInjuryWatch, fetchLedger, fetchSlateGames, fetchSlateNeighbors } from "@/lib/ledger.server";
import { InjuryWatch } from "@/components/dashboard/injury-watch";
import { getMembership } from "@/lib/membership";
import { FilterBar } from "@/components/dashboard/filter-bar";
import { HistoryTracker } from "@/components/dashboard/history-tracker";
import { HotSeat } from "@/components/dashboard/hot-seat";
import { ProTag } from "@/components/dashboard/primitives";
import { AutoRefresh } from "@/components/auto-refresh";
import { PlayerResults } from "@/components/players/player-results";
import { searchPlayers } from "@/lib/players.server";
import { PropCard } from "@/components/dashboard/prop-card";

export const metadata: Metadata = { title: "Command Center", robots: { index: false } };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const m = await getMembership();
  if (!m) redirect("/login?next=/dashboard");
  const raw = await searchParams;
  const p0 = parseParams(raw);

  if (p0.mode === "history") {
    return (
      <main id="main" className="mx-auto max-w-[1320px] px-4 pb-16 pt-6 sm:px-6">
        {m.pro ? <HistoryTracker rows={await fetchHistory()} /> : <HistoryLocked trialUsed={m.trialUsed} />}
        <Disclaimer />
      </main>
    );
  }

  // Fetch the requested board straight away. Only if it comes back empty
  // (no games tonight, or nothing posted yet) and the user didn't pick a date
  // do we look for the most recent slate and show that instead -- with a
  // notice -- so every filter, prop tab, lean and search works on real lines
  // rather than an empty board. The common case costs one round of queries.
  const load = (q: typeof p0) =>
    Promise.all([
      fetchLedger(q, m.pro),
      fetchHotSeat(q.sport, q.date, m.pro),
      fetchSlateGames(q.sport, q.date),
    ]);
  let p = p0;
  let notice: { last: string; next: string | null } | null = null;
  const playerHitsP = p0.q.trim().length >= 2 ? searchPlayers(p0.q, null, 12) : Promise.resolve(null);
  let [{ rows, total }, hot, slateGames] = await load(p);

  if (total === 0 && !raw.date) {
    const isFiltered = p.prop !== "all" || p.team !== "all" || p.lean !== "all" || p.q !== "";
    const boardEmpty = !isFiltered || (await fetchLedger({ ...p, prop: "all", team: "all", lean: "all", q: "", limit: 1 }, m.pro)).total === 0;
    if (boardEmpty) {
      // Opened without picking a sport on a night with no NBA lines: open the
      // NFL week if it has lines.
      if (!raw.sport) {
        const nfl = await fetchLedger({ ...p, sport: "NFL", prop: "all", team: "all", lean: "all", q: "", limit: 1 }, m.pro);
        if (nfl.total > 0) redirect("/dashboard?sport=NFL");
      }
      const n = await fetchSlateNeighbors(p.sport, p.date);
      if (n.last) {
        notice = { last: n.last, next: n.next };
        p = { ...p, date: n.last };
        [{ rows, total }, hot, slateGames] = await load(p);
      }
    }
  }
  const [playerHits, injuries] = await Promise.all([playerHitsP, fetchInjuryWatch(p.sport, p.date, m.pro)]);
  const teams = [...new Set(slateGames.filter((g) => g.lines > 0).flatMap((g) => [g.away_team, g.home_team]))].filter(Boolean).sort();
  const waiting = slateGames.filter((g) => g.lines === 0 && new Date(g.tip_utc) > new Date());

  const lastSeen = rows.reduce<string | null>((acc, r) => (!acc || r.last_seen > acc ? r.last_seen : acc), null);
  const filtered = p.prop !== "all" || p.team !== "all" || p.lean !== "all" || p.q !== "";
  const range = slateRange(p.sport, p.date);
  const slateLabel = range.from === range.to ? fmt.slate(range.from) : `${fmt.slate(range.from)} – ${fmt.slate(range.to)}`;
  const more = new URLSearchParams();
  for (const [k, v] of Object.entries(raw)) if (typeof v === "string") more.set(k, v);
  more.set("limit", String(p.limit + PAGE_SIZE));

  return (
    <main id="main" className="mx-auto max-w-[1320px] px-4 pb-16 pt-6 sm:px-6">
      <AutoRefresh />
      <HotSeat
        movers={hot.movers}
        plays={hot.plays}
        hiddenMovers={hot.hiddenMovers}
        pro={m.pro}
        slateLabel={`${p.sport} · ${slateLabel}`}
        updated={lastSeen ? fmt.tip(lastSeen) : null}
      />

      {notice && (
        <p role="status" className="mt-3.5 rounded-[14px] border border-ink-700 bg-ink-850 px-4 py-3 text-sm text-fg-2">
          <strong className="text-fg">No {p.sport} lines today.</strong> Showing the last slate,{" "}
          <strong className="text-fg">{fmt.slate(notice.last)}</strong>, with final lines and results.
          {notice.next && <> Next slate: <strong className="text-fg">{fmt.slate(notice.next)}</strong>.</>}
        </p>
      )}

      {!m.pro && <UpgradeBanner trialUsed={m.trialUsed} />}

      {!notice && <InjuryWatch rows={injuries} />}

      {playerHits && <PlayerResults q={p.q} hits={playerHits} />}

      <FilterBar teams={teams} pro={m.pro} />

      <p aria-live="polite" className="mt-3.5 text-[13px] text-fg-3">
        {total === 0 ? "No lines" : `${Math.min(rows.length, total).toLocaleString("en-US")} of ${total.toLocaleString("en-US")} lines`}
        {filtered && " match these filters"}
      </p>

      {rows.length > 0 ? (
        <>
          <h2 className="sr-only">Prop lines</h2>
          {groupByGame(rows).map((g) => (
            <section key={g.key} aria-label={g.title} className="mt-6">
              <h3 className="flex flex-wrap items-baseline gap-x-3 border-b border-ink-700/60 pb-2 font-display text-xl font-extrabold uppercase">
                <span translate="no">{g.title}</span>
                <span className="font-sans text-xs font-semibold normal-case text-fg-3">
                  {p.sport === "NFL" ? fmt.kick(g.tip) : fmt.tip(g.tip)} · {g.rows.length} {g.rows.length === 1 ? "line" : "lines"}
                  {g.rows.length < (slateGames.find((x) => x.short_name === g.title)?.lines ?? 0) ? " shown" : ""}
                </span>
              </h3>
              <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] gap-3.5">
                {g.rows.map((r) => (
                  <PropCard key={`${r.fd_event_id}-${r.player}-${r.stat}`} row={r} showPrices={m.pro && p.prices} locked={!m.pro} />
                ))}
              </div>
            </section>
          ))}
          {waiting.length > 0 && !filtered && rows.length >= total && <Waiting games={waiting} sport={p.sport} />}
          {rows.length < total && (
            <div className="mt-6 flex justify-center">
              <Link
                href={`/dashboard?${more.toString()}`}
                scroll={false}
                className="inline-flex min-h-12 items-center rounded-[10px] border border-ink-600 px-6 font-semibold hover:border-ink-500 hover:bg-ink-800"
              >
                Show {Math.min(PAGE_SIZE, total - rows.length)} More
              </Link>
            </div>
          )}
        </>
      ) : filtered ? (
        <div className="mt-3 rounded-[14px] border border-dashed border-ink-600 px-4 py-10 text-center text-fg-3">
          {p.q ? "No lines posted for that search on this board right now. Open a player above for his full numbers." : "No lines match these filters."}{" "}
          <Link href={p.sport === "NFL" ? "/dashboard?sport=NFL" : "/dashboard"} className="font-bold text-volt-500 hover:text-volt-300">
            Clear Filters
          </Link>
        </div>
      ) : (
        <EmptySlate sport={p.sport} isToday={p.date === todaySlate()} fallback={null} pro={m.pro} showPrices={m.pro && p.prices} />
      )}

      <Disclaimer />
    </main>
  );
}

function groupByGame(rows: LedgerRow[]) {
  const out: { key: string; title: string; tip: string; rows: LedgerRow[] }[] = [];
  for (const r of rows) {
    const key = r.fd_event_id;
    const last = out[out.length - 1];
    if (last && last.key === key) last.rows.push(r);
    else {
      const prev = out.find((g) => g.key === key);
      if (prev) prev.rows.push(r);
      else out.push({ key, title: r.game ?? `${r.away_team ?? ""} @ ${r.home_team ?? ""}`, tip: r.tip_utc, rows: [r] });
    }
  }
  return out;
}

function Waiting({ games, sport }: { games: { short_name: string; tip_utc: string }[]; sport: "NBA" | "NFL" }) {
  return (
    <section aria-labelledby="waiting" className="mt-8 rounded-[14px] border border-dashed border-ink-600 px-5 py-4">
      <h3 id="waiting" className="text-sm font-bold text-fg">
        {games.length} {games.length === 1 ? "game" : "games"} waiting on FanDuel
      </h3>
      <p className="mt-1 text-sm text-fg-3">
        FanDuel hasn&apos;t posted player props for these yet. They appear here automatically, usually{" "}
        {sport === "NFL" ? "by Wednesday or Thursday for Sunday games" : "the morning of the game"}.
      </p>
      <ul className="mt-2.5 flex flex-wrap gap-2">
        {games.map((g) => (
          <li key={g.short_name + g.tip_utc} className="rounded-md border border-ink-700 bg-ink-850 px-2.5 py-1 font-mono text-xs text-fg-2">
            {g.short_name} · {sport === "NFL" ? fmt.kick(g.tip_utc) : fmt.tip(g.tip_utc)}
          </li>
        ))}
      </ul>
    </section>
  );
}

function EmptySlate({
  sport,
  isToday,
  fallback,
  pro,
  showPrices,
}: {
  sport: "NBA" | "NFL";
  isToday: boolean;
  fallback: { next: string | null; last: string | null; rows: LedgerRow[] } | null;
  pro: boolean;
  showPrices: boolean;
}) {
  const next = fallback?.next;
  const nextHref = next ? `/dashboard?${new URLSearchParams({ ...(sport === "NFL" ? { sport } : {}), date: next })}` : null;
  return (
    <>
      <section className="mt-3 rounded-[14px] border border-ink-700 bg-ink-850 px-5 py-6">
        <h2 className="font-display text-2xl font-extrabold uppercase">
          {isToday ? `No ${sport} lines on the board yet` : `No ${sport} lines for this date`}
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-fg-2">
          {next ? (
            <>
              Next slate: <strong className="text-fg">{fmt.slate(next)}</strong>.{" "}
              {sport === "NBA"
                ? "Lines appear about 10 hours before tip and update every 15 minutes in the final hour."
                : "Lines appear up to a week before kickoff and update every 15 minutes in the final hour."}{" "}
              {nextHref && (
                <Link href={nextHref} className="font-bold text-volt-500 hover:text-volt-300">View that slate</Link>
              )}
            </>
          ) : (
            "The next slate isn't on the schedule yet. Lines appear as soon as FanDuel posts them."
          )}
        </p>
      </section>

      {fallback?.last && fallback.rows.length > 0 && (
        <section aria-labelledby="last-slate" className="mt-8">
          <h2 id="last-slate" className="flex flex-wrap items-baseline gap-x-3 font-display text-xl font-extrabold uppercase">
            Last slate · {fmt.slate(fallback.last)}
            <span className="font-sans text-sm font-semibold normal-case text-fg-3">final lines and results</span>
          </h2>
          <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] gap-3.5">
            {fallback.rows.map((r) => (
              <PropCard key={`${r.fd_event_id}-${r.player}-${r.stat}`} row={r} showPrices={showPrices} locked={!pro} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function UpgradeBanner({ trialUsed }: { trialUsed: boolean }) {
  return (
    <section aria-label="Upgrade" className="mt-3.5 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[14px] border border-[#3a3320] bg-ink-850 px-4 py-3.5">
      <ProTag />
      <p className="min-w-0 flex-[1_1_380px] text-sm leading-relaxed text-fg-2">
        <strong className="text-fg">You&apos;re on Free.</strong> You see every line and how it moved. Pro adds the fair no-vig
        price, Kalshi&apos;s price beside FanDuel&apos;s, matchup grades, book odds, the full Hot Seat and the season&apos;s history.
      </p>
      <Link
        href="/account?upgrade=1"
        className="inline-flex min-h-11 items-center whitespace-nowrap rounded-[10px] bg-volt-500 px-4 text-sm font-extrabold text-ink-950 hover:bg-volt-400"
      >
        {trialUsed ? "Upgrade to Pro" : "Try Pro Free for 7 Days"}
      </Link>
    </section>
  );
}

function HistoryLocked({ trialUsed }: { trialUsed: boolean }) {
  return (
    <section aria-labelledby="htl" className="relative overflow-hidden rounded-[18px] border border-ink-700 bg-ink-850">
      <div aria-hidden="true" className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3.5 p-6 opacity-45 blur-[3px]">
        <div className="h-24 rounded-[14px] bg-ink-800" /><div className="h-24 rounded-[14px] bg-ink-800" /><div className="h-24 rounded-[14px] bg-ink-800" />
        <div className="col-span-full h-64 rounded-[14px] bg-ink-800" />
      </div>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
        <ProTag />
        <h1 id="htl" className="font-display text-4xl font-extrabold uppercase">History Tracker is Pro</h1>
        <p className="max-w-md text-fg-2">Every graded line this season, with over and under rates by market.</p>
        <Link href="/account?upgrade=1" className="inline-flex min-h-12 items-center rounded-[10px] bg-volt-500 px-5 font-extrabold text-ink-950 hover:bg-volt-400">
          {trialUsed ? "Upgrade to Pro" : "Try Pro Free for 7 Days"}
        </Link>
      </div>
    </section>
  );
}

function Disclaimer() {
  return (
    <p className="mt-8 text-xs leading-relaxed text-fg-3">
      Lines from the last pre-tip snapshot. Fair % removes FanDuel&apos;s margin. Kalshi is shown only when its market is
      quoted within 6¢. Matchup grades rank the opponent&apos;s defense against the player&apos;s position this season (A+ = allows the
      most, F = the least); they describe the matchup, not whether a line is mispriced. Model edge appears only where a model
      has priced the same line. Not betting advice. 21+. Gambling problem? Call 1-800-GAMBLER.
    </p>
  );
}
