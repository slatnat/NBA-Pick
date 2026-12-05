# NBA prop modeling engine (ml-nba-v1)

Code: `collector/ml.py` (training, research, backtest, projections),
`collector/dists.py` (probability math, used by the 15-minute pricing run).
Latest research results: `docs/ML_RESEARCH.md` (also stored in `public.ml_reports`).

## What runs when

| When | What |
|---|---|
| Daily ~10:30 AM ET, after grading | `ml predict`: retrain on every finished game, project tonight's players into `ml_projections` |
| Daily 4:30 PM ET (Vercel Cron → `/api/cron/ml`) | `ml predict` again, after most injury news |
| Every 15 min | Edge Finder prices those projections at the current FanDuel/Kalshi line (model `ml-nba-v1`) |
| On demand: GitHub → Actions → **ml** → Run workflow | `research` (rebuild the report), `backtest` (rolling out-of-sample record), `predict` |

## Markets and outputs

Separate models for points, rebounds, assists, PRA, threes, steals and blocks.
Each prediction on the Edge Finder shows: projection with its 80% interval,
projection minus the line, P(over) and P(under) (pushes excluded), the
FanDuel line and no-vig price, best bet, edge, EV after vig/fees, stake,
model version and verdict.

## Variables

Every feature for a game uses only games before it.

| Group | Features |
|---|---|
| recent form | last 5, last 10, exponentially weighted mean (half-life 5), last-10 std |
| long form | last 20, last 30, season mean |
| minutes & role | minutes last 5 / 10 / season / last game, starts in last 10, started last game, games played |
| usage & attempts | usage rate (last 10), FGA / 3PA / FTA (last 10), per-minute rate of the stat |
| opportunities | share of available rebounds, OREB / DREB, share of teammates' made shots assisted (last 10) |
| opponent | points allowed per 100 possessions (last 10), what the opponent allowed to this position group in this stat (last 15) |
| pace | team and opponent possessions per 48 (last 10) |
| schedule | home/away, rest days, back-to-back |
| teammates | regular teammates (24+ min) missing: count, their minutes, their usage. History: who didn't play. Tonight: the injury report (Out/Doubtful). |
| market | FanDuel line + no-vig P(over), tested only as a separate variant |

Not available from ESPN box scores: NBA tracking "rebound chances" and
"potential assists". The share-of-available versions above stand in for them.
Historical lines exist from Nov 2 onward.

## Models tried

Two simple baselines (season average, last-10 average), linear regression
(ridge), Poisson regression (GLM), random forest, XGBoost (Poisson
objective), and an ensemble (average of the four learned models). One more
variant adds the FanDuel line as a feature.

Distributions tried per market: Poisson, negative binomial (variance =
φ × mean) and normal. Dispersion (φ, or the normal's sd) is learned from an
inner holdout: the last 7 days of the training window, predicted by a model
fit without them. That way it's never measured on rows the model was fit to.

## How models are chosen and tested

- **Train** before Nov 18, **validation** Nov 18–26, **untouched test** Nov 27 onward.
- Model + distribution per market are chosen by validation log loss on real
  FanDuel props. The test set is scored once, after refitting on train + validation.
- Every model is compared with the two simple baselines and with FanDuel's
  no-vig price (log loss, Brier), plus the ROI of betting every +2% EV
  side at the closing price.
- Variable groups are tested by dropping each one and measuring the
  validation change (XGBoost).
- The Edge Finder's backtest record is a rolling-origin replay: retrain on
  everything before each week, predict that week at the closing line.
- The Edge Finder's validation gate still applies: no EDGE label until the
  model's graded record beats FanDuel and is profitable with 90% confidence.

## Re-running the research

GitHub → Actions → **ml** → Run workflow → `research`. Then copy the new
report from the run's **ml-report** artifact into `docs/ML_RESEARCH.md`.
Bump `VERSION` in `collector/ml.py` whenever features or models change, so
old and new records never mix.
