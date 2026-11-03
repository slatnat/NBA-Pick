"""One-off discovery: print the shape of every new data source. Writes nothing.

  python -m collector.probe
"""

from __future__ import annotations

import json
import urllib.request
from collections import Counter

UA = {"User-Agent": "Mozilla/5.0 Chrome/131.0", "Accept": "application/json"}
KALSHI = "https://api.elections.kalshi.com/trade-api/v2"
FD = "https://sbapi.nj.sportsbook.fanduel.com/api"
AK = "FhMFpcPWXMeyZxOx"


def get(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=25) as f:
        return json.load(f)


def section(t):
    print(f"\n===== {t} =====", flush=True)


def safe(fn):
    try:
        fn()
    except Exception as e:  # probe: report and keep going
        print(f"  !! {type(e).__name__}: {e}")


def kalshi():
    section("KALSHI series (sports)")
    d = get(f"{KALSHI}/series?category=Sports")
    series = d.get("series") or []
    print(f"  {len(series)} sports series")
    hits = [s for s in series if any(k in (s.get("ticker", "") + s.get("title", "")).upper()
                                     for k in ("NBA", "NFL", "PRO BASKETBALL", "PRO FOOTBALL"))]
    for s in hits[:80]:
        print(f"  {s.get('ticker'):28s} {s.get('title')}  tags={s.get('tags')}")
    for s in hits:
        t = s.get("ticker", "")
        if not any(k in t.upper() for k in ("PTS", "REB", "AST", "3PT", "PASS", "RUSH", "REC", "TD", "PROP")):
            continue
        m = get(f"{KALSHI}/markets?series_ticker={t}&status=open&limit=4").get("markets") or []
        print(f"\n  -- {t}: {len(m)} open (first 4)")
        for x in m:
            keep = {k: x.get(k) for k in ("ticker", "event_ticker", "title", "subtitle",
                                          "yes_sub_title", "no_sub_title", "yes_bid", "yes_ask",
                                          "last_price", "volume", "volume_24h", "open_interest",
                                          "close_time", "expected_expiration_time",
                                          "floor_strike", "cap_strike", "strike_type",
                                          "custom_strike", "rules_primary")}
            print("    " + json.dumps(keep)[:900])


def fd_nfl():
    section("FANDUEL NFL slate")
    d = get(f"{FD}/content-managed-page?page=CUSTOM&customPageId=nfl&_ak={AK}")
    ev = (d.get("attachments", {}) or {}).get("events") or {}
    print(f"  {len(ev)} events")
    items = list(ev.items())[:20]
    for eid, e in items:
        print(f"  {eid} {e.get('name')} open={e.get('openDate') or e.get('open_date')}")
    real = [eid for eid, e in items if " @ " in (e.get("name") or "")]
    if not real:
        return
    eid = real[0]
    section(f"FANDUEL NFL event {eid} default page")
    p = get(f"{FD}/event-page?eventId={eid}&_ak={AK}")
    lay = p.get("layout") or {}
    tabs = lay.get("tabs") or {}
    print("  tabs:", [(t.get("title"), t.get("seoName") or t.get("id")) for t in
                      (tabs.values() if isinstance(tabs, dict) else tabs)][:40])
    for tab in ("passing-props", "rushing-props", "receiving-props", "td-scorer-props",
                "player-props", "touchdown-scorers", "passing", "rushing", "receiving"):
        try:
            q = get(f"{FD}/event-page?eventId={eid}&_ak={AK}&tab={tab}")
        except Exception as e:
            print(f"  tab {tab}: {e}")
            continue
        mk = ((q.get("attachments", {}) or {}).get("markets") or {}).values()
        types = Counter(m.get("marketType") for m in mk)
        print(f"  tab {tab}: {len(types)} market types")
        for t, n in types.most_common(25):
            print(f"     {n:3d} {t}")
        for m in list(mk)[:2]:
            r = (m.get("runners") or [])[:2]
            print("     sample", m.get("marketType"), m.get("marketName"),
                  [(x.get("runnerName"), x.get("handicap")) for x in r])


def espn():
    for sport, path in (("NBA", "basketball/nba"), ("NFL", "football/nfl")):
        section(f"ESPN {sport} roster + scoreboard")
        teams = get(f"https://site.api.espn.com/apis/site/v2/sports/{path}/teams")
        tl = teams["sports"][0]["leagues"][0]["teams"]
        print(f"  {len(tl)} teams; first: {json.dumps({k: tl[0]['team'].get(k) for k in ('id','abbreviation','displayName','color','alternateColor')})}")
        tid = tl[0]["team"]["id"]
        r = get(f"https://site.api.espn.com/apis/site/v2/sports/{path}/teams/{tid}/roster")
        ath = r.get("athletes") or []
        flat = ath if ath and "id" in ath[0] else [a for g in ath for a in g.get("items", [])]
        print(f"  roster entries: {len(flat)}; keys: {sorted(flat[0].keys())[:30] if flat else None}")
        if flat:
            a = flat[0]
            print("  sample:", json.dumps({"id": a.get("id"), "name": a.get("displayName"),
                                          "pos": (a.get("position") or {}).get("abbreviation")}))
        sb = get(f"https://site.api.espn.com/apis/site/v2/sports/{path}/scoreboard")
        print("  scoreboard week/season:", sb.get("week"), (sb.get("season") or {}).get("type"),
              "events:", len(sb.get("events") or []))
        for e in (sb.get("events") or [])[:3]:
            print("   ", e.get("id"), e.get("shortName"), e.get("date"), e["status"]["type"]["name"])


if __name__ == "__main__":
    safe(kalshi)
    safe(fd_nfl)
    safe(espn)
