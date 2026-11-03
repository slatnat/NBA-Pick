"""Which games tip soon, straight from ESPN.

This module is the fix for the bug that cost 2 of 4 games on 2026-11-01.

The old setup fired at a fixed local clock time (17:25 and 20:25 America/Chicago).
When DST ended, those times moved an hour relative to UTC while the NBA schedule
did not, so the early pass started arriving after the first tip. Any fixed-clock
schedule has this problem: it also breaks on afternoon games, holiday slates, and
anything the league moves.

So nothing here is keyed to a clock. The workflow wakes up often, asks ESPN what
tips in the next hour or so, and collects exactly those games. If nothing is
close to tipping, the run exits in a couple of seconds and costs almost no
Actions minutes.
"""

from __future__ import annotations

import json
import urllib.request
from datetime import datetime, timedelta, timezone

SCOREBOARD = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard"
UA = {"User-Agent": "Mozilla/5.0", "Accept": "application/json"}


def _get(url: str) -> dict:
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=25) as f:
        return json.load(f)


def games_for(date_utc: str | None = None) -> list[dict]:
    """Every NBA game on a date. `date_utc` is YYYYMMDD; None means today."""
    url = SCOREBOARD + (f"?dates={date_utc}" if date_utc else "")
    out = []
    for e in _get(url).get("events", []):
        comp = e["competitions"][0]
        teams = {c["homeAway"]: c["team"]["abbreviation"] for c in comp["competitors"]}
        out.append(
            {
                "espn_id": e["id"],
                "tip_utc": e["date"],
                "short_name": e["shortName"],
                "status": e["status"]["type"]["name"],
                "home": teams.get("home"),
                "away": teams.get("away"),
            }
        )
    return out


def tipping_within(minutes: int = 75, now: datetime | None = None) -> list[dict]:
    """Games that tip between now and `minutes` from now, and have not started.

    Looks at today and tomorrow in UTC, because a US evening slate spans
    midnight UTC — the reason one night's collection used to land in two
    different run documents.
    """
    now = now or datetime.now(timezone.utc)
    horizon = now + timedelta(minutes=minutes)
    # ESPN files games under the US Eastern date. After 00:00 UTC (7-8 PM
    # Eastern) the UTC date has already rolled over, so tonight's late games
    # sit under *yesterday's* UTC date. Without it, every run after ~6 PM
    # Central found "nothing tips" while four games were still to come.
    dates = [
        (now - timedelta(days=1)).strftime("%Y%m%d"),
        now.strftime("%Y%m%d"),
        (now + timedelta(days=1)).strftime("%Y%m%d"),
    ]

    seen, due = set(), []
    for d in dates:
        for g in games_for(d):
            if g["espn_id"] in seen:
                continue
            seen.add(g["espn_id"])
            if g["status"] != "STATUS_SCHEDULED":
                continue  # already tipped, live, or final
            tip = datetime.fromisoformat(g["tip_utc"].replace("Z", "+00:00"))
            if now <= tip <= horizon:
                g["minutes_to_tip"] = round((tip - now).total_seconds() / 60, 1)
                due.append(g)
    return sorted(due, key=lambda g: g["minutes_to_tip"])


# How often each game is polled, by how far it is from tip. The cron fires
# every 15 minutes; a game is only re-polled once its cadence has elapsed, so
# lines are captured hourly in the morning and every 15 minutes in the last
# hour, when books move the most.
CADENCE = [  # (tip is more than N minutes away, poll every M minutes)
    (180, 60),
    (60, 30),
    (0, 15),
]
SLACK_MIN = 3  # cron jitter: a 15-minute cadence polled 13 minutes later still counts


def cadence_for(minutes_to_tip: float) -> int:
    for more_than, every in CADENCE:
        if minutes_to_tip > more_than:
            return every
    return CADENCE[-1][1]


def is_due(minutes_to_tip: float, minutes_since_last: float | None) -> bool:
    """True when this game should be polled on this run."""
    if minutes_since_last is None:
        return True  # never seen: always grab the opening line
    return minutes_since_last >= cadence_for(minutes_to_tip) - SLACK_MIN


def finals_for(date_utc: str) -> list[dict]:
    """Finished games on a date, for grading."""
    return [g for g in games_for(date_utc) if g["status"] == "STATUS_FINAL"]
