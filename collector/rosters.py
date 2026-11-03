"""Teams (names, colors) and players (team, position) from ESPN rosters.

This is what lets a card say which team a player is on, which position group
he belongs to for matchup grades, and which team colors to draw his badge in.
Runs daily with grading; trades and signings show up the next morning.
"""

from __future__ import annotations

import json
import time
import urllib.request
from datetime import datetime, timezone

from .boxscore import normalize_name
from .sports import Sport

UA = {"User-Agent": "Mozilla/5.0", "Accept": "application/json"}


def _get(url: str) -> dict:
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=25) as f:
        return json.load(f)


def fetch(sport: Sport) -> tuple[list[dict], list[dict]]:
    base = f"https://site.api.espn.com/apis/site/v2/sports/{sport.espn_path}"
    now = datetime.now(timezone.utc).isoformat()
    teams, players = [], []
    for t in _get(f"{base}/teams")["sports"][0]["leagues"][0]["teams"]:
        t = t["team"]
        teams.append({
            "sport": sport.key, "abbr": t["abbreviation"], "espn_id": str(t["id"]),
            "name": t.get("displayName") or t["abbreviation"],
            "color": t.get("color"), "alt_color": t.get("alternateColor"), "updated_at": now,
        })
        try:
            r = _get(f"{base}/teams/{t['id']}/roster")
        except Exception as e:  # one team's roster failing is not the run failing
            print(f"  ! roster {t['abbreviation']}: {e}")
            continue
        ath = r.get("athletes") or []
        # NBA returns a flat list; NFL groups by offense/defense/special teams
        flat = ath if ath and "id" in ath[0] else [a for g in ath for a in g.get("items", [])]
        for a in flat:
            name = a.get("displayName") or a.get("fullName")
            if not name:
                continue
            players.append({
                "sport": sport.key, "espn_id": str(a["id"]), "name": name,
                "player_key": normalize_name(name), "team": t["abbreviation"],
                "position": (a.get("position") or {}).get("abbreviation"),
                "jersey": a.get("jersey"), "updated_at": now,
            })
        time.sleep(0.15)
    return teams, players
