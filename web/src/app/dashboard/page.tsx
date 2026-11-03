import type { Metadata } from "next";
import Link from "next/link";
import { PAGE_SIZE, fmt, parseParams } from "@/lib/ledger";
import { fetchHistory, fetchHotSeat, fetchLedger } from "@/lib/ledger.server";
import { FilterBar } from "@/components/dashboard/filter-bar";
import { HistoryTracker } from "@/components/dashboard/history-tracker";
import { HotSeat } from "@/components/dashboard/hot-seat";
import { PropCard } from "@/components/dashboard/prop-card";

export const metadata: Metadata = { title: "Command Center" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const p = parseParams(raw);

  if (p.mode === "history") {
    const history = await fetchHistory();
    return (
      <main id="main" className="mx-auto max-w-[1320px] px-4 pb-16 pt-6 sm:px-6">
        <HistoryTracker rows={history} />
        <Disclaimer />
      </main>
    );
  }

  const [{ rows, total }, hot] = await Promise.all([fetchLedger(p), fetchHotSeat(p.date)]);

  const lastSeen = rows.reduce<string | null>((m, r) => (!m || r.last_seen > m ? r.last_seen : m), null);
  const updated = lastSeen ? fmt.tip(lastSeen) : null;
  const filtered = p.prop !== "all" || p.team !== "all" || p.lean !== "all" || p.q !== "";

  const more = new URLSearchParams();
  for (const [k, v] of Object.entries(raw)) if (typeof v === "string") more.set(k, v);
  more.set("limit", String(p.limit + PAGE_SIZE));

  return (
    <main id="main" className="mx-auto max-w-[1320px] px-4 pb-16 pt-6 sm:px-6">
      <HotSeat movers={hot.movers} plays={hot.plays} slateLabel={fmt.slate(p.date)} updated={updated} />

      <FilterBar teams={hot.teams} />

      <p aria-live="polite" className="mt-3.5 text-[13px] text-fg-3">
        {total === 0 ? "No lines" : `${Math.min(rows.length, total).toLocaleString("en-US")} of ${total.toLocaleString("en-US")} lines`}
        {filtered && " match these filters"}
      </p>

      {rows.length > 0 ? (
        <>
          <h2 className="sr-only">Prop lines</h2>
          <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] gap-3.5">
            {rows.map((r) => (
              <PropCard key={`${r.fd_event_id}-${r.player}-${r.stat}`} row={r} showPrices={p.prices} />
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

function Disclaimer() {
  return (
    <p className="mt-8 text-xs leading-relaxed text-fg-3">
      Lines from the last pre-tip snapshot. Fair % removes the book&apos;s margin. Model edge appears only where a model
      has priced the same line. Not betting advice. 21+. Gambling problem? Call 1-800-GAMBLER.
    </p>
  );
}
