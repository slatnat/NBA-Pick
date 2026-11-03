-- Multi-sport (NBA + NFL), players and teams, box scores, defense-vs-position
-- matchup grades, and Kalshi prices beside FanDuel's.
--
-- Everything is additive except get_ledger / get_ledger_free, which are
-- dropped and recreated because their return columns change. Existing rows
-- become sport = 'NBA' through the column default.

create extension if not exists unaccent with schema extensions;

-- ---------------------------------------------------------------- sport
alter table public.games          add column if not exists sport text not null default 'NBA';
alter table public.prop_snapshots add column if not exists sport text not null default 'NBA';
alter table public.graded         add column if not exists sport text not null default 'NBA';

alter table public.games          drop constraint if exists games_sport_check;
alter table public.games          add  constraint games_sport_check          check (sport in ('NBA', 'NFL'));
alter table public.prop_snapshots drop constraint if exists prop_snapshots_sport_check;
alter table public.prop_snapshots add  constraint prop_snapshots_sport_check check (sport in ('NBA', 'NFL'));
alter table public.graded         drop constraint if exists graded_sport_check;
alter table public.graded         add  constraint graded_sport_check         check (sport in ('NBA', 'NFL'));

-- One graded row per sport/day/player/stat (an NFL and NBA player can share a name).
alter table public.graded drop constraint if exists graded_game_date_player_stat_key;
drop index if exists public.graded_game_date_player_stat_key;
create unique index if not exists graded_sport_date_player_stat_key
  on public.graded (sport, game_date, player, stat);

-- The collector asks "when was this game last polled?" every 15 minutes.
create index if not exists idx_snap_event_time on public.prop_snapshots (fd_event_id, fetched_at desc);
create index if not exists idx_games_sport_tip on public.games (sport, tip_utc);

-- ----------------------------------------------------- name normalizer
-- Same rules as collector/boxscore.py normalize_name(): accents, punctuation
-- and Jr/Sr/II... removed, so "Michael Penix Jr." joins "Michael Penix".
create or replace function public.player_key(p_name text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select nullif(array_to_string(array(
           select t from unnest(string_to_array(
             trim(regexp_replace(regexp_replace(
               replace(replace(replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p_name, ''))), '.', ' '), '''', ''), '-', ' '),
               '[^a-z ]', ' ', 'g'), '\s+', ' ', 'g')), ' ')) t
           where t <> '' and t not in ('jr', 'sr', 'ii', 'iii', 'iv', 'v')
         ), ' '), '');
$$;

-- --------------------------------------------------------------- teams
create table if not exists public.teams (
  sport      text not null check (sport in ('NBA', 'NFL')),
  abbr       text not null,             -- ESPN abbreviation, same as games.home_team
  espn_id    text not null,
  name       text not null,
  color      text,                      -- hex without '#', from ESPN
  alt_color  text,
  updated_at timestamptz not null default now(),
  primary key (sport, abbr)
);

-- ------------------------------------------------------------- players
create table if not exists public.players (
  sport      text not null check (sport in ('NBA', 'NFL')),
  espn_id    text not null,
  name       text not null,
  player_key text not null,
  team       text,                      -- ESPN abbreviation
  position   text,                      -- ESPN abbreviation: G/F/C, QB/RB/WR/TE...
  jersey     text,
  updated_at timestamptz not null default now(),
  primary key (sport, espn_id)
);
create index if not exists idx_players_key on public.players (sport, player_key);

-- Position group used for matchup rankings.
create or replace function public.position_group(p_sport text, p_pos text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_sport = 'NBA' then case upper(left(coalesce(p_pos, ''), 1))
                                 when 'G' then 'G' when 'P' then 'G'   -- PG
                                 when 'S' then case when upper(p_pos) = 'SF' then 'F' else 'G' end
                                 when 'F' then 'F' when 'C' then 'C' end
    when p_sport = 'NFL' then case upper(coalesce(p_pos, ''))
                                 when 'QB' then 'QB' when 'RB' then 'RB' when 'FB' then 'RB'
                                 when 'WR' then 'WR' when 'TE' then 'TE' end
  end;
$$;

-- ---------------------------------------------------------- box scores
-- Every player in every final game, not just players who had props: a
-- defense's "allowed to guards" needs all the guards it faced.
create table if not exists public.box_scores (
  sport          text not null check (sport in ('NBA', 'NFL')),
  espn_event_id  text not null,
  game_date      date not null,          -- US Eastern date, same as slate_date
  team           text not null,
  opponent       text not null,
  player         text not null,
  player_key     text not null,
  espn_player_id text,
  position       text,
  minutes        double precision,       -- NBA only
  stats          jsonb not null,         -- {"pts": 31, "reb": 8, ...} or {"rec_yds": 92, ...}
  primary key (sport, espn_event_id, player_key)
);
create index if not exists idx_box_def on public.box_scores (sport, opponent);

-- ------------------------------------------- defense vs position ranks
-- rank 1 = allows the LEAST (toughest). n_teams = teams ranked for that
-- (position, stat). Recomputed by refresh_defense_vs_position() after grading.
create table if not exists public.defense_vs_position (
  sport        text not null,
  defense      text not null,
  position     text not null,
  stat         text not null,
  games        integer not null,
  allowed_pg   double precision not null,
  rank         integer not null,
  n_teams      integer not null,
  updated_at   timestamptz not null default now(),
  primary key (sport, defense, position, stat)
);

-- Top 5 toughest = F, bottom 5 softest = A+, the middle split evenly into
-- D / C / B / A. Null when fewer than 10 teams are ranked.
create or replace function public.matchup_grade(p_rank integer, p_n integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_rank is null or p_n is null or p_n < 10 then null
    when p_rank <= 5        then 'F'
    when p_rank >  p_n - 5  then 'A+'
    else (array['D', 'C', 'B', 'A'])[1 + floor((p_rank - 6) * 4.0 / (p_n - 10))::int]
  end;
$$;

-- 0 (toughest) .. 100 (softest)
create or replace function public.matchup_score(p_rank integer, p_n integer)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when p_rank is null or p_n is null or p_n < 2 then null
              else round(100.0 * (p_rank - 1) / (p_n - 1))::int end;
$$;

-- Minimum games a defense must have played before it is ranked at all, so a
-- one-game fluke never produces an A+.
create or replace function public.refresh_defense_vs_position(p_sport text, p_min_games integer default 3)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.defense_vs_position where sport = p_sport;

  with played as (               -- games each defense has played
    select b.opponent as defense, count(distinct b.espn_event_id) as games
    from public.box_scores b
    where b.sport = p_sport
    group by b.opponent
  ),
  allowed as (                   -- total of each stat it allowed, by position group
    select b.opponent as defense,
           public.position_group(p_sport, b.position) as pos,
           s.key as stat,
           sum(s.value::double precision) as total
    from public.box_scores b
    cross join lateral jsonb_each_text(b.stats) s
    where b.sport = p_sport
      and public.position_group(p_sport, b.position) is not null
      and s.value ~ '^-?[0-9.]+$'
    group by 1, 2, 3
  ),
  rated as (
    select a.defense, a.pos, a.stat, p.games, a.total / p.games as allowed_pg
    from allowed a
    join played p on p.defense = a.defense
    where p.games >= p_min_games
  )
  insert into public.defense_vs_position (sport, defense, position, stat, games, allowed_pg, rank, n_teams)
  select p_sport, r.defense, r.pos, r.stat, r.games, r.allowed_pg,
         rank() over (partition by r.pos, r.stat order by r.allowed_pg asc),
         count(*) over (partition by r.pos, r.stat)
  from rated r;

  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function public.refresh_defense_vs_position(text, integer) from public, anon, authenticated;

-- -------------------------------------------------------------- kalshi
-- Yes/no threshold contracts. "25+ points" is stored as line 24.5, the same
-- bet as FanDuel's Over 24.5. Prices are dollars (0.00-1.00) = probability.
create table if not exists public.kalshi_snapshots (
  id            bigint generated always as identity primary key,
  sport         text not null check (sport in ('NBA', 'NFL')),
  ticker        text not null,
  event_ticker  text not null,
  game_date     date not null,           -- from the event ticker (US Eastern)
  player        text not null,
  player_key    text not null,
  stat          text not null,
  line          double precision not null,
  yes_bid       double precision,
  yes_ask       double precision,
  last_price    double precision,
  volume        double precision,
  open_interest double precision,
  fetched_at    timestamptz not null
);
create index if not exists idx_kalshi_lookup
  on public.kalshi_snapshots (sport, game_date, player_key, stat, line, fetched_at desc);

-- --------------------------------------------------------- permissions
alter table public.teams               enable row level security;
alter table public.players             enable row level security;
alter table public.box_scores          enable row level security;
alter table public.defense_vs_position enable row level security;
alter table public.kalshi_snapshots    enable row level security;

revoke all on public.teams, public.players, public.box_scores,
              public.defense_vs_position, public.kalshi_snapshots from anon, authenticated;

-- Team names/colors and player positions are public facts; anyone signed in may read.
grant select on public.teams, public.players to authenticated;
drop policy if exists "teams: signed-in read" on public.teams;
create policy "teams: signed-in read" on public.teams for select to authenticated using (true);
drop policy if exists "players: signed-in read" on public.players;
create policy "players: signed-in read" on public.players for select to authenticated using (true);

-- Matchup ranks and Kalshi prices are Pro data.
grant select on public.defense_vs_position, public.kalshi_snapshots to authenticated;
drop policy if exists "dvp: subscribers read" on public.defense_vs_position;
create policy "dvp: subscribers read" on public.defense_vs_position for select to authenticated
  using ((select public.has_active_subscription()));
drop policy if exists "kalshi: subscribers read" on public.kalshi_snapshots;
create policy "kalshi: subscribers read" on public.kalshi_snapshots for select to authenticated
  using ((select public.has_active_subscription()));
-- box_scores: collector bookkeeping, service role only.

revoke execute on function public.player_key(text) from public, anon;
grant execute on function public.player_key(text) to authenticated;
grant execute on function public.position_group(text, text), public.matchup_grade(integer, integer),
                          public.matchup_score(integer, integer) to authenticated;

-- ---------------------------------------------------------- get_ledger
drop function if exists public.get_ledger_free(date, date);
drop function if exists public.get_ledger(date, date);

-- p_sport null = both sports.
--
-- New columns:
--   sport, player_team, pos, team_color        from players / teams
--   opponent                                   the other team in the game
--   matchup_rank / matchup_n / matchup_grade / matchup_score / matchup_allowed
--                                              opponent's defense vs this
--                                              player's position, this stat
--   kalshi_bid / kalshi_ask / kalshi_volume    latest pre-tip Kalshi quote at
--                                              this exact line (yes = over)
create or replace function public.get_ledger(p_from date, p_to date, p_sport text default null)
returns table (
  sport            text,
  slate_date       date,
  tip_utc          timestamptz,
  espn_event_id    text,
  fd_event_id      text,
  game             text,
  away_team        text,
  home_team        text,
  player           text,
  player_team      text,
  pos              text,
  team_color       text,
  opponent         text,
  stat             text,
  line             double precision,
  over_price       double precision,
  under_price      double precision,
  open_line        double precision,
  line_move        double precision,
  polls            integer,
  last_seen        timestamptz,
  fair_over        double precision,
  hold             double precision,
  model            text,
  model_prob_over  double precision,
  edge             double precision,
  matchup_rank     integer,
  matchup_n        integer,
  matchup_grade    text,
  matchup_score    integer,
  matchup_allowed  double precision,
  kalshi_bid       double precision,
  kalshi_ask       double precision,
  kalshi_volume    double precision,
  graded_line      double precision,
  actual           double precision,
  result           text
)
language sql
stable
set search_path = ''
as $$
  with g as (
    select gm.*,
           (gm.tip_utc at time zone 'America/New_York')::date as slate_date
    from public.games gm
    where gm.tip_utc >= (p_from::timestamp       at time zone 'America/New_York')
      and gm.tip_utc <  ((p_to + 1)::timestamp   at time zone 'America/New_York')
      and gm.fd_event_id is not null
      and (p_sport is null or gm.sport = p_sport)
  ),
  s as (
    select sn.fd_event_id, sn.player, sn.stat, sn.side, sn.line, sn.price, sn.fetched_at,
           dense_rank() over w_desc as rk_last,
           dense_rank() over w_asc  as rk_first
    from public.prop_snapshots sn
    join g on g.fd_event_id = sn.fd_event_id
    where sn.fetched_at <= g.tip_utc
    window w_desc as (partition by sn.fd_event_id, sn.player, sn.stat order by sn.fetched_at desc),
           w_asc  as (partition by sn.fd_event_id, sn.player, sn.stat order by sn.fetched_at asc)
  ),
  m as (
    select
      s.fd_event_id, s.player, s.stat,
      max(s.line)  filter (where s.rk_last  = 1 and s.side = 'over')  as line,
      max(s.price) filter (where s.rk_last  = 1 and s.side = 'over')  as over_price,
      max(s.line)  filter (where s.rk_last  = 1 and s.side = 'under') as under_line,
      max(s.price) filter (where s.rk_last  = 1 and s.side = 'under') as under_price,
      max(s.line)  filter (where s.rk_first = 1 and s.side = 'over')  as open_line,
      count(distinct s.fetched_at)::int                               as polls,
      max(s.fetched_at)                                               as last_seen
    from s
    group by s.fd_event_id, s.player, s.stat
  ),
  priced as (
    select m.*,
           case when m.under_line = m.line then m.under_price end as under_ok,
           public.player_key(m.player) as pkey
    from m
    where m.line is not null
  )
  select
    g.sport,
    g.slate_date,
    g.tip_utc,
    g.espn_event_id,
    p.fd_event_id,
    g.short_name,
    g.away_team,
    g.home_team,
    p.player,
    pl.team,
    pl.position,
    tm.color,
    op.opponent,
    p.stat,
    p.line,
    p.over_price,
    p.under_ok,
    p.open_line,
    p.line - p.open_line,
    p.polls,
    p.last_seen,
    fv.fair_over,
    fv.hold,
    pr.model,
    pr.prob_over,
    pr.prob_over - fv.fair_over,
    dv.rank,
    dv.n_teams,
    public.matchup_grade(dv.rank, dv.n_teams),
    public.matchup_score(dv.rank, dv.n_teams),
    dv.allowed_pg,
    ks.yes_bid,
    ks.yes_ask,
    ks.volume,
    gr.line,
    gr.actual,
    gr.result
  from priced p
  join g on g.fd_event_id = p.fd_event_id
  cross join lateral (
    select
      case when p.over_price > 1 and p.under_ok > 1
           then (1 / p.over_price) / (1 / p.over_price + 1 / p.under_ok) end as fair_over,
      case when p.over_price > 1 and p.under_ok > 1
           then 1 / p.over_price + 1 / p.under_ok - 1 end                   as hold
  ) fv
  -- the player, preferring the one whose team is actually in this game
  left join lateral (
    select x.team, x.position
    from public.players x
    where x.sport = g.sport and x.player_key = p.pkey
    order by (x.team in (g.home_team, g.away_team)) desc, x.updated_at desc
    limit 1
  ) pl on true
  left join public.teams tm on tm.sport = g.sport and tm.abbr = pl.team
  cross join lateral (
    select case when pl.team = g.home_team then g.away_team
                when pl.team = g.away_team then g.home_team end as opponent
  ) op
  left join public.defense_vs_position dv
    on dv.sport    = g.sport
   and dv.defense  = op.opponent
   and dv.position = public.position_group(g.sport, pl.position)
   and dv.stat     = p.stat
  left join lateral (
    select k.yes_bid, k.yes_ask, k.volume
    from public.kalshi_snapshots k
    where k.sport = g.sport and k.game_date = g.slate_date
      and k.player_key = p.pkey and k.stat = p.stat and k.line = p.line
      and k.fetched_at <= g.tip_utc
    order by k.fetched_at desc
    limit 1
  ) ks on true
  left join lateral (
    select pj.model, pj.prob_over
    from public.projections pj
    where pj.fd_event_id = p.fd_event_id
      and pj.player = p.player
      and pj.stat   = p.stat
      and pj.line   = p.line
    order by pj.created_at desc
    limit 1
  ) pr on true
  left join public.graded gr
    on gr.sport     = g.sport
   and gr.game_date = g.slate_date
   and gr.player    = p.player
   and gr.stat      = p.stat
  order by g.tip_utc, g.short_name, p.player, p.stat;
$$;

revoke execute on function public.get_ledger(date, date, text) from public, anon;
grant execute on function public.get_ledger(date, date, text) to authenticated;

-- Free members: lines, movement, results, and who/what team/position.
-- No prices, fair %, hold, model, matchup grades or Kalshi.
create or replace function public.get_ledger_free(p_from date, p_to date, p_sport text default null)
returns table (
  sport        text,
  slate_date   date,
  tip_utc      timestamptz,
  fd_event_id  text,
  game         text,
  away_team    text,
  home_team    text,
  player       text,
  player_team  text,
  pos          text,
  team_color   text,
  opponent     text,
  stat         text,
  line         double precision,
  open_line    double precision,
  line_move    double precision,
  polls        integer,
  last_seen    timestamptz,
  actual       double precision,
  result       text
)
language sql
stable
security definer
set search_path = ''
as $$
  select l.sport, l.slate_date, l.tip_utc, l.fd_event_id, l.game, l.away_team, l.home_team,
         l.player, l.player_team, l.pos, l.team_color, l.opponent,
         l.stat, l.line, l.open_line, l.line_move, l.polls, l.last_seen,
         l.actual, l.result
  from public.get_ledger(p_from, p_to, p_sport) l
  where (select auth.uid()) is not null
    and p_to - p_from <= 7;
$$;

revoke execute on function public.get_ledger_free(date, date, text) from public, anon;
grant execute on function public.get_ledger_free(date, date, text) to authenticated;

-- Most recent slate on or before a date, for the "no games today" screen.
create or replace function public.last_slate_date(p_sport text, p_before date)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select max((g.tip_utc at time zone 'America/New_York')::date)
  from public.games g
  where g.sport = p_sport
    and g.fd_event_id is not null
    and (g.tip_utc at time zone 'America/New_York')::date <= p_before;
$$;
-- Next scheduled slate after a date (from the collector's games rows).
create or replace function public.next_slate_date(p_sport text, p_after date)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select min((g.tip_utc at time zone 'America/New_York')::date)
  from public.games g
  where g.sport = p_sport
    and (g.tip_utc at time zone 'America/New_York')::date > p_after;
$$;
revoke execute on function public.last_slate_date(text, date), public.next_slate_date(text, date) from public;
grant execute on function public.last_slate_date(text, date), public.next_slate_date(text, date) to anon, authenticated;
