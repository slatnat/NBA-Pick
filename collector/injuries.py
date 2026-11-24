"""ESPN injury report -> public.injuries (+ public.injury_events on change).

Why: when regulars sit, teammates' props at the OPENING line went over 54.9%
against a 49% fair price (Nov 2026 backtest, 2+ regulars out), and FanDuel
closed that gap by tip (+0.9 on the line). The value is in the minutes
between the news and the line move, so what matters most is WHEN a status
changed. Every run (each collect, ~15 min) re-reads the list; a new status
is logged with the time we first saw it.

One request per sport. The feed's shape has changed before, so parsing is
defensive: anything without an athlete id and a status is skipped.
"""

from __future__ import annotations

import json
import re
import urllib.request
from datetime import datetime, timezone

from .boxscore import normalize_name
from .sports import Sport
from .teams import BY_SPORT

UA = {"User-Agent": "Mozilla/5.0", "Accept": "application/json"}

# ESPN statuses, collapsed to what a bettor acts on
STATUS = {
    "out": "Out", "o": "Out", "injured reserve": "Out", "ir": "Out", "suspension": "Out", "suspended": "Out",
    "doubtful": "Doubtful", "d": "Doubtful",
    "questionable": "Questionable", "q": "Questionable",
    "day-to-day": "Day-To-Day", "dtd": "Day-To-Day",
    "probable": "Probable", "p": "Probable",
}


def fetch(sport: Sport) -> list[dict]:
    url = f"https://site.api.espn.com/apis/site/v2/sports/{sport.espn_path}/injuries"
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=25) as f:
        data = json.load(f)
    out = []
    # team name -> ESPN abbreviation via the mascot (first abbreviation listed wins)
    by_mascot: dict[str, str] = {}
    for abbr, m in BY_SPORT.get(sport.key, {}).items():
        by_mascot.setdefault(m, abbr)
    for team in data.get("injuries") or []:
        tname = (team.get("displayName") or "").strip().lower()
        team_from_name = by_mascot.get(tname.split()[-1]) if tname else None
        for inj in team.get("injuries") or []:
            a = inj.get("athlete") or {}
            aid = str(a.get("id") or "").strip()
            if not aid:  # the feed carries the id only inside the player-card link
                for link in a.get("links") or []:
                    m = re.search(r"/id/(\d+)", link.get("href") or "")
                    if m:
                        aid = m.group(1)
                        break
            raw = (inj.get("status") or (inj.get("type") or {}).get("description") or "").strip()
            status = STATUS.get(raw.lower(), raw.title() if raw else "")
            name = a.get("displayName") or a.get("fullName") or ""
            if not aid or not status or not name:
                continue
            team_abbr = ((a.get("team") or {}).get("abbreviation")) or team_from_name
            out.append({
                "sport": sport.key,
                "espn_athlete_id": aid,
                "player": name,
                "player_key": normalize_name(name),
                "team": team_abbr,
                "status": status,
                "detail": (inj.get("shortComment") or inj.get("longComment") or "")[:500] or None,
                "espn_updated": inj.get("date"),
            })
    if not out:  # shape changed or empty: show what came back so it can be fixed
        print(f"[{sport.key}] injuries feed parsed 0 rows; keys={list(data)[:10]} sample={json.dumps(data)[:1500]}")
    # one row per athlete (the feed occasionally repeats)
    return list({r["espn_athlete_id"]: r for r in out}.values())


def sync(sport: Sport, sb) -> int:
    """Upsert the current list; log status changes; mark players who dropped
    off the list as Active (cleared). Returns number of status changes."""
    now = datetime.now(timezone.utc).isoformat()
    rows = fetch(sport)
    if sb is None:
        for r in rows[:8]:
            print(f"[{sport.key}] injury {r['player']} ({r['team']}): {r['status']} - {r['detail']}")
        print(f"[{sport.key}] injuries: {len(rows)} listed")
        return 0
    prev = {r["espn_athlete_id"]: r for r in sb.select("injuries", {
        "sport": f"eq.{sport.key}", "select": "espn_athlete_id,status,player,player_key,team", "limit": "5000"})}
    events, upserts = [], []
    for r in rows:
        old = prev.get(r["espn_athlete_id"])
        changed = (old or {}).get("status") != r["status"]
        row = dict(r, last_seen=now)
        if changed:
            # first time we see a player, ESPN's report time is the honest
            # "news" time; after that, our own first sighting of the change
            row["status_since"] = (r.get("espn_updated") or now) if old is None else now
            events.append({"sport": sport.key, "espn_athlete_id": r["espn_athlete_id"], "player": r["player"],
                           "player_key": r["player_key"], "team": r["team"],
                           "old_status": (old or {}).get("status"), "new_status": r["status"], "seen_at": now})
        upserts.append(row)
    listed = {r["espn_athlete_id"] for r in rows}
    for aid, old in prev.items():
        if aid not in listed and old.get("status") != "Active":
            upserts.append({"sport": sport.key, "espn_athlete_id": aid, "player": old["player"],
                            "player_key": old["player_key"], "team": old.get("team"), "status": "Active",
                            "detail": "Off the injury report", "espn_updated": None,
                            "status_since": now, "last_seen": now})
            events.append({"sport": sport.key, "espn_athlete_id": aid, "player": old["player"],
                           "player_key": old["player_key"], "team": old.get("team"),
                           "old_status": old.get("status"), "new_status": "Active", "seen_at": now})
    if upserts:
        # rows without a status change keep their status_since
        same = [u for u in upserts if "status_since" not in u]
        new = [u for u in upserts if "status_since" in u]
        if same:
            sb.upsert("injuries", same, on_conflict="sport,espn_athlete_id")
        if new:
            sb.upsert("injuries", new, on_conflict="sport,espn_athlete_id")
    if events:
        sb.insert("injury_events", events)
    print(f"[{sport.key}] injuries: {len(rows)} listed, {len(events)} status changes")
    return len(events)
