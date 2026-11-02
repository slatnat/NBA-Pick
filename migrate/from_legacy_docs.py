"""Pull the existing archive out of the Claude project docs and into Postgres.

The 15,000+ rows collected through 2026-11-01 live as CSV inside fenced code
blocks in markdown files. Drop those .md files into `legacy/` and run:

    python migrate/from_legacy_docs.py legacy/            # parse and report
    python migrate/from_legacy_docs.py legacy/ --write    # load into Supabase

Idempotent on `graded` (unique on game_date+player+stat). `prop_snapshots` has no
natural key, so re-running --write would duplicate snapshot rows: the script
refuses unless --allow-duplicates is passed.
"""

from __future__ import annotations

import argparse
import csv
import io
import re
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

FENCE = re.compile(r"```(?:csv)?\s*\n(.*?)```", re.DOTALL)
EXPECTED = {"fetched_at", "game", "player", "stat", "side", "line"}


def blocks(path: Path) -> list[str]:
    return FENCE.findall(path.read_text(encoding="utf8", errors="replace"))


def parse_file(path: Path) -> tuple[list[dict], list[str]]:
    rows, problems = [], []
    for i, block in enumerate(blocks(path)):
        text = block.strip()
        if not text:
            continue
        reader = csv.DictReader(io.StringIO(text))
        cols = set(reader.fieldnames or [])
        if not EXPECTED.issubset(cols):
            continue  # not a prop-line block (status tables, summaries)
        for r in reader:
            try:
                rows.append({
                    "fd_event_id": (r.get("event_id") or "").strip() or None,
                    "game": (r.get("game") or "").strip() or None,
                    "book": (r.get("book") or "fanduel").strip(),
                    "player": (r.get("player") or "").strip(),
                    "stat": (r.get("stat") or "").strip(),
                    "side": (r.get("side") or "").strip().lower(),
                    "line": float(r["line"]),
                    "price": float(r["price"]) if (r.get("price") or "").strip() else None,
                    "fetched_at": (r.get("fetched_at") or "").strip(),
                })
            except (ValueError, KeyError, TypeError) as e:
                problems.append(f"{path.name} block {i}: {e}")
    return rows, problems


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("directory")
    ap.add_argument("--write", action="store_true")
    ap.add_argument("--allow-duplicates", action="store_true")
    a = ap.parse_args()

    files = sorted(Path(a.directory).glob("*.md"))
    if not files:
        print(f"no .md files in {a.directory}", file=sys.stderr)
        return 1

    all_rows, all_problems = [], []
    for f in files:
        rows, problems = parse_file(f)
        all_rows += rows
        all_problems += problems
        print(f"  {f.name:52s} {len(rows):6d} rows")

    print(f"\ntotal {len(all_rows)} rows from {len(files)} files")
    if all_rows:
        print("by stat:", dict(Counter(r["stat"] for r in all_rows).most_common()))
        print("by side:", dict(Counter(r["side"] for r in all_rows)))
        print("missing price:", sum(1 for r in all_rows if r["price"] is None))
        dates = sorted({r["fetched_at"][:10] for r in all_rows if r["fetched_at"]})
        print(f"dates: {len(dates)} ({dates[0]} -> {dates[-1]})" if dates else "dates: none")
    for p in all_problems[:10]:
        print("  problem:", p)
    if len(all_problems) > 10:
        print(f"  ... and {len(all_problems)-10} more")

    if not a.write:
        print("\ndry run; pass --write to load")
        return 0

    from collector.db import Supabase
    sb = Supabase()
    if not a.allow_duplicates:
        import json as _json
        import urllib.request
        req = urllib.request.Request(
            f"{sb.url}/rest/v1/prop_snapshots?select=id&limit=1",
            headers={"apikey": sb.key, "Authorization": f"Bearer {sb.key}"})
        with urllib.request.urlopen(req, timeout=30) as fh:
            if _json.load(fh):
                print("prop_snapshots is not empty; re-running would duplicate rows.\n"
                      "Pass --allow-duplicates only if you mean it.", file=sys.stderr)
                return 1

    n = sb.insert("prop_snapshots", all_rows)
    sb.log_run("migrate", 0, n, 0, f"legacy import from {len(files)} docs")
    print(f"loaded {n} rows")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
