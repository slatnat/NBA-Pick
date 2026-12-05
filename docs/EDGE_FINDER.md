# Edge Finder

The Edge Finder prices every NBA and NFL player prop LineDrift collects with
several models, compares each model's probability with FanDuel's no-vig price
and Kalshi's quote, and says **EDGE** only when a model has *earned* it.
Everything else says **NO EDGE**, with the reason.

Page: `linedrift.app/dashboard/edges` (scorecards are visible to everyone;
the prop board is Pro).

## How it runs (nothing to do by hand)

| When | What | Where |
|---|---|---|
| Every collect run (every 15 min, 9 AM–11:45 PM ET) | Price every upcoming prop with every model and save each new prediction | `collector/run.py` → `collector/edges.py run` |
| Nightly grade run (10:30 AM ET) | Grade finished predictions, rebuild every model's scorecard | `collector/run.py` → `edges.grade()` |
| On demand | Replay past slates (backtest), re-grade, re-price | GitHub → Actions → **edges** → Run workflow |

### Running it by hand (beginner steps)

1. Open the repo on GitHub → **Actions** tab → **edges** in the left list.
2. Click **Run workflow**.
3. `cmd`: `grade` (grade + refresh scorecards), `run` (price upcoming props now),
   or `backfill` (rebuild the backtest; leave `from`/`to` blank for everything).
4. Click the green **Run workflow** button. It takes 1–10 minutes; the log
   prints how many predictions were written and graded.

No new secrets are needed: it uses the same `SUPABASE_URL` / `SUPABASE_KEY`
repository secrets as the collector.

## The models

| Model | Idea | Sports |
|---|---|---|
| `form-v1` | Player's recent games, newest weighted most (half-life 5 games), scaled by how much tonight's opponent allows to his position. Negative binomial for counts, normal for NFL yards. Independent of the market. | NBA, NFL |
| `injury-v1` | When a teammate averaging 24+ minutes is ruled Out/Doubtful, P(over) = FanDuel's no-vig price + the over-rate lift measured on *earlier* graded injury predictions, shrunk toward zero by how few injuries it rests on (50 injuries = half weight). Only applies while the line hasn't moved since the news. | NBA |
| `ml-nba-v1` | NBA prop engine: separate models for points, rebounds, assists, PRA, threes, steals and blocks, using form, minutes, role, usage, pace, opponent, rest and missing teammates. Retrained twice a day; see `docs/ML_ENGINE.md` and `docs/ML_RESEARCH.md`. | NBA |
| `bias-v1` | Niche-market bias: for each sport + market, the average gap between how often the over hit and FanDuel's no-vig price on every earlier graded prop, shrunk by sample size (600 props = half weight). P(over) = no-vig price + that gap. Built after a December study found steals overs hitting 35.5% against 45.5% implied, and steals unders returning +5.3% (positive in both halves of the sample). | NBA, NFL |
| `kalshi-v1` | Consensus of FanDuel's no-vig price and Kalshi's mid-price (only when Kalshi's spread ≤ 6¢); bets whichever venue is off the consensus. | NBA, NFL |

## Key decisions, and why

- **Fair price removes the margin.** FanDuel's no-vig P(over) =
  (1/over) / (1/over + 1/under). A one-sided market (anytime TD) has no
  fair price, so it gets NO EDGE.
- **EV is after costs.** FanDuel: EV = p × decimal odds − 1. Kalshi: cost per
  contract = price + 0.07 × price × (1 − price) (Kalshi's general taker fee),
  EV = p / cost − 1. Every model is priced against every venue it can be bet
  at; the best one is the "best bet."
- **Disagreeing isn't an edge.** A prop is a *candidate* at +2% EV, but only
  a **validated** model may call it EDGE. Validation needs, on the model's
  own graded record: 300+ picks from 60+ games, lower Brier score than
  FanDuel's no-vig price, and a 90% ROI interval entirely above zero. A model
  with 1000+ scored props, a worse Brier than FanDuel and a 90% ROI interval
  below zero is marked **failed**.
- **Every prediction is saved, never edited.** `edge_predictions` stores the
  time, model version, inputs and prices. A new row is written only when the
  line (or the Kalshi quote, for the Kalshi model) changes. Only grading
  columns are filled in later.
- **No padding.** Scorecards count only the *first* prediction per prop per
  model, so re-predicting as a line moves can't inflate a record.
- **Graded against its own line.** A prediction made at 21.5 is graded at
  21.5 from the box score, even if FanDuel closed at 22.5. A player who never
  plays is void.
- **Backtest ≠ live.** The backtest replays every past slate in date order,
  pricing each prop only with box scores, injury news and history from
  before that game (`is_backtest = true`). It's scored separately from live
  predictions so a replay is never mistaken for a live record.
- **Calibration is shown.** Each scorecard shows, per 10% bucket, what the
  model said vs how often the over actually hit.
- **CLV** (closing-line value) shows whether the line moved toward the pick
  after it was made, the standard early sign of a real edge.

## Bet sizing

The **Stake** column is quarter-Kelly: Kelly fraction = (b·p − (1−p)) / b,
where b is the net odds and p the model's probability of the side, divided by
4, shown in units (1u = 1% of bankroll), capped at 3u and rounded to 0.25u.

Only EDGE rows get a stake. Sizing decides how much to put on a bet that
already has positive expected value; it cannot create one. On a bet with
negative EV every stake size loses money on average; sizing only changes how
fast. In the November–December data, plus-money props (+150 and longer) lost
9.7% per bet, worse than any other price range.

## Data model

- `edge_predictions`: one row per prediction (see the migration for every column).
- `model_performance`: one row per model × sport × source (`backtest`, `live`, `all`).
- `grade_edge_predictions()`, `refresh_model_performance()`: grading + scorecards.
- `edge_board(sport, from, to)`: the page's data (Pro only).
- `injury_news_props(from, to)`: replay input for the injury model.

Migrations: `supabase/migrations/20261201190000_edge_finder.sql`,
`20261201200000_edge_board_range.sql`, `20261201210000_injury_news_props_fast.sql`.

## Adding a model

1. Write a function in `collector/edges.py` that returns
   `{"ok": True, "p": P(over), "projection": ..., "inputs": {...}}` (or
   `{"ok": False, "reason": "..."}`).
2. Add it to `VERSIONS`, call it in `run()` and `backfill()` through `finish()`.
3. Add its name/description to `MODEL_INFO` in `web/src/components/edges/scorecards.tsx`.
4. Run the **edges** workflow with `backfill` to give it a backtest record.
   Bump the version (e.g. `form-v2`) whenever its logic changes, so old and
   new records never mix.
