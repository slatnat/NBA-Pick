"""Everything that differs between NBA and NFL, in one place.

Adding a sport means adding an entry here plus its mascots in teams.py; the
collector, grader and Kalshi reader are driven by this table.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Sport:
    key: str                       # 'NBA' | 'NFL'
    espn_path: str                 # site.api.espn.com/apis/site/v2/sports/<path>
    fd_page: str                   # FanDuel customPageId
    fd_tabs: tuple[str, ...]
    fd_market: re.Pattern          # standard over/under player markets
    fd_stat: dict[str, str]        # regex group -> our stat key
    rows_floor: int                # min FanDuel rows per game before we call it broken
    window_min: int                # look this far ahead for games
    # (tip is more than N minutes away, poll every M minutes), first match wins
    cadence: tuple[tuple[int, int], ...]
    kalshi_series: dict[str, str] = field(default_factory=dict)  # series ticker -> stat key


NBA = Sport(
    key="NBA",
    espn_path="basketball/nba",
    fd_page="nba",
    fd_tabs=("player-points", "player-rebounds", "player-assists",
             "player-threes", "player-combos", "player-defense"),
    # standard full-game markets only -- ALT, quarter, half and milestone
    # ("TO_SCORE_20+_POINTS") markets are a different product
    fd_market=re.compile(
        r"^PLAYER_[A-Z]+_TOTAL_("
        r"POINTS|REBOUNDS|ASSISTS|MADE_3_POINT_FIELD_GOALS|BLOCKS|STEALS"
        r"|POINTS_\+_ASSISTS|POINTS_\+_REBOUNDS|POINTS_\+_REB_\+_AST|REBOUNDS_\+_ASSISTS"
        r")$"
    ),
    fd_stat={
        "POINTS": "pts", "REBOUNDS": "reb", "ASSISTS": "ast",
        "MADE_3_POINT_FIELD_GOALS": "threes", "BLOCKS": "blk", "STEALS": "stl",
        "POINTS_+_ASSISTS": "pa", "POINTS_+_REBOUNDS": "pr",
        "POINTS_+_REB_+_AST": "pra", "REBOUNDS_+_ASSISTS": "ra",
    },
    rows_floor=40,                 # real games yield 160-190
    window_min=600,
    cadence=((180, 30), (0, 15)),  # change-only storage makes frequent polls cheap
    kalshi_series={
        "KXNBAPTS": "pts", "KXNBAREB": "reb", "KXNBAAST": "ast", "KXNBA3PT": "threes",
        "KXNBAPRA": "pra", "KXNBAPA": "pa", "KXNBARA": "ra",
        "KXNBASTL": "stl", "KXNBABLK": "blk",
    },
)

NFL = Sport(
    key="NFL",
    espn_path="football/nfl",
    fd_page="nfl",
    fd_tabs=("passing-props", "rushing-props", "receiving-props", "td-scorer-props"),
    # FanDuel tiers NFL markets by player prominence (_HIGH/_MEDIUM/_LOW); same product.
    fd_market=re.compile(
        r"^PLAYER_[A-Z]+_("
        r"PASSING_YARDS|PASSING_TOUCHDOWNS|PASSING_ATTEMPTS|PASSING_COMPLETIONS"
        r"|RUSHING_YARDS|RUSHING_ATTEMPTS|RECEIVING_YARDS|RECEPTIONS"
        r"|RUSHING_\+_RECEIVING_YARDS"
        r")(?:_HIGH|_MEDIUM|_LOW)?$"
    ),
    fd_stat={
        "PASSING_YARDS": "pass_yds", "PASSING_TOUCHDOWNS": "pass_tds",
        "PASSING_ATTEMPTS": "pass_att", "PASSING_COMPLETIONS": "pass_comp",
        "RUSHING_YARDS": "rush_yds", "RUSHING_ATTEMPTS": "rush_att",
        "RECEIVING_YARDS": "rec_yds", "RECEPTIONS": "rec",
        "RUSHING_+_RECEIVING_YARDS": "rush_rec_yds",
    },
    rows_floor=8,                  # next week's games can carry only a few players early on
    window_min=7 * 24 * 60,        # NFL lines are up days before kickoff
    cadence=((24 * 60, 60), (180, 30), (0, 15)),
    kalshi_series={
        "KXNFLPASSYDS": "pass_yds", "KXNFLPASSTDS": "pass_tds",
        "KXNFLRECYDS": "rec_yds", "KXNFLREC": "rec",
        "KXNFLRSHYDS": "rush_yds", "KXNFLRUSHYDS": "rush_yds",
        "KXNFLTD": "anytime_td",
    },
)

SPORTS = {"NBA": NBA, "NFL": NFL}

# Anytime TD is a yes-only market on FanDuel: stored as an over at 0.5 so it
# flows through the same ledger, with no under (so no de-vigged fair price).
ANYTIME_TD_MARKET = "ANY_TIME_TOUCHDOWN_SCORER"
SLACK_MIN = 3  # cron jitter: a 15-minute cadence polled 13 minutes later still counts


def pick(arg: str) -> list[Sport]:
    """'all' | 'NBA' | 'NFL' | 'nba,nfl' -> sports."""
    if not arg or arg.lower() == "all":
        return list(SPORTS.values())
    return [SPORTS[s.strip().upper()] for s in arg.split(",") if s.strip()]


def cadence_for(sport: Sport, minutes_to_tip: float) -> int:
    for more_than, every in sport.cadence:
        if minutes_to_tip > more_than:
            return every
    return sport.cadence[-1][1]


def is_due(sport: Sport, minutes_to_tip: float, minutes_since_last: float | None) -> bool:
    if minutes_since_last is None:
        return True  # never seen: always grab the opening line
    return minutes_since_last >= cadence_for(sport, minutes_to_tip) - SLACK_MIN
