# ml-nba-v1 research results (run 2026-12-05)

The full tables (every model × market × metric, plus the variable tests) are
in `public.ml_reports` (newest row, `markdown` column) and in the **ml-report**
artifact of the `ml` workflow's `research` run. Summary below.

Data: 5,774 player-games, 448 players, Oct 25 – Dec 4 2026 (rows need 3+
earlier games). Train before Nov 18 (3,339 rows), validation Nov 18–26
(1,276), untouched test Nov 27 – Dec 4 (1,159 player-games; 43–773 FanDuel
props per market).

## Untouched test: best model vs FanDuel's no-vig price

Log loss on the over/under result at FanDuel's closing line (lower is better;
0.693 = a coin flip).

| Market | Chosen on validation | Model log loss | Best model on test | FanDuel | Beat the market? |
|---|---|---|---|---|---|
| Points | ensemble + neg. binomial | 0.7150 | linear 0.7091 | **0.6930** | No |
| Rebounds | ensemble + neg. binomial | 0.7115 | xgboost 0.7075 | **0.6882** | No |
| Assists | linear + neg. binomial | 0.6934 | random forest 0.6917 | **0.6806** | No |
| PRA | ensemble + normal | 0.7175 | linear 0.7173 | **0.6910** | No |
| Threes | linear + neg. binomial | 0.6911 | linear 0.6911 | **0.6792** | No |
| Steals | season-average baseline + neg. binomial | 0.6488 | **season baseline 0.6394** | 0.6529 | Yes (151 props) |
| Blocks | season-average baseline + neg. binomial | 0.6004 | **linear 0.5990** | 0.6096 | Yes (43 props, too few to trust) |

Betting every side at +2% EV or better at the closing price, chosen model:
points −7.8%, rebounds −4.3%, assists −3.8%, PRA −8.2%, threes −4.9%;
steals (season baseline) **+9.1% ± 16.3%** on 97 bets; blocks −10.0% ± 33%
on 21 bets. Adding the FanDuel line as a feature improved log loss but still
didn't beat the line itself in any market except steals.

## What the research says

1. **FanDuel's main-market prices are better than every model tried.** No
   model family (linear, Poisson regression, random forest, XGBoost,
   ensemble) beat the no-vig price on points, rebounds, assists, PRA or
   threes on unseen games.
2. **Complex wasn't better than simple.** On test, the best model per market
   was usually linear regression or a baseline. XGBoost and random forest
   only won rebounds and assists, and by small margins.
3. **Steals (and maybe blocks) are where FanDuel is beatable**, and there the
   *simplest* model, the player's season average with a negative binomial
   distribution, did best. This matches the separate finding that steals
   unders hit more often than their price implies.
4. **Distribution matters:** negative binomial won almost every market on
   validation; normal won only PRA (large totals). Poisson was too narrow
   (players vary more game to game than Poisson allows).
5. **Variables that helped** (dropping them made validation worse):
   - points: missing teammates (largest), minutes/role, schedule, pace, usage
   - rebounds: season-long form, minutes/role, rebound share
   - assists: assist share, opponent, minutes/role, usage
   - PRA: missing teammates (largest), minutes/role, opportunities, pace
   - threes: missing teammates, usage/attempts, minutes/role
   - steals/blocks: nothing helped reliably: the samples are small and the
     outcomes mostly noise, which is why the baselines won.
   Opponent defense *hurt* points slightly on validation. It's kept, but it
   may be adding noise.

## What happens next

- All seven models run live in the Edge Finder as `ml-nba-v1` (projection, 80% range, P(over)/P(under), EV, stake).
- Its rolling out-of-sample record builds on the Edge Finder scorecard. It can
  only produce an EDGE once that record clears the validation gate.
- Re-run `research` every few weeks as data grows; with ~1,159 test games
  the gaps above are real for the main markets but uncertain for steals and blocks.
