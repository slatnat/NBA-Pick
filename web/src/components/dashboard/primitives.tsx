import { EDGE_HIGHLIGHT_PP, fmt } from "@/lib/ledger";

/**
 * Team monogram. Placeholder for logos: NBA team logos are trademarks and
 * need a license, so the product uses abbreviations until that's sorted.
 */
export function TeamBadge({ team, size = "md" }: { team: string; size?: "sm" | "md" }) {
  const box = size === "sm" ? "size-9 text-sm" : "size-11 text-base";
  return (
    <span
      translate="no"
      aria-hidden="true"
      className={`${box} flex flex-none items-center justify-center rounded-[10px] border border-ink-600 bg-ink-800 font-display font-extrabold tracking-wide text-fg`}
    >
      {team}
    </span>
  );
}

/** Line movement since the first snapshot: cyan up, coral down, grey none. */
export function MovePill({ move, open }: { move: number | null; open?: number | null }) {
  if (!move) {
    return <span className="rounded-full bg-ink-800 px-2.5 py-1 font-mono text-[13px] font-bold text-fg-3">No move</span>;
  }
  const up = move > 0;
  return (
    <span
      className={`whitespace-nowrap rounded-full px-2.5 py-1 font-mono text-[13px] font-bold ${
        up ? "bg-over/12 text-over" : "bg-under/12 text-under"
      }`}
    >
      <span aria-hidden="true">{up ? "▲ " : "▼ "}</span>
      <span className="sr-only">{up ? "Up " : "Down "}</span>
      {fmt.signed(move)}
      {open != null && <span className="font-medium opacity-80"> from {fmt.line(open)}</span>}
    </span>
  );
}

/** Book's de-vigged over/under split as one bar. */
export function FairSplit({ fairOver }: { fairOver: number | null }) {
  if (fairOver == null) {
    return <p className="text-xs text-fg-3">Fair price unavailable: one side of this market wasn't posted.</p>;
  }
  const over = fairOver * 100;
  return (
    <div>
      <div className="mb-1.5 flex justify-between font-mono text-xs">
        <span className="text-over">O {fmt.pct(fairOver)}</span>
        <span className="text-fg-3">fair, no vig</span>
        <span className="text-under">U {fmt.pct(1 - fairOver)}</span>
      </div>
      <div
        className="flex h-2 overflow-hidden rounded bg-ink-800"
        role="img"
        aria-label={`Fair probability: over ${fmt.pct(fairOver)}, under ${fmt.pct(1 - fairOver)}`}
      >
        <span className="block bg-over" style={{ width: `${over}%` }} />
        <span className="block flex-1 bg-under" />
      </div>
    </div>
  );
}

/**
 * The edge indicator. Shows ONLY real model output: model probability minus
 * the book's fair probability, at the same line. No model row -> no badge.
 */
export function EdgeBadge({ edge, side }: { edge: number | null; side?: "over" | "under" }) {
  if (edge == null) return <span className="text-xs text-fg-3">No projection</span>;
  const pp = edge * 100;
  const hot = Math.abs(pp) >= EDGE_HIGHLIGHT_PP;
  const label = `${side ? (side === "over" ? "Over " : "Under ") : ""}${fmt.edge(Math.abs(edge))}`;
  return (
    <span
      className={`rounded-md px-2 py-1 font-mono text-[13px] font-bold ${
        hot ? "animate-pulse-edge bg-volt-500 text-ink-950" : "bg-ink-800 text-fg-2"
      }`}
    >
      {label}
    </span>
  );
}

/** Small yellow lock + PRO label used on every Pro-only control. */
export function ProTag() {
  return (
    <span className="inline-flex items-center gap-1 rounded bg-caution px-1.5 py-0.5 text-[10px] font-extrabold tracking-wider text-ink-950">
      <svg aria-hidden="true" width="10" height="10" viewBox="0 0 16 16" fill="none">
        <rect x="3" y="7" width="10" height="7" rx="1.5" stroke="currentColor" strokeWidth="2" />
        <path d="M5.5 7V5a2.5 2.5 0 015 0v2" stroke="currentColor" strokeWidth="2" />
      </svg>
      PRO
    </span>
  );
}
