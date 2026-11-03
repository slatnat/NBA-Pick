"""Kalshi player-prop quotes (public market data, no key).

Kalshi sells yes/no contracts at thresholds: "Drake Maye: 300+ passing yards".
That is the same bet as an Over 299.5, so each contract is stored at
line = floor_strike (Kalshi already sends 299.5) and joins FanDuel's line for
the same player, stat and slate date in get_ledger().

Prices are dollars 0.00-1.00, i.e. probabilities. Only contracts with a live
two-sided quote are kept, and only when the quote changed since last time.
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timezone

from .boxscore import normalize_name
from .sports import Sport

API = "https://api.elections.kalshi.com/trade-api/v2"
UA = {"User-Agent": "Mozilla/5.0 Chrome/131.0", "Accept": "application/json"}
MONTHS = {m: i for i, m in enumerate(
    ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"], 1)}


def _get(path: str, params: dict, tries: int = 4) -> dict:
    url = f"{API}{path}?{urllib.parse.urlencode(params)}"
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=25) as f:
                return json.load(f)
        except urllib.error.HTTPError as e:
            if e.code == 429 and i < tries - 1:
                time.sleep(2 * (i + 1))      # rate limited: back off and retry
                continue
            raise


def game_date(event_ticker: str) -> date | None:
    """KXNFLPASSYDS-26NOV08GBNE -> 2026-11-08 (Kalshi dates games in US Eastern)."""
    try:
        seg = event_ticker.split("-")[1]
        return date(2000 + int(seg[0:2]), MONTHS[seg[2:5]], int(seg[5:7]))
    except (IndexError, KeyError, ValueError):
        return None


def _dollars(v) -> float | None:
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if x > 0 else None


def quotes(sport: Sport, first: date, last: date) -> list[dict]:
    """Open player-prop contracts for games dated first..last with a two-sided quote."""
    now = datetime.now(timezone.utc).isoformat()
    out = []
    for series, stat in sport.kalshi_series.items():
        cursor = None
        while True:
            params = {"series_ticker": series, "status": "open", "limit": 1000}
            if cursor:
                params["cursor"] = cursor
            try:
                d = _get("/markets", params)
            except urllib.error.HTTPError as e:
                print(f"  ! kalshi {series}: HTTP {e.code}")
                break
            for m in d.get("markets") or []:
                gd = game_date(m.get("event_ticker") or "")
                strike = m.get("floor_strike")
                title = m.get("title") or ""
                if gd is None or strike is None or ":" not in title or not (first <= gd <= last):
                    continue
                bid, ask = _dollars(m.get("yes_bid_dollars")), _dollars(m.get("yes_ask_dollars"))
                if bid is None or ask is None:
                    continue  # one-sided or empty book: no usable price
                player = title.split(":", 1)[0].strip()
                out.append({
                    "sport": sport.key, "ticker": m["ticker"], "event_ticker": m["event_ticker"],
                    "game_date": gd.isoformat(), "player": player,
                    "player_key": normalize_name(player), "stat": stat,
                    "line": float(strike), "yes_bid": bid, "yes_ask": ask,
                    "last_price": _dollars(m.get("last_price_dollars")),
                    "volume": _dollars(m.get("volume_fp")),
                    "open_interest": _dollars(m.get("open_interest_fp")),
                    "fetched_at": now,
                })
            cursor = d.get("cursor")
            if not cursor:
                break
            time.sleep(0.3)
        time.sleep(0.3)
    return out
