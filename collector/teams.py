"""ESPN team abbreviation -> mascot, for joining ESPN games to FanDuel events.

ESPN labels games by city abbreviation ("BOS @ HOU"); FanDuel names them in full
("Boston Celtics @ Houston Rockets"). There is no string overlap between "BOS"
and "Celtics", so fuzzy matching on substrings silently matches nothing -- the
first version of this join failed on all 15 games of a slate without erroring.

Matching on the mascot is what works: it is the last word of every FanDuel team
name, it is unique across the league, and it sidesteps city-name variants like
"LA Clippers" vs "Los Angeles Clippers".

ESPN's abbreviations are not the conventional three-letter codes for every team
(it uses NY, WSH, UTAH, SA, GS, NO, PHX), so the common alternatives are mapped
too in case ESPN changes them.
"""

from __future__ import annotations

MASCOT = {
    "ATL": "hawks",
    "BOS": "celtics",
    "BKN": "nets", "BRK": "nets",
    "CHA": "hornets", "CHO": "hornets",
    "CHI": "bulls",
    "CLE": "cavaliers",
    "DAL": "mavericks",
    "DEN": "nuggets",
    "DET": "pistons",
    "GS": "warriors", "GSW": "warriors",
    "HOU": "rockets",
    "IND": "pacers",
    "LAC": "clippers",
    "LAL": "lakers",
    "MEM": "grizzlies",
    "MIA": "heat",
    "MIL": "bucks",
    "MIN": "timberwolves",
    "NO": "pelicans", "NOP": "pelicans",
    "NY": "knicks", "NYK": "knicks",
    "OKC": "thunder",
    "ORL": "magic",
    "PHI": "76ers",
    "PHX": "suns", "PHO": "suns",
    "POR": "blazers",          # "Portland Trail Blazers" -> last word
    "SAC": "kings",
    "SA": "spurs", "SAS": "spurs",
    "TOR": "raptors",
    "UTAH": "jazz", "UTA": "jazz",
    "WSH": "wizards", "WAS": "wizards",
}


def mascot(abbr: str | None) -> str | None:
    return MASCOT.get((abbr or "").upper())


def split_event_name(name: str) -> tuple[str, str] | None:
    """"Boston Celtics @ Houston Rockets" -> ("celtics", "rockets").

    Returns None for anything that is not a head-to-head game, which filters out
    FanDuel's non-game entries such as "NBA Futures" and "NBA Player Awards".
    """
    n = (name or "").lower()
    if " @ " not in n:
        return None
    away, home = (p.strip() for p in n.split(" @ ", 1))
    if not away or not home:
        return None
    return away.split()[-1], home.split()[-1]


def match_event(espn_game: dict, fd_slate: list[dict]) -> str | None:
    """FanDuel event id for an ESPN game, or None.

    Requires BOTH sides to match. An either-side match would happily pair the
    wrong two teams on a night when one franchise appears twice in the feed.
    """
    want_away, want_home = mascot(espn_game.get("away")), mascot(espn_game.get("home"))
    if not want_away or not want_home:
        return None
    for ev in fd_slate:
        parts = split_event_name(ev.get("name", ""))
        if parts and parts[0] == want_away and parts[1] == want_home:
            return ev["fd_id"]
    return None
