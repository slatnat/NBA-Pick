import Link from "next/link";
import { Wordmark } from "@/components/logo";
import { STAT_LABEL, fmt, type Stat } from "@/lib/ledger";
import type { Board, BoardMover, SportBoard } from "@/lib/supabase/public";

const Check = () => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" className="mt-0.5 flex-none">
    <path d="M4 9.5l3 3 7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-volt-500" />
  </svg>
);
const Lock = ({ className = "" }: { className?: string }) => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" className={`flex-none ${className}`}>
    <rect x="3" y="7" width="10" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
    <path d="M5.5 7V5a2.5 2.5 0 015 0v2" stroke="currentColor" strokeWidth="1.6" />
  </svg>
);

const primary =
  "inline-flex min-h-12 items-center justify-center rounded-[10px] bg-volt-500 px-5 font-extrabold text-ink-950 transition-[background-color,box-shadow] hover:bg-volt-400 hover:shadow-[0_0_0_4px_rgb(61_245_160/0.18)]";
const secondary =
  "inline-flex min-h-12 items-center justify-center rounded-[10px] border border-ink-600 px-5 font-bold text-fg hover:border-ink-500 hover:bg-ink-800";

/** "5 min ago" style label from an ISO time, relative to the board's own clock. */
function ago(iso: string | null, now: string): string | null {
  if (!iso) return null;
  const mins = Math.max(0, Math.round((new Date(now).getTime() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  return h < 24 ? `${h} hr ago` : null;
}

export function SiteHeader() {
  return (
    <header className="border-b border-ink-700/60 bg-ink-950/90">
      <nav aria-label="Main" className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3.5 sm:px-6">
        <Link href="/" className="mr-auto"><Wordmark size="lg" /></Link>
        <a href="#board" className="text-sm font-medium text-fg-2 hover:text-fg">Live Board</a>
        <a href="#pricing" className="text-sm font-medium text-fg-2 hover:text-fg">Pricing</a>
        <Link href="/login" className="text-sm font-semibold text-fg-2 hover:text-fg">Log In</Link>
        <Link href="/signup" className="inline-flex min-h-11 items-center rounded-[9px] bg-volt-500 px-4 text-sm font-bold text-ink-950 transition-[background-color,box-shadow] hover:bg-volt-400 hover:shadow-[0_0_0_4px_rgb(61_245_160/0.18)]">
          Start Free
        </Link>
      </nav>
    </header>
  );
}

function headline(b: Board | null): string {
  if (!b) return "NBA + NFL player props, tracked live";
  const parts: string[] = [];
  if (b.NFL.live && b.NFL.lines) parts.push(`NFL: ${b.NFL.games} games · ${b.NFL.lines.toLocaleString("en-US")} lines this week`);
  if (b.NBA.live && b.NBA.lines) parts.push(`NBA: ${b.NBA.games} games · ${b.NBA.lines.toLocaleString("en-US")} lines tonight`);
  return parts.length ? parts.join("  ·  ") : "NBA + NFL player props, tracked live";
}

export function Hero({ board }: { board: Board | null }) {
  // Prefer a live board; NBA first when both are live.
  const pick: { sport: "NBA" | "NFL"; b: SportBoard } | null = !board
    ? null
    : board.NBA.live && board.NBA.movers.length
      ? { sport: "NBA", b: board.NBA }
      : board.NFL.live && board.NFL.movers.length
        ? { sport: "NFL", b: board.NFL }
        : board.NBA.movers.length
          ? { sport: "NBA", b: board.NBA }
          : board.NFL.movers.length
            ? { sport: "NFL", b: board.NFL }
            : null;

  return (
    <section className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-14 px-5 pb-16 pt-20 sm:px-6">
      <div className="min-w-0 flex-[1_1_460px]">
        <p className="inline-flex items-center gap-2.5 rounded-full border border-ink-700 bg-ink-850 px-3 py-1.5 text-[13px] font-semibold text-fg-2">
          <span aria-hidden="true" className="size-2 animate-pulse-edge rounded-full bg-volt-500" />
          {headline(board)}
        </p>
        <h1 className="mt-5 font-display text-[clamp(52px,8vw,78px)] font-extrabold uppercase leading-[0.95]">
          Every prop line. <span className="text-volt-500">One screen.</span> Before the game.
        </h1>
        <p className="mt-5 max-w-xl text-lg leading-relaxed text-fg-2">
          LineDrift tracks every NBA and NFL player prop on FanDuel as it moves, prices it without the vig, puts
          Kalshi&apos;s price beside it, grades the matchup, and settles every line the morning after.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/signup" className={primary}>Start Free</Link>
          <Link href="/signup?plan=pro" className={secondary}>Try Pro Free for 7 Days</Link>
        </div>
        <p className="mt-3 text-[13px] text-fg-3">Free account, no card. Pro is $9.99/month after a 7-day free trial. 21+.</p>
      </div>

      <div className="lift flex min-w-0 flex-[1_1_400px] flex-col gap-3 rounded-[18px] border border-ink-700 bg-ink-850 p-4">
        {pick ? (
          <Movers sport={pick.sport} b={pick.b} now={board!.now} />
        ) : (
          <p className="px-2 py-8 text-center text-sm text-fg-3">
            Lines appear here as soon as FanDuel posts them, and update every 15 minutes before the game.
          </p>
        )}
      </div>
    </section>
  );
}

function Movers({ sport, b, now }: { sport: "NBA" | "NFL"; b: SportBoard; now: string }) {
  const updated = ago(b.updated, now);
  const label = b.live
    ? `Biggest moves · ${sport} ${sport === "NFL" ? "this week" : "tonight"}`
    : `Biggest moves · ${sport} · ${b.from ? fmt.slate(b.from) : "last slate"}`;
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-bold uppercase tracking-widest text-fg-3">{label}</span>
        {b.live && updated && (
          <span className="inline-flex items-center gap-1.5 font-mono text-xs text-fg-3">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-volt-500" /> updated {updated}
          </span>
        )}
      </div>
      <ul className="flex flex-col gap-3">
        {b.movers.map((m) => <MoverRow key={`${m.player}-${m.stat}`} m={m} />)}
      </ul>
    </>
  );
}

function MoverRow({ m }: { m: BoardMover }) {
  const up = m.move > 0;
  const hex = m.color && /^[0-9a-f]{6}$/i.test(m.color) ? m.color : null;
  return (
    <li className="flex items-center gap-3.5 rounded-xl border border-ink-700 bg-ink-800 px-3.5 py-3">
      <span
        translate="no"
        aria-hidden="true"
        className={`flex size-10 flex-none items-center justify-center rounded-full font-display text-[13px] font-extrabold ${hex ? "text-white" : "border border-ink-600 bg-ink-950 text-fg-2"}`}
        style={hex ? { background: `#${hex}` } : undefined}
      >
        {m.team ?? "—"}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold">{m.player}</p>
        <p className="truncate text-[13px] text-fg-3">
          {STAT_LABEL[m.stat as Stat] ?? m.stat}
          {m.opponent ? ` · vs ${m.opponent}` : ""}
        </p>
      </div>
      <div className="text-right">
        <p className="font-mono text-lg font-bold">{fmt.line(m.line)}</p>
        <p className={`font-mono text-xs ${up ? "text-over" : "text-under"}`}>
          <span aria-hidden="true">{up ? "▲" : "▼"}</span>
          <span className="sr-only">{up ? "up" : "down"}</span> from {fmt.line(m.open_line)}
        </p>
      </div>
    </li>
  );
}

export function Stats({ board }: { board: Board | null }) {
  const lines = board ? (board.NBA.live ? board.NBA.lines : 0) + (board.NFL.live ? board.NFL.lines : 0) : 0;
  const items: [string, string][] = [
    [lines ? lines.toLocaleString("en-US") : "NBA + NFL", lines ? "Lines on the board right now" : "Both sports, one board"],
    ["15 min", "How often lines update in the final hour"],
    [board?.kalshi_matched ? board.kalshi_matched.toLocaleString("en-US") : "Kalshi", board?.kalshi_matched ? "Lines with a live Kalshi price beside FanDuel" : "Prices beside FanDuel's"],
    [board?.graded?.lines ? board.graded.lines.toLocaleString("en-US") : "Every", board?.graded?.lines ? `Lines settled from ${board.graded.date ? fmt.slate(board.graded.date) : "the last slate"}` : "Line settled the morning after"],
  ];
  return (
    <section aria-label="By the numbers" className="border-y border-ink-700/60 bg-ink-900">
      <dl className="mx-auto grid max-w-[1180px] grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-6 px-5 py-7 sm:px-6">
        {items.map(([v, l]) => (
          <div key={l}>
            <dt className="sr-only">{l}</dt>
            <dd className="font-display text-[44px] font-extrabold leading-none">{v}</dd>
            <dd className="mt-1.5 text-sm text-fg-3">{l}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function Features() {
  const items = [
    { t: "See the true price", b: "Every line shows FanDuel's real probability with its margin stripped out, so −110 and −125 stop looking the same.", c: "text-volt-500 bg-volt-950" },
    { t: "Catch the drift", b: "Opening line against the latest, checked every 15 minutes before the game. The biggest movers are pinned to the top of your board.", c: "text-over bg-over/10" },
    { t: "Second opinion from Kalshi", b: "Where Kalshi trades the same line, its price sits next to FanDuel's. When two live markets disagree by 5+ points, you'll see it.", c: "text-caution bg-caution/10" },
    { t: "Matchup grades", b: "Every player's opponent, ranked by what it allows to his position this season. A+ is the softest matchup in the league, F the toughest.", c: "text-volt-500 bg-volt-950" },
    { t: "Check the receipts", b: "Every line settled against the official box score the next morning, so you can see what the market got right.", c: "text-under bg-under/10" },
    { t: "NBA and NFL", b: "Tonight's NBA slate and the whole NFL week, with passing, rushing, receiving and anytime-TD props.", c: "text-over bg-over/10" },
  ];
  return (
    <section id="features" className="mx-auto max-w-[1180px] scroll-mt-6 px-5 pb-10 pt-24 sm:px-6">
      <p className="text-[13px] font-bold uppercase tracking-[0.12em] text-volt-500">Built for the window before the game</p>
      <h2 className="mt-3 max-w-3xl font-display text-[clamp(40px,6vw,52px)] font-extrabold uppercase leading-none">Do your homework in minutes, not an hour.</h2>
      <div className="mt-11 grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-5">
        {items.map((i) => (
          <div key={i.t} className="lift rounded-card border border-ink-700 bg-ink-850 p-7">
            <span aria-hidden="true" className={`block size-9 rounded-[9px] ${i.c}`} />
            <h3 className="mt-4 text-xl font-bold">{i.t}</h3>
            <p className="mt-2.5 leading-relaxed text-fg-2">{i.b}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Both sports side by side, straight from the database. */
export function LiveBoard({ board }: { board: Board | null }) {
  return (
    <section id="board" aria-labelledby="board-h" className="mt-14 scroll-mt-6 border-y border-ink-700/60 bg-ink-900">
      <div className="mx-auto max-w-[1180px] px-5 py-20 sm:px-6">
        <p className="text-[13px] font-bold uppercase tracking-[0.12em] text-volt-500">Live board</p>
        <h2 id="board-h" className="mt-3 font-display text-[clamp(40px,6vw,52px)] font-extrabold uppercase leading-none">What&apos;s on the board right now.</h2>
        <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-fg-2">
          This page refreshes itself every minute. Sign in for every line, the fair price, Kalshi and matchup grades.
        </p>
        <div className="mt-10 grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-5">
          {(["NBA", "NFL"] as const).map((sport) => (
            <SportTile key={sport} sport={sport} b={board?.[sport] ?? null} now={board?.now ?? new Date().toISOString()} />
          ))}
        </div>
        {board?.graded?.lines ? (
          <p className="mt-5 rounded-xl border border-ink-700 bg-ink-850 px-4 py-3.5 text-sm leading-relaxed text-fg-3">
            <strong className="text-fg">Last settled:</strong> {board.graded.date ? fmt.slate(board.graded.date) : "last slate"},{" "}
            {board.graded.lines.toLocaleString("en-US")} lines: {board.graded.overs.toLocaleString("en-US")} went over,{" "}
            {board.graded.unders.toLocaleString("en-US")} under. Books price these close to a coin flip, which is why the price
            and the movement matter more than the pick.
          </p>
        ) : null}
      </div>
    </section>
  );
}

function SportTile({ sport, b, now }: { sport: "NBA" | "NFL"; b: SportBoard | null; now: string }) {
  const icon = sport === "NBA" ? "🏀" : "🏈";
  const updated = b ? ago(b.updated, now) : null;
  const href = sport === "NFL" ? "/dashboard?sport=NFL" : "/dashboard";
  return (
    <div className="lift flex flex-col gap-4 rounded-[18px] border border-ink-700 bg-ink-850 p-6">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-display text-3xl font-extrabold uppercase"><span aria-hidden="true">{icon}</span> {sport}</h3>
        {b?.live ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-volt-950 px-2.5 py-1 text-xs font-bold text-volt-500">
            <span aria-hidden="true" className="size-1.5 animate-pulse-edge rounded-full bg-volt-500" /> Live
          </span>
        ) : (
          <span className="rounded-full bg-ink-800 px-2.5 py-1 text-xs font-bold text-fg-3">No games right now</span>
        )}
      </div>
      {b?.live ? (
        <p className="text-fg-2">
          <strong className="font-mono text-2xl text-fg">{b.lines.toLocaleString("en-US")}</strong> lines across{" "}
          <strong className="text-fg">{b.games}</strong> {b.games === 1 ? "game" : "games"}{" "}
          {sport === "NFL" ? "this week" : "tonight"}
          {updated && <span className="text-fg-3"> · updated {updated}</span>}
        </p>
      ) : (
        <p className="text-fg-2">
          {b?.next ? <>Next slate: <strong className="text-fg">{fmt.slate(b.next)}</strong>. </> : null}
          {sport === "NBA" ? "Lines go up about 10 hours before tip." : "Lines go up as much as a week before kickoff."}
        </p>
      )}
      {b && b.movers.length > 0 && (
        <ul className="flex flex-col gap-2.5">
          {!b.live && b.from && <li className="text-xs font-bold uppercase tracking-widest text-fg-3">Last slate · {fmt.slate(b.from)}</li>}
          {b.movers.slice(0, 3).map((m) => <MoverRow key={`${m.player}-${m.stat}`} m={m} />)}
        </ul>
      )}
      {b?.live && b.movers.length === 0 && (
        <p className="text-sm text-fg-3">No line has moved yet. Moves show up here as the books adjust.</p>
      )}
      <Link href={href} className="mt-auto text-sm font-bold text-volt-500 hover:text-volt-300">Open the {sport} board →</Link>
    </div>
  );
}

export function Pricing() {
  const free = ["Every NBA and NFL line, every game", "How each line drifted before the game", "Each player's team and position", "Top 3 biggest moves"];
  const locked = ["Fair no-vig price", "Kalshi price beside FanDuel", "Matchup grades", "Book odds and hold", "Season history tracker"];
  const pro = ["Fair no-vig price on every line", "Kalshi's price beside FanDuel's, with big gaps flagged", "Matchup grade on every player", "Book odds and hold", "The full Hot Seat", "Full-season history tracker"];
  return (
    <section id="pricing" className="mx-auto max-w-[1180px] scroll-mt-6 px-5 py-24 sm:px-6">
      <div className="text-center">
        <p className="text-[13px] font-bold uppercase tracking-[0.12em] text-fg-3">Pricing</p>
        <h2 className="mt-3 font-display text-[clamp(40px,6vw,52px)] font-extrabold uppercase leading-none">Start free. Go Pro when you&apos;re ready.</h2>
      </div>
      <div className="mx-auto mt-11 flex max-w-[980px] flex-wrap items-stretch gap-5">
        <div className="lift flex min-w-0 flex-[1_1_340px] flex-col gap-5 rounded-[18px] border border-ink-700 bg-ink-850 p-8">
          <div>
            <h3 className="text-xl font-bold">Free</h3>
            <p className="mt-1 text-sm text-fg-3">The whole board, no card needed</p>
          </div>
          <p className="flex items-baseline gap-2"><span className="font-display text-7xl font-extrabold leading-none">$0</span><span className="text-fg-3">forever</span></p>
          <ul className="flex flex-col gap-3 text-[15px] text-fg-2">
            {free.map((f) => <li key={f} className="flex gap-2.5"><Check />{f}</li>)}
            {locked.map((f) => (
              <li key={f} className="flex gap-2.5 text-[#4b5563]">
                <Lock className="mt-0.5" />
                <span className="line-through decoration-ink-600">{f}</span>
                <span className="ml-auto self-center text-[10px] font-extrabold tracking-wider text-caution">PRO</span>
              </li>
            ))}
          </ul>
          <Link href="/signup" className={`mt-auto ${secondary}`}>Start Free</Link>
        </div>
        <div className="lift relative flex min-w-0 flex-[1_1_400px] flex-col gap-5 rounded-[18px] border-[1.5px] border-volt-500 bg-[linear-gradient(180deg,#102a20_0%,var(--color-ink-850)_45%)] p-8 shadow-[0_0_0_6px_rgb(61_245_160/0.06)]">
          <span className="absolute -top-3 left-8 rounded-md bg-volt-500 px-2.5 py-1 text-xs font-extrabold uppercase tracking-wider text-ink-950">First 7 days free</span>
          <div>
            <h3 className="text-xl font-bold">Pro</h3>
            <p className="mt-1 text-sm text-fg-3">The full analysis layer</p>
          </div>
          <p className="flex items-baseline gap-2"><span className="font-display text-7xl font-extrabold leading-none">$9.99</span><span className="text-fg-3">/ month after your trial</span></p>
          <ul className="flex flex-col gap-3 text-[15px] text-fg-2">
            <li className="text-sm font-bold text-fg">Everything in Free, plus:</li>
            {pro.map((f) => <li key={f} className="flex gap-2.5"><Check />{f}</li>)}
          </ul>
          <Link href="/signup?plan=pro" className={`mt-auto ${primary}`}>Try Pro Free for 7 Days</Link>
        </div>
      </div>
    </section>
  );
}

export function FinalCta() {
  return (
    <section aria-labelledby="cta" className="border-t border-ink-700/60 bg-[radial-gradient(900px_400px_at_50%_0%,#10261d_0%,var(--color-ink-950)_70%)]">
      <div className="mx-auto flex max-w-3xl flex-col items-center gap-5 px-5 py-24 text-center sm:px-6">
        <h2 id="cta" className="font-display text-[clamp(40px,6vw,56px)] font-extrabold uppercase leading-none">Get on the board.</h2>
        <p className="max-w-xl text-[17px] leading-relaxed text-fg-2">
          Make a free account in under a minute and see every line right now. Upgrade to Pro whenever you want the full
          picture.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link href="/signup" className={primary}>Start Free</Link>
          <Link href="/signup?plan=pro" className={secondary}>Try Pro Free for 7 Days</Link>
        </div>
      </div>
    </section>
  );
}

export function Faq() {
  const qs = [
    ["Is this a picks service?", "No. LineDrift shows you the market and the results so you can make your own calls faster. It doesn't tell you what to bet."],
    ["When do lines show up?", "NBA lines appear about 10 hours before tip, NFL lines up to a week before kickoff. Both update more often as the game gets closer, every 15 minutes in the final hour. Every line is settled against the box score the next morning."],
    ["What is a matchup grade?", "How the player's opponent has defended his position this season for that stat. A+ means one of the five defenses that allow the most; F means one of the five that allow the least. It describes the matchup. It doesn't say the line is wrong."],
    ["Why show Kalshi?", "Kalshi is a regulated exchange where traders set the price. When it trades the same line, its price is a second opinion on FanDuel's. We only show it when Kalshi's market is actively quoted."],
    ["Will I be charged during the Pro trial?", "No. You pay $0 for 7 days, and we email you before the trial ends. Cancel before day 7 and you're never charged."],
  ];
  return (
    <section aria-labelledby="faq" className="border-t border-ink-700/60">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 px-5 py-20 sm:px-6">
        <h2 id="faq" className="font-display text-4xl font-extrabold uppercase">Questions</h2>
        {qs.map(([q, a]) => (
          <div key={q}>
            <h3 className="text-[17px] font-bold">{q}</h3>
            <p className="mt-1.5 leading-relaxed text-fg-2">{a}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-ink-700/60 bg-ink-900">
      <div className="mx-auto flex max-w-[1180px] flex-wrap justify-between gap-x-8 gap-y-4 px-5 py-8 text-[13px] leading-relaxed text-fg-3 sm:px-6">
        <p className="max-w-2xl">
          For information and entertainment only. Not betting advice. 21+. Not affiliated with the NBA, the NFL, Kalshi or
          any sportsbook. Gambling problem? Call 1-800-GAMBLER.
        </p>
        <nav aria-label="Legal" className="flex gap-5">
          <Link href="/terms" className="hover:text-fg">Terms</Link>
          <Link href="/privacy" className="hover:text-fg">Privacy</Link>
          <Link href="/refunds" className="hover:text-fg">Refunds</Link>
        </nav>
      </div>
    </footer>
  );
}
