"use client";

import { useEffect, useId, useRef, useState } from "react";
import { POSITION_GROUP_LABEL, STAT_LABEL, fmt, positionGroup, type Grade, type LedgerRow } from "@/lib/ledger";

const GRADE_STYLE: Record<Grade, string> = {
  "A+": "bg-volt-500 text-ink-950 shadow-[0_0_18px_rgb(61_245_160/0.45)]",
  A: "bg-volt-500/85 text-ink-950",
  B: "bg-over/20 text-over",
  C: "bg-ink-700 text-fg-2",
  D: "bg-under/15 text-under/90",
  F: "bg-under/25 text-under",
};

const BANDS: [Grade, string][] = [
  ["A+", "5 defenses that allow the most"],
  ["A", "next softest"],
  ["B", "softer than average"],
  ["C", "about average"],
  ["D", "tougher than average"],
  ["F", "5 defenses that allow the least"],
];

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}

const one = (x: number) => fmt.line(x);

/**
 * Matchup grade with its reasoning. Click (or tap, or Enter) the grade to
 * open a panel that says exactly what the grade is built from: what this
 * opponent allows to the player's position for this stat, where that ranks,
 * the league average, the sample size, and the player's own recent numbers.
 */
export function GradeReason({ row }: { row: LedgerRow }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const ref = useRef<HTMLDivElement>(null);

  // close on Escape or a click outside
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onClick = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  const grade = row.matchup_grade;
  const group = positionGroup(row.sport, row.pos);
  const stat = STAT_LABEL[row.stat]?.toLowerCase() ?? row.stat;

  if (!grade || row.matchup_rank == null || row.matchup_n == null || !row.opponent || !group) {
    return (
      <span className="flex w-14 flex-none flex-col items-center gap-1" title="Not enough games yet to grade this matchup">
        <span className="flex size-12 items-center justify-center rounded-xl border border-dashed border-ink-600 font-display text-lg font-bold text-fg-3">–</span>
        <span className="text-[10px] font-bold uppercase tracking-wider text-fg-3">Matchup</span>
      </span>
    );
  }

  const softest = row.matchup_n - row.matchup_rank + 1; // 1 = allows the most
  const ctx = row.grade_ctx;
  const form = row.form;
  const groupLabel = POSITION_GROUP_LABEL[group] ?? group;
  const feel = grade === "A+" || grade === "A" ? "Soft" : grade === "F" || grade === "D" ? "Tough" : "Neutral";

  return (
    <div ref={ref} className="relative flex w-14 flex-none flex-col items-center gap-1">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className={`flex size-12 items-center justify-center rounded-xl font-display text-2xl font-extrabold transition-transform hover:scale-105 ${GRADE_STYLE[grade]}`}
      >
        <span className="sr-only">Matchup grade {grade}. Show why.</span>
        <span aria-hidden="true">{grade}</span>
      </button>
      <span aria-hidden="true" className="text-[10px] font-bold uppercase tracking-wider text-fg-3">{feel} ⓘ</span>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={`Why ${row.player} gets a ${grade}`}
          className="absolute right-0 top-[72px] z-20 w-[min(320px,85vw)] rounded-[14px] border border-ink-600 bg-ink-900 p-4 text-left text-[13px] leading-relaxed text-fg-2 shadow-[0_18px_40px_rgb(0_0_0/0.55)]"
        >
          <p className="text-sm font-bold text-fg">
            Why {grade}: {feel.toLowerCase()} matchup
          </p>
          <p className="mt-2">
            <strong className="text-fg">{row.opponent}</strong> has allowed{" "}
            <strong className="font-mono text-fg">{row.matchup_allowed != null ? one(row.matchup_allowed) : "—"}</strong>{" "}
            {stat} per game to {groupLabel} this season, the{" "}
            <strong className="text-fg">{ordinal(softest)} most</strong> of {row.matchup_n} teams
            {ctx?.def_games ? <> over {ctx.def_games} games</> : null}.
          </p>
          {ctx?.league_avg != null && (
            <p className="mt-1.5">
              League average: <span className="font-mono text-fg">{one(ctx.league_avg)}</span>
              {row.matchup_allowed != null && (
                <>
                  {" "}
                  ({row.matchup_allowed >= ctx.league_avg ? "+" : "−"}
                  {one(Math.abs(row.matchup_allowed - ctx.league_avg))} vs average)
                </>
              )}
              . Range: <span className="font-mono">{one(ctx.min)}</span> to <span className="font-mono">{one(ctx.max)}</span>.
            </p>
          )}

          {form && form.games > 0 && row.stat !== "anytime_td" && (
            <p className="mt-2 border-t border-ink-700 pt-2">
              <strong className="text-fg">{row.player}</strong> this season:{" "}
              <span className="font-mono text-fg">{one(form.season_avg)}</span> per game ({form.games} games)
              {form.last5_avg != null && form.games > 5 && (
                <>
                  , <span className="font-mono text-fg">{one(form.last5_avg)}</span> over his last 5
                </>
              )}
              . Line: <span className="font-mono text-fg">{one(row.line)}</span>.
            </p>
          )}
          {form && form.games > 0 && row.stat === "anytime_td" && (
            <p className="mt-2 border-t border-ink-700 pt-2">
              <strong className="text-fg">{row.player}</strong> has scored in{" "}
              <span className="font-mono text-fg">{fmt.pct(form.season_avg)}</span> of his {form.games} games this season.
            </p>
          )}

          <details className="mt-2 border-t border-ink-700 pt-2">
            <summary className="cursor-pointer font-semibold text-fg-2 hover:text-fg">How grades work</summary>
            <ul className="mt-1.5 space-y-0.5">
              {BANDS.map(([g, d]) => (
                <li key={g} className={g === grade ? "font-bold text-fg" : ""}>
                  <span className="inline-block w-6 font-mono">{g}</span> {d}
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-fg-3">
              Ranked from every box score this season. A defense needs 3+ games to be graded. A grade describes the matchup,
              not whether the line is mispriced, and early-season samples are small.
            </p>
          </details>
        </div>
      )}
    </div>
  );
}
