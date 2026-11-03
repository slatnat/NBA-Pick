import { EDGE_HIGHLIGHT_PP, POSITION_GROUP_LABEL, STAT_LABEL, fmt, kalshiMid, positionGroup, type Grade, type LedgerRow } from "@/lib/ledger";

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

/** "#c8102e" relative luminance, to pick white or dark text on a team color. */
function luminance(hex: string): number {
  const n = parseInt(hex, 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

function initials(name: string): string {
  const parts = name.replace(/\b(Jr|Sr|II|III|IV)\.?$/i, "").trim().split(/\s+/);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1]![0] ?? "" : "";
  return (first + last).toUpperCase();
}

/**
 * Player avatar: initials on the team's color, team abbreviation underneath.
 * No photos: player headshots belong to ESPN / the leagues, and using them on
 * a paid product needs a license.
 */
export function PlayerAvatar({ name, team, color }: { name: string; team: string | null; color: string | null }) {
  const hex = color && /^[0-9a-f]{6}$/i.test(color) ? color : null;
  const dark = hex ? luminance(hex) > 0.45 : false;
  return (
    <span aria-hidden="true" className="flex w-14 flex-none flex-col items-center gap-1">
      <span
        translate="no"
        className={`flex size-12 items-center justify-center rounded-full font-display text-lg font-extrabold tracking-wide ring-2 ring-ink-700 ${
          hex ? (dark ? "text-ink-950" : "text-white") : "bg-ink-800 text-fg-2"
        }`}
        style={hex ? { background: `linear-gradient(145deg, #${hex}, #${hex}cc)` } : undefined}
      >
        {initials(name) || "?"}
      </span>
      <span translate="no" className="font-mono text-[11px] font-bold text-fg-3">{team ?? "—"}</span>
    </span>
  );
}

const GRADE_STYLE: Record<Grade, string> = {
  "A+": "bg-volt-500 text-ink-950 shadow-[0_0_18px_rgb(61_245_160/0.45)]",
  A: "bg-volt-500/85 text-ink-950",
  B: "bg-over/20 text-over",
  C: "bg-ink-700 text-fg-2",
  D: "bg-under/15 text-under/90",
  F: "bg-under/25 text-under",
};

/**
 * Matchup grade: the opponent's defense ranked against this player's
 * position for this stat, from this season's box scores. A+ = the five
 * defenses that allow the most; F = the five that allow the least. It
 * describes the matchup, not whether the line is mispriced.
 */
export function GradeBadge({ row }: { row: LedgerRow }) {
  const grade = row.matchup_grade;
  const group = positionGroup(row.sport, row.pos);
  if (!grade || row.matchup_rank == null || row.matchup_n == null || !row.opponent || !group) {
    return (
      <span className="flex w-14 flex-none flex-col items-center gap-1" title="Not enough games yet to grade this matchup">
        <span className="flex size-12 items-center justify-center rounded-xl border border-dashed border-ink-600 font-display text-lg font-bold text-fg-3">–</span>
        <span className="text-[10px] font-bold uppercase tracking-wider text-fg-3">Matchup</span>
      </span>
    );
  }
  const softest = row.matchup_n - row.matchup_rank + 1; // 1 = allows the most
  const label = `Matchup ${grade}: ${row.opponent} allows the ${ordinal(softest)} most ${STAT_LABEL[row.stat].toLowerCase()} to ${POSITION_GROUP_LABEL[group]} of ${row.matchup_n} teams`;
  return (
    <span className="flex w-14 flex-none flex-col items-center gap-1" title={label}>
      <span className={`flex size-12 items-center justify-center rounded-xl font-display text-2xl font-extrabold ${GRADE_STYLE[grade]}`}>
        <span className="sr-only">{label}</span>
        <span aria-hidden="true">{grade}</span>
      </span>
      <span aria-hidden="true" className="text-[10px] font-bold uppercase tracking-wider text-fg-3">
        {grade === "A+" || grade === "A" ? "Soft" : grade === "F" || grade === "D" ? "Tough" : "Neutral"}
      </span>
    </span>
  );
}

/** Locked stand-in for the grade on Free. */
export function GradeLocked() {
  return (
    <span className="flex w-14 flex-none flex-col items-center gap-1">
      <span className="flex size-12 items-center justify-center rounded-xl border border-dashed border-ink-600 bg-ink-800 font-display text-lg font-bold text-ink-500">
        <span aria-hidden="true">A?</span>
        <span className="sr-only">Matchup grade is a Pro feature</span>
      </span>
      <ProTag />
    </span>
  );
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}

/**
 * FanDuel's no-vig over % next to Kalshi's mid price for the same line.
 * Shown only when Kalshi's book is tight (kalshiMid); a gap of 5+ points is
 * flagged because two live markets disagreeing that much is worth a look.
 */
export function KalshiCompare({ row }: { row: LedgerRow }) {
  const k = kalshiMid(row);
  if (k == null) return null;
  const fd = row.fair_over;
  const gap = fd != null ? k - fd : null;
  const big = gap != null && Math.abs(gap) >= 0.05;
  return (
    <div className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 font-mono text-xs ${big ? "border-caution/60 bg-caution/5" : "border-ink-700 bg-ink-950"}`}>
      <span className="text-fg-3">Kalshi over</span>
      <span className="font-bold text-fg">{fmt.pct(k)}</span>
      {gap != null && (
        <span className={big ? "font-bold text-caution" : "text-fg-3"}>
          {fmt.edge(gap)} vs FD
        </span>
      )}
    </div>
  );
}
