"""Entry point for both GitHub Actions jobs.

  python -m collector.run collect   # grab pre-game lines for games tipping soon
  python -m collector.run grade     # settle yesterday's lines against box scores

`collect` is schedule-driven, not clock-driven: it asks ESPN what tips in the
next --within minutes and takes only those. Run it often; when nothing is close
to tipping it exits in seconds.
"""

from __future__ import annotations

import argparse
import sys
from datetime import datetime, timedelta, timezone

from . import boxscore, fanduel, schedule, teams
from .db import Supabase

_match_fd_event = teams.match_event


def collect(within: int, dry_run: bool) -> int:
    due = schedule.tipping_within(within)
    if not due:
        print(f"nothing tips within {within} min; exiting")
        return 0

    print(f"{len(due)} game(s) tipping within {within} min:")
    for g in due:
        print(f"  {g['short_name']:12s} T-{g['minutes_to_tip']:.0f}m")

    fd = fanduel.slate()
    sb = None if dry_run else Supabase()
    now = datetime.now(timezone.utc)
    rows, games_seen, skipped = [], 0, 0
    for g in due:
        fd_id = _match_fd_event(g, fd)
        if fd_id is None:
            print(f"  ! no FanDuel event matched {g['short_name']}")
            continue
        g["fd_id"] = fd_id
        if sb is not None:
            last = sb.last_fetch(fd_id)
            since = None if last is None else (now - last).total_seconds() / 60
            if not schedule.is_due(g["minutes_to_tip"], since):
                skipped += 1
                print(f"  {g['short_name']:12s} not due (polled {since:.0f}m ago, "
                      f"every {schedule.cadence_for(g['minutes_to_tip'])}m at T-{g['minutes_to_tip']:.0f}m)")
                continue
        got = fanduel.props_for_event(fd_id)
        for r in got:
            r["minutes_to_tip"] = g["minutes_to_tip"]
        rows += got
        games_seen += 1
        print(f"  {g['short_name']:12s} {len(got):4d} rows")

    if games_seen == 0:
        print(f"nothing due this run ({skipped} game(s) polled recently)")
        return 0

    try:
        fanduel.check_volume(rows, games_seen)
    except fanduel.ShapeChanged as e:
        print(f"ABORT: {e}", file=sys.stderr)
        return 1

    if dry_run:
        print(f"dry run: would write {len(rows)} rows over {games_seen} games")
        return 0

    sb.upsert("games", on_conflict="espn_event_id", rows=[{
        "espn_event_id": g["espn_id"], "fd_event_id": g.get("fd_id"),
        "tip_utc": g["tip_utc"],
        "short_name": g["short_name"], "home_team": g["home"], "away_team": g["away"],
    } for g in due if g.get("fd_id")])
    n = sb.insert("prop_snapshots", rows)
    sb.log_run("collect", games_seen, n, 0, f"{within}min window; {games_seen} polled, {skipped} not due")
    print(f"wrote {n} rows over {games_seen} games")
    return 0


def grade(days_back: int, dry_run: bool) -> int:
    day = (datetime.now(timezone.utc) - timedelta(days=days_back)).strftime("%Y%m%d")
    finals = schedule.finals_for(day)
    if not finals:
        print(f"no finished games on {day}")
        return 0

    sb = None if dry_run else Supabase()
    total, unmatched_all = 0, set()
    iso_day = f"{day[:4]}-{day[4:6]}-{day[6:]}"

    for g in finals:
        fd_rows = _closing_lines(sb, g) if sb else []
        if not fd_rows:
            print(f"  {g['short_name']:12s} no stored lines")
            continue
        box = boxscore.box_score(g["espn_id"])
        rows, unmatched = boxscore.grade(fd_rows, box)
        unmatched_all |= set(unmatched)
        for r in rows:
            r["game_date"] = iso_day
        if not dry_run and rows:
            total += sb.upsert("graded", rows, on_conflict="game_date,player,stat")
        print(f"  {g['short_name']:12s} {len(rows):4d} graded"
              + (f", {len(unmatched)} unmatched" if unmatched else ""))

    if unmatched_all:
        print("unmatched players (not dropped silently):", ", ".join(sorted(unmatched_all)))
    if not dry_run:
        sb.log_run("grade", len(finals), 0, total,
                   f"{day}; unmatched={len(unmatched_all)}")
    print(f"graded {total} lines across {len(finals)} games")
    return 0


def _closing_lines(sb: Supabase, game: dict) -> list[dict]:
    """Last stored snapshot before tip, per player-stat, over side only."""
    import json as _json
    import urllib.request

    q = (f"{sb.url}/rest/v1/prop_snapshots?select=*&side=eq.over"
         f"&order=fetched_at.desc&limit=4000")
    req = urllib.request.Request(q, headers={
        "apikey": sb.key, "Authorization": f"Bearer {sb.key}"})
    with urllib.request.urlopen(req, timeout=40) as f:
        rows = _json.load(f)

    want = {game["away"], game["home"]}
    seen, out = set(), []
    for r in rows:                      # already newest-first
        name = (r.get("game") or "").lower()
        if not any(t and t.lower()[:3] in name for t in want):
            continue
        k = (r["player"], r["stat"])
        if k in seen:
            continue
        seen.add(k)
        out.append(r)
    return out


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("mode", choices=["collect", "grade"])
    p.add_argument("--within", type=int, default=600,
                   help="collect games tipping within this many minutes")
    p.add_argument("--days-back", type=int, default=1)
    p.add_argument("--dry-run", action="store_true")
    a = p.parse_args()
    return collect(a.within, a.dry_run) if a.mode == "collect" else grade(a.days_back, a.dry_run)


if __name__ == "__main__":
    raise SystemExit(main())
