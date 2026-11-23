"""LineDrift projection model (NBA), v1. Shadow only until it proves itself.

What it does
  For each FanDuel prop it estimates P(over) from the player's own box
  scores, adjusted for how much tonight's opponent allows to his position,
  then compares that with FanDuel's no-vig fair price.

  mean      exponentially weighted average of his recent games (half-life
            HALF_LIFE games), optionally scaled for the opponent
  spread    negative binomial around that mean, with a per-stat dispersion
            learned only from games BEFORE the one being priced
  blend     final = w * model + (1 - w) * market, for a few w; w = 1 is the
            raw model

Nothing here is shown to users. Two commands:

  backtest  Re-price every graded NBA line using only data available before
            that game, and report accuracy (Brier, log loss) against
            FanDuel's closing fair price, plus the record and ROI of betting
            every edge over a threshold at the closing price. Writes
            model_report.md / model_report.json.

  shadow    Price tonight's lines and store them in public.model_shadow
            (service role only, never read by the site). Graded nightly via
            the same backtest join, so the live record builds up untouched
            by hindsight.

Going live is a separate, deliberate step: copy a model's rows into
public.projections only after its shadow record clears the bar in the
report.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random
import urllib.parse
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

from collector.boxscore import normalize_name
from collector.db import Supabase

SPORT = "NBA"
MODEL_NAME = "ld-nba-v1"
HALF_LIFE = 5.0          # games
MIN_GAMES = 5            # need this many prior games to price a player
OPP_SHRINK = 8.0         # opponent games before its factor counts half
OPP_POWER = 0.5          # how much of the opponent factor to apply
DEFAULT_PHI = {"stl": 1.15, "blk": 1.4, "threes": 1.3}
BLENDS = (1.0, 0.5, 0.3)
THRESHOLDS = (0.02, 0.04, 0.06, 0.08)


# ----------------------------------------------------------------- loading

def _paged(sb: Supabase, path: str, params: dict, body: dict | None = None, page: int = 1000) -> list[dict]:
    out: list[dict] = []
    offset = 0
    while True:
        q = dict(params, limit=str(page), offset=str(offset))
        url = f"{sb.url}/rest/v1/{path}?{urllib.parse.urlencode(q)}"
        rows = sb._get_json(url, body, method="POST" if body is not None else "GET") or []
        out += rows
        if len(rows) < page:
            return out
        offset += page


def load_box(sb: Supabase) -> list[dict]:
    return _paged(sb, "box_scores", {
        "sport": f"eq.{SPORT}",
        "select": "game_date,player_key,team,opponent,position,minutes,stats",
        "order": "game_date.asc,espn_event_id.asc,player_key.asc",
    })


def load_lines(sb: Supabase, d_from: date, d_to: date) -> list[dict]:
    """Closing FanDuel line + both prices + result for every prop in range."""
    rows = _paged(sb, "rpc/get_ledger", {
        "select": "slate_date,tip_utc,fd_event_id,player,pos,player_team,opponent,stat,line,"
                  "over_price,under_price,fair_over,actual,result",
    }, body={"p_from": d_from.isoformat(), "p_to": d_to.isoformat(), "p_sport": SPORT})
    return [r for r in rows if r.get("fair_over") is not None and r["stat"] != "anytime_td"]


def player_key(name: str) -> str:
    return normalize_name(name)  # same rule as public.player_key()


# ------------------------------------------------------------------- model

def nb_over(mu: float, phi: float, line: float) -> float:
    """P(X > line) for a negative binomial with mean mu, variance phi*mu.
    Integer lines push, so condition on not landing exactly on it."""
    mu = max(mu, 0.05)
    kmax = int(math.floor(line))
    if phi <= 1.02:  # Poisson
        p0 = math.exp(-mu)
        pmf = [p0]
        for k in range(kmax + 1):
            pmf.append(pmf[-1] * mu / (k + 1))
    else:
        r = mu / (phi - 1)
        p = r / (r + mu)
        pmf = [math.exp(r * math.log(p))]
        for k in range(kmax + 1):
            pmf.append(pmf[-1] * (k + r) / (k + 1) * (1 - p))
    cdf = sum(pmf[: kmax + 1])
    if float(line).is_integer():
        exact = pmf[kmax]
        under = cdf - exact
        over = 1 - cdf
        return over / max(over + under, 1e-9)
    return min(max(1 - cdf, 1e-4), 1 - 1e-4)


@dataclass
class History:
    by_player: dict            # (pkey, stat) -> [(date, value, minutes)] ascending
    allowed: dict              # (team, pos, stat) -> [(date, total)] per game ascending
    team_games: dict           # team -> sorted [dates]


def build_history(box: list[dict]) -> History:
    by_player: dict = defaultdict(list)
    per_game: dict = defaultdict(float)
    team_games: dict = defaultdict(set)
    for b in box:
        d = date.fromisoformat(b["game_date"])
        mins = b.get("minutes")
        if mins is not None and mins <= 0:
            continue
        team_games[b["opponent"]].add(d)
        for stat, v in (b.get("stats") or {}).items():
            if v is None:
                continue
            by_player[(b["player_key"], stat)].append((d, float(v), mins))
            if b.get("position"):
                per_game[(b["opponent"], b["position"], stat, d)] += float(v)
    allowed: dict = defaultdict(list)
    for (team, pos, stat, d), tot in per_game.items():
        allowed[(team, pos, stat)].append((d, tot))
    for k in allowed:
        allowed[k].sort()
    return History(by_player, allowed, {t: sorted(ds) for t, ds in team_games.items()})


def ewma(vals: list[float]) -> float:
    """vals newest last."""
    num = den = 0.0
    for i, v in enumerate(reversed(vals)):
        w = 0.5 ** (i / HALF_LIFE)
        num += w * v
        den += w
    return num / den


_league_cache: dict = {}
_opp_cache: dict = {}


def _per_game_allowed(h: History, team: str, pos: str, stat: str, before: date) -> tuple[float, int] | None:
    g = sum(1 for d in h.team_games.get(team, []) if d < before)
    if not g:
        return None
    return sum(v for d, v in h.allowed.get((team, pos, stat), []) if d < before) / g, g


def opp_factor(h: History, team: str | None, pos: str | None, stat: str, before: date) -> float:
    if not team or not pos:
        return 1.0
    key = (team, pos, stat, before)
    if key in _opp_cache:
        return _opp_cache[key]
    mine = _per_game_allowed(h, team, pos, stat, before)
    lk = (pos, stat, before)
    if lk not in _league_cache:
        vals = [x[0] for t in h.team_games if (x := _per_game_allowed(h, t, pos, stat, before))]
        _league_cache[lk] = sum(vals) / len(vals) if vals else 0.0
    league = _league_cache[lk]
    if not mine or league <= 0:
        _opp_cache[key] = 1.0
        return 1.0
    allowed, games = mine
    raw = allowed / league
    w = games / (games + OPP_SHRINK)
    _opp_cache[key] = (1 + (raw - 1) * w) ** OPP_POWER
    return _opp_cache[key]


class Dispersion:
    """Per-stat variance/mean ratio, learned only from games already past."""

    def __init__(self):
        self.num = defaultdict(float)
        self.den = defaultdict(float)

    def phi(self, stat: str) -> float:
        if self.den[stat] < 200:
            return DEFAULT_PHI.get(stat, 1.3)
        return max(1.0, self.num[stat] / self.den[stat])

    def add(self, stat: str, mu: float, x: float):
        if mu > 0.2:
            self.num[stat] += (x - mu) ** 2 / mu
            self.den[stat] += 1


def project(h: History, pkey: str, stat: str, before: date, team_opp: str | None, pos: str | None,
            use_opp: bool) -> float | None:
    hist = [v for d, v, _ in h.by_player.get((pkey, stat), []) if d < before]
    if len(hist) < MIN_GAMES:
        return None
    mu = ewma(hist)
    if use_opp:
        mu *= opp_factor(h, team_opp, pos, stat, before)
    return mu


# ---------------------------------------------------------------- backtest

def _bet(p_over_model: float, fair: float, over_price: float, under_price: float | None, result: str, thr: float):
    """Returns (side, profit per 1 unit) or None if no bet."""
    edge = p_over_model - fair
    if edge >= thr and over_price:
        return "over", (over_price - 1) if result == "over" else (0.0 if result == "push" else -1.0)
    if -edge >= thr and under_price:
        return "under", (under_price - 1) if result == "under" else (0.0 if result == "push" else -1.0)
    return None


def _score(rows: list[tuple[float, int]]) -> dict:
    n = len(rows)
    if not n:
        return {"n": 0}
    brier = sum((p - y) ** 2 for p, y in rows) / n
    ll = -sum(y * math.log(max(p, 1e-6)) + (1 - y) * math.log(max(1 - p, 1e-6)) for p, y in rows) / n
    return {"n": n, "brier": round(brier, 5), "logloss": round(ll, 5)}


def backtest(sb: Supabase, d_from: date, d_to: date) -> dict:
    box = load_box(sb)
    h = build_history(box)
    lines = [r for r in load_lines(sb, d_from, d_to) if r.get("result") in ("over", "under", "push")]
    lines.sort(key=lambda r: (r["slate_date"], r["tip_utc"]))

    disp = Dispersion()
    pending: list[tuple[str, float, float]] = []
    current_day = None
    variants = {"form": False, "form+opp": True}
    out_rows = []
    for r in lines:
        d = date.fromisoformat(r["slate_date"])
        if d != current_day:
            for stat, mu, x in pending:  # learn dispersion only from finished days
                disp.add(stat, mu, x)
            pending, current_day = [], d
        pkey = player_key(r["player"])
        row = {"date": r["slate_date"], "stat": r["stat"], "line": r["line"], "fair": r["fair_over"],
               "over_price": r["over_price"], "under_price": r["under_price"], "result": r["result"],
               "actual": r["actual"]}
        for name, use_opp in variants.items():
            mu = project(h, pkey, r["stat"], d, r.get("opponent"), r.get("pos"), use_opp)
            row[name] = None if mu is None else nb_over(mu, disp.phi(r["stat"]), r["line"])
            if name == "form+opp" and mu is not None and r.get("actual") is not None:
                pending.append((r["stat"], mu, float(r["actual"])))
        out_rows.append(row)

    priced = [x for x in out_rows if x["form"] is not None and x["result"] != "push"]
    dates = sorted({x["date"] for x in priced})
    mid = dates[len(dates) // 2] if dates else None

    report: dict = {"model": MODEL_NAME, "from": d_from.isoformat(), "to": d_to.isoformat(),
                    "lines_total": len(out_rows), "lines_priced": len(priced),
                    "dispersion": {s: round(disp.phi(s), 3) for s in sorted({x["stat"] for x in priced})},
                    "accuracy": {}, "betting": {}, "by_stat": {}, "halves": {}}

    y = lambda x: 1 if x["result"] == "over" else 0
    report["accuracy"]["market (FanDuel fair)"] = _score([(x["fair"], y(x)) for x in priced])
    for v in variants:
        for w in BLENDS:
            key = f"{v} w={w}"
            report["accuracy"][key] = _score([(w * x[v] + (1 - w) * x["fair"], y(x)) for x in priced])

    def bets(rows, v, w, thr):
        res = [_bet(w * x[v] + (1 - w) * x["fair"], x["fair"], x["over_price"], x["under_price"], x["result"], thr) for x in rows]
        pl = [b[1] for b in res if b]
        n = len(pl)
        if not n:
            return {"bets": 0}
        wins = sum(1 for p in pl if p > 0)
        roi = sum(pl) / n
        sd = (sum((p - roi) ** 2 for p in pl) / max(n - 1, 1)) ** 0.5
        # bootstrap 90% interval for ROI
        rnd = random.Random(7)
        boots = sorted(sum(rnd.choice(pl) for _ in range(n)) / n for _ in range(400))
        return {"bets": n, "won": wins, "units": round(sum(pl), 2), "roi": round(roi, 4),
                "roi_90": [round(boots[20], 4), round(boots[379], 4)], "z": round(roi / (sd / n ** 0.5), 2) if sd else None}

    for v in variants:
        for w in BLENDS:
            for thr in THRESHOLDS:
                report["betting"][f"{v} w={w} edge>={int(thr*100)}pp"] = bets(priced, v, w, thr)
    best_v, best_w = "form+opp", 1.0
    for stat in sorted({x["stat"] for x in priced}):
        rows = [x for x in priced if x["stat"] == stat]
        report["by_stat"][stat] = {"market": _score([(x["fair"], y(x)) for x in rows]),
                                   "model": _score([(x[best_v], y(x)) for x in rows]),
                                   "bets_4pp": bets(rows, best_v, best_w, 0.04)}
    if mid:
        for label, rows in (("first half", [x for x in priced if x["date"] < mid]),
                            ("second half", [x for x in priced if x["date"] >= mid])):
            report["halves"][label] = {"dates": f"{rows[0]['date']}..{rows[-1]['date']}" if rows else "",
                                       "market": _score([(x["fair"], y(x)) for x in rows]),
                                       "model": _score([(x[best_v], y(x)) for x in rows]),
                                       "bets_4pp": bets(rows, best_v, best_w, 0.04)}
    # calibration of the raw model
    buckets = defaultdict(lambda: [0, 0, 0.0])
    for x in priced:
        b = min(int(x[best_v] * 10), 9)
        buckets[b][0] += 1
        buckets[b][1] += y(x)
        buckets[b][2] += x[best_v]
    report["calibration"] = {f"{b/10:.1f}-{(b+1)/10:.1f}": {"n": n, "said": round(s / n, 3), "hit": round(o / n, 3)}
                             for b, (n, o, s) in sorted(buckets.items())}
    return report


def write_report(rep: dict, path: str = "model_report") -> None:
    with open(f"{path}.json", "w") as f:
        json.dump(rep, f, indent=2)
    L = [f"# {rep['model']} backtest {rep['from']} to {rep['to']}",
         f"Lines priced: {rep['lines_priced']} of {rep['lines_total']}", "",
         "## Accuracy (lower is better)", "| model | n | brier | logloss |", "|---|---|---|---|"]
    for k, v in rep["accuracy"].items():
        L.append(f"| {k} | {v['n']} | {v.get('brier')} | {v.get('logloss')} |")
    L += ["", "## Betting at FanDuel closing price", "| rule | bets | won | units | ROI | ROI 90% | z |", "|---|---|---|---|---|---|---|"]
    for k, v in rep["betting"].items():
        if v.get("bets"):
            L.append(f"| {k} | {v['bets']} | {v['won']} | {v['units']} | {v['roi']:.1%} | {v['roi_90'][0]:.1%} to {v['roi_90'][1]:.1%} | {v['z']} |")
    L += ["", "## By stat (form+opp, raw)", "| stat | n | market brier | model brier | bets@4pp | ROI |", "|---|---|---|---|---|---|"]
    for s, v in rep["by_stat"].items():
        b = v["bets_4pp"]
        L.append(f"| {s} | {v['market']['n']} | {v['market'].get('brier')} | {v['model'].get('brier')} | {b.get('bets', 0)} | {b.get('roi', 0):.1%} |")
    L += ["", "## Halves (stability)"]
    for k, v in rep["halves"].items():
        b = v["bets_4pp"]
        L.append(f"- {k} {v['dates']}: market brier {v['market'].get('brier')}, model {v['model'].get('brier')}, "
                 f"bets@4pp {b.get('bets', 0)} ROI {b.get('roi', 0):.1%}")
    L += ["", "## Calibration (raw model)", "| said | n | avg said | hit |", "|---|---|---|---|"]
    for k, v in rep["calibration"].items():
        L.append(f"| {k} | {v['n']} | {v['said']} | {v['hit']} |")
    L += ["", f"Dispersion learned: {rep['dispersion']}"]
    with open(f"{path}.md", "w") as f:
        f.write("\n".join(L) + "\n")


# ------------------------------------------------------------------ shadow

def shadow(sb: Supabase) -> int:
    """Price every NBA line that hasn't tipped yet; store privately."""
    box = load_box(sb)
    h = build_history(box)
    disp = Dispersion()
    # dispersion from every finished graded line (all strictly in the past)
    today = datetime.now(timezone.utc).date()
    for r in load_lines(sb, today - timedelta(days=30), today - timedelta(days=1)):
        if r.get("actual") is None:
            continue
        d = date.fromisoformat(r["slate_date"])
        mu = project(h, player_key(r["player"]), r["stat"], d, r.get("opponent"), r.get("pos"), True)
        if mu is not None:
            disp.add(r["stat"], mu, float(r["actual"]))
    now = datetime.now(timezone.utc)
    out = []
    for r in load_lines(sb, today - timedelta(days=1), today + timedelta(days=1)):
        tip = datetime.fromisoformat(r["tip_utc"].replace("Z", "+00:00"))
        if tip <= now:
            continue
        d = date.fromisoformat(r["slate_date"])
        mu = project(h, player_key(r["player"]), r["stat"], d, r.get("opponent"), r.get("pos"), True)
        if mu is None:
            continue
        out.append({"sport": SPORT, "slate_date": r["slate_date"], "fd_event_id": r["fd_event_id"],
                    "player": r["player"], "stat": r["stat"], "line": r["line"], "model": MODEL_NAME,
                    "projected_value": round(mu, 3), "prob_over": round(nb_over(mu, disp.phi(r["stat"]), r["line"]), 4),
                    "fair_over": r["fair_over"], "over_price": r["over_price"], "under_price": r["under_price"]})
    if out:
        sb.upsert("model_shadow", out, on_conflict="fd_event_id,player,stat,line,model")
    print(f"shadow: priced {len(out)} upcoming lines")
    return len(out)


def main(argv=None) -> int:
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("backtest")
    b.add_argument("--from", dest="d_from", default="2026-10-20")
    b.add_argument("--to", dest="d_to", default=None)
    sub.add_parser("shadow")
    a = p.parse_args(argv)
    sb = Supabase()
    if a.cmd == "backtest":
        d_to = date.fromisoformat(a.d_to) if a.d_to else datetime.now(timezone.utc).date() - timedelta(days=1)
        rep = backtest(sb, date.fromisoformat(a.d_from), d_to)
        write_report(rep)
        print(open("model_report.md").read())
    else:
        shadow(sb)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
