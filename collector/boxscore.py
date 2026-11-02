"""Player box scores from ESPN, and grading lines against them.

ESPN is free, keyless and reliable from a datacenter IP. stats.nba.com and
cdn.nba.com both block datacenter traffic, so they are not used here.
"""

from __future__ import annotations

import json
import re
import unicodedata
import urllib.request

SUMMARY = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event="
UA = {"User-Agent": "Mozilla/5.0", "Accept": "application/json"}
SUFFIXES = {"jr", "sr", "ii", "iii", "iv", "v"}


def normalize_name(name: str) -> str:
    """Strip accents, punctuation and generational suffixes for joining.

    FanDuel writes "Shai Gilgeous-Alexander"; a box score may write
    "S. Gilgeous-Alexander" or "Gilgeous-Alexander, Shai". An unnormalized join
    silently drops exactly the high-profile players you most want, with no error.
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


def box_score(espn_id: str) -> list[dict]:
    """One row per player who appeared, with derived combo stats."""
    req = urllib.request.Request(SUMMARY + str(espn_id), headers=UA)
    with urllib.request.urlopen(req, timeout=25) as f:
        d = json.load(f)

    rows = []
    for team in (d.get("boxscore", {}) or {}).get("players", []):
        abbr = team["team"]["abbreviation"]
        for block in team.get("statistics", []):
            idx = {l: i for i, l in enumerate(block.get("labels", []))}
            for a in block.get("athletes", []):
                s = a.get("stats") or []
                if not s:
                    continue

                def num(label, cast=float):
                    i = idx.get(label)
                    if i is None or i >= len(s):
                        return None
                    try:
                        return cast(s[i])
                    except (TypeError, ValueError):
                        return None

                threes = None
                i = idx.get("3PT")
                if i is not None and i < len(s) and "-" in str(s[i]):
                    try:
                        threes = float(str(s[i]).split("-")[0])
                    except ValueError:
                        pass

                pts, reb, ast = num("PTS"), num("REB"), num("AST")
                if pts is None or reb is None or ast is None:
                    continue
                rows.append({
                    "espn_event_id": str(espn_id),
                    "team": abbr,
                    "player": a["athlete"]["displayName"],
                    "player_key": normalize_name(a["athlete"]["displayName"]),
                    "minutes": _minutes(num("MIN", str) or ""),
                    "pts": pts, "reb": reb, "ast": ast,
                    "threes": threes, "stl": num("STL"), "blk": num("BLK"),
                    "pa": pts + ast, "pr": pts + reb,
                    "pra": pts + reb + ast, "ra": reb + ast,
                })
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
        key = normalize_name(ln["player"])
        actual_row = by_key.get(key)
        if actual_row is None:
            unmatched.add(ln["player"])
            continue
        actual = actual_row.get(ln["stat"])
        if actual is None:
            continue
        line = float(ln["line"])
        result = "over" if actual > line else "under" if actual < line else "push"
        graded.append({
            "player": ln["player"],
            "stat": ln["stat"],
            "line": line,
            "actual": actual,
            "result": result,
            "minutes": actual_row["minutes"],
            "game": ln.get("game"),
            "book": ln.get("book", "fanduel"),
            "price": ln.get("price"),
        })
    return graded, sorted(unmatched)
