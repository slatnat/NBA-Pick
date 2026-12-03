"""Supabase (Postgres) storage.

Append-only on prop_snapshots: once a game tips its pre-game market is gone for
good, so history is never updated in place. Since 2026-11-03 a market is only
appended when its line or price changed since the last stored row (both sides
together, so the over/under pair stays aligned for de-vigging).

Credentials come from the environment, never the code:
  SUPABASE_URL       https://<project>.supabase.co
  SUPABASE_KEY       the service_role key (GitHub Actions secret)
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime

SCHEMA_SQL = """
-- run once in the Supabase SQL editor

create table if not exists games (
  id            bigserial primary key,
  espn_event_id text unique,
  fd_event_id   text,
  tip_utc       timestamptz not null,
  short_name    text,
  home_team     text,
  away_team     text,
  first_seen    timestamptz not null default now()
);

create table if not exists prop_snapshots (
  id             bigserial primary key,
  fd_event_id    text not null,
  game           text,
  book           text not null,
  player         text not null,
  stat           text not null,
  side           text not null check (side in ('over','under')),
  line           double precision not null,
  price          double precision not null,
  fetched_at     timestamptz not null,
  minutes_to_tip double precision
);
create index if not exists idx_snap_lookup
  on prop_snapshots (fd_event_id, stat, player, fetched_at);
create index if not exists idx_snap_player on prop_snapshots (player, stat);

create table if not exists graded (
  id        bigserial primary key,
  game_date date not null,
  player    text not null,
  stat      text not null,
  line      double precision not null,
  actual    double precision not null,
  result    text not null check (result in ('over','under','push')),
  minutes   double precision,
  game      text,
  book      text,
  price     double precision,
  unique (game_date, player, stat)
);
create index if not exists idx_graded_date on graded (game_date);

create table if not exists runs (
  id          bigserial primary key,
  ran_at      timestamptz not null default now(),
  kind        text not null,            -- 'collect' | 'grade'
  games       int not null default 0,
  prop_rows   int not null default 0,
  graded_rows int not null default 0,
  notes       text
);
"""


class Supabase:
    def __init__(self, url: str | None = None, key: str | None = None):
        self.url = (url or os.environ.get("SUPABASE_URL", "")).rstrip("/")
        self.key = key or os.environ.get("SUPABASE_KEY", "")
        if not self.url or not self.key:
            raise RuntimeError("set SUPABASE_URL and SUPABASE_KEY")

    def _req(self, table: str, rows: list[dict], upsert: bool = False,
             on_conflict: str | None = None, ignore: bool = False) -> int:
        if not rows:
            return 0
        body = json.dumps(rows).encode()
        headers = {
            "apikey": self.key,
            "Authorization": f"Bearer {self.key}",
            "Content-Type": "application/json",
            "Prefer": ("resolution=ignore-duplicates,return=minimal" if ignore
                       else "resolution=merge-duplicates,return=minimal")
            if upsert else "return=minimal",
        }
        # PostgREST resolves merge-duplicates against the PRIMARY KEY unless
        # told otherwise. Both upsert targets here key on a separate UNIQUE
        # constraint and never send their bigserial id, so without on_conflict
        # PostgREST cannot match a row, degrades to a plain insert, and the
        # second write of the same game dies on 23505.
        url = f"{self.url}/rest/v1/{table}"
        if upsert and on_conflict:
            # keep commas literal: PostgREST reads on_conflict as a
            # comma-separated column list
            url += f"?on_conflict={urllib.parse.quote(on_conflict, safe=',')}"
        req = urllib.request.Request(
            url, data=body, headers=headers, method="POST"
        )
        try:
            with urllib.request.urlopen(req, timeout=40) as f:
                f.read()
            return len(rows)
        except urllib.error.HTTPError as e:
            raise RuntimeError(
                f"{table} write failed {e.code}: {e.read()[:300].decode('utf8','replace')}"
            ) from None

    def insert(self, table: str, rows: list[dict], batch: int = 500) -> int:
        """Insert in batches; Postgres chokes on very large single payloads."""
        total = 0
        for i in range(0, len(rows), batch):
            total += self._req(table, rows[i : i + batch])
        return total

    def insert_ignore(self, table: str, rows: list[dict], on_conflict: str, batch: int = 500) -> int:
        """Insert, silently skipping rows that already exist on `on_conflict`
        (append-only logs such as edge_predictions)."""
        total = 0
        for i in range(0, len(rows), batch):
            total += self._req(table, rows[i : i + batch], upsert=True, on_conflict=on_conflict, ignore=True)
        return total

    def upsert(self, table: str, rows: list[dict], on_conflict: str,
               batch: int = 500) -> int:
        """Insert-or-update, keyed on `on_conflict`.

        `on_conflict` is required rather than optional: omitting it is the bug
        that made every repeat collection of the same game fail, and it failed
        at write time in production rather than anywhere a test would catch it.
        """
        total = 0
        for i in range(0, len(rows), batch):
            total += self._req(table, rows[i : i + batch], upsert=True,
                               on_conflict=on_conflict)
        return total

    def _get_json(self, url: str, body: dict | None = None, method: str = "GET"):
        headers = {"apikey": self.key, "Authorization": f"Bearer {self.key}"}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=40) as f:
                raw = f.read()
        except urllib.error.HTTPError as e:
            raise RuntimeError(
                f"{method} {url.split('/rest/v1/')[-1][:80]} failed {e.code}: "
                f"{e.read()[:300].decode('utf8', 'replace')}"
            ) from None
        return json.loads(raw) if raw else None

    def select(self, table: str, params: dict) -> list[dict]:
        """GET /rest/v1/<table>?<params>, e.g. {"sport": "eq.NBA", "select": "id"}."""
        return self._get_json(f"{self.url}/rest/v1/{table}?{urllib.parse.urlencode(params)}") or []

    def rpc(self, fn: str, args: dict | None = None):
        return self._get_json(f"{self.url}/rest/v1/rpc/{fn}", args or {}, method="POST")

    def patch(self, table: str, filters: dict, body: dict) -> None:
        url = f"{self.url}/rest/v1/{table}?{urllib.parse.urlencode(filters)}"
        self._get_json(url, body, method="PATCH")

    def last_polled(self, espn_event_id: str) -> datetime | None:
        """When the collector last looked at this game, or None if never."""
        rows = self.select("games", {"espn_event_id": f"eq.{espn_event_id}",
                                     "select": "last_polled_at"})
        v = rows[0].get("last_polled_at") if rows else None
        return datetime.fromisoformat(v.replace("Z", "+00:00")) if v else None

    def log_run(self, kind: str, games: int, prop_rows: int,
                graded_rows: int, notes: str = "") -> None:
        self.insert("runs", [{
            "kind": kind, "games": games, "prop_rows": prop_rows,
            "graded_rows": graded_rows, "notes": notes[:2000],
        }])
