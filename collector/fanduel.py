"""NBA player prop lines from FanDuel's public endpoint.

Unofficial and undocumented: the response shape can change without notice, so
every accessor is defensive and a parse failure on one market never takes down
the run. The row-count guard at the bottom is the tripwire for the failure that
actually bit us once -- the market type carries a PER-PLAYER letter
(PLAYER_A_, PLAYER_B_, ... PLAYER_N_), and matching a single letter silently
collects one player per game instead of fifteen.
"""

from __future__ import annotations

import json
import re
import urllib.error
import urllib.request
from datetime import datetime, timezone

AK = "FhMFpcPWXMeyZxOx"
BASE = "https://sbapi.nj.sportsbook.fanduel.com/api"
UA = {"User-Agent": "Mozilla/5.0 Chrome/131.0", "Accept": "application/json"}

TABS = [
    "player-points", "player-rebounds", "player-assists",
    "player-threes", "player-combos", "player-defense",
]

# standard full-game over/under markets only -- ALT, quarter, half and
# milestone ("TO_SCORE_20+_POINTS") markets are a different product
MARKET = re.compile(
    r"^PLAYER_[A-Z]+_TOTAL_("
    r"POINTS|REBOUNDS|ASSISTS|MADE_3_POINT_FIELD_GOALS|BLOCKS|STEALS"
    r"|POINTS_\+_ASSISTS|POINTS_\+_REBOUNDS|POINTS_\+_REB_\+_AST|REBOUNDS_\+_ASSISTS"
    r")$"
)
STAT = {
    "POINTS": "pts", "REBOUNDS": "reb", "ASSISTS": "ast",
    "MADE_3_POINT_FIELD_GOALS": "threes", "BLOCKS": "blk", "STEALS": "stl",
    "POINTS_+_ASSISTS": "pa", "POINTS_+_REBOUNDS": "pr",
    "POINTS_+_REB_+_AST": "pra", "REBOUNDS_+_ASSISTS": "ra",
}

# FanDuel lists simulated/novelty games whose names carry a nickname in
# parentheses, e.g. "Boston Celtics (BULLSEYE) @ ..."
NOVELTY = re.compile(r"\([A-Z]{3,}\)")

ROWS_PER_GAME_FLOOR = 40  # real games yield 160-190; under 40 means broken matching


class ShapeChanged(RuntimeError):
    """FanDuel's response no longer parses. Write nothing rather than garbage."""


def _get(url: str) -> dict:
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=25) as f:
        return json.load(f)


def slate() -> list[dict]:
    """Every NBA event FanDuel lists, novelty games removed."""
    d = _get(f"{BASE}/content-managed-page?page=CUSTOM&customPageId=nba&_ak={AK}")
    events = (d.get("attachments", {}) or {}).get("events") or {}
    if not events:
        raise ShapeChanged("slate response carried no attachments.events")
    out = []
    for eid, ev in events.items():
        name = ev.get("name") or ""
        if NOVELTY.search(name):
            continue
        out.append({"fd_id": eid, "name": name, "open": ev.get("open_date") or ev.get("openDate")})
    return out


def _price(runner: dict) -> float | None:
    try:
        return float(runner["winRunnerOdds"]["trueOdds"]["decimalOdds"]["decimalOdds"])
    except (KeyError, TypeError, ValueError):
        return None


def props_for_event(fd_id: str, fetched_at: str | None = None) -> list[dict]:
    """Flatten one event's standard player props across all tabs."""
    fetched_at = fetched_at or datetime.now(timezone.utc).isoformat()
    rows, game_name = [], None

    for tab in TABS:
        try:
            d = _get(f"{BASE}/event-page?eventId={fd_id}&_ak={AK}&tab={tab}")
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError):
            continue  # one tab failing is not the run failing

        ev = (d.get("attachments", {}) or {}).get("events") or {}
        if ev and game_name is None:
            game_name = list(ev.values())[0].get("name")

        for m in ((d.get("attachments", {}) or {}).get("markets") or {}).values():
            g = MARKET.match(m.get("marketType") or "")
            if not g:
                continue
            stat = STAT[g.group(1)]
            for r in m.get("runners") or []:
                name = r.get("runnerName") or ""
                line, price = r.get("handicap"), _price(r)
                if line is None or price is None:
                    continue
                if name.endswith(" Over"):
                    side = "over"
                elif name.endswith(" Under"):
                    side = "under"
                else:
                    continue
                rows.append({
                    "fd_event_id": fd_id,
                    "game": game_name,
                    "book": "fanduel",
                    "player": name.rsplit(" ", 1)[0].strip(),
                    "stat": stat,
                    "side": side,
                    "line": float(line),
                    "price": price,
                    "fetched_at": fetched_at,
                })
    return rows


def check_volume(rows: list[dict], n_games: int) -> None:
    """Raise if the harvest is implausibly thin for the number of games."""
    if n_games and len(rows) / n_games < ROWS_PER_GAME_FLOOR:
        raise ShapeChanged(
            f"{len(rows)} rows over {n_games} games "
            f"({len(rows)/n_games:.0f}/game) is below the {ROWS_PER_GAME_FLOOR} floor -- "
            "market matching is probably broken; writing nothing"
        )
