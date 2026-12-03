"""Entry point for the GitHub Actions jobs.

  python -m collector.run collect  [--sport all|NBA|NFL]   # lines (+ Kalshi hourly)
  python -m collector.run grade    [--sport all] [--days-back 1]
  python -m collector.run rosters  [--sport all]
  python -m collector.run backfill --sport NBA --since 2026-10-20

`collect` is schedule-driven, not clock-driven: it asks ESPN what tips inside
each sport's window and polls a game only when its cadence says it is due
(sports.py). It stores a market only when it changed (both sides together).

`grade` stores every player's box score for yesterday's finals, settles our
stored lines, refreshes defense-vs-position rankings, and syncs rosters.
"""

from __future__ import annotations

import argparse
import sys
from datetime import date, datetime, timedelta, timezone

from . import injuries, boxscore, fanduel, kalshi, rosters, schedule, teams
from . import edges
from .db import Supabase
from .sports import Sport, cadence_for, is_due, pick

KALSHI_EVERY_MIN = 55


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _dedupe(rows: list[dict], key) -> list[dict]:
    seen, out = set(), []
    for r in rows:
        k = key(r)
        if k not in seen:
            seen.add(k)
            out.append(r)
    return out


# --------------------------------------------------------------- collect

# A FanDuel price that wiggles by a cent of decimal odds every few minutes is
# noise that would fill the free database in weeks. Store a market (both sides
# together) only when its line moved or a side's implied probability moved by
# at least this much since the last stored row.
PRICE_STEP = 0.01     # 1 percentage point
KALSHI_STEP = 0.02    # 2 cents on the Kalshi mid
KALSHI_TIGHT = 0.06   # the site shows Kalshi only inside this spread


def _moved(old: tuple | None, new: tuple) -> bool:
    if old is None:
        return True
    (ol, op), (nl, np_) = old, new
    if ol != nl:
        return True
    if not op or not np_:
        return op != np_
    return abs(1 / op - 1 / np_) >= PRICE_STEP


def _changed_only(sb: Supabase, fd_id: str, rows: list[dict]) -> list[dict]:
    """Keep every side of a (player, stat) market whose line or price really moved."""
    last = {(r["player"], r["stat"], r["side"]): (r["line"], r["price"])
            for r in (sb.rpc("latest_snapshot", {"p_fd_event_id": fd_id}) or [])}
    moved = {(r["player"], r["stat"]) for r in rows
             if _moved(last.get((r["player"], r["stat"], r["side"])), (r["line"], r["price"]))}
    return [r for r in rows if (r["player"], r["stat"]) in moved]


def _kalshi_moved(old: tuple | None, bid: float, ask: float) -> bool:
    if old is None or old[0] is None or old[1] is None:
        return True
    ob, oa = old
    if abs((ob + oa) / 2 - (bid + ask) / 2) >= KALSHI_STEP:
        return True
    return ((oa - ob) <= KALSHI_TIGHT) != ((ask - bid) <= KALSHI_TIGHT)  # crossed shown/hidden


def collect_sport(sport: Sport, sb: Supabase | None, within: int | None) -> int:
    due = schedule.tipping_within(sport, within)
    if not due:
        print(f"[{sport.key}] nothing tips within {within or sport.window_min} min")
        return 0
    print(f"[{sport.key}] {len(due)} game(s) in window")

    fd = fanduel.slate(sport)
    now = _now()
    rows, polled, skipped = [], [], 0
    for g in due:
        fd_id = teams.match_event(g, fd)
        if fd_id is None:
            print(f"  ! no FanDuel event for {g['short_name']}")
            continue
        g["fd_id"] = fd_id
        if sb is not None:
            last = sb.last_polled(g["espn_id"])
            since = None if last is None else (now - last).total_seconds() / 60
            if not is_due(sport, g["minutes_to_tip"], since):
                skipped += 1
                continue
        got = fanduel.props_for_event(sport, fd_id)
        for r in got:
            r["minutes_to_tip"] = g["minutes_to_tip"]
        polled.append((g, got))
        print(f"  {g['short_name']:12s} T-{g['minutes_to_tip']:>6.0f}m "
              f"(every {cadence_for(sport, g['minutes_to_tip'])}m) {len(got):4d} rows")

    all_rows = [r for _, got in polled for r in got]
    games_with_rows = sum(1 for _, got in polled if got)
    try:
        fanduel.check_volume(sport, all_rows, games_with_rows)
    except fanduel.ShapeChanged as e:
        print(f"ABORT: {e}", file=sys.stderr)
        return 1

    if sb is None:
        print(f"[{sport.key}] dry run: {len(all_rows)} rows over {len(polled)} polled, {skipped} not due")
        return 0

    matched = [g for g in due if g.get("fd_id")]
    unmatched = [g for g in due if not g.get("fd_id")]
    base = lambda g: {"sport": sport.key, "espn_event_id": g["espn_id"], "tip_utc": g["tip_utc"],
                      "short_name": g["short_name"], "home_team": g["home"], "away_team": g["away"]}
    sb.upsert("games", [dict(base(g), fd_event_id=g["fd_id"]) for g in matched], on_conflict="espn_event_id")
    sb.upsert("games", [base(g) for g in unmatched], on_conflict="espn_event_id")

    for g, got in polled:
        rows += _changed_only(sb, g["fd_id"], got)
    n = sb.insert("prop_snapshots", rows)
    if polled:
        ids = ",".join(g["espn_id"] for g, _ in polled)
        sb.patch("games", {"espn_event_id": f"in.({ids})"}, {"last_polled_at": now.isoformat()})
    sb.log_run("collect", len(polled), n, 0,
               f"{sport.key}; {len(polled)} polled, {skipped} not due, "
               f"{len(all_rows)} seen, {n} changed")
    print(f"[{sport.key}] {len(polled)} polled, {skipped} not due; "
          f"{len(all_rows)} lines seen, {n} changed and stored")
    return 0


def collect_kalshi(sports: list[Sport], sb: Supabase | None, force: bool = False) -> None:
    if sb is not None and not force:
        last = sb.select("runs", {"kind": "eq.kalshi", "select": "ran_at",
                                  "order": "ran_at.desc", "limit": "1"})
        if last:
            t = datetime.fromisoformat(last[0]["ran_at"].replace("Z", "+00:00"))
            if (_now() - t).total_seconds() / 60 < KALSHI_EVERY_MIN:
                return
    today = date.fromisoformat(schedule.eastern_date(_now().isoformat()))
    for sport in sports:
        horizon = today + timedelta(days=1 if sport.key == "NBA" else 7)
        try:
            q = kalshi.quotes(sport, today, horizon)
        except Exception as e:  # Kalshi down never blocks FanDuel collection
            print(f"[{sport.key}] kalshi failed: {e}")
            continue
        if sb is None:
            print(f"[{sport.key}] kalshi dry run: {len(q)} two-sided quotes")
            for r in q[:5]:
                print("   ", r["player"], r["stat"], r["line"], r["yes_bid"], r["yes_ask"], r["game_date"])
            continue
        latest = {}
        offset = 0
        while True:
            page = sb.select("kalshi_latest", {"select": "ticker,yes_bid,yes_ask",
                                               "limit": "1000", "offset": str(offset)})
            latest.update({r["ticker"]: (r["yes_bid"], r["yes_ask"]) for r in page})
            if len(page) < 1000:
                break
            offset += 1000
        changed = [r for r in q if _kalshi_moved(latest.get(r["ticker"]), r["yes_bid"], r["yes_ask"])]
        n = sb.insert("kalshi_snapshots", changed)
        sb.upsert("kalshi_latest", [{"ticker": r["ticker"], "yes_bid": r["yes_bid"],
                                     "yes_ask": r["yes_ask"], "fetched_at": r["fetched_at"]}
                                    for r in changed], on_conflict="ticker")
        print(f"[{sport.key}] kalshi: {len(q)} quotes, {n} changed and stored")
    if sb is not None:
        sb.log_run("kalshi", 0, 0, 0, "kalshi quotes")


def record_schedule(sport: Sport, sb: Supabase, days: int = 3) -> None:
    """Store the next few days' games (no lines yet) so the site can say when
    the next slate is. Rows without fd_event_id never reach the ledger."""
    now = _now()
    rows = []
    for d in schedule._days(now, now + timedelta(days=days)):
        for g in schedule.games_for(sport, d):
            if g["status"] == "STATUS_SCHEDULED":
                rows.append({"sport": sport.key, "espn_event_id": g["espn_id"], "tip_utc": g["tip_utc"],
                             "short_name": g["short_name"], "home_team": g["home"], "away_team": g["away"]})
    sb.upsert("games", _dedupe(rows, lambda r: r["espn_event_id"]), on_conflict="espn_event_id")


def collect(sports: list[Sport], within: int | None, dry_run: bool, kalshi_force: bool) -> int:
    sb = None if dry_run else Supabase()
    rc = 0
    for sport in sports:
        if sb is not None:
            try:
                record_schedule(sport, sb)
            except Exception as e:  # schedule is a nicety; never block collection
                print(f"[{sport.key}] schedule record failed: {e}")
        try:
            injuries.sync(sport, sb)
        except Exception as e:  # injuries are a nicety too
            print(f"[{sport.key}] injury sync failed: {type(e).__name__}: {e}")
        try:
            rc |= collect_sport(sport, sb, within)
        except Exception as e:  # one sport failing never blocks the other
            print(f"[{sport.key}] FAILED: {type(e).__name__}: {e}", file=sys.stderr)
            rc = 1
    collect_kalshi(sports, sb, force=kalshi_force or dry_run)
    if sb is not None:
        try:  # price every upcoming prop with every model; never blocks collection
            edges.run(sb, [s.key for s in sports])
        except Exception as e:
            print(f"edges run failed: {type(e).__name__}: {e}")
    return rc


# ----------------------------------------------------------------- grade

def _store_box(sb: Supabase | None, sport: Sport, g: dict) -> list[dict]:
    box = boxscore.box_score(sport.key, sport.espn_path, g["espn_id"])
    gd = schedule.eastern_date(g["tip_utc"])
    rows = [dict(r, sport=sport.key, game_date=gd) for r in box if r.get("opponent")]
    rows = _dedupe(rows, lambda r: r["player_key"])
    if sb is not None and rows:
        sb.upsert("box_scores", rows, on_conflict="sport,espn_event_id,player_key")
    return rows


def _closing_lines(sb: Supabase, sport: Sport, g: dict) -> list[dict]:
    """Last stored pre-tip line per player-stat for this game (over side)."""
    gm = sb.select("games", {"espn_event_id": f"eq.{g['espn_id']}",
                             "select": "fd_event_id,short_name"})
    if not gm or not gm[0].get("fd_event_id"):
        return []
    rows = sb.rpc("latest_snapshot", {"p_fd_event_id": gm[0]["fd_event_id"]}) or []
    return [dict(r, sport=sport.key, game=gm[0]["short_name"], book="fanduel")
            for r in rows if r["side"] == "over"]


def grade(sports: list[Sport], days_back: int, dry_run: bool) -> int:
    sb = None if dry_run else Supabase()
    day = (_now() - timedelta(days=days_back)).strftime("%Y%m%d")
    for sport in sports:
        finals = schedule.finals_between(sport, day, day)
        if not finals:
            print(f"[{sport.key}] no finished games on {day}")
            continue
        total, unmatched_all = 0, set()
        for g in finals:
            box = _store_box(sb, sport, g)
            lines = _closing_lines(sb, sport, g) if sb else []
            rows, unmatched = boxscore.grade(lines, box)
            unmatched_all |= set(unmatched)
            for r in rows:
                r["game_date"] = schedule.eastern_date(g["tip_utc"])
            if sb is not None and rows:
                total += sb.upsert("graded", _dedupe(rows, lambda r: (r["player"], r["stat"])),
                                   on_conflict="sport,game_date,player,stat")
            print(f"  [{sport.key}] {g['short_name']:12s} {len(box):3d} box rows, {len(rows):4d} graded"
                  + (f", {len(unmatched)} unmatched" if unmatched else ""))
        if unmatched_all:
            print(f"  [{sport.key}] unmatched (not dropped silently):", ", ".join(sorted(unmatched_all)))
        if sb is not None:
            ranked = sb.rpc("refresh_defense_vs_position", {"p_sport": sport.key})
            sb.log_run("grade", len(finals), 0, total,
                       f"{sport.key} {day}; unmatched={len(unmatched_all)}; dvp rows={ranked}")
            print(f"[{sport.key}] graded {total} lines across {len(finals)} games; {ranked} ranking rows")
    if sb is not None:
        try:
            edges.grade(sb)
        except Exception as e:
            print(f"edges grade failed: {type(e).__name__}: {e}")
        try:
            print("prune:", sb.rpc("prune_history", {}))
        except Exception as e:  # pruning is housekeeping; never fail grading over it
            print(f"prune failed: {e}")
    return sync_rosters(sports, sb)


# --------------------------------------------------------------- rosters

def sync_rosters(sports: list[Sport], sb: Supabase | None) -> int:
    for sport in sports:
        tms, pls = rosters.fetch(sport)
        pls = _dedupe(pls, lambda r: r["espn_id"])
        print(f"[{sport.key}] rosters: {len(tms)} teams, {len(pls)} players")
        if sb is not None:
            sb.upsert("teams", tms, on_conflict="sport,abbr")
            sb.upsert("players", pls, on_conflict="sport,espn_id")
    return 0


# -------------------------------------------------------------- backfill

def backfill(sport: Sport, since: str, until: str | None, dry_run: bool) -> int:
    """Store box scores for every final since `since`, then rank defenses."""
    sb = None if dry_run else Supabase()
    start = date.fromisoformat(since)
    end = date.fromisoformat(until) if until else (_now() - timedelta(days=1)).date()
    n_games = n_rows = 0
    d = start
    while d <= end:
        chunk_end = min(d + timedelta(days=6), end)
        finals = schedule.finals_between(sport, d.strftime("%Y%m%d"), chunk_end.strftime("%Y%m%d"))
        for g in finals:
            try:
                rows = _store_box(sb, sport, g)
            except Exception as e:
                print(f"  ! {g['short_name']} {g['espn_id']}: {e}")
                continue
            n_games += 1
            n_rows += len(rows)
            if dry_run and n_games <= 2:
                for r in rows[:4]:
                    print("    ", r["team"], "vs", r["opponent"], r["player"], r["position"], r["stats"])
        print(f"[{sport.key}] {d}..{chunk_end}: {len(finals)} finals")
        d = chunk_end + timedelta(days=1)
    print(f"[{sport.key}] backfill: {n_games} games, {n_rows} player rows")
    if sb is not None:
        ranked = sb.rpc("refresh_defense_vs_position", {"p_sport": sport.key})
        sb.log_run("backfill", n_games, 0, 0, f"{sport.key} since {since}; dvp rows={ranked}")
        print(f"[{sport.key}] {ranked} ranking rows")
    return 0


def main(argv=None) -> int:
    p = argparse.ArgumentParser()
    p.add_argument("mode", choices=["collect", "grade", "rosters", "backfill"])
    p.add_argument("--sport", default="all")
    p.add_argument("--within", type=int, default=None,
                   help="override each sport's look-ahead window (minutes)")
    p.add_argument("--days-back", type=int, default=1)
    p.add_argument("--since")
    p.add_argument("--until")
    p.add_argument("--kalshi-now", action="store_true", help="ignore the hourly Kalshi gate")
    p.add_argument("--dry-run", action="store_true")
    a = p.parse_args(argv)
    sports = pick(a.sport)
    if a.mode == "collect":
        return collect(sports, a.within, a.dry_run, a.kalshi_now)
    if a.mode == "grade":
        return grade(sports, a.days_back, a.dry_run)
    if a.mode == "rosters":
        return sync_rosters(sports, None if a.dry_run else Supabase())
    if not a.since:
        p.error("backfill needs --since YYYY-MM-DD")
    rc = 0
    for s in sports:
        rc |= backfill(s, a.since, a.until, a.dry_run)
    return rc


if __name__ == "__main__":
    sys.exit(main())
