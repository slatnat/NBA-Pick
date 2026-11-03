import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PAGE_SIZE, fmt, parseParams } from "@/lib/ledger";
import { fetchHistory, fetchHotSeat, fetchLedger } from "@/lib/ledger.server";
import { getMembership } from "@/lib/membership";
import { FilterBar } from "@/components/dashboard/filter-bar";
import { HistoryTracker } from "@/components/dashboard/history-tracker";
import { HotSeat } from "@/components/dashboard/hot-seat";
import { ProTag } from "@/components/dashboard/primitives";
import { PropCard } from "@/components/dashboard/prop-card";

export const metadata: Metadata = { title: "Command Center" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const m = await getMembership();
  if (!m) redirect("/login?next=/dashboard");
  const raw = await searchParams;
  const p = parseParams(raw);

  if (p.mode === "history") {
    return (
      <main id="main" className="mx-auto max-w-[1320px] px-4 pb-16 pt-6 sm:px-6">
        {m.pro ? <HistoryTracker rows={await fetchHistory()} /> : <HistoryLocked trialUsed={m.trialUsed} />}
        <Disclaimer />
      </main>
    );
  }

  const [{ rows, total }, hot] = await Promise.all([fetchLedger(p, m.pro), fetchHotSeat(p.date, m.pro)]);

  const lastSeen = rows.reduce<string | null>((acc, r) => (!acc || r.last_seen > acc ? r.last_seen : acc), null);
  const filtered = p.prop !== "all" || p.team !== "all" || p.lean !== "all" || p.q !== "";
  const more = new URLSearchParams();
  for (const [k, v] of Object.entries(raw)) if (typeof v === "string") more.set(k, v);
  more.set("limit", String(p.limit + PAGE_SIZE));

  return (
    <main id="main" className="mx-auto max-w-[1320px] px-4 pb-16 pt-6 sm:px-6">
      <HotSeat
        movers={hot.movers}
        plays={hot.plays}
        hiddenMovers={hot.hiddenMovers}
        pro={m.pro}
        slateLabel={fmt.slate(p.date)}
        updated={lastSeen ? fmt.tip(lastSeen) : null}
      />

      {!m.pro && <UpgradeBanner trialUsed={m.trialUsed} />}

      <FilterBar teams={hot.teams} pro={m.pro} />

      <p aria-live="polite" className="mt-3.5 text-[13px] text-fg-3">
        {total === 0 ? "No lines" : `${Math.min(rows.length, total).toLocaleString("en-US")} of ${total.toLocaleString("en-US")} lines`}
        {filtered && " match these filters"}
      </p>

      {rows.length > 0 ? (
        <>
          <h2 className="sr-only">Prop lines</h2>
          <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] gap-3.5">
            {rows.map((r) => (
              <PropCard key={`${r.fd_event_id}-${r.player}-${r.stat}`} row={r} showPrices={m.pro && p.prices} locked={!m.pro} />
            ))}
          </div>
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
      ) : (
        <div className="mt-3 rounded-[14px] border border-dashed border-ink-600 px-4 py-10 text-center text-fg-3">
          {filtered ? (
            <>
              No lines match these filters.{" "}
              <Link href="/dashboard" className="font-bold text-volt-500 hover:text-volt-300">Clear Filters</Link>
            </>
          ) : (
            "No lines on the board yet. Games are captured in the 75 minutes before tip."
          )}
        </div>
      )}

      <Disclaimer />
    </main>
  );
}

function UpgradeBanner({ trialUsed }: { trialUsed: boolean }) {
  return (
    <section aria-label="Upgrade" className="mt-3.5 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[14px] border border-[#3a3320] bg-ink-850 px-4 py-3.5">
      <ProTag />
      <p className="min-w-0 flex-[1_1_380px] text-sm leading-relaxed text-fg-2">
        <strong className="text-fg">You&apos;re on Free.</strong> You see every line and how it moved. Pro adds the fair no-vig
        price, book odds, the full Hot Seat, Heat Check and the season&apos;s history.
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
      Lines from the last pre-tip snapshot. Fair % removes the book&apos;s margin. Model edge appears only where a model
      has priced the same line. Not betting advice. 21+. Gambling problem? Call 1-800-GAMBLER.
    </p>
  );
}
