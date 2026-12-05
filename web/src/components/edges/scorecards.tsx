import { fmt } from "@/lib/ledger";
import type { ModelPerf } from "@/lib/edges.server";

export const MODEL_INFO: Record<string, { name: string; what: string }> = {
  "ml-nba-v1": {
    name: "NBA prop engine",
    what: "Separate models per market (points, rebounds, assists, PRA, threes, steals, blocks) trained on form, minutes, role, usage, pace, opponent, rest and missing teammates; model and distribution chosen on validation data.",
  },
  "form-v1": {
    name: "Player form",
    what: "His recent games (newest weighted most), adjusted for how much tonight's opponent allows to his position.",
  },
  "injury-v1": {
    name: "Injury news",
    what: "When a 24+ minute teammate is ruled out, FanDuel's price plus the over-rate lift measured on earlier injuries. Only before the line moves.",
  },
  "bias-v1": {
    name: "Niche-market bias",
    what: "How far each market's overs have actually hit from FanDuel's fair price on every earlier prop (steals, blocks, threes…), shrunk by sample size.",
  },
  "kalshi-v1": {
    name: "Kalshi vs FanDuel",
    what: "Consensus of FanDuel's no-vig price and Kalshi's mid-price, betting whichever venue is off it.",
  },
};

const STATUS_STYLE = {
  validated: "bg-volt-950 text-volt-500 border-volt-500/40",
  experimental: "bg-caution/10 text-caution border-caution/40",
  failed: "bg-under/10 text-under border-under/40",
} as const;

export function StatusBadge({ status }: { status: ModelPerf["status"] }) {
  return (
    <span className={`inline-block rounded-md border px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${STATUS_STYLE[status]}`}>
      {status}
    </span>
  );
}

/**
 * One card per model: is it validated, how accurate are its probabilities
 * against FanDuel's own (Brier, lower is better), what did its candidate
 * picks return, and is it calibrated (when it says 60%, does it hit 60%?).
 * Backtest and live are shown separately so nobody confuses a replay with a
 * live record.
 */
export function Scorecards({ perf }: { perf: ModelPerf[] }) {
  const versions = Object.keys(MODEL_INFO);
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {versions.map((v) => {
        const all = perf.find((p) => p.model_version === v && p.source === "all");
        const bt = perf.find((p) => p.model_version === v && p.source === "backtest");
        const live = perf.find((p) => p.model_version === v && p.source === "live");
        return (
          <article key={v} className="flex flex-col gap-3 rounded-[16px] border border-ink-700 bg-ink-850 p-4">
            <header className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-bold">{MODEL_INFO[v]!.name}</h3>
                <p className="font-mono text-[11px] text-fg-3">{v}</p>
              </div>
              <StatusBadge status={all?.status ?? "experimental"} />
            </header>
            <p className="text-xs leading-relaxed text-fg-2">{MODEL_INFO[v]!.what}</p>
            <p className="text-xs text-fg-3">{all?.status_reason ?? "No graded predictions yet."}</p>
            <dl className="grid grid-cols-2 gap-2">
              <Record label="Backtest (replay)" p={bt} />
              <Record label="Live (since launch)" p={live} />
            </dl>
            {all?.calibration?.length ? <Calibration rows={all.calibration} /> : null}
          </article>
        );
      })}
    </div>
  );
}

function Record({ label, p }: { label: string; p: ModelPerf | undefined }) {
  return (
    <div className="rounded-lg border border-ink-700 bg-ink-950 p-2.5">
      <dt className="text-[11px] font-semibold text-fg-3">{label}</dt>
      {!p || (!p.n_graded && !p.n_picks) ? (
        <dd className="mt-1 text-xs text-fg-3">Nothing graded yet</dd>
      ) : (
        <dd className="mt-1 space-y-0.5 font-mono text-xs">
          <div>
            <span className="text-fg-3">Picks </span>
            {p.wins}-{p.losses}
            {p.pushes ? `-${p.pushes}` : ""}
            {p.roi != null && (
              <span className={p.roi >= 0 ? " text-over" : " text-under"}> {fmt.edge(p.roi)}</span>
            )}
          </div>
          {p.roi_lo90 != null && p.roi_hi90 != null && p.n_picks > 1 && (
            <div className="text-fg-3">90%: {fmt.edge(p.roi_lo90)} to {fmt.edge(p.roi_hi90)}</div>
          )}
          {p.brier_model != null && p.brier_market != null && (
            <div title="Brier score: average squared error of the probability. Lower is better.">
              <span className="text-fg-3">Brier </span>
              <span className={p.brier_model < p.brier_market ? "text-over" : "text-under"}>{p.brier_model.toFixed(4)}</span>
              <span className="text-fg-3"> vs FD {p.brier_market.toFixed(4)}</span>
            </div>
          )}
          {p.clv != null && (
            <div title="Average closing-line move in the pick's favour. Positive = the market moved toward the pick after it was made.">
              <span className="text-fg-3">CLV </span>
              {fmt.signed(Math.round(p.clv * 100) / 100)}
            </div>
          )}
          <div className="text-fg-3">{p.n_graded.toLocaleString()} props scored</div>
        </dd>
      )}
    </div>
  );
}

/** When the model said X%, how often did the over hit? Diagonal = calibrated. */
function Calibration({ rows }: { rows: NonNullable<ModelPerf["calibration"]> }) {
  const shown = rows.filter((r) => r.n >= 20);
  if (!shown.length) return null;
  return (
    <figure>
      <figcaption className="mb-1 text-[11px] font-semibold text-fg-3">
        Calibration: when it said… the over hit
      </figcaption>
      <table className="w-full font-mono text-[11px]">
        <tbody>
          {shown.map((r) => {
            const off = Math.abs(r.hit - r.said);
            return (
              <tr key={r.bucket} className="border-t border-ink-800">
                <td className="py-0.5 text-fg-3">{fmt.pct(r.said)}</td>
                <td className="py-0.5">
                  <span className={off <= 0.05 ? "text-over" : off <= 0.1 ? "text-caution" : "text-under"}>{fmt.pct(r.hit)}</span>
                </td>
                <td className="py-0.5 text-right text-fg-3">n={r.n}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </figure>
  );
}
