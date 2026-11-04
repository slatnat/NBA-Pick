import { fmt } from "@/lib/ledger";

/**
 * Last-N games as bars, oldest -> newest, with the line drawn across.
 * Bars over the line are cyan, under are coral; with no line, neutral.
 * Pure SVG, server-rendered; the exact numbers are in the game log table.
 */
export function StatTrend({
  values,
  labels,
  line,
  title,
}: {
  values: number[];
  labels: string[];
  line: number | null;
  title: string;
}) {
  if (!values.length) return <p className="text-xs text-fg-3">No games yet.</p>;
  const W = 300;
  const H = 96;
  const pad = 14;
  const max = Math.max(...values, line ?? 0, 1) * 1.15;
  const bw = (W - pad) / values.length;
  const y = (v: number) => H - pad - (v / max) * (H - pad - 4);
  const summary =
    line == null
      ? `${title}, last ${values.length} games: ${values.map((v) => fmt.line(v)).join(", ")}`
      : `${title}, last ${values.length} games against a line of ${fmt.line(line)}: ${values.filter((v) => v > line).length} over`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-24 w-full" role="img" aria-label={summary}>
      {values.map((v, i) => {
        const over = line != null && v > line;
        const under = line != null && v < line;
        const x = i * bw + 2;
        const top = y(v);
        return (
          <g key={i}>
            <rect
              x={x}
              y={top}
              width={Math.max(bw - 5, 3)}
              height={Math.max(H - pad - top, 1.5)}
              rx="2.5"
              className={over ? "fill-over" : under ? "fill-under" : "fill-ink-500"}
            />
            <text x={x + (bw - 5) / 2} y={Math.max(top - 3, 9)} textAnchor="middle" className="fill-fg-2 font-mono" fontSize="9">
              {Number.isInteger(v) ? v : v.toFixed(1)}
            </text>
            <text x={x + (bw - 5) / 2} y={H - 2} textAnchor="middle" className="fill-fg-3 font-mono" fontSize="8">
              {labels[i]}
            </text>
          </g>
        );
      })}
      {line != null && (
        <>
          <line x1="0" x2={W} y1={y(line)} y2={y(line)} className="stroke-caution" strokeWidth="1.2" strokeDasharray="4 3" />
          <text x={W - 2} y={y(line) - 3} textAnchor="end" className="fill-caution font-mono" fontSize="9">
            {fmt.line(line)}
          </text>
        </>
      )}
    </svg>
  );
}
