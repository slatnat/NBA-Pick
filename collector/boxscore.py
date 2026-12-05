"""Player box scores from ESPN (NBA and NFL), and grading lines against them.

ESPN is free, keyless and reliable from a datacenter IP. stats.nba.com and
cdn.nba.com both block datacenter traffic, so they are not used here.

box_score() returns EVERY player who appeared, with team, opponent and
position, because the matchup rankings need everything a defense allowed --
not only the players who happened to have props.
"""

from __future__ import annotations

import json
import re
import unicodedata
import urllib.request

UA = {"User-Agent": "Mozilla/5.0", "Accept": "application/json"}
SUFFIXES = {"jr", "sr", "ii", "iii", "iv", "v"}


def normalize_name(name: str) -> str:
    """Strip accents, punctuation and generational suffixes for joining.

    FanDuel writes "Shai Gilgeous-Alexander"; a box score may write
    "S. Gilgeous-Alexander" or "Gilgeous-Alexander, Shai". An unnormalized join
    silently drops exactly the high-profile players you most want, with no error.
    Mirrored in SQL as public.player_key().
    """
    if not isinstance(name, str):
        return ""
    s = unicodedata.normalize("NFKD", name)
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = s.lower().replace(".", " ").replace("'", "").replace("-", " ")
    if "," in s:
        parts = [p.strip() for p in s.split(",", 1)]
        if len(parts) == 2:
            s = f"{parts[1]} {parts[0]}"
    s = re.sub(r"[^a-z ]", " ", s)
    return " ".join(t for t in s.split() if t and t not in SUFFIXES)


def _minutes(v) -> float:
    if not isinstance(v, str) or not v or v == "--":
        return 0.0
    if ":" in v:
        m, sec = v.split(":")[:2]
        try:
            return float(m) + float(sec) / 60.0
        except ValueError:
            return 0.0
    try:
        return float(v)
    except ValueError:
        return 0.0


def _num(v) -> float | None:
    try:
        return float(str(v).replace(",", ""))
    except (TypeError, ValueError):
        return None


def _summary(espn_path: str, espn_id: str) -> dict:
    url = f"https://site.api.espn.com/apis/site/v2/sports/{espn_path}/summary?event={espn_id}"
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=25) as f:
        return json.load(f)


def _opponents(d: dict) -> dict[str, str]:
    teams = [t["team"]["abbreviation"] for t in (d.get("boxscore", {}) or {}).get("players", [])]
    return {teams[0]: teams[1], teams[1]: teams[0]} if len(teams) == 2 else {}


def _athlete(a: dict) -> tuple[str, str | None, str | None]:
    ath = a.get("athlete") or {}
    name = ath.get("displayName") or ""
    pos = (ath.get("position") or {}).get("abbreviation")
    return name, (str(ath["id"]) if ath.get("id") else None), pos


def box_score(sport_key: str, espn_path: str, espn_id: str) -> list[dict]:
    d = _summary(espn_path, espn_id)
    return (_nba if sport_key == "NBA" else _nfl)(d, str(espn_id))


def _home_away(d: dict) -> dict[str, bool]:
    """team abbreviation -> True if home, from the game header."""
    out = {}
    for comp in ((d.get("header") or {}).get("competitions") or [])[:1]:
        for c in comp.get("competitors") or []:
            abbr = ((c.get("team") or {}).get("abbreviation"))
            if abbr and c.get("homeAway") in ("home", "away"):
                out[abbr] = c["homeAway"] == "home"
    return out


def _made_att(v) -> tuple[float | None, float | None]:
    """'7-15' -> (7, 15)."""
    if not isinstance(v, str) or "-" not in v:
        return None, None
    a, b = v.split("-", 1)
    return _num(a), _num(b)


def _nba(d: dict, espn_id: str) -> list[dict]:
    opp = _opponents(d)
    home = _home_away(d)
    rows = []
    for team in (d.get("boxscore", {}) or {}).get("players", []):
        abbr = team["team"]["abbreviation"]
        for block in team.get("statistics", []):
            idx = {l: i for i, l in enumerate(block.get("labels", []))}
            for a in block.get("athletes", []):
                s = a.get("stats") or []
                if not s:
                    continue

                def num(label):
                    i = idx.get(label)
                    return _num(s[i]) if i is not None and i < len(s) else None

                threes = None
                i = idx.get("3PT")
                if i is not None and i < len(s) and "-" in str(s[i]):
                    threes = _num(str(s[i]).split("-")[0])

                pts, reb, ast = num("PTS"), num("REB"), num("AST")
                if pts is None or reb is None or ast is None:
                    continue
                name, pid, pos = _athlete(a)

                def ma(label):
                    i = idx.get(label)
                    return _made_att(s[i]) if i is not None and i < len(s) else (None, None)

                fgm, fga = ma("FG")
                fg3m, fg3a = ma("3PT")
                ftm, fta = ma("FT")
                extra = {"fgm": fgm, "fga": fga, "fg3m": fg3m, "fg3a": fg3a, "ftm": ftm, "fta": fta,
                         "oreb": num("OREB"), "dreb": num("DREB"), "tov": num("TO"), "pf": num("PF"),
                         "pm": num("+/-")}
                stats = {"pts": pts, "reb": reb, "ast": ast, "threes": threes,
                         "stl": num("STL"), "blk": num("BLK"),
                         "pa": pts + ast, "pr": pts + reb, "pra": pts + reb + ast, "ra": reb + ast}
                i = idx.get("MIN")
                rows.append({
                    "espn_event_id": espn_id, "team": abbr, "opponent": opp.get(abbr),
                    "player": name, "player_key": normalize_name(name),
                    "espn_player_id": pid, "position": pos,
                    "minutes": _minutes(s[i] if i is not None and i < len(s) else ""),
                    "stats": {k: v for k, v in stats.items() if v is not None},
                    "extra": {k: v for k, v in extra.items() if v is not None},
                    "starter": bool(a["starter"]) if isinstance(a.get("starter"), bool) else None,
                    "home": home.get(abbr),
                })
    return rows


# ESPN NFL blocks are named; labels within them vary slightly by season.
_NFL_BLOCKS = {
    "passing":   {"C/ATT": ("pass_comp", "pass_att"), "YDS": "pass_yds", "TD": "pass_tds"},
    "rushing":   {"CAR": "rush_att", "YDS": "rush_yds", "TD": "rush_tds"},
    "receiving": {"REC": "rec", "YDS": "rec_yds", "TD": "rec_tds"},
}


def _nfl(d: dict, espn_id: str) -> list[dict]:
    opp = _opponents(d)
    by_player: dict[tuple, dict] = {}
    for team in (d.get("boxscore", {}) or {}).get("players", []):
        abbr = team["team"]["abbreviation"]
        for block in team.get("statistics", []):
            spec = _NFL_BLOCKS.get(block.get("name"))
            if not spec:
                continue
            labels = block.get("labels") or []
            for a in block.get("athletes", []):
                s = a.get("stats") or []
                name, pid, pos = _athlete(a)
                if not name or not s:
                    continue
                row = by_player.setdefault((abbr, pid or name), {
                    "espn_event_id": espn_id, "team": abbr, "opponent": opp.get(abbr),
                    "player": name, "player_key": normalize_name(name),
                    "espn_player_id": pid, "position": pos, "minutes": None, "stats": {},
                })
                for i, label in enumerate(labels):
                    key = spec.get(label)
                    if key is None or i >= len(s):
                        continue
                    if isinstance(key, tuple):            # "22/31"
                        parts = str(s[i]).split("/")
                        if len(parts) == 2:
                            row["stats"][key[0]], row["stats"][key[1]] = _num(parts[0]), _num(parts[1])
                    else:
                        row["stats"][key] = _num(s[i])
    rows = []
    for r in by_player.values():
        st = {k: v for k, v in r["stats"].items() if v is not None}
        if "rush_yds" in st or "rec_yds" in st:
            st["rush_rec_yds"] = st.get("rush_yds", 0) + st.get("rec_yds", 0)
        tds = st.get("rush_tds", 0) + st.get("rec_tds", 0)
        st["anytime_td"] = 1.0 if tds >= 1 else 0.0
        r["stats"] = st
        rows.append(r)
    return rows


def grade(lines: list[dict], box: list[dict]) -> tuple[list[dict], list[str]]:
    """Settle each OVER line against actual production.

    Only the over side is graded; the under is its complement, so storing both
    would double-count. Returns (graded rows, player names that did not match).
    """
    by_key = {r["player_key"]: r for r in box}
    graded, unmatched = [], set()

    for ln in lines:
        if ln.get("side") != "over":
            continue
        row = by_key.get(normalize_name(ln["player"]))
        if row is None:
            unmatched.add(ln["player"])
            continue
        actual = row["stats"].get(ln["stat"])
        if actual is None:
            # a receiver with no rushing block simply had zero rushing yards
            if ln["stat"] in ("rush_yds", "rush_att", "rec", "rec_yds", "pass_yds",
                              "pass_tds", "pass_att", "pass_comp", "rush_rec_yds", "anytime_td"):
                actual = 0.0
            else:
                continue
        line = float(ln["line"])
        result = "over" if actual > line else "under" if actual < line else "push"
        graded.append({
            "sport": ln.get("sport", "NBA"),
            "player": ln["player"], "stat": ln["stat"], "line": line, "actual": actual,
            "result": result, "minutes": row.get("minutes"), "game": ln.get("game"),
            "book": ln.get("book", "fanduel"), "price": ln.get("price"),
        })
    return graded, sorted(unmatched)
