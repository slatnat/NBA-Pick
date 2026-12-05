"""LineDrift Edge Finder engine.

Three models price every NBA and NFL player prop. Each prediction is written
to public.edge_predictions with its timestamp and model version, graded after
the game, and rolled up into public.model_performance. Only a model whose
graded record clears the validation rule (see the migration) may call a prop
an EDGE; every other prediction is recorded and graded but labelled NO EDGE
with the reason.

Models
  form-v1    The player's own recent games (recency-weighted average), scaled
             by how much tonight's opponent allows to his position, turned
             into P(over) with a negative binomial (counts) or a normal
             distribution (NFL yards). Independent of the market.
  injury-v1  NBA. When a regular (24+ min) teammate is ruled Out/Doubtful,
             P(over) = FanDuel's no-vig price + the over-rate lift measured
             on earlier graded injury predictions, shrunk toward zero by how
             few injuries that estimate rests on. Applies only while the line
             hasn't moved since the news (once FanDuel adjusts, the measured
             edge is gone).
  kalshi-v1  P(over) = average of FanDuel's no-vig price and Kalshi's
             mid-price, when Kalshi's quote is tight (spread <= 6c). Bets
             whichever venue is mispriced relative to the consensus.
  bias-v1    Niche-market pricing bias. For each market (steals, blocks,
             threes, receptions...), how far the over has actually hit from
             FanDuel's no-vig price on every earlier graded prop, shrunk
             toward zero by sample size (600 props = half weight).
             P(over) = no-vig price + that shrunk bias. Thin markets that
             bettors love to back on the over (steals, blocks) are where
             this was found: overs hit 35.5% on steals vs 45.5% implied.

Every model is priced against every venue it can actually be bet at:
FanDuel over/under at the posted decimal odds, and Kalshi yes/no at the ask
plus Kalshi's taker fee (0.07 x P x (1-P) per contract). EV is profit per $1
staked after that vig or fee.

Commands
  run       price upcoming props now (called by every collect run)
  grade     grade finished predictions + rebuild scorecards (nightly)
  backfill  walk-forward replay of past slates, flagged is_backtest
"""

from __future__ import annotations

import argparse
import math
import statistics
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

from collector.boxscore import normalize_name
from collector.db import Supabase
from collector.dists import ml_result
from collector.model import Dispersion, ewma, nb_over

MIN_EV = 0.02             # a prop is a candidate only at +2% EV or better
KALSHI_FEE = 0.07         # Kalshi general taker fee rate
KALSHI_MAX_SPREAD = 0.06  # wider quotes aren't a price, just a gap
HALF_LIFE = 5.0
MIN_GAMES = {"NBA": 5, "NFL": 3}
REGULAR_MIN = 24.0        # minutes/game that makes an injured player a "regular"
INJURY_SHRINK = 50        # injuries before the measured lift counts at half weight
NEWS_WINDOW_H = 20
YARD_STATS = {"pass_yds", "rush_yds", "rec_yds", "rush_rec_yds"}
LIVE_WINDOW = {"NBA": 2, "NFL": 8}   # days ahead to price
VERSIONS = {"form": "form-v1", "injury": "injury-v1", "kalshi": "kalshi-v1", "bias": "bias-v1", "ml": "ml-nba-v1"}
BIAS_SHRINK = 600          # props in a market before its measured bias counts at half weight


# --------------------------------------------------------------- loading

def _paged(sb: Supabase, path: str, params: dict, body: dict | None = None, page: int = 1000) -> list[dict]:
    import urllib.parse
    out, offset = [], 0
    while True:
        q = dict(params, limit=str(page), offset=str(offset))
        url = f"{sb.url}/rest/v1/{path}?{urllib.parse.urlencode(q)}"
        rows = sb._get_json(url, body, method="POST" if body is not None else "GET") or []
        out += rows
        if len(rows) < page:
            return out
        offset += page


def load_box(sb: Supabase, sport: str) -> list[dict]:
    return _paged(sb, "box_scores", {
        "sport": f"eq.{sport}", "select": "game_date,player_key,team,opponent,position,minutes,stats",
        "order": "game_date.asc,espn_event_id.asc,player_key.asc"})


def load_ledger(sb: Supabase, sport: str, d_from: date, d_to: date) -> list[dict]:
    rows = []
    d = d_from
    while d <= d_to:  # one day per call: the function is recomputed per page
        rows += _paged(sb, "rpc/get_ledger", {
            "select": "sport,slate_date,tip_utc,fd_event_id,player,pos,player_team,opponent,stat,line,"
                      "over_price,under_price,fair_over,kalshi_bid,kalshi_ask,actual,result"},
            body={"p_from": d.isoformat(), "p_to": d.isoformat(), "p_sport": sport})
        d += timedelta(days=1)
    return [r for r in rows if r["stat"] != "anytime_td" and r.get("line") is not None]


def load_status(sb: Supabase) -> dict:
    rows = sb.select("model_performance", {"source": "eq.all", "select": "model_version,sport,status,status_reason,n_picks"})
    return {(r["model_version"], r["sport"]): r for r in rows}


# ---------------------------------------------------------------- history

class History:
    def __init__(self, box: list[dict]):
        self.player = defaultdict(list)          # (pkey, stat) -> [(date, value)]
        self.minutes = defaultdict(list)         # pkey -> [(date, minutes, team)]
        self.allowed = defaultdict(list)         # (team, pos, stat) -> [(date, total)]
        self.team_dates = defaultdict(set)
        per_game = defaultdict(float)
        for b in box:
            d = date.fromisoformat(b["game_date"])
            mins = b.get("minutes")
            if mins is not None and mins <= 0:
                continue
            self.team_dates[b["opponent"]].add(d)
            if mins is not None:
                self.minutes[b["player_key"]].append((d, mins, b.get("team")))
            for stat, v in (b.get("stats") or {}).items():
                if v is None:
                    continue
                self.player[(b["player_key"], stat)].append((d, float(v)))
                if b.get("position"):
                    per_game[(b["opponent"], b["position"], stat, d)] += float(v)
        for (t, p, s, d), v in per_game.items():
            self.allowed[(t, p, s)].append((d, v))
        self._league = {}
        self._cv = {}

    def values(self, pkey: str, stat: str, before: date) -> list[float]:
        return [v for d, v in self.player.get((pkey, stat), []) if d < before]

    def avg_minutes(self, pkey: str, before: date, n: int = 10) -> float | None:
        m = [x for d, x, _ in self.minutes.get(pkey, []) if d < before][-n:]
        return sum(m) / len(m) if m else None

    def _allowed_pg(self, team: str, pos: str, stat: str, before: date):
        g = sum(1 for d in self.team_dates.get(team, ()) if d < before)
        if not g:
            return None
        return sum(v for d, v in self.allowed.get((team, pos, stat), []) if d < before) / g, g

    def opp_factor(self, team: str | None, pos: str | None, stat: str, before: date) -> float:
        if not team or not pos:
            return 1.0
        mine = self._allowed_pg(team, pos, stat, before)
        k = (pos, stat, before)
        if k not in self._league:
            vals = [x[0] for t in self.team_dates if (x := self._allowed_pg(t, pos, stat, before))]
            self._league[k] = sum(vals) / len(vals) if vals else 0.0
        if not mine or self._league[k] <= 0:
            return 1.0
        w = mine[1] / (mine[1] + 8.0)
        return (1 + (mine[0] / self._league[k] - 1) * w) ** 0.5

    def pooled_cv(self, stat: str, before: date) -> float:
        """Typical game-to-game spread relative to the mean for a yardage stat."""
        k = (stat, before)
        if k not in self._cv:
            cvs = []
            for (pk, s), rows in self.player.items():
                if s != stat:
                    continue
                v = [x for d, x in rows if d < before]
                if len(v) >= 4 and statistics.mean(v) > 10:
                    cvs.append(statistics.pstdev(v) / statistics.mean(v))
            self._cv[k] = statistics.median(cvs) if len(cvs) >= 10 else 0.55
        return self._cv[k]


def normal_over(mu: float, sd: float, line: float) -> float:
    z = (line - mu) / max(sd, 1e-6)
    return min(max(0.5 * math.erfc(z / math.sqrt(2)), 1e-4), 1 - 1e-4)


# ------------------------------------------------------------------ models

def form_model(h: History, disp: Dispersion, r: dict, d: date) -> dict:
    sport, stat = r["sport"], r["stat"]
    pkey = normalize_name(r["player"])
    vals = h.values(pkey, stat, d)
    need = MIN_GAMES[sport]
    if len(vals) < need:
        return {"ok": False, "reason": f"Only {len(vals)} prior games for this stat; needs {need}"}
    mu = ewma(vals) * h.opp_factor(r.get("opponent"), r.get("pos"), stat, d)
    if sport == "NFL" and stat in YARD_STATS:
        own = statistics.pstdev(vals) if len(vals) >= 4 else None
        pooled = h.pooled_cv(stat, d) * max(mu, 1.0)
        sd = math.sqrt((len(vals) * own ** 2 + 6 * pooled ** 2) / (len(vals) + 6)) if own else pooled
        p = normal_over(mu, sd, r["line"])
        dist = f"normal sd {sd:.1f}"
    else:
        p = nb_over(mu, disp.phi(stat), r["line"])
        dist = f"neg. binomial phi {disp.phi(stat):.2f}"
    return {"ok": True, "p": p, "projection": mu,
            "inputs": {"games": len(vals), "last5": vals[-5:], "mean": round(mu, 2), "dist": dist}}


def injury_lift(rows: list[dict]) -> tuple[float, int]:
    """Measured over-rate lift on earlier graded injury predictions, shrunk."""
    ys = [((1.0 if r["result"] == "over" else 0.0) - r["fair_over"]) for r in rows
          if r.get("result") in ("over", "under") and r.get("fair_over") is not None]
    events = len({(r["fd_event_id"], (r.get("inputs") or {}).get("out_key")) for r in rows})
    if not ys:
        return 0.0, 0
    return (sum(ys) / len(ys)) * events / (events + INJURY_SHRINK), events


def bias_model(r: dict, bias: dict) -> dict:
    b = bias.get((r["sport"], r["stat"]))
    if r.get("fair_over") is None:
        return {"ok": False, "reason": "No two-sided FanDuel price"}
    if not b or b["n"] < 100:
        return {"ok": False, "reason": "Fewer than 100 earlier graded props in this market"}
    lift = b["bias"] * b["n"] / (b["n"] + BIAS_SHRINK)
    return {"ok": True, "p": min(max(r["fair_over"] + lift, 0.01), 0.99),
            "inputs": {"market_bias": round(b["bias"], 4), "props": b["n"], "days": b["days"], "applied": round(lift, 4)}}


def kalshi_ok(r: dict) -> float | None:
    b, a = r.get("kalshi_bid"), r.get("kalshi_ask")
    if b is None or a is None or a - b > KALSHI_MAX_SPREAD:
        return None
    return (a + b) / 2


# ----------------------------------------------------------------- pricing

def venues(p_over: float, r: dict) -> list[dict]:
    out = []
    o, u = r.get("over_price"), r.get("under_price")
    if o and o > 1:
        out.append({"side": "over", "venue": "FanDuel", "price": o, "be": 1 / o, "ev": p_over * o - 1})
    if u and u > 1:
        out.append({"side": "under", "venue": "FanDuel", "price": u, "be": 1 / u, "ev": (1 - p_over) * u - 1})
    if kalshi_ok(r) is not None:
        a, b = r["kalshi_ask"], r["kalshi_bid"]
        cy = a + KALSHI_FEE * a * (1 - a)
        cn = (1 - b) + KALSHI_FEE * (1 - b) * b
        out.append({"side": "over", "venue": "Kalshi", "price": cy, "be": cy, "ev": p_over / cy - 1})
        out.append({"side": "under", "venue": "Kalshi", "price": cn, "be": cn, "ev": (1 - p_over) / cn - 1})
    return out


def finish(model: str, r: dict, res: dict, status: dict, created_at: str, backtest: bool, input_key: str = "") -> dict:
    version = VERSIONS[model]
    st = status.get((version, r["sport"])) or {}
    validated = st.get("status") == "validated"
    row = {
        "created_at": created_at, "model": model, "model_version": version, "is_backtest": backtest,
        "input_key": input_key, "sport": r["sport"], "slate_date": r["slate_date"], "tip_utc": r["tip_utc"],
        "fd_event_id": r["fd_event_id"], "player": r["player"], "team": r.get("player_team"),
        "opponent": r.get("opponent"), "stat": r["stat"], "line": r["line"],
        "fair_over": r.get("fair_over"), "over_price": r.get("over_price"), "under_price": r.get("under_price"),
        "kalshi_bid": r.get("kalshi_bid"), "kalshi_ask": r.get("kalshi_ask"),
        "projection": None, "model_prob_over": None, "pick_side": None, "pick_venue": None, "pick_price": None,
        "edge": None, "ev": None, "candidate": False, "verdict": "NO EDGE",
        "confidence": "high" if validated and (st.get("n_picks") or 0) >= 1000 else "medium" if validated else "low",
        "inputs": res.get("inputs"),
    }
    if not res.get("ok"):
        row["reason"] = res["reason"]
        return row
    p = res["p"]
    row["model_prob_over"] = round(p, 4)
    row["projection"] = round(res["projection"], 3) if res.get("projection") is not None else None
    opts = venues(p, r)
    if not opts:
        row["reason"] = "No bettable two-sided price"
        return row
    best = max(opts, key=lambda x: x["ev"])
    p_side = p if best["side"] == "over" else 1 - p
    row.update(pick_side=best["side"], pick_venue=best["venue"], pick_price=round(best["price"], 4),
               edge=round(p_side - best["be"], 4), ev=round(best["ev"], 4))
    if best["ev"] < MIN_EV:
        row["reason"] = f"Best price is {best['ev']:+.1%} EV after vig/fees; needs {MIN_EV:+.0%}"
        row["pick_side"] = row["pick_venue"] = row["pick_price"] = None
        return row
    row["candidate"] = True
    where = f"{best['side']} on {best['venue']}"
    if validated:
        row["verdict"] = "EDGE"
        row["reason"] = f"{best['ev']:+.1%} EV, {where}"
    else:
        row["reason"] = f"{best['ev']:+.1%} EV {where}, but the model is unproven: " + (
            st.get("status_reason") or "no graded record yet")
    return row


# --------------------------------------------------------------- live run

def run(sb: Supabase, sports=("NBA", "NFL")) -> int:
    now = datetime.now(timezone.utc)
    today = (now - timedelta(hours=5)).date()
    status = load_status(sb)
    bias = {(x["sport"], x["stat"]): x for x in (sb.rpc("market_bias", {"p_before": today.isoformat()}) or [])}
    mlp = {(x["game_date"], x["team"], x["player_key"], x["stat"]): x for x in sb.select("ml_projections", {
        "model_version": f"eq.{VERSIONS['ml']}", "game_date": f"gte.{today.isoformat()}",
        "select": "game_date,team,player_key,stat,mu,dist,phi,sd,features", "limit": "20000"})}
    total = 0
    for sport in sports:
        ledger = [r for r in load_ledger(sb, sport, today, today + timedelta(days=LIVE_WINDOW[sport]))
                  if datetime.fromisoformat(r["tip_utc"].replace("Z", "+00:00")) > now]
        if not ledger:
            continue
        h = History(load_box(sb, sport))
        disp = dispersion_for(residuals(h, sport), today)
        out = []
        stamp = now.isoformat()
        injuries = injury_context(sb, h, sport, today) if sport == "NBA" else {}
        inj_rows = sb.select("edge_predictions", {"model": "eq.injury", "result": "in.(over,under)",
                                                   "select": "fd_event_id,result,fair_over,inputs", "limit": "20000"}) if injuries else []
        lift, events = injury_lift(inj_rows)
        for r in ledger:
            d = date.fromisoformat(r["slate_date"])
            out.append(finish("form", r, form_model(h, disp, r, d), status, stamp, False))
            out.append(finish("bias", r, bias_model(r, bias), status, stamp, False))
            if (x := mlp.get((r["slate_date"], r.get("player_team"), normalize_name(r["player"]), r["stat"]))):
                param = x["phi"] if x["dist"] == "negbin" else x["sd"] if x["dist"] == "normal" else 1.0
                out.append(finish("ml", r, ml_result(r["line"], x["mu"], x["dist"], param or 1.0, x.get("features")),
                                  status, stamp, False))
            if (m := kalshi_ok(r)) is not None and r.get("fair_over") is not None:
                res = {"ok": True, "p": (r["fair_over"] + m) / 2,
                       "inputs": {"fanduel_fair": r["fair_over"], "kalshi_mid": m}}
                out.append(finish("kalshi", r, res, status, stamp, False, f"{r['kalshi_bid']:.2f}-{r['kalshi_ask']:.2f}"))
            for o in injuries.get((r.get("player_team"), r["fd_event_id"]), []):
                if normalize_name(r["player"]) == o["key"] or r.get("fair_over") is None:
                    continue
                at_news = line_at(sb, r, o["since"])
                moved = at_news is not None and at_news != r["line"]
                res = {"ok": True, "p": min(max(r["fair_over"] + (0 if moved else lift), 0.01), 0.99),
                       "inputs": {"out_player": o["name"], "out_key": o["key"], "out_mins": round(o["mins"], 1),
                                  "status": o["status"], "news_at": o["since"], "line_at_news": at_news,
                                  "lift": round(lift, 4), "lift_events": events,
                                  "note": "line already moved since the news" if moved else None}}
                if moved:
                    res = dict(res, p=r["fair_over"])
                out.append(finish("injury", r, res, status, stamp, False, o["key"]))
        total += sb.insert_ignore("edge_predictions", out,
                                  on_conflict="model_version,is_backtest,fd_event_id,player,stat,line,input_key")
        print(f"[{sport}] edges: {len(out)} predictions checked, "
              f"{sum(1 for x in out if x['candidate'])} candidates, {sum(1 for x in out if x['verdict'] == 'EDGE')} EDGE")
    return total


_line_cache: dict = {}


def line_at(sb: Supabase, r: dict, when: str) -> float | None:
    k = (r["fd_event_id"], r["player"], r["stat"], when)
    if k not in _line_cache:
        rows = sb.select("prop_snapshots", {"fd_event_id": f"eq.{r['fd_event_id']}", "player": f"eq.{r['player']}",
                                            "stat": f"eq.{r['stat']}", "side": "eq.over", "fetched_at": f"lte.{when}",
                                            "select": "line", "order": "fetched_at.desc", "limit": "1"})
        _line_cache[k] = rows[0]["line"] if rows else None
    return _line_cache[k]


def injury_context(sb: Supabase, h: History, sport: str, today: date) -> dict:
    """(team, fd_event_id) -> regulars ruled Out/Doubtful with news inside the window."""
    inj = sb.select("injuries", {"sport": f"eq.{sport}", "status": "in.(Out,Doubtful)",
                                 "select": "player,player_key,team,status,status_since", "limit": "2000"})
    games = sb.select("games", {"sport": f"eq.{sport}", "fd_event_id": "not.is.null",
                                "tip_utc": f"gte.{datetime.now(timezone.utc).isoformat()}",
                                "select": "fd_event_id,tip_utc,home_team,away_team", "limit": "200"})
    out = defaultdict(list)
    for g in games:
        tip = datetime.fromisoformat(g["tip_utc"].replace("Z", "+00:00"))
        for i in inj:
            if i.get("team") not in (g["home_team"], g["away_team"]):
                continue
            since = datetime.fromisoformat(i["status_since"].replace("Z", "+00:00"))
            if not (tip - timedelta(hours=NEWS_WINDOW_H) <= since <= tip):
                continue
            mins = h.avg_minutes(i["player_key"], today)
            if mins is None or mins < REGULAR_MIN:
                continue
            out[(i["team"], g["fd_event_id"])].append({"name": i["player"], "key": i["player_key"], "mins": mins,
                                                      "status": i["status"], "since": i["status_since"]})
    return out


def residuals(h: History, sport: str) -> list[tuple[date, str, float, float]]:
    """(date, stat, recency-weighted mean of PRIOR games, actual) for every
    player-game, computed in one pass. The spread of actual around that mean
    is what the negative binomial needs (its dispersion)."""
    a = 0.5 ** (1 / HALF_LIFE)
    out = []
    for (pk, stat), rows in h.player.items():
        if stat in YARD_STATS:
            continue
        S = W = 0.0
        n = 0
        for d, x in rows:
            if n >= MIN_GAMES[sport]:
                out.append((d, stat, S / W, x))
            S, W, n = x + a * S, 1 + a * W, n + 1
    return out


def dispersion_for(res: list, d: date, days: int = 28) -> Dispersion:
    disp = Dispersion()
    lo = d - timedelta(days=days)
    for gd, stat, mu, x in res:
        if lo <= gd < d:
            disp.add(stat, mu, x)
    return disp


# --------------------------------------------------------------- backfill

def backfill(sb: Supabase, sport: str, d_from: date, d_to: date) -> int:
    """Replay past slates in date order. Each prop is priced with only what
    was known before its game: box scores before that date, dispersion
    learned from earlier slates, the injury lift from earlier injuries.
    Every model is treated as unvalidated (no status) so the replay can't
    lean on its own result."""
    h = History(load_box(sb, sport))
    res_all = residuals(h, sport)
    status: dict = {}
    bsum: dict = defaultdict(lambda: [0.0, 0, set()])   # stat -> [sum(y - fair), n, days], earlier days only
    inj_hist: list[dict] = []
    total = 0
    d = d_from
    while d <= d_to:
        ledger = load_ledger(sb, sport, d, d)
        disp = dispersion_for(res_all, d)
        by_prop = {(r["fd_event_id"], r["player"], r["stat"]): r for r in ledger}
        out = []
        for r in ledger:
            if r.get("result") not in ("over", "under", "push"):
                continue
            stamp = (datetime.fromisoformat(r["tip_utc"].replace("Z", "+00:00")) - timedelta(minutes=5)).isoformat()
            out.append(finish("form", r, form_model(h, disp, r, d), status, stamp, True))
            bias_now = {(sport, k): {"bias": v[0] / v[1], "n": v[1], "days": len(v[2])} for k, v in bsum.items() if v[1]}
            out.append(finish("bias", r, bias_model(r, bias_now), status, stamp, True))
            if (m := kalshi_ok(r)) is not None and r.get("fair_over") is not None:
                res = {"ok": True, "p": (r["fair_over"] + m) / 2, "inputs": {"fanduel_fair": r["fair_over"], "kalshi_mid": m}}
                out.append(finish("kalshi", r, res, status, stamp, True, f"{r['kalshi_bid']:.2f}-{r['kalshi_ask']:.2f}"))
        for r in ledger:   # this day's results feed the bias only after the day is priced
            if r.get("result") in ("over", "under") and r.get("fair_over") is not None:
                v = bsum[r["stat"]]
                v[0] += (1.0 if r["result"] == "over" else 0.0) - r["fair_over"]
                v[1] += 1
                v[2].add(d)
        lift, events = injury_lift(inj_hist)
        day_inj = []
        inj_rows = (sb.rpc("injury_news_props", {"p_from": d.isoformat(), "p_to": d.isoformat()}) or []) if sport == "NBA" else []
        for x in inj_rows:
            if not (x.get("over_price") and x.get("under_price")):
                continue
            base = by_prop.get((x["fd_event_id"], x["player"], x["stat"]))
            if not base:
                continue
            o, u = x["over_price"], x["under_price"]
            fair = (1 / o) / (1 / o + 1 / u)
            r = dict(base, line=x["line"], over_price=o, under_price=u, fair_over=fair, kalshi_bid=None, kalshi_ask=None)
            res = {"ok": True, "p": min(max(fair + lift, 0.01), 0.99),
                   "inputs": {"out_player": x["out_player"], "out_key": x["out_key"], "out_mins": round(x["out_mins"], 1),
                              "status": x["out_status"], "news_at": x["seen_at"], "line_at_news": x["line"],
                              "lift": round(lift, 4), "lift_events": events}}
            row = finish("injury", r, res, status, x["seen_at"], True, x["out_key"])
            out.append(row)
            actual = base.get("actual")
            if actual is not None:
                res_ = "over" if actual > x["line"] else "under" if actual < x["line"] else "push"
                day_inj.append({"fd_event_id": x["fd_event_id"], "result": res_, "fair_over": fair,
                                "inputs": {"out_key": x["out_key"]}})
        inj_hist += day_inj
        total += sb.insert_ignore("edge_predictions", out,
                                  on_conflict="model_version,is_backtest,fd_event_id,player,stat,line,input_key")
        print(f"[{sport}] backfill {d}: {len(out)} predictions")
        d += timedelta(days=1)
    return total


def grade(sb: Supabase) -> None:
    print("edges graded:", sb.rpc("grade_edge_predictions", {}))
    print("scorecards:", sb.rpc("refresh_model_performance", {}))


def main(argv=None) -> int:
    p = argparse.ArgumentParser()
    p.add_argument("cmd", choices=["run", "grade", "backfill"])
    p.add_argument("--sport", default="all")
    p.add_argument("--from", dest="d_from")
    p.add_argument("--to", dest="d_to")
    a = p.parse_args(argv)
    sb = Supabase()
    sports = ["NBA", "NFL"] if a.sport == "all" else [a.sport.upper()]
    if a.cmd == "run":
        run(sb, sports)
    elif a.cmd == "grade":
        grade(sb)
    else:
        today = datetime.now(timezone.utc).date()
        for s in sports:
            start = date.fromisoformat(a.d_from) if a.d_from else date(2026, 11, 2 if s == "NBA" else 5)
            end = date.fromisoformat(a.d_to) if a.d_to else today - timedelta(days=1)
            backfill(sb, s, start, end)
        grade(sb)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
