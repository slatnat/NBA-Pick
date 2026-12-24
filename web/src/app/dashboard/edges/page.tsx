import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { todaySlate, type Sport } from "@/lib/ledger";
import { fetchEdgeBoard, fetchModelPerformance, type EdgeRow } from "@/lib/edges.server";
import { getMembership } from "@/lib/membership";
import { EdgeTable } from "@/components/edges/edge-table";
import { MODEL_INFO, Scorecards } from "@/components/edges/scorecards";
import { AutoRefresh } from "@/components/auto-refresh";
import { ProTag } from "@/components/dashboard/primitives";

export const metadata: Metadata = { title: "Edge Finder", robots: { index: false } };

type Raw = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const VIEWS = { picks: "EDGE + candidates", all: "All predictions" } as const;
type View = keyof typeof VIEWS;

const STATUS_RANK = { validated: 0, experimental: 1, failed: 2 } as const;

/** EDGE first, then unproven +EV candidates, then the rest; within each, the
 *  more reliable model first, then the higher EV. */
function rank(a: EdgeRow, b: EdgeRow) {
  const tier = (r: EdgeRow) => (r.verdict === "EDGE" ? 0 : r.candidate ? 1 : 2);
  return (
    tier(a) - tier(b) ||
    STATUS_RANK[a.model_status] - STATUS_RANK[b.model_status] ||
    (b.ev ?? -9) - (a.ev ?? -9)
  );
}

export default async function EdgeFinderPage({ searchParams }: { searchParams: Promise<Raw> }) {
  const raw = await searchParams;
  const m = await getMembership();
  if (!m) redirect("/login?next=/dashboard/edges");
  const sport: Sport = one(raw.sport)?.toUpperCase() === "NFL" ? "NFL" : "NBA";
  const view: View = one(raw.view) === "all" ? "all" : "picks";
  const model = Object.keys(MODEL_INFO).includes(one(raw.model) ?? "") ? one(raw.model)! : "all";
  const q = (one(raw.q) ?? "").trim().toLowerCase();
  const date = todaySlate();

  const [perf, board] = await Promise.all([fetchModelPerformance(sport), fetchEdgeBoard(sport, date, m.pro)]);
  const live = board.filter((r) => Date.parse(r.tip_utc) > Date.now() || r.result);
  const shown = live
    .filter((r) => model === "all" || r.model_version === model)
    // Default view: EDGEs and +EV candidates from models that haven't failed.
    // A failed model's numbers stay visible under "All predictions".
    .filter((r) => view === "all" || (r.candidate && r.model_status !== "failed"))
    .filter((r) => !q || r.player.toLowerCase().includes(q))
    .sort(rank)
    .slice(0, 400);
  const edges = live.filter((r) => r.verdict === "EDGE").length;
  const candidates = live.filter((r) => r.candidate && r.verdict !== "EDGE" && r.model_status !== "failed").length;
  const updated = live.reduce((t, r) => (r.created_at > t ? r.created_at : t), "");
  const href = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams({ sport, view, model, ...(q ? { q } : {}) });
    for (const [k, v] of Object.entries(patch)) if (v === null) p.delete(k); else p.set(k, v);
    if (p.get("view") === "picks") p.delete("view");
    if (p.get("model") === "all") p.delete("model");
    return `/dashboard/edges?${p}`;
  };

  return (
    <main id="main" className="mx-auto max-w-[1320px] px-4 pb-16 pt-6 sm:px-6">
      <AutoRefresh />
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[40px] font-extrabold uppercase leading-none">Edge Finder</h1>
          <p className="mt-2 max-w-[760px] text-sm text-fg-2">
            Five models price every {sport} prop against FanDuel and Kalshi. A prop is only marked <b className="text-volt-500">EDGE</b> when
            its model has a graded record that beats FanDuel&apos;s own price and is profitable with 90% confidence, and the bet is +2% EV or better
            after the vig. Everything else says <b>NO EDGE</b> and why.
          </p>
        </div>
        {m.pro && (
          <p className="font-mono text-xs text-fg-3">
            {edges} EDGE · {candidates} unproven candidates · updated {updated ? new Date(updated).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET" : "—"}
          </p>
        )}
      </header>

      <section aria-labelledby="scorecards" className="mt-6">
        <h2 id="scorecards" className="mb-2.5 text-xs font-bold uppercase tracking-widest text-fg-3">Model track records · {sport}</h2>
        <Scorecards perf={perf} />
      </section>

      <section aria-labelledby="board" className="mt-7">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 id="board" className="mr-3 text-xs font-bold uppercase tracking-widest text-fg-3">Tonight&apos;s board</h2>
          {(Object.keys(VIEWS) as View[]).map((v) => (
            <Chip key={v} href={href({ view: v })} on={view === v}>{VIEWS[v]}</Chip>
          ))}
          <span className="mx-1 h-5 w-px bg-ink-700" />
          <Chip href={href({ model: "all" })} on={model === "all"}>All models</Chip>
          {Object.entries(MODEL_INFO).map(([v, i]) => (
            <Chip key={v} href={href({ model: v })} on={model === v}>{i.name}</Chip>
          ))}
        </div>
        {m.pro ? (
          <EdgeTable rows={shown} />
        ) : (
          <Link href="/account?upgrade=1" className="flex items-center gap-3 rounded-[14px] border border-dashed border-ink-600 bg-ink-850 p-5 hover:border-ink-500">
            <ProTag />
            <span className="text-sm font-semibold">Upgrade to Pro to see every model&apos;s price on every prop tonight.</span>
          </Link>
        )}
      </section>

      <section aria-labelledby="how" className="mt-8 rounded-[14px] border border-ink-700 bg-ink-850 p-5 text-sm leading-relaxed text-fg-2">
        <h2 id="how" className="mb-2 font-bold text-fg">How to read this</h2>
        <ul className="list-disc space-y-1.5 pl-5">
          <li><b>Fair P(o)</b> is FanDuel&apos;s probability of the over with its margin removed. <b>Model P(o)</b> is the model&apos;s own.</li>
          <li><b>Best bet</b> is the side and venue with the highest expected value: FanDuel at its posted odds, or Kalshi at the ask plus its 0.07 × P × (1−P) per-contract fee.</li>
          <li><b>Edge</b> is the model&apos;s chance of that side minus the break-even chance at that price. <b>EV</b> is expected profit per $1 after the vig or fee.</li>
          <li><b>Stake</b> is a quarter-Kelly bet size where 1u is 1% of your bankroll, capped at 3u. It scales with the edge and the odds: a +200 bet gets less than a −120 bet at the same edge, because it loses more often. Sizing only helps on bets that already have an edge; it can&apos;t make a losing bet win, so only EDGE rows get a stake.</li>
          <li><b>Unproven</b> means the numbers clear +2% EV but the model hasn&apos;t earned trust yet. Disagreeing with the line is not the same as beating it; most of the time the line is right.</li>
          <li>Every prediction is saved with its time and model version and graded after the game. The track records above are built only from those saved predictions: <b>Backtest</b> replays past slates using only data available before each game; <b>Live</b> is everything since the Edge Finder went live.</li>
        </ul>
        <p className="mt-3 text-xs text-fg-3">For information only, not betting advice. Bet only what you can afford to lose.</p>
      </section>
    </main>
  );
}

function Chip({ href, on, children }: { href: string; on: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={on ? "true" : undefined}
      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${on ? "border-fg bg-fg text-ink-950" : "border-ink-700 text-fg-2 hover:text-fg"}`}
    >
      {children}
    </Link>
  );
}
