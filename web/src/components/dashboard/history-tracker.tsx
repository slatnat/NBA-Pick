import { STAT_LABEL, fmt, type Stat } from "@/lib/ledger";
import type { HistorySummary } from "@/lib/ledger.server";

/**
 * Over/under rates by market from graded results. Each bar is drawn from the
 * 50% centre line: right (cyan) when overs won more, left (coral) when unders
 * did. The sample size sits beside every rate, because 55% of 40 lines and
 * 55% of 4,000 lines are very different claims.
 */
export function HistoryTracker({ rows }: { rows: HistorySummary[] }) {
  const total = rows.reduce((s, r) => s + r.n, 0);
  const overs = rows.reduce((s, r) => s + r.overs, 0);
  const unders = rows.reduce((s, r) => s + r.unders, 0);
  const decided = overs + unders;

  return (
    <section aria-labelledby="history" className="animate-fade-up">
      <h1 id="history" className="font-display text-4xl font-extrabold uppercase">History Tracker</h1>

      {total === 0 ? (
        <div className="mt-5 rounded-[14px] border border-dashed border-ink-600 bg-ink-850 px-5 py-6">
          <p className="font-bold">No graded lines yet</p>
          <p className="mt-1 text-sm text-fg-2">Lines are graded every morning at 9:30 AM Central. The first results appear after tonight&apos;s games.</p>
        </div>
      ) : (
        <>
          <dl className="mt-5 grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3.5">
            <Tile label="Lines graded" value={total.toLocaleString("en-US")} />
            <Tile label="Went over" value={decided ? fmt.pct(overs / decided) : "—"} tone="text-over" />
            <Tile label="Went under" value={decided ? fmt.pct(unders / decided) : "—"} tone="text-under" />
          </dl>

          <div className="mt-3.5 rounded-[14px] border border-ink-700 bg-ink-850 p-5">
            <h2 className="text-base font-bold">Over rate by market</h2>
            <p className="mt-1 text-sm text-fg-3">Centre line is 50%. Pushes excluded.</p>
            <ul className="mt-4 flex flex-col gap-3">
              {rows.map((r) => {
                const d = r.overs + r.unders;
                const rate = d ? r.overs / d : 0.5;
                const dev = Math.min(Math.abs(rate - 0.5) * 100 * 4, 50); // 12.5pp fills half the bar
                const over = rate >= 0.5;
                return (
                  <li key={r.stat} className="grid grid-cols-[120px_minmax(0,1fr)_110px] items-center gap-3">
                    <span className="text-sm text-fg-2">{STAT_LABEL[r.stat as Stat] ?? r.stat}</span>
                    <span aria-hidden="true" className="relative h-2.5 rounded bg-ink-800">
                      <span className="absolute inset-y-[-3px] left-1/2 w-px bg-ink-500" />
                      <span
                        className={`absolute inset-y-0 rounded ${over ? "bg-over" : "bg-under"}`}
                        style={over ? { left: "50%", width: `${dev}%` } : { right: "50%", width: `${dev}%` }}
                      />
                    </span>
                    <span className="text-right font-mono text-[13px]">
                      <span className={over ? "text-over" : "text-under"}>{fmt.pct(rate)}</span>
                      <span className="text-fg-3"> · {d.toLocaleString("en-US")}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </>
      )}
    </section>
  );
}

function Tile({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-[14px] border border-ink-700 bg-ink-850 p-4">
      <dt className="text-xs font-bold uppercase tracking-wider text-fg-3">{label}</dt>
      <dd className={`mt-1.5 font-mono text-3xl font-bold ${tone}`}>{value}</dd>
    </div>
  );
}
