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
/** Within this many points of 50/50, the split says nothing: FanDuel is
 *  charging the same on both sides and moving the line instead. */
const EVEN_PP = 1;

export function FairSplit({ fairOver }: { fairOver: number | null }) {
  if (fairOver == null) {
    return <p className="text-xs text-fg-3">Fair price unavailable: one side of this market wasn&apos;t posted.</p>;
  }
  if (Math.abs(fairOver - 0.5) * 100 < EVEN_PP) {
    return (
      <p className="text-xs text-fg-3">
        <span className="font-semibold text-fg-2">Priced even.</span> FanDuel moves this line, not the odds, so watch the line move.
      </p>
    );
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
 * How often he cleared tonight's line in his last (up to) 10 games, oldest
 * to newest left to right. Over = cyan, under = coral, push = grey.
 * Anytime TD reads as "scored in N".
 */
export function HitRate({ values, line, yesOnly }: { values: number[] | undefined; line: number | null; yesOnly: boolean }) {
  if (!values?.length || line == null) return null;
  const games = [...values].reverse();
  const over = games.filter((v) => v > line).length;
  const under = games.filter((v) => v < line).length;
  const n = games.length;
  const label = yesOnly
    ? `Scored in ${over} of his last ${n}`
    : `Last ${n}: ${over} over, ${under} under${n - over - under ? `, ${n - over - under} push` : ""}`;
  return (
    <div className="flex items-center justify-between gap-3" role="img" aria-label={`${label} at this line`}>
      <span className="text-xs text-fg-3">
        {yesOnly ? (
          <>Scored in <span className="font-mono font-bold text-fg">{over}/{n}</span></>
        ) : (
          <>
            Last {n} vs line <span className="font-mono font-bold text-over">{over}</span>
            <span className="text-fg-3">-</span>
            <span className="font-mono font-bold text-under">{under}</span>
          </>
        )}
      </span>
      <span aria-hidden="true" className="flex gap-[3px]">
        {games.map((v, i) => (
          <span
            key={i}
            title={String(v)}
            className={`block h-3.5 w-2 rounded-[2px] ${v > line ? "bg-over" : v < line ? "bg-under" : "bg-ink-500"}`}
          />
        ))}
      </span>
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

const TANK = "M16 3 L21 3 C21.5 8.5 23.5 11.5 26 11.5 C28.5 11.5 30.5 8.5 31 3 L36 3 C36 9.5 38.5 13.5 43 15 L43 49 L9 49 L9 15 C13.5 13.5 16 9.5 16 3 Z";
const TEE = "M17 4 L8 8 L2 18 L9 23 L12 19 L12 48 L40 48 L40 19 L43 23 L50 18 L44 8 L35 4 C33 9 29.5 11 26 11 C22.5 11 19 9 17 4 Z";

/**
 * Player avatar: a plain jersey in the team's colors with his number, team
 * underneath. No photos or logos: headshots and team marks belong to ESPN and
 * the leagues and need a license for a paid product.
 */
export function PlayerAvatar({
  name,
  team,
  color,
  jersey,
  sport = "NFL",
  size = "md",
}: {
  name: string;
  team: string | null;
  color: string | null;
  jersey?: string | null;
  sport?: "NBA" | "NFL";
  size?: "sm" | "md";
}) {
  const hex = color && /^[0-9a-f]{6}$/i.test(color) ? `#${color}` : "#2f3946";
  const ink = color && /^[0-9a-f]{6}$/i.test(color) && luminance(color) > 0.45 ? "#0b0e13" : "#ffffff";
  const label = jersey ?? initials(name);
  const w = size === "sm" ? 40 : 52;
  return (
    <span aria-hidden="true" className={`flex flex-none flex-col items-center gap-1 ${size === "sm" ? "w-10" : "w-14"}`}>
      <svg width={w} height={w} viewBox="0 0 52 52" role="presentation">
        {/* basketball tank for NBA, sleeved jersey for NFL */}
        <path
          d={sport === "NBA" ? TANK : TEE}
          fill={hex}
          stroke="rgb(255 255 255 / 0.18)"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <text
          x="26"
          y={sport === "NBA" ? 37 : 36}
          textAnchor="middle"
          fontFamily="var(--font-barlow), sans-serif"
          fontWeight="800"
          fontSize={label.length > 2 ? 14 : 19}
          fill={ink}
        >
          {label}
        </text>
      </svg>
      <span translate="no" className="font-mono text-[11px] font-bold leading-none text-fg-3">{team ?? "—"}</span>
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
