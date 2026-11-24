import { STAT_LABEL, fmt } from "@/lib/ledger";
import type { InjuryRow } from "@/lib/ledger.server";

/**
 * Injury Watch. A regular ruled out tonight, and his teammates' lines:
 * where each opened, where it stood when the news broke, where it is now,
 * and what the teammate has averaged with and without him this season.
 *
 * Why it's here: across Nov 2026, when 2+ regulars sat, teammates' props at
 * the OPENING line went over 54.9% against a 49% fair price, and FanDuel had
 * closed that gap by tip. The value is the window before the line catches up,
 * so a line that hasn't moved since the news is flagged.
 */
export function InjuryWatch({ rows: all }: { rows: InjuryRow[] }) {
  // Only lines that have actually moved since they opened.
  const rows = all.filter((r) => r.open_line != null && r.line_now != null && r.line_now !== r.open_line);
  if (!rows.length) return null;
  const groups = new Map<string, InjuryRow[]>();
  for (const r of rows) groups.set(`${r.out_team}|${r.out_player}`, [...(groups.get(`${r.out_team}|${r.out_player}`) ?? []), r]);

  return (
    <section aria-labelledby="injury-watch" className="mt-5 rounded-[18px] border border-ink-700 bg-ink-850 p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="injury-watch" className="font-display text-2xl font-extrabold uppercase">Injury Watch</h2>
        <p className="text-xs text-fg-3">Regulars ruled out tonight and the teammates&apos; lines that have moved</p>
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        {[...groups.values()].map((g) => {
          const o = g[0]!;
          const props = [...g]
            .sort((a, b) => lift(b) - lift(a))
            .slice(0, 8);
          return (
            <article key={o.out_team + o.out_player} className="rounded-[14px] border border-ink-700 bg-ink-950 p-3.5">
              <header className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-bold">{o.out_player}</span>
                <span className="font-mono text-xs text-fg-3">{o.out_team}</span>
                <span className={`rounded px-1.5 text-[11px] font-bold ${o.status === "Out" ? "bg-under/15 text-under" : "bg-caution/15 text-caution"}`}>{o.status}</span>
                <span className="text-xs text-fg-3">
                  {Math.round(o.out_min_avg)} min/g · news {ago(o.status_since)}
                  {o.missed_streak > 0 && ` · missed ${o.missed_streak} straight`}
                </span>
              </header>
              {o.detail && <p className="mt-1 text-xs text-fg-3">{o.detail}</p>}
              <table className="mt-2.5 w-full text-left text-xs">
                <thead className="text-fg-3">
                  <tr>
                    <th className="py-1 font-semibold">Teammate</th>
                    <th className="py-1 font-semibold">Line: open → now</th>
                    <th className="py-1 font-semibold" title="This season, with him / without him">With / without</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {props.map((r) => {
                    const stale = r.line_at_news != null && r.line_now != null && r.line_now === r.line_at_news && Date.parse(r.tip_utc) > Date.now();
                    const mv = r.open_line != null && r.line_now != null ? r.line_now - r.open_line : 0;
                    return (
                      <tr key={r.teammate + r.stat} className="border-t border-ink-800">
                        <td className="py-1.5 font-sans">
                          {r.teammate} <span className="text-fg-3">{(STAT_LABEL as Record<string, string>)[r.stat] ?? r.stat}</span>
                        </td>
                        <td className="py-1.5">
                          {r.open_line != null ? fmt.line(r.open_line) : "—"} → {r.line_now != null ? fmt.line(r.line_now) : "—"}
                          {mv !== 0 && <span className={mv > 0 ? "text-over" : "text-under"}> {mv > 0 ? "+" : ""}{fmt.line(mv)}</span>}
                          {stale && <span className="ml-1.5 rounded bg-volt-950 px-1 font-sans text-[10px] font-bold text-volt-500">not moved since news</span>}
                        </td>
                        <td className="py-1.5">
                          {r.avg_with != null ? fmt.line(round1(r.avg_with)) : "—"} /{" "}
                          {r.avg_without != null && r.games_without >= 2 ? (
                            <span className="text-fg">{fmt.line(round1(r.avg_without))} <span className="text-fg-3">({r.games_without}g)</span></span>
                          ) : (
                            <span className="text-fg-3">no games</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </article>
          );
        })}
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-fg-3">
        &ldquo;Not moved since news&rdquo; means FanDuel&apos;s line is the same as when we first saw the injury. Past slates: when two or
        more regulars sat, teammates&apos; opening lines went over 55% of the time; by tip FanDuel had usually adjusted. Not betting advice.
      </p>
    </section>
  );
}

const round1 = (v: number) => Math.round(v * 10) / 10;
/** Biggest with/without gap first; props with no without-sample after. */
const lift = (r: InjuryRow) => (r.avg_without != null && r.avg_with != null && r.games_without >= 2 ? Math.abs(r.avg_without - r.avg_with) + 100 : 0) + (r.line_now ?? 0) / 100;

function ago(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 60) return `${m}m ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)}h ago`;
  return `${Math.round(m / 1440)}d ago`;
}
