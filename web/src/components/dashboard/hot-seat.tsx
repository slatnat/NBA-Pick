"use client";

import Link from "next/link";
import { useState } from "react";
import { STAT_LABEL, fmt, type LedgerRow } from "@/lib/ledger";
import { EdgeBadge, MovePill, PlayerAvatar, ProTag, TeamBadge } from "./primitives";

/**
 * Pinned banner at the top of the board.
 *   Biggest Moves: real line movement, always available.
 *   Model Plays:   largest model edges. The tab only exists once a model
 *                  is published to public.projections; a model still being
 *                  tested runs in shadow (public.model_shadow) and is never
 *                  shown here.
 */
export function HotSeat({
  movers,
  plays,
  slateLabel,
  updated,
  pro,
  hiddenMovers,
}: {
  movers: LedgerRow[];
  plays: LedgerRow[];
  slateLabel: string;
  updated: string | null;
  pro: boolean;
  hiddenMovers: number;
}) {
  const [tab, setTab] = useState<"moves" | "model">(plays.length ? "model" : "moves");

  return (
    <section
      aria-labelledby="hot-seat"
      className="animate-fade-up rounded-[18px] border border-volt-900 bg-[linear-gradient(135deg,var(--color-volt-950)_0%,var(--color-ink-850)_55%)] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <span aria-hidden="true" className="size-2.5 animate-pulse-edge rounded-full bg-volt-500" />
          <h1 id="hot-seat" className="font-display text-3xl font-extrabold uppercase">The Hot Seat</h1>
          <span className="font-mono text-xs text-fg-3">
            {slateLabel}
            {updated && <> · updated {updated}</>}
          </span>
        </div>
        {plays.length > 0 && (
          <div role="tablist" aria-label="Hot seat" className="inline-flex gap-1 rounded-[10px] border border-ink-700 bg-ink-950 p-1">
            <Tab selected={tab === "moves"} onClick={() => setTab("moves")}>Biggest Moves</Tab>
            <Tab selected={tab === "model"} onClick={() => setTab("model")}>Model Plays</Tab>
          </div>
        )}
      </div>

      <div role="tabpanel" className="mt-4">
        {tab === "moves" &&
          (movers.length ? (
            <ul className="flex gap-3 overflow-x-auto pb-1 [scrollbar-color:var(--color-ink-600)_transparent] [scrollbar-width:thin]">
              {movers.map((r) => (
                <li key={`${r.fd_event_id}-${r.player}-${r.stat}`} className="lift flex w-56 flex-none flex-col gap-2.5 rounded-[14px] border border-ink-700 bg-ink-950 p-3.5">
                  <div className="flex items-center gap-2.5">
                    <PlayerAvatar name={r.player} team={r.player_team ?? r.home_team} color={r.team_color} jersey={r.jersey} sport={r.sport} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold">{r.player}</p>
                      <p className="text-xs text-fg-3">{STAT_LABEL[r.stat]}</p>
                    </div>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="font-mono text-[26px] font-bold">{fmt.line(r.line)}</span>
                    <MovePill move={r.line_move} />
                  </div>
                </li>
              ))}
              {!pro && hiddenMovers > 0 && (
                <li className="flex w-56 flex-none">
                  <Link
                    href="/account?upgrade=1"
                    className="relative flex w-full flex-col justify-center gap-2 overflow-hidden rounded-[14px] border border-dashed border-ink-500 bg-[repeating-linear-gradient(135deg,var(--color-ink-850)_0_10px,var(--color-ink-900)_10px_20px)] p-3.5 hover:border-caution"
                  >
                    <ProTag />
                    <span className="font-display text-[26px] font-extrabold leading-none">+{hiddenMovers} more moves</span>
                    <span className="text-[13px] text-fg-2">Unlock the full Hot Seat</span>
                  </Link>
                </li>
              )}
            </ul>
          ) : (
            <Empty title="No line has moved yet tonight" body="Moves show up after the second snapshot of each game, about an hour before tip." />
          ))}

        {tab === "model" && !pro && (
          <Link href="/account?upgrade=1" className="flex flex-wrap items-center gap-4 rounded-[14px] border border-dashed border-ink-500 bg-ink-950 px-5 py-4 hover:border-caution">
            <ProTag />
            <span className="min-w-0 flex-[1_1_300px]">
              <span className="block font-bold">Model Plays is a Pro feature</span>
              <span className="mt-1 block text-sm text-fg-2">When a model prices tonight&apos;s lines, Pro members see where it disagrees with the book.</span>
            </span>
            <span className="text-sm font-extrabold text-volt-500">Try Pro Free →</span>
          </Link>
        )}
        {tab === "model" && pro &&
          (plays.length ? (
            <ul className="flex gap-3 overflow-x-auto pb-1">
              {plays.map((r) => {
                const over = (r.edge ?? 0) > 0;
                const modelSide = over ? r.model_prob_over! : 1 - r.model_prob_over!;
                const bookSide = over ? r.fair_over! : 1 - r.fair_over!;
                return (
                  <li key={`${r.fd_event_id}-${r.player}-${r.stat}`} className="lift flex w-64 flex-none flex-col gap-2.5 rounded-[14px] border border-volt-900 bg-ink-950 p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="truncate text-sm font-bold">{r.player}</span>
                      <EdgeBadge edge={r.edge} />
                    </div>
                    <p className="text-[13px] text-fg-2">
                      {over ? "Over" : "Under"} {fmt.line(r.line)} {STAT_LABEL[r.stat]}
                    </p>
                    <p className="font-mono text-xs text-fg-3">
                      model {fmt.pct(modelSide)} vs book {fmt.pct(bookSide)}
                    </p>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty
              title="No model is connected yet"
              body="Model Plays fills in when a projection model prices tonight's lines. Until then, nothing here is ranked as value."
            />
          ))}
      </div>
    </section>
  );
}

function Tab({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onClick}
      className={`min-h-10 rounded-[7px] px-3.5 text-[13px] transition-colors ${
        selected ? "bg-volt-500 font-bold text-ink-950" : "font-semibold text-fg-2 hover:text-fg"
      }`}
    >
      {children}
    </button>
  );
}

function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-[14px] border border-dashed border-ink-600 bg-ink-950 px-5 py-4">
      <p className="font-bold">{title}</p>
      <p className="mt-1 text-sm leading-relaxed text-fg-2">{body}</p>
    </div>
  );
}
