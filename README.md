# NBA-Pick

Captures NBA player prop lines before tip, grades them against box scores, and
publishes the analysis. Runs on GitHub Actions; no server, no Claude session
required.

## What it does

Twice-plus a night, a scheduled job asks ESPN which games tip soon, pulls
FanDuel's standard player-prop board for exactly those games, and stores every
line with a timestamp. The next morning a second job settles each line against
the actual box score.

Ten markets: points, rebounds, assists, threes, blocks, steals, and the four
combos (pts+ast, pts+reb, pts+reb+ast, reb+ast).

## Why the schedule works this way

The previous version fired at fixed local times. When DST ended on 2026-11-01,
those times shifted an hour against UTC while the NBA schedule didn't, and the
early pass began arriving *after* the first tip — 2 of 4 games lost that night.

So nothing here is keyed to a clock. `collect.yml` runs hourly across the full
window in which NBA games can tip, and `collector/schedule.py` asks ESPN what is
actually within 75 minutes of tipping. Runs with nothing due exit in seconds.
Because consecutive runs are 60 minutes apart against a 75-minute window, every
game is captured at least twice — which is also how line movement gets recorded.

## Setup

**1. Supabase** — create a free project, open the SQL editor, and run the
`SCHEMA_SQL` string from `collector/db.py`. Then grab the project URL and the
`service_role` key from Settings → API.

**2. Repo secrets** — Settings → Secrets and variables → Actions:

| Secret | Value |
|---|---|
| `SUPABASE_URL` | `https://<project>.supabase.co` |
| `SUPABASE_KEY` | the `service_role` key |

**3. Check it works** — Actions tab → `collect` → Run workflow, with
`dry_run` ticked and `within` set to `600`. That parses the live board and
reports what it would write without touching the database.

No API keys are needed for the data itself: both ESPN and FanDuel's endpoints
are public and keyless.

## Loading the existing archive

Roughly 15,000 rows collected through 2026-11-01 live as CSV inside markdown in
the Claude project. Drop those `.md` files into `legacy/` and run:

```bash
python migrate/from_legacy_docs.py legacy/            # parse and report
python migrate/from_legacy_docs.py legacy/ --write    # load
```

## Layout

| Path | Purpose |
|---|---|
| `collector/schedule.py` | What tips soon, from ESPN. The DST fix lives here. |
| `collector/teams.py` | ESPN abbreviation → mascot, for joining to FanDuel |
| `collector/fanduel.py` | Prop board parsing, with a volume tripwire |
| `collector/boxscore.py` | ESPN box scores, name normalization, grading |
| `collector/db.py` | Postgres schema and writes |
| `collector/run.py` | `collect` and `grade` entry points |
| `migrate/from_legacy_docs.py` | One-time import of the markdown archive |

## Two traps already hit, both guarded

**Per-player market letters.** FanDuel's market type carries a letter per player
(`PLAYER_A_TOTAL_POINTS` … `PLAYER_N_`). Matching one letter collects one player
per game instead of fifteen, and produces data that looks fine but is 93% missing.
`fanduel.py` matches `PLAYER_[A-Z]+_` and `check_volume()` aborts the run if the
harvest falls below 40 rows per game. Real games yield 160–200.

**ESPN↔FanDuel joining.** ESPN labels games `BOS @ HOU`; FanDuel says
`Boston Celtics @ Houston Rockets`. There is no substring overlap, so fuzzy
matching silently matches nothing — the first version of this join failed on all
15 games of a slate without raising. `teams.py` maps abbreviation to mascot and
requires *both* sides to match.

## Data notes

- Only the **over** side is graded; the under is its complement.
- FanDuel's board is effectively all half-point lines, so pushes are ~0.
- The four combo markets are arithmetic functions of the same three box-score
  numbers, so the graded row count overstates the independent sample
  considerably. Any significance test has to account for that.

## Not a betting system

This is a measurement pipeline. As of 2026-11-01, 5,749 graded lines show a
47.9% over rate — about 3 standard errors from 50% on a naive calculation, which
collapses once combo-market correlation and ten-way multiple testing are
accounted for. No edge has been demonstrated and nothing here produces picks.
