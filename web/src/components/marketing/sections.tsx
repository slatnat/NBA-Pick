import Link from "next/link";
import { Wordmark } from "@/components/logo";
import { STAT_LABEL, fmt, type Stat } from "@/lib/ledger";
import type { Teaser } from "@/lib/supabase/public";
import { WaitlistForm } from "./waitlist-form";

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

export function SiteHeader() {
  return (
    <header className="border-b border-ink-700/60 bg-ink-950/90">
      <nav aria-label="Main" className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-x-7 gap-y-3 px-5 py-3.5 sm:px-6">
        <Link href="/" className="mr-auto"><Wordmark size="lg" /></Link>
        <a href="#features" className="text-sm font-medium text-fg-2 hover:text-fg">What You Get</a>
        <a href="#pricing" className="text-sm font-medium text-fg-2 hover:text-fg">Pricing</a>
        <a
          href="#waitlist"
          className="inline-flex min-h-11 items-center rounded-[9px] bg-volt-500 px-4 text-sm font-bold text-ink-950 transition-[background-color,box-shadow] hover:bg-volt-400 hover:shadow-[0_0_0_4px_rgb(61_245_160/0.18)]"
        >
          Join the Waitlist
        </a>
      </nav>
    </header>
  );
}

// Fallback when tonight's board hasn't been captured yet: real lines from the
// Nov 2 afternoon pass, labelled as such.
const EXAMPLE_MOVERS = [
  { player: "Cooper Flagg", stat: "pra", team: "DAL", line: 40.5, open_line: 41.5 },
  { player: "Tyrese Maxey", stat: "pra", team: "PHI", line: 35.5, open_line: 34.5 },
  { player: "Dejounte Murray", stat: "ast", team: "MEM", line: 5.5, open_line: 6.5 },
  { player: "Devin Booker", stat: "pra", team: "GS", line: 33.5, open_line: 32.5 },
];

export function Hero({ teaser }: { teaser: Teaser | null }) {
  const live = teaser && teaser.games > 0 && teaser.movers.length > 0;
  const movers = live ? teaser.movers : EXAMPLE_MOVERS;
  const label = live ? "Biggest moves · tonight" : "Biggest moves · example from Nov 2";

  return (
    <section className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-14 px-5 pb-16 pt-20 sm:px-6">
      <div className="min-w-0 flex-[1_1_460px]">
        <p className="inline-flex items-center gap-2.5 rounded-full border border-ink-700 bg-ink-850 px-3 py-1.5 text-[13px] font-semibold text-fg-2">
          <span aria-hidden="true" className="size-2 animate-pulse-edge rounded-full bg-volt-500" />
          {teaser && teaser.games > 0
            ? `Tonight: ${teaser.games} games · ${teaser.lines.toLocaleString("en-US")} lines on the board`
            : "Launching for the 2026–27 NBA season"}
        </p>
        <h1 className="mt-5 font-display text-[clamp(52px,8vw,78px)] font-extrabold uppercase leading-[0.95]">
          Every prop line. <span className="text-volt-500">One screen.</span> Before tip.
        </h1>
        <p className="mt-5 max-w-xl text-lg leading-relaxed text-fg-2">
          LineDrift captures every NBA player prop before tip, tracks how each line drifts, prices it without the vig,
          and grades it by morning. Stop flipping between fifteen tabs.
        </p>
        <div className="mt-8"><WaitlistForm source="hero" /></div>
        <p className="mt-3 text-[13px] text-fg-3">Free account at launch. Pro is $9.99/month with the first 7 days free. 21+.</p>
      </div>

      <div className="lift flex min-w-0 flex-[1_1_400px] flex-col gap-3 rounded-[18px] border border-ink-700 bg-ink-850 p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-widest text-fg-3">{label}</span>
          {live && teaser.updated && <span className="font-mono text-xs text-fg-3">{fmt.tip(teaser.updated)}</span>}
        </div>
        <ul className="flex flex-col gap-3">
          {movers.map((m) => {
            const mv = m.line - m.open_line;
            return (
              <li key={`${m.player}-${m.stat}`} className="flex items-center gap-3.5 rounded-xl border border-ink-700 bg-ink-800 px-3.5 py-3">
                <span translate="no" aria-hidden="true" className="flex size-10 flex-none items-center justify-center rounded-[10px] border border-ink-600 bg-ink-950 font-display text-[15px] font-bold text-fg-2">
                  {m.team ?? "NBA"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold">{m.player}</p>
                  <p className="text-[13px] text-fg-3">{STAT_LABEL[m.stat as Stat] ?? m.stat}</p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-lg font-bold">{fmt.line(m.line)}</p>
                  <p className={`font-mono text-xs ${mv > 0 ? "text-over" : "text-under"}`}>
                    <span aria-hidden="true">{mv > 0 ? "▲" : "▼"}</span>
                    <span className="sr-only">{mv > 0 ? "up" : "down"}</span> from {fmt.line(m.open_line)}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

export function Stats() {
  const items = [
    ["~170", "Lines per game, every game"],
    ["2×+", "Snapshots per game before tip"],
    ["10", "Markets, points through PRA"],
    ["9:30 AM", "Central: every line graded"],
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
    { t: "See the true price", b: "Every line shows the book's real probability with its margin stripped out, so −110 and −125 stop looking the same.", c: "text-volt-500 bg-volt-950" },
    { t: "Catch the drift", b: "Opening line against the latest, flagged the moment it moves. The biggest movers are pinned to the top of your board.", c: "text-over bg-over/10" },
    { t: "Check the receipts", b: "Every line graded against the official box score. See who keeps beating their line, and whether that actually lasts.", c: "text-under bg-under/10" },
  ];
  return (
    <section id="features" className="mx-auto max-w-[1180px] scroll-mt-6 px-5 pb-10 pt-24 sm:px-6">
      <p className="text-[13px] font-bold uppercase tracking-[0.12em] text-volt-500">Built for the window before tip</p>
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

// Real streaks from the graded archive, Oct 20–31.
const HEAT = [
  { player: "Tyrese Maxey", market: "Points", hot: true, avg: 28.4, from: 21.5, to: 25.5 },
  { player: "Karl-Anthony Towns", market: "Points", hot: true, avg: 22.4, from: 18.5, to: 19.5 },
  { player: "Jalen Brunson", market: "Pts+Reb+Ast", hot: false, avg: 31.0, from: 36.5, to: 36.5 },
  { player: "Shai Gilgeous-Alexander", market: "Assists", hot: false, avg: 3.2, from: 6.5, to: 5.5 },
];

export function HeatTeaser() {
  return (
    <section aria-labelledby="heat" className="mt-14 border-y border-ink-700/60 bg-ink-900">
      <div className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-12 px-5 py-20 sm:px-6">
        <div className="min-w-0 flex-[1_1_380px]">
          <p className="text-[13px] font-bold uppercase tracking-[0.12em] text-caution">Heat Check</p>
          <h2 id="heat" className="mt-3 font-display text-[clamp(40px,6vw,52px)] font-extrabold uppercase leading-none">Who&apos;s running hot. Who&apos;s gone cold.</h2>
          <p className="mt-4 text-[17px] leading-relaxed text-fg-2">
            Every player who keeps beating their line, or keeps falling short, with the part most streak trackers leave out:
            how far the book has already moved the line to catch up.
          </p>
          <p className="mt-5 rounded-xl border border-ink-700 bg-ink-850 px-4 py-3.5 text-sm leading-relaxed text-fg-3">
            <strong className="text-fg">The receipt:</strong> in our Oct 20–31 archive, a player who went over three games
            straight went over again 47.0% of the time (217 cases). Every line, streak or not: 47.6%.
          </p>
        </div>
        <ul className="grid min-w-0 flex-[1_1_460px] grid-cols-[repeat(auto-fit,minmax(210px,1fr))] gap-3">
          {HEAT.map((h) => (
            <li key={h.player + h.market} className={`lift flex flex-col gap-3 rounded-[14px] border bg-ink-850 p-4 ${h.hot ? "border-over/35" : "border-under/35"}`}>
              <span className={`text-[11px] font-extrabold uppercase tracking-wide ${h.hot ? "text-over" : "text-under"}`}>
                {h.hot ? "Hot · 5 straight over" : "Cold · 5 straight under"}
              </span>
              <div>
                <p className="font-bold">{h.player}</p>
                <p className="text-[13px] text-fg-3">{h.market}</p>
              </div>
              <div aria-hidden="true" className="flex gap-1.5">
                {Array.from({ length: 5 }, (_, i) => (
                  <span key={i} className={`size-5 rounded-md ${h.hot ? "bg-over" : "bg-under"}`} />
                ))}
              </div>
              <p className="font-mono text-xs leading-relaxed text-fg-2">
                avg {fmt.line(h.avg)} · line {fmt.line(h.from)} → <strong className="text-fg">{fmt.line(h.to)}</strong>
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function Pricing() {
  const free = ["Every line, every game, every night", "How each line drifted before tip", "Top 3 biggest moves", "Top 2 hot and cold streaks"];
  const locked = ["Fair no-vig price", "Book odds and hold", "Full Hot Seat and Model Plays", "Every Heat Check streak", "Season history tracker"];
  const pro = ["Fair no-vig price on every line", "Book odds and hold", "The full Hot Seat and Model Plays", "Every Heat Check streak, every market", "Full-season history tracker"];
  return (
    <section id="pricing" className="mx-auto max-w-[1180px] scroll-mt-6 px-5 py-24 sm:px-6">
      <div className="text-center">
        <p className="text-[13px] font-bold uppercase tracking-[0.12em] text-fg-3">Pricing at launch</p>
        <h2 className="mt-3 font-display text-[clamp(40px,6vw,52px)] font-extrabold uppercase leading-none">Start free. Go Pro when you&apos;re ready.</h2>
      </div>
      <div className="mx-auto mt-11 flex max-w-[980px] flex-wrap items-stretch gap-5">
        <div className="lift flex min-w-0 flex-[1_1_340px] flex-col gap-5 rounded-[18px] border border-ink-700 bg-ink-850 p-8">
          <div>
            <h3 className="text-xl font-bold">Free</h3>
            <p className="mt-1 text-sm text-fg-3">Tonight&apos;s board, no card needed</p>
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
          <a href="#waitlist" className="mt-auto flex min-h-13 items-center justify-center rounded-[10px] bg-volt-500 font-extrabold text-ink-950 hover:bg-volt-400">
            Join the Waitlist
          </a>
        </div>
      </div>
    </section>
  );
}

export function WaitlistCta() {
  return (
    <section id="waitlist" aria-labelledby="wl" className="scroll-mt-6 border-t border-ink-700/60 bg-[radial-gradient(900px_400px_at_50%_0%,#10261d_0%,var(--color-ink-950)_70%)]">
      <div className="mx-auto flex max-w-3xl flex-col items-center gap-5 px-5 py-24 text-center sm:px-6">
        <h2 id="wl" className="font-display text-[clamp(40px,6vw,56px)] font-extrabold uppercase leading-none">Be first on the board.</h2>
        <p className="max-w-xl text-[17px] leading-relaxed text-fg-2">
          We&apos;re opening LineDrift soon. Leave your email and we&apos;ll send one message the day it opens. No spam, and we
          never sell your email.
        </p>
        <WaitlistForm source="cta" />
        <p className="text-[13px] text-fg-3">
          See our <Link href="/privacy" className="underline decoration-ink-500 underline-offset-2 hover:text-fg">privacy policy</Link>.
        </p>
      </div>
    </section>
  );
}

export function Faq() {
  const qs = [
    ["Is this a picks service?", "No. LineDrift shows you the market and the results so you can make your own calls faster. It doesn't tell you what to bet."],
    ["When do lines show up?", "NBA lines appear about 10 hours before tip, NFL lines up to a week before kickoff. Both update more often as the game gets closer, every 15 minutes in the final hour, and are graded by 9:30 AM Central the next morning."],
    ["Do hot streaks keep going?", "So far in our data, usually not: books move the line after a streak. Heat Check shows the streak next to how far the line has already moved, so you can judge it yourself."],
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
          For information and entertainment only. Not betting advice. 21+. Not affiliated with the NBA or any sportsbook.
          Gambling problem? Call 1-800-GAMBLER.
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
