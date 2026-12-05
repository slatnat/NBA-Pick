"""LineDrift NBA player prop modeling engine (ml-nba-v1).

Seven independent models, one per market: pts, reb, ast, pra, threes, stl,
blk. Every feature for a game is computed only from games BEFORE it.

Commands
  research   Build features, compare model families and distributions on a
             chronological split (train / validation / untouched test), test
             which variable groups help, write a report to public.ml_reports.
  backtest   Rolling-origin out-of-sample predictions (retrain weekly, predict
             the next week) written to edge_predictions as is_backtest rows
             for the Edge Finder scorecard.
  predict    Train on everything, project tonight's players, write
             public.ml_projections. The 15-minute Edge Finder run prices
             those projections at the current FanDuel/Kalshi lines.

Splits (research): train < VAL_START <= validation < TEST_START <= test.
Model and distribution are chosen on validation only; test is scored once.

Variables (what ESPN box scores allow; see docs/ML_ENGINE.md)
  recent form      L5 / L10 / EWMA mean, L10 std
  long form        L20 / L30 / season mean
  minutes & role   L5 / L10 / season / last minutes, starts in last 10, started last game, games played
  usage & attempts usage rate L10, FGA / 3PA / FTA L10, per-minute rate L10
  opportunities    rebound share of available rebounds L10, OREB / DREB L10,
                   assist share of teammates' made shots L10
  opponent         opponent points allowed per 100 possessions L10, what the
                   opponent allowed to this position group in this stat L15
  pace             team and opponent possessions per 48 L10
  schedule         home/away, rest days, back-to-back
  teammates        regular teammates (24+ min) missing: count, minutes, usage
  market           FanDuel closing line and no-vig P(over) (separate experiment)
Rebound and assist *tracking* opportunities (NBA player tracking) are not in
ESPN box scores; the share-of-available versions above are the proxies.
"""

from __future__ import annotations

import argparse
import math
from datetime import date, datetime, timedelta, timezone

import numpy as np
import pandas as pd

from collector.db import Supabase
from collector.edges import _paged, finish, load_ledger

VERSION = "ml-nba-v1"
MARKETS = ["pts", "reb", "ast", "pra", "threes", "stl", "blk"]
VAL_START = date(2026, 11, 18)
TEST_START = date(2026, 11, 27)
MIN_PRIOR = 3
REGULAR_MIN = 24.0
EV_MIN = 0.02
SEED = 7

GROUPS: dict[str, list[str]] = {}   # filled by features()


# ------------------------------------------------------------------ data

def load_box(sb: Supabase) -> pd.DataFrame:
    rows = _paged(sb, "box_scores", {
        "sport": "eq.NBA",
        "select": "game_date,espn_event_id,team,opponent,player,player_key,position,minutes,stats,extra,starter,home",
        "order": "game_date.asc,espn_event_id.asc,player_key.asc"})
    df = pd.DataFrame(rows)
    df["game_date"] = pd.to_datetime(df["game_date"])
    for k in ["pts", "reb", "ast", "threes", "stl", "blk", "pra"]:
        df[k] = df["stats"].map(lambda s: (s or {}).get(k))
    for k in ["fgm", "fga", "fg3a", "ftm", "fta", "oreb", "dreb", "tov"]:
        df[k] = df["extra"].map(lambda s: (s or {}).get(k) if isinstance(s, dict) else None)
    df = df[df["minutes"].fillna(0) > 0].copy()
    df["pos_g"] = df["position"].fillna("").map(lambda p: "C" if "C" in p else "F" if "F" in p else "G")
    return df.drop(columns=["stats", "extra"])


def load_lines(sb: Supabase, d_from: date, d_to: date) -> pd.DataFrame:
    rows = [r for r in load_ledger(sb, "NBA", d_from, d_to) if r["stat"] in MARKETS]
    df = pd.DataFrame(rows)
    if df.empty:
        return df
    from collector.boxscore import normalize_name
    df["player_key"] = df["player"].map(normalize_name)
    df["game_date"] = pd.to_datetime(df["slate_date"])
    return df


# -------------------------------------------------------------- features

def team_games(df: pd.DataFrame) -> pd.DataFrame:
    g = df.groupby(["espn_event_id", "game_date", "team", "opponent"], as_index=False).agg(
        t_min=("minutes", "sum"), t_fga=("fga", "sum"), t_fgm=("fgm", "sum"), t_fta=("fta", "sum"),
        t_tov=("tov", "sum"), t_oreb=("oreb", "sum"), t_dreb=("dreb", "sum"), t_pts=("pts", "sum"),
        home=("home", "first"))
    g["t_poss"] = g["t_fga"] + 0.44 * g["t_fta"] - g["t_oreb"] + g["t_tov"]
    o = g[["espn_event_id", "team", "t_poss", "t_pts", "t_fga", "t_fgm"]].rename(columns={
        "team": "opponent", "t_poss": "o_poss", "t_pts": "o_pts", "t_fga": "o_fga", "t_fgm": "o_fgm"})
    g = g.merge(o, on=["espn_event_id", "opponent"], how="left")
    g["pace"] = (g["t_poss"] + g["o_poss"]) / 2 * 240 / g["t_min"].clip(lower=200)
    g["drtg"] = 100 * g["o_pts"] / g["o_poss"].clip(lower=1)      # points this team allowed per 100
    g["avail_reb"] = (g["t_fga"] - g["t_fgm"]) + (g["o_fga"] - g["o_fgm"])
    g = g.sort_values(["team", "game_date"])
    sh = lambda c, w: g.groupby("team")[c].transform(lambda s: s.shift(1).rolling(w, min_periods=3).mean())
    g["team_pace_l10"] = sh("pace", 10)
    g["team_drtg_l10"] = sh("drtg", 10)
    g["prev_date"] = g.groupby("team")["game_date"].shift(1)
    g["rest"] = (g["game_date"] - g["prev_date"]).dt.days.clip(upper=5).fillna(3)
    g["b2b"] = (g["rest"] == 1).astype(float)
    return g


def features(df: pd.DataFrame) -> pd.DataFrame:
    """One row per player-game; every feature uses only earlier games."""
    df = df.sort_values(["player_key", "game_date"]).copy()
    tg = team_games(df[df["fga"].notna() | df["espn_event_id"].str.startswith("future")])
    df = df.merge(tg[["espn_event_id", "team", "t_min", "t_fga", "t_fgm", "t_fta", "t_tov", "t_poss",
                      "avail_reb", "team_pace_l10", "rest", "b2b"]], on=["espn_event_id", "team"], how="left")
    opp = tg[["espn_event_id", "team", "team_pace_l10", "team_drtg_l10"]].rename(
        columns={"team": "opponent", "team_pace_l10": "opp_pace_l10", "team_drtg_l10": "opp_drtg_l10"})
    df = df.merge(opp, on=["espn_event_id", "opponent"], how="left")

    # per-game rates
    pp = df["fga"] + 0.44 * df["fta"] + df["tov"]
    tp = df["t_fga"] + 0.44 * df["t_fta"] + df["t_tov"]
    df["usage"] = 100 * pp * (df["t_min"] / 5) / (df["minutes"] * tp).replace(0, np.nan)
    df["reb_share"] = df["reb"] / (df["avail_reb"] * df["minutes"] / (df["t_min"] / 5)).replace(0, np.nan)
    df["ast_share"] = df["ast"] / ((df["t_fgm"] - df["fgm"]) * df["minutes"] / (df["t_min"] / 5)).replace(0, np.nan)
    df["started"] = df["starter"].astype(float)

    df = df.sort_values(["player_key", "game_date"])
    gp = df.groupby("player_key")

    def roll(c, w, f="mean"):
        return gp[c].transform(lambda s: getattr(s.shift(1).rolling(w, min_periods=1), f)())

    cols = {}
    for m in MARKETS:
        cols[f"{m}_l5"] = roll(m, 5)
        cols[f"{m}_l10"] = roll(m, 10)
        cols[f"{m}_l20"] = roll(m, 20)
        cols[f"{m}_l30"] = roll(m, 30)
        cols[f"{m}_season"] = gp[m].transform(lambda s: s.shift(1).expanding().mean())
        cols[f"{m}_ewm"] = gp[m].transform(lambda s: s.shift(1).ewm(halflife=5, min_periods=1).mean())
        cols[f"{m}_std10"] = roll(m, 10, "std")
        cols[f"{m}_pm10"] = gp[m].transform(lambda s: s.shift(1).rolling(10, min_periods=1).sum()) / \
            gp["minutes"].transform(lambda s: s.shift(1).rolling(10, min_periods=1).sum())
    cols["min_l5"] = roll("minutes", 5)
    cols["min_l10"] = roll("minutes", 10)
    cols["min_season"] = gp["minutes"].transform(lambda s: s.shift(1).expanding().mean())
    cols["min_last"] = gp["minutes"].shift(1)
    cols["starts_l10"] = roll("started", 10)
    cols["started_last"] = gp["started"].shift(1)
    cols["games_played"] = gp.cumcount().astype(float)
    cols["usage_l10"] = roll("usage", 10)
    cols["fga_l10"] = roll("fga", 10)
    cols["fg3a_l10"] = roll("fg3a", 10)
    cols["fta_l10"] = roll("fta", 10)
    cols["reb_share_l10"] = roll("reb_share", 10)
    cols["oreb_l10"] = roll("oreb", 10)
    cols["dreb_l10"] = roll("dreb", 10)
    cols["ast_share_l10"] = roll("ast_share", 10)
    df = pd.concat([df, pd.DataFrame(cols, index=df.index)], axis=1)

    # what the opponent allowed to this position group, per stat, last 15 games
    allowed = df.groupby(["espn_event_id", "game_date", "opponent", "pos_g"], as_index=False)[MARKETS].sum()
    allowed = allowed.sort_values(["opponent", "pos_g", "game_date"])
    for m in MARKETS:
        allowed[f"opp_allow_{m}"] = allowed.groupby(["opponent", "pos_g"])[m].transform(
            lambda s: s.shift(1).rolling(15, min_periods=3).mean())
    df = df.merge(allowed[["espn_event_id", "opponent", "pos_g"] + [f"opp_allow_{m}" for m in MARKETS]],
                  on=["espn_event_id", "opponent", "pos_g"], how="left")
    df["home_f"] = df["home"].astype(float)

    # missing regular teammates
    df = df.sort_values(["player_key", "game_date"])
    regs = df[(df["min_l10"] >= REGULAR_MIN) & (df["games_played"] >= 3)]
    team_dates = df[["espn_event_id", "team", "game_date"]].drop_duplicates()
    last = (regs.sort_values("game_date")
            .groupby(["team", "player_key"]).agg(first=("game_date", "min")).reset_index())
    absent = []
    played = set(zip(df["espn_event_id"], df["player_key"]))
    # a regular is "missing" from a team game if he was a regular in his most
    # recent appearance before it and did not play in it
    reg_hist = regs[["team", "player_key", "game_date", "min_l10", "usage_l10"]].sort_values("game_date")
    for (eid, team, gd) in team_dates.itertuples(index=False):
        h = reg_hist[(reg_hist["team"] == team) & (reg_hist["game_date"] < gd) &
                     (reg_hist["game_date"] >= gd - pd.Timedelta(days=14))]
        if h.empty:
            absent.append((eid, team, 0.0, 0.0, 0.0))
            continue
        h = h.groupby("player_key").last()
        miss = h[[(eid, pk) not in played for pk in h.index]]
        absent.append((eid, team, float(len(miss)), float(miss["min_l10"].sum()), float(miss["usage_l10"].fillna(0).sum())))
    ab = pd.DataFrame(absent, columns=["espn_event_id", "team", "mates_out", "mates_out_min", "mates_out_usage"])
    df = df.merge(ab, on=["espn_event_id", "team"], how="left")
    del last

    GROUPS.clear()
    GROUPS.update({
        "recent_form": [f"{m}_{w}" for m in MARKETS for w in ("l5", "l10", "ewm", "std10")],
        "long_form": [f"{m}_{w}" for m in MARKETS for w in ("l20", "l30", "season")],
        "minutes_role": ["min_l5", "min_l10", "min_season", "min_last", "starts_l10", "started_last", "games_played"],
        "usage_attempts": ["usage_l10", "fga_l10", "fg3a_l10", "fta_l10"] + [f"{m}_pm10" for m in MARKETS],
        "opportunities": ["reb_share_l10", "oreb_l10", "dreb_l10", "ast_share_l10"],
        "opponent": ["opp_drtg_l10"] + [f"opp_allow_{m}" for m in MARKETS],
        "pace": ["team_pace_l10", "opp_pace_l10"],
        "schedule": ["home_f", "rest", "b2b"],
        "teammates": ["mates_out", "mates_out_min", "mates_out_usage"],
    })
    return df


def feature_cols(market: str, drop: str | None = None) -> list[str]:
    """Each market's model sees its own stat's form features plus every
    shared group (other stats' form only through usage/opportunity rates)."""
    out = []
    for g, cols in GROUPS.items():
        if g == drop:
            continue
        for c in cols:
            if g in ("recent_form", "long_form") and not c.startswith(f"{market}_"):
                continue
            if c.endswith("_pm10") and not c.startswith(f"{market}_"):
                continue
            if c.startswith("opp_allow_") and c != f"opp_allow_{market}":
                continue
            out.append(c)
    return out


# ------------------------------------------------------------- models

def make_models():
    from sklearn.ensemble import RandomForestRegressor
    from sklearn.impute import SimpleImputer
    from sklearn.linear_model import PoissonRegressor, Ridge
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler
    from xgboost import XGBRegressor
    return {
        "linear": lambda: make_pipeline(SimpleImputer(strategy="median"), StandardScaler(), Ridge(alpha=10.0)),
        "poisson_glm": lambda: make_pipeline(SimpleImputer(strategy="median"), StandardScaler(),
                                             PoissonRegressor(alpha=0.01, max_iter=1000)),
        "random_forest": lambda: make_pipeline(SimpleImputer(strategy="median"), RandomForestRegressor(
            n_estimators=250, min_samples_leaf=15, max_features=0.5, n_jobs=-1, random_state=SEED)),
        "xgboost": lambda: XGBRegressor(n_estimators=400, learning_rate=0.03, max_depth=4, subsample=0.8,
                                        colsample_bytree=0.8, min_child_weight=10, objective="count:poisson",
                                        random_state=SEED, n_jobs=4),
    }


FAMILIES = ["baseline_season", "baseline_l10", "linear", "poisson_glm", "random_forest", "xgboost", "ensemble"]


def fit_predict(train: pd.DataFrame, pred: pd.DataFrame, market: str, drop: str | None = None,
                families=FAMILIES, extra_cols: list[str] | None = None) -> dict[str, np.ndarray]:
    cols = feature_cols(market, drop) + (extra_cols or [])
    out = {}
    if "baseline_season" in families:
        out["baseline_season"] = pred[f"{market}_season"].fillna(pred[f"{market}_l10"]).to_numpy()
    if "baseline_l10" in families:
        out["baseline_l10"] = pred[f"{market}_l10"].to_numpy()
    models = make_models()
    y = train[market].to_numpy(dtype=float)
    X, Xp = train[cols].astype(float), pred[cols].astype(float)
    learned = []
    for name, mk in models.items():
        if name not in families and "ensemble" not in families:
            continue
        m = mk()
        m.fit(X, y)
        out[name] = np.clip(m.predict(Xp), 0.01, None)
        learned.append(name)
    if "ensemble" in families:
        out["ensemble"] = np.mean([out[n] for n in learned], axis=0)
    return {k: v for k, v in out.items() if k in families}


# ------------------------------------------------------- distributions

from collector.dists import interval, ml_result, p_over  # noqa: E402


def fit_dispersion(y: np.ndarray, mu: np.ndarray) -> dict[str, float]:
    mu = np.clip(mu, 0.05, None)
    phi = float(max(1.0, np.mean((y - mu) ** 2 / mu)))
    sd = float(np.sqrt(np.mean((y - mu) ** 2)))
    return {"poisson": 1.0, "negbin": phi, "normal": sd}


def calibrated_fit(train: pd.DataFrame, pred: pd.DataFrame, market: str, families=FAMILIES, **kw):
    """Fit on train; dispersion learned from an inner holdout (train's last 7
    days, predicted by a model fit on the rest), so it is never measured on
    the same rows the model was fit to."""
    cut = train["game_date"].max() - pd.Timedelta(days=7)
    inner_tr, inner_ho = train[train["game_date"] <= cut], train[train["game_date"] > cut]
    disp = {}
    if len(inner_ho) > 50 and len(inner_tr) > 200:
        ho = fit_predict(inner_tr, inner_ho, market, families=families, **kw)
        for name, mu in ho.items():
            ok = ~np.isnan(mu)
            disp[name] = fit_dispersion(inner_ho[market].to_numpy(dtype=float)[ok], mu[ok])
    preds = fit_predict(train, pred, market, families=families, **kw)
    return preds, disp


# ----------------------------------------------------------- scoring

def _ll(p, y):
    p = np.clip(p, 1e-4, 1 - 1e-4)
    return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))


def score(rows: pd.DataFrame, mu: np.ndarray, dist: str, param: float, market: str) -> dict:
    out = {"n_all": int(len(rows)), "mae": float(np.nanmean(np.abs(rows[market].to_numpy(float) - mu)))}
    pr = rows["line"].notna().to_numpy() & rows["result"].isin(["over", "under"]).to_numpy() & ~np.isnan(mu)
    if pr.sum() < 20:
        return out
    r, m = rows[pr], mu[pr]
    po = np.array([p_over(dist, a, param, l) for a, l in zip(m, r["line"])])
    y = (r["result"] == "over").to_numpy(float)
    fair = r["fair_over"].to_numpy(float)
    # bets: best of over/under at FanDuel if EV >= 2%
    o, u = r["over_price"].to_numpy(float), r["under_price"].to_numpy(float)
    ev_o, ev_u = po * o - 1, (1 - po) * u - 1
    pl = []
    for i in range(len(r)):
        if max(ev_o[i], ev_u[i]) < EV_MIN:
            continue
        if ev_o[i] >= ev_u[i]:
            pl.append(o[i] - 1 if y[i] == 1 else -1)
        else:
            pl.append(u[i] - 1 if y[i] == 0 else -1)
    pl = np.array(pl)
    out.update({
        "n_props": int(pr.sum()), "mae_props": float(np.mean(np.abs(r[market].to_numpy(float) - m))),
        "mae_line": float(np.mean(np.abs(r[market].to_numpy(float) - r["line"].to_numpy(float)))),
        "logloss": _ll(po, y), "logloss_market": _ll(fair, y),
        "brier": float(np.mean((po - y) ** 2)), "brier_market": float(np.mean((fair - y) ** 2)),
        "bets": int(len(pl)), "roi": float(pl.mean()) if len(pl) else None,
        "roi_se": float(pl.std(ddof=1) / math.sqrt(len(pl))) if len(pl) > 1 else None,
    })
    return out


# ----------------------------------------------------------- research

def attach_lines(df: pd.DataFrame, lines: pd.DataFrame, market: str) -> pd.DataFrame:
    if lines.empty:
        return df.assign(line=np.nan, result=None, fair_over=np.nan, over_price=np.nan, under_price=np.nan)
    l = lines[lines["stat"] == market][["game_date", "player_key", "line", "result", "fair_over",
                                         "over_price", "under_price"]].drop_duplicates(["game_date", "player_key"])
    return df.merge(l, on=["game_date", "player_key"], how="left")


def research(sb: Supabase) -> dict:
    box = load_box(sb)
    feats = features(box)
    feats = feats[feats["games_played"] >= MIN_PRIOR]
    lines = load_lines(sb, date(2026, 11, 2), feats["game_date"].max().date())
    vs, ts = pd.Timestamp(VAL_START), pd.Timestamp(TEST_START)
    rep = {"version": VERSION, "rows": int(len(feats)), "players": int(feats["player_key"].nunique()),
           "first": str(feats["game_date"].min().date()), "last": str(feats["game_date"].max().date()),
           "val_start": str(VAL_START), "test_start": str(TEST_START),
           "has_extra": float(feats["usage_l10"].notna().mean()), "markets": {}}
    for m in MARKETS:
        d = attach_lines(feats[feats[m].notna()], lines, m)
        tr, va, te = d[d.game_date < vs], d[(d.game_date >= vs) & (d.game_date < ts)], d[d.game_date >= ts]
        # 1. families x distributions, selected on validation
        preds_va, disp = calibrated_fit(tr, va, m)
        val = {}
        for fam, mu in preds_va.items():
            for dist in ("poisson", "negbin", "normal"):
                param = disp.get(fam, fit_dispersion(tr[m].to_numpy(float), np.full(len(tr), tr[m].mean())))[dist]
                val[f"{fam}|{dist}"] = dict(score(va, mu, dist, param, m), param=param)
        cand = {k: v for k, v in val.items() if v.get("logloss") is not None}
        best = min(cand, key=lambda k: cand[k]["logloss"]) if cand else "ensemble|negbin"
        best_fam, best_dist = best.split("|")
        # best distribution per family on validation (for the test comparison)
        fam_dist = {}
        for fam in preds_va:
            opts = {k: v for k, v in cand.items() if k.startswith(fam + "|")}
            fam_dist[fam] = min(opts, key=lambda k: opts[k]["logloss"]).split("|")[1] if opts else "negbin"
        # 2. untouched test: refit on train + validation
        trva = pd.concat([tr, va])
        preds_te, disp_te = calibrated_fit(trva, te, m)
        test = {}
        for fam, mu in preds_te.items():
            dist = fam_dist[fam]
            param = disp_te.get(fam, {"poisson": 1.0, "negbin": 1.3, "normal": float(np.std(trva[m]))})[dist]
            test[fam] = dict(score(te, mu, dist, param, m), dist=dist, param=param)
        # 3. market-informed variant (line + no-vig price as features), props only
        mk = {}
        trp, tep = trva[trva["line"].notna()], te[te["line"].notna()]
        if len(trp) > 300 and len(tep) > 50:
            pm, dm = calibrated_fit(trp, tep, m, families=["xgboost"], extra_cols=["line", "fair_over"])
            param = dm.get("xgboost", {"negbin": 1.3})[fam_dist.get("xgboost", "negbin")]
            mk = dict(score(tep, pm["xgboost"], fam_dist.get("xgboost", "negbin"), param, m), dist=fam_dist.get("xgboost"))
        # 4. variable groups: drop one at a time (xgboost, validation)
        ablation = {}
        base = val.get(f"xgboost|{fam_dist['xgboost']}", {})
        for g in GROUPS:
            p_g, d_g = calibrated_fit(tr, va, m, families=["xgboost"], drop=g)
            dist = fam_dist["xgboost"]
            param = d_g.get("xgboost", {"negbin": 1.3, "poisson": 1.0, "normal": 1.0})[dist]
            s = score(va, p_g["xgboost"], dist, param, m)
            ablation[g] = {"mae_change": s["mae"] - base.get("mae", np.nan),
                           "logloss_change": (s.get("logloss") or np.nan) - (base.get("logloss") or np.nan)}
        rep["markets"][m] = {"n_train": int(len(tr)), "n_val": int(len(va)), "n_test": int(len(te)),
                             "selected": {"family": best_fam, "dist": best_dist}, "validation": val,
                             "test": test, "market_informed_test": mk, "ablation": ablation,
                             "fam_dist": fam_dist}
        print(f"[{m}] selected {best} | test logloss {test[best_fam].get('logloss')} vs market {test[best_fam].get('logloss_market')}")
    return rep


def to_markdown(rep: dict) -> str:
    f = lambda x, d=4: "—" if x is None or (isinstance(x, float) and math.isnan(x)) else f"{x:.{d}f}"
    L = [f"# {rep['version']} research report", "",
         f"Data: {rep['rows']:,} player-games, {rep['players']} players, {rep['first']} to {rep['last']}. "
         f"Train before {rep['val_start']}, validation {rep['val_start']} to {rep['test_start']}, untouched test from {rep['test_start']}. "
         f"Shot-attempt data present on {rep['has_extra']:.0%} of rows.", ""]
    for m, r in rep["markets"].items():
        sel = r["selected"]
        L += [f"## {m}", f"Rows: train {r['n_train']}, validation {r['n_val']}, test {r['n_test']}. "
              f"Selected on validation: **{sel['family']} + {sel['dist']}**.", "",
              "| model (test) | dist | MAE | props | log loss | market | Brier | market | bets @+2% EV | ROI |",
              "|---|---|---|---|---|---|---|---|---|---|"]
        for fam, s in r["test"].items():
            L.append(f"| {fam} | {s.get('dist')} | {f(s.get('mae'),2)} | {s.get('n_props','—')} | {f(s.get('logloss'))} | "
                     f"{f(s.get('logloss_market'))} | {f(s.get('brier'))} | {f(s.get('brier_market'))} | {s.get('bets','—')} | "
                     f"{'—' if s.get('roi') is None else f'{s['roi']:+.1%} ± {1.645*(s.get('roi_se') or 0):.1%}'} |")
        mk = r.get("market_informed_test") or {}
        if mk:
            L.append(f"| xgboost + line | {mk.get('dist')} | {f(mk.get('mae'),2)} | {mk.get('n_props')} | {f(mk.get('logloss'))} | "
                     f"{f(mk.get('logloss_market'))} | {f(mk.get('brier'))} | {f(mk.get('brier_market'))} | {mk.get('bets')} | "
                     f"{'—' if mk.get('roi') is None else f'{mk['roi']:+.1%}'} |")
        L += ["", "Variable groups (drop one, xgboost, validation; positive = the group helped):", "",
              "| group | MAE worse by | log loss worse by |", "|---|---|---|"]
        for g, a in sorted(r["ablation"].items(), key=lambda kv: -(kv[1]["mae_change"] if not math.isnan(kv[1]["mae_change"]) else -9)):
            L.append(f"| {g} | {f(a['mae_change'],3)} | {f(a['logloss_change'])} |")
        L.append("")
    return "\n".join(L)


# ----------------------------------------------------------- backtest

def backtest(sb: Supabase, start: date = date(2026, 11, 10)) -> int:
    """Rolling origin: retrain every 7 days on everything before the fold,
    predict the fold's props at FanDuel's closing line."""
    box = load_box(sb)
    feats = features(box)
    feats = feats[feats["games_played"] >= MIN_PRIOR]
    end = feats["game_date"].max().date()
    ledger = load_ledger(sb, "NBA", start, end)
    from collector.boxscore import normalize_name
    sel = selected_config(sb)
    total = 0
    fs = start
    while fs <= end:
        fe = min(fs + timedelta(days=6), end)
        out = []
        for m in MARKETS:
            fam, dist = sel.get(m, ("ensemble", "negbin"))
            tr = feats[(feats["game_date"] < pd.Timestamp(fs)) & feats[m].notna()]
            fo = feats[(feats["game_date"] >= pd.Timestamp(fs)) & (feats["game_date"] <= pd.Timestamp(fe))]
            if len(tr) < 500 or fo.empty:
                continue
            preds, disp = calibrated_fit(tr, fo, m, families=[fam] if fam != "ensemble" else FAMILIES)
            mu = preds[fam]
            param = disp.get(fam, {"poisson": 1.0, "negbin": 1.3, "normal": float(np.std(tr[m]))})[dist]
            proj = {(gd.date().isoformat(), pk): (v, row) for gd, pk, v, row in
                    zip(fo["game_date"], fo["player_key"], mu, fo.to_dict("records"))}
            for r in ledger:
                if r["stat"] != m or r.get("result") not in ("over", "under", "push") or not (fs.isoformat() <= r["slate_date"] <= fe.isoformat()):
                    continue
                hit = proj.get((r["slate_date"], normalize_name(r["player"])))
                if not hit:
                    continue
                v, row = hit
                out.append(price_row(r, float(v), dist, param, row, True,
                                     (datetime.fromisoformat(r["tip_utc"].replace("Z", "+00:00")) - timedelta(minutes=5)).isoformat()))
        total += sb.insert_ignore("edge_predictions", out,
                                  on_conflict="model_version,is_backtest,fd_event_id,player,stat,line,input_key")
        print(f"backtest fold {fs}..{fe}: {len(out)} predictions")
        fs = fe + timedelta(days=1)
    return total


def price_row(r: dict, mu: float, dist: str, param: float, feat: dict | None, backtest_: bool, stamp: str,
              status: dict | None = None) -> dict:
    f = {k: _r((feat or {}).get(k)) for k in ("min_l5", "usage_l10", "mates_out", "rest")}
    f["home"] = (feat or {}).get("home")
    return finish("ml", r, ml_result(r["line"], mu, dist, param, f), status or {}, stamp, backtest_)


def _r(x):
    try:
        return None if x is None or (isinstance(x, float) and math.isnan(x)) else round(float(x), 2)
    except (TypeError, ValueError):
        return None


def selected_config(sb: Supabase) -> dict:
    rows = sb.select("ml_reports", {"model_version": f"eq.{VERSION}", "select": "report",
                                    "order": "created_at.desc", "limit": "1"})
    if not rows:
        return {}
    return {m: (v["selected"]["family"], v["selected"]["dist"]) for m, v in rows[0]["report"]["markets"].items()}


# ------------------------------------------------------------ predict

def predict(sb: Supabase) -> int:
    """Train on every finished game; project tonight's players (those
    FanDuel has props for) into public.ml_projections."""
    box = load_box(sb)
    now = datetime.now(timezone.utc)
    today = (now - timedelta(hours=5)).date()
    upcoming = [r for r in load_ledger(sb, "NBA", today, today + timedelta(days=1))
                if datetime.fromisoformat(r["tip_utc"].replace("Z", "+00:00")) > now and r["stat"] in MARKETS]
    if not upcoming:
        print("predict: no upcoming NBA props")
        return 0
    from collector.boxscore import normalize_name
    games = {g["fd_event_id"]: g for g in sb.select("games", {"sport": "eq.NBA", "fd_event_id": "not.is.null",
             "tip_utc": f"gte.{now.isoformat()}", "select": "fd_event_id,home_team,away_team,tip_utc", "limit": "100"})}
    out_now = {r["player_key"] for r in sb.select("injuries", {"sport": "eq.NBA", "status": "in.(Out,Doubtful)",
                                                                "select": "player_key", "limit": "2000"})}
    # synthetic future rows: same pipeline computes their features from history
    fut = {}
    for r in upcoming:
        pk = normalize_name(r["player"])
        g = games.get(r["fd_event_id"])
        if not g or not r.get("player_team"):
            continue
        key = (pk, r["slate_date"])
        if key in fut:
            continue
        last = box[box["player_key"] == pk].tail(1)
        fut[key] = {"game_date": pd.Timestamp(r["slate_date"]), "espn_event_id": f"future-{r['fd_event_id']}",
                    "team": r["player_team"], "opponent": r.get("opponent"), "player": r["player"], "player_key": pk,
                    "position": last["position"].iloc[0] if len(last) else r.get("pos"),
                    "minutes": 1.0, "starter": None, "home": r["player_team"] == g["home_team"],
                    "pos_g": last["pos_g"].iloc[0] if len(last) else "G"}
    fdf = pd.DataFrame(list(fut.values()))
    allrows = pd.concat([box, fdf], ignore_index=True)
    feats = features(allrows)
    # teammates: for future games use tonight's injury report instead of box absences
    fmask = feats["espn_event_id"].str.startswith("future")
    hist = feats[~fmask]
    regs = hist.sort_values("game_date").groupby("player_key").tail(1)
    regs = regs[(regs["min_l10"] >= REGULAR_MIN)]
    for i in feats.index[fmask]:
        team = feats.at[i, "team"]
        miss = regs[(regs["team"] == team) & regs["player_key"].isin(out_now)]
        feats.at[i, "mates_out"] = float(len(miss))
        feats.at[i, "mates_out_min"] = float(miss["min_l10"].sum())
        feats.at[i, "mates_out_usage"] = float(miss["usage_l10"].fillna(0).sum())
    train = hist[hist["games_played"] >= MIN_PRIOR]
    pred = feats[fmask & (feats["games_played"] >= MIN_PRIOR)]
    sel = selected_config(sb)
    rows = []
    for m in MARKETS:
        fam, dist = sel.get(m, ("ensemble", "negbin"))
        tr = train[train[m].notna()]
        preds, disp = calibrated_fit(tr, pred, m, families=[fam] if fam != "ensemble" else FAMILIES)
        param = disp.get(fam, {"poisson": 1.0, "negbin": 1.3, "normal": float(np.std(tr[m]))})[dist]
        for (_, row), mu in zip(pred.iterrows(), preds[fam]):
            rows.append({"model_version": VERSION, "sport": "NBA", "game_date": row["game_date"].date().isoformat(),
                         "team": row["team"], "player_key": row["player_key"], "stat": m, "mu": round(float(mu), 3),
                         "dist": dist, "phi": param if dist == "negbin" else None, "sd": param if dist == "normal" else None,
                         "features": {"family": fam, "min_l5": _r(row.get("min_l5")), "usage_l10": _r(row.get("usage_l10")),
                                      "mates_out": _r(row.get("mates_out")), "rest": _r(row.get("rest")),
                                      "home": bool(row.get("home")) if row.get("home") is not None else None,
                                      f"{m}_l10": _r(row.get(f"{m}_l10")), "opp_allow": _r(row.get(f"opp_allow_{m}"))}})
    n = sb.upsert("ml_projections", rows, on_conflict="model_version,sport,game_date,team,player_key,stat")
    print(f"predict: {n} projections for {len(pred)} players")
    return n


def clean(x):
    """JSON-safe: NaN/inf -> None, numpy scalars -> python."""
    if isinstance(x, dict):
        return {str(k): clean(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [clean(v) for v in x]
    if isinstance(x, (np.integer,)):
        return int(x)
    if isinstance(x, (float, np.floating)):
        return None if math.isnan(x) or math.isinf(x) else float(x)
    return x


def main(argv=None) -> int:
    p = argparse.ArgumentParser()
    p.add_argument("cmd", choices=["research", "backtest", "predict"])
    a = p.parse_args(argv)
    sb = Supabase()
    if a.cmd == "research":
        rep = research(sb)
        md = to_markdown(rep)
        sb.insert("ml_reports", [{"model_version": VERSION, "report": clean(rep), "markdown": md}])
        with open("ml_report.md", "w") as fh:
            fh.write(md)
        print(md)
    elif a.cmd == "backtest":
        print("backtest rows:", backtest(sb))
        sb.rpc("grade_edge_predictions", {})
        sb.rpc("refresh_model_performance", {})
    else:
        predict(sb)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
