"""Which games tip soon, straight from ESPN.

Nothing here is keyed to a clock (the bug that cost 2 of 4 games on
2026-11-01 was a fixed-clock schedule drifting against DST). The workflow wakes
up often, asks ESPN what tips inside the sport's window, and the collector
decides per game whether it is due for another poll (sports.cadence).
"""

from __future__ import annotations

import json
import urllib.request
from datetime import datetime, timedelta, timezone

from .sports import Sport

UA = {"User-Agent": "Mozilla/5.0", "Accept": "application/json"}
REGULAR_SEASON = 2  # ESPN season.type: 1 pre, 2 regular, 3 post


def _get(url: str) -> dict:
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=25) as f:
        return json.load(f)


def scoreboard_url(sport: Sport) -> str:
    return f"https://site.api.espn.com/apis/site/v2/sports/{sport.espn_path}/scoreboard"


def games_for(sport: Sport, day: str | None = None, include_post: bool = True) -> list[dict]:
    """Every game on one date (YYYYMMDD, ESPN files games by US Eastern date).

    ESPN answers 400 to date ranges, so callers loop over days (_days()).
    Preseason is skipped: those games would pollute the matchup rankings.
    """
    url = scoreboard_url(sport) + (f"?dates={day}" if day else "")
    out = []
    for e in _get(url).get("events", []):
        season_type = ((e.get("season") or {}).get("type"))
        if season_type == 1 or (season_type == 3 and not include_post):
            continue
        comp = e["competitions"][0]
        teams = {c["homeAway"]: c["team"]["abbreviation"] for c in comp["competitors"]}
        out.append({
            "sport": sport.key,
            "espn_id": e["id"],
            "tip_utc": e["date"],
            "short_name": e["shortName"],
            "status": e["status"]["type"]["name"],
            "home": teams.get("home"),
            "away": teams.get("away"),
        })
    return out


def tipping_within(sport: Sport, minutes: int | None = None,
                   now: datetime | None = None) -> list[dict]:
    """Games that tip between now and `minutes` from now and have not started.

    ESPN files games under the US Eastern date, so after 00:00 UTC tonight's
    late games sit under *yesterday's* UTC date; the range starts a day back.
    """
    now = now or datetime.now(timezone.utc)
    minutes = minutes or sport.window_min
    horizon = now + timedelta(minutes=minutes)
    due, seen = [], set()
    for g in (g for d in _days(now - timedelta(days=1), horizon) for g in games_for(sport, d)):
        if g["espn_id"] in seen or g["status"] != "STATUS_SCHEDULED":
            continue
        seen.add(g["espn_id"])
        tip = datetime.fromisoformat(g["tip_utc"].replace("Z", "+00:00"))
        if now <= tip <= horizon:
            g["minutes_to_tip"] = round((tip - now).total_seconds() / 60, 1)
            due.append(g)
    return sorted(due, key=lambda g: g["minutes_to_tip"])


def _days(first: datetime, last: datetime) -> list[str]:
    out, d = [], first.date()
    while d <= last.date():
        out.append(d.strftime("%Y%m%d"))
        d += timedelta(days=1)
    return out


def finals_between(sport: Sport, start: str, end: str) -> list[dict]:
    """Finished regular/post-season games, YYYYMMDD inclusive."""
    first = datetime.strptime(start, "%Y%m%d")
    last = datetime.strptime(end, "%Y%m%d")
    seen, out = set(), []
    for d in _days(first, last):
        for g in games_for(sport, d):
            if g["status"] == "STATUS_FINAL" and g["espn_id"] not in seen:
                seen.add(g["espn_id"])
                out.append(g)
    return out


def eastern_date(tip_utc: str) -> str:
    """YYYY-MM-DD of tip in US Eastern (the slate date everything keys on)."""
    tip = datetime.fromisoformat(tip_utc.replace("Z", "+00:00"))
    # EST/EDT without tz database dependency: DST second Sunday of March to
    # first Sunday of November.
    y = tip.year
    mar = datetime(y, 3, 8, 7, tzinfo=timezone.utc)
    dst_start = mar + timedelta(days=(6 - mar.weekday()) % 7)
    nov = datetime(y, 11, 1, 6, tzinfo=timezone.utc)
    dst_end = nov + timedelta(days=(6 - nov.weekday()) % 7)
    offset = 4 if dst_start <= tip < dst_end else 5
    return (tip - timedelta(hours=offset)).date().isoformat()
