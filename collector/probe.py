"""One-off discovery: print the shape of Kalshi player-prop data. Writes nothing.

  python -m collector.probe
"""

from __future__ import annotations

import json
import time
import urllib.request

UA = {"User-Agent": "Mozilla/5.0 Chrome/131.0", "Accept": "application/json"}
KALSHI = "https://api.elections.kalshi.com/trade-api/v2"


def get(url, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=25) as f:
                return json.load(f)
        except urllib.error.HTTPError as e:
            if e.code == 429 and i < tries - 1:
                time.sleep(3 * (i + 1))
                continue
            raise


def main():
    series = get(f"{KALSHI}/series?category=Sports").get("series") or []
    tick = sorted(s["ticker"] for s in series
                  if s["ticker"].startswith(("KXNBA", "KXNFL")) and "WNBA" not in s["ticker"])
    print("ALL NBA/NFL SERIES:", " ".join(tick))
    want = [t for t in tick if any(k in t for k in (
        "PTS", "REB", "AST", "3PT", "THREE", "PRA", "PA", "RA", "PASSYD", "RUSHYD", "RECYD",
        "REC", "ANYTD", "TD", "PASS", "RUSH"))
        and not any(k in t for k in ("SEASON", "LEADER", "MVP", "DRAFT", "WEEK", "PRECISE", "LONGEST",
                                     "FIRST", "AWARD", "ROTY", "OPOY", "DPOY"))]
    print("\nCANDIDATE PROP SERIES:", " ".join(want))
    dumped = False
    for t in want:
        time.sleep(1.2)
        try:
            m = get(f"{KALSHI}/markets?series_ticker={t}&status=open&limit=200").get("markets") or []
        except Exception as e:
            print(f"  {t}: {e}")
            continue
        events = {x.get("event_ticker") for x in m}
        live = [x for x in m if any(x.get(k) not in (None, 0, "0", "0.0000")
                                    for k in ("yes_bid_dollars", "yes_ask_dollars", "yes_bid", "yes_ask",
                                              "volume", "volume_fp"))]
        print(f"\n  {t}: {len(m)} open markets, {len(events)} events, {len(live)} with prices")
        for x in m[:2]:
            print("    ", x.get("ticker"), "|", x.get("title"), "| strike", x.get("floor_strike"),
                  "| close", x.get("close_time"))
        if live and not dumped:
            print("  FULL MARKET JSON:\n" + json.dumps(live[0], indent=1)[:4000])
            dumped = True
        for x in live[:3]:
            print("     priced:", {k: x.get(k) for k in x if any(s in k for s in ("bid", "ask", "price", "volume", "interest", "liquidity"))})


if __name__ == "__main__":
    main()
