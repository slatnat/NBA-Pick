"""Player prop lines from FanDuel's public endpoint, NBA and NFL.

Unofficial and undocumented: the response shape can change without notice, so
every accessor is defensive and a parse failure on one market never takes down
the run. The row-count guard is the tripwire for the failure that actually bit
us once -- the market type carries a PER-PLAYER letter (PLAYER_A_, PLAYER_B_,
...), and matching a single letter silently collects one player per game.
"""

from __future__ import annotations

import json
import re
import urllib.error
import urllib.request
from datetime import datetime, timezone

from .sports import ANYTIME_TD_MARKET, Sport

AK = "FhMFpcPWXMeyZxOx"
BASE = "https://sbapi.nj.sportsbook.fanduel.com/api"
UA = {"User-Agent": "Mozilla/5.0 Chrome/131.0", "Accept": "application/json"}

# FanDuel lists simulated/novelty games whose names carry a nickname in
# parentheses, e.g. "Boston Celtics (BULLSEYE) @ ..."
NOVELTY = re.compile(r"\([A-Z]{3,}\)")


class ShapeChanged(RuntimeError):
    """FanDuel's response no longer parses. Write nothing rather than garbage."""


def _get(url: str) -> dict:
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=25) as f:
        return json.load(f)


def slate(sport: Sport) -> list[dict]:
    """Every head-to-head event FanDuel lists for the sport, novelty games removed."""
    d = _get(f"{BASE}/content-managed-page?page=CUSTOM&customPageId={sport.fd_page}&_ak={AK}")
    events = (d.get("attachments", {}) or {}).get("events") or {}
    if not events:
        raise ShapeChanged(f"{sport.key} slate response carried no attachments.events")
    out = []
    for eid, ev in events.items():
        name = ev.get("name") or ""
        if NOVELTY.search(name) or " @ " not in name:
            continue
        out.append({"fd_id": eid, "name": name, "open": ev.get("openDate") or ev.get("open_date")})
    return out


def _price(runner: dict) -> float | None:
    try:
        return float(runner["winRunnerOdds"]["trueOdds"]["decimalOdds"]["decimalOdds"])
    except (KeyError, TypeError, ValueError):
        return None


def props_for_event(sport: Sport, fd_id: str, fetched_at: str | None = None) -> list[dict]:
    """Flatten one event's standard player props across all tabs."""
    fetched_at = fetched_at or datetime.now(timezone.utc).isoformat()
    rows, game_name, seen = [], None, set()

    def add(player, stat, side, line, price):
        k = (player, stat, side)
        if k in seen:          # same market can sit on more than one tab
            return
        seen.add(k)
        rows.append({
            "sport": sport.key, "fd_event_id": fd_id, "game": game_name, "book": "fanduel",
            "player": player, "stat": stat, "side": side,
            "line": float(line), "price": price, "fetched_at": fetched_at,
        })

    for tab in sport.fd_tabs:
        try:
            d = _get(f"{BASE}/event-page?eventId={fd_id}&_ak={AK}&tab={tab}")
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError):
            continue  # one tab failing is not the run failing

        att = d.get("attachments", {}) or {}
        ev = att.get("events") or {}
        if ev and game_name is None:
            game_name = list(ev.values())[0].get("name")

        for m in (att.get("markets") or {}).values():
            mtype = m.get("marketType") or ""

            if mtype == ANYTIME_TD_MARKET:
                for r in m.get("runners") or []:
                    name, price = (r.get("runnerName") or "").strip(), _price(r)
                    if name and price and " or " not in name and name.lower() != "no touchdown scorer":
                        add(name, "anytime_td", "over", 0.5, price)
                continue

            g = sport.fd_market.match(mtype)
            if not g:
                continue
            stat = sport.fd_stat[g.group(1)]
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
                add(name.rsplit(" ", 1)[0].strip(), stat, side, line, price)

    for r in rows:              # game name may have arrived after the first tab
        r["game"] = r["game"] or game_name
    return rows


def check_volume(sport: Sport, rows: list[dict], n_games: int) -> None:
    """Raise if the harvest is implausibly thin for the number of games."""
    if n_games and len(rows) / n_games < sport.rows_floor:
        raise ShapeChanged(
            f"{sport.key}: {len(rows)} rows over {n_games} games "
            f"({len(rows)/n_games:.0f}/game) is below the {sport.rows_floor} floor -- "
            "market matching is probably broken; writing nothing"
        )
