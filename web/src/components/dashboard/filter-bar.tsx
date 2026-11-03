"use client";

import { PROP_CHIPS } from "@/lib/ledger";
import { ProTag } from "./primitives";
import { useUrlState } from "./use-url-state";

/**
 * Sticky filter bar. Every control writes to the URL, so the server renders
 * the filtered page and the view is shareable.
 */
export function FilterBar({ teams, pro }: { teams: string[]; pro: boolean }) {
  const { params, set, pending } = useUrlState();
  const team = params.get("team") ?? "all";
  const prop = params.get("prop") ?? "all";
  const sport = params.get("sport")?.toUpperCase() === "NFL" ? "NFL" : "NBA";
  const lean = pro ? (params.get("lean") ?? "all") : "all";
  const prices = pro && params.get("prices") !== "0";

  return (
    <section
      aria-label="Filters"
      aria-busy={pending}
      className="sticky top-0 z-10 -mx-4 mt-5 flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-ink-700/60 bg-ink-950/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6"
    >
      <div className="flex items-center gap-2">
        <label htmlFor="team" className="text-xs font-bold uppercase tracking-wider text-fg-3">Team</label>
        <select
          id="team"
          name="team"
          value={team}
          onChange={(e) => set({ team: e.target.value })}
          className="min-h-11 rounded-[10px] border border-ink-700 px-2.5 text-sm hover:border-ink-600"
        >
          <option value="all">All Teams</option>
          {teams.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
      </div>

      <div role="group" aria-label="Prop type" className="flex flex-wrap gap-1.5">
        {PROP_CHIPS[sport].map((c) => {
          const on = prop === c.value;
          return (
            <button
              key={c.value}
              type="button"
              aria-pressed={on}
              onClick={() => set({ prop: c.value })}
              className={`min-h-11 rounded-full border px-3.5 text-sm transition-colors ${
                on
                  ? "border-volt-500 bg-volt-500 font-bold text-ink-950"
                  : "border-ink-700 bg-ink-850 font-semibold text-fg-2 hover:border-ink-500 hover:text-fg"
              }`}
            >
              {c.label}
            </button>
          );
        })}
      </div>

      <div role="group" aria-label="Lean" className="inline-flex gap-1 rounded-[10px] border border-ink-700 bg-ink-850 p-1">
        {(
          [
            ["all", "All"],
            ["over", "Leans Over"],
            ["under", "Leans Under"],
          ] as const
        ).map(([v, label]) => {
          const on = lean === v;
          const blocked = !pro && v !== "all";
          return (
            <button
              key={v}
              type="button"
              aria-pressed={on}
              aria-disabled={blocked}
              onClick={() => !blocked && set({ lean: v })}
              className={`min-h-10 rounded-lg px-3 text-sm transition-colors ${
                on ? "bg-fg font-bold text-ink-950" : blocked ? "cursor-not-allowed font-semibold text-[#4b5563]" : "font-semibold text-fg-2 hover:text-fg"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>
      {!pro && <ProTag />}

      <button
        type="button"
        role="switch"
        aria-checked={prices}
        aria-disabled={!pro}
        onClick={() => pro && set({ prices: prices ? "0" : null })}
        className="ml-auto inline-flex min-h-11 items-center gap-2.5 rounded-[10px] border border-ink-700 bg-ink-850 px-3 text-sm hover:border-ink-600"
      >
        <span aria-hidden="true" className={`relative inline-block h-5 w-9 rounded-full transition-colors ${prices ? "bg-volt-500" : "bg-ink-600"}`}>
          <span
            className={`absolute top-0.5 size-4 rounded-full transition-transform ${
              prices ? "translate-x-[18px] bg-ink-950" : "translate-x-0.5 bg-fg"
            }`}
          />
        </span>
        Book Prices
        {!pro && <ProTag />}
      </button>
    </section>
  );
}
