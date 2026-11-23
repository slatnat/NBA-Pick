-- 1. Injuries -------------------------------------------------------------
-- Current ESPN injury list (one row per athlete) and a log of every status
-- change with the time the collector first saw it. That timestamp is the
-- point of the whole feature: it is compared against when FanDuel moved.
create table if not exists public.injuries (
  sport            text not null,
  espn_athlete_id  text not null,
  player           text not null,
  player_key       text not null,
  team             text,
  status           text not null,
  detail           text,
  espn_updated     timestamptz,
  status_since     timestamptz not null default now(),
  last_seen        timestamptz not null default now(),
  primary key (sport, espn_athlete_id)
);
create index if not exists idx_injuries_key on public.injuries (sport, player_key);

create table if not exists public.injury_events (
  id               bigserial primary key,
  sport            text not null,
  espn_athlete_id  text not null,
  player           text not null,
  player_key       text not null,
  team             text,
  old_status       text,
  new_status       text not null,
  seen_at          timestamptz not null default now()
);
create index if not exists idx_injury_events on public.injury_events (sport, player_key, seen_at desc);

alter table public.injuries enable row level security;
alter table public.injury_events enable row level security;
-- Read through injury_watch() only.

-- 2. Keep real line moves --------------------------------------------------
-- prune_history() used to keep only the opening and closing row of finished
-- games. The Nov 2026 study showed the edge lives in WHEN a line moves, so
-- keep every row where the line itself changed; drop only price-only
-- wiggles in between.
create or replace function public.prune_history()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  today date := (now() at time zone 'America/New_York')::date;
  n_fd integer;
  n_k integer;
  n_kl integer;
begin
  with g as (
    select fd_event_id, tip_utc from public.games
    where fd_event_id is not null and tip_utc < now() - interval '2 days'
  ),
  r as (
    select s.id, s.fetched_at, g.tip_utc,
           s.line is distinct from lag(s.line) over w as line_changed,
           row_number() over w as rn_first,
           row_number() over (partition by s.fd_event_id, s.player, s.stat, s.side
                              order by (s.fetched_at <= g.tip_utc) desc, s.fetched_at desc) as rn_last
    from public.prop_snapshots s
    join g on g.fd_event_id = s.fd_event_id
    window w as (partition by s.fd_event_id, s.player, s.stat, s.side order by s.fetched_at)
  )
  delete from public.prop_snapshots s
  using r
  where s.id = r.id
    and r.rn_first <> 1 and r.rn_last <> 1
    and not r.line_changed;
  get diagnostics n_fd = row_count;

  with old as (
    select k.id, k.sport, k.game_date, k.player_key, k.stat, k.line, k.fetched_at,
           (select g.tip_utc
              from public.players p
              join public.games g
                on g.sport = p.sport and p.team in (g.home_team, g.away_team)
               and (g.tip_utc at time zone 'America/New_York')::date = k.game_date
             where p.sport = k.sport and p.player_key = k.player_key
             limit 1) as tip
    from public.kalshi_snapshots k
    where k.game_date < today - 1
  ),
  keep as (
    select distinct on (sport, game_date, player_key, stat, line) id
    from old
    where tip is null or fetched_at <= tip
    order by sport, game_date, player_key, stat, line, fetched_at desc
  )
  delete from public.kalshi_snapshots k
  using old o
  where k.id = o.id and not exists (select 1 from keep where keep.id = o.id);
  get diagnostics n_k = row_count;

  delete from public.kalshi_latest where fetched_at < now() - interval '3 days';
  get diagnostics n_kl = row_count;

  return jsonb_build_object('fanduel_rows_removed', n_fd, 'kalshi_rows_removed', n_k, 'kalshi_latest_removed', n_kl);
end;
$function$;

-- 3. Injury Watch ----------------------------------------------------------
-- For a slate: every regular listed Out/Doubtful on a team playing, how
-- fresh the news is, and each teammate's props with
--   line_at_news  FanDuel's line when we first saw the status
--   line_now      the current line
--   with/without  the teammate's average of that stat this season with the
--                 injured player in the lineup vs without him
-- Pro only.
create or replace function public.injury_watch(p_sport text, p_date date)
returns table(
  out_player text, out_team text, status text, status_since timestamptz, detail text,
  out_min_avg double precision, out_games integer, missed_streak integer,
  teammate text, teammate_pos text, stat text, fd_event_id text, tip_utc timestamptz,
  open_line double precision, line_at_news double precision, line_now double precision,
  over_price double precision, under_price double precision,
  avg_with double precision, avg_without double precision, games_without integer
)
language sql
stable security definer
set search_path to ''
as $function$
  with g as (
    select gm.fd_event_id, gm.tip_utc, gm.home_team, gm.away_team
    from public.games gm
    where gm.sport = p_sport and gm.fd_event_id is not null
      and gm.tip_utc >= (p_date::timestamp at time zone 'America/New_York')
      and gm.tip_utc <  ((p_date + 1)::timestamp at time zone 'America/New_York')
  ),
  outs as (
    select i.player, i.player_key, i.status, i.status_since, i.detail,
           coalesce(i.team, pl.team) as team
    from public.injuries i
    left join public.players pl on pl.sport = i.sport and pl.espn_id = i.espn_athlete_id
    where i.sport = p_sport and i.status in ('Out', 'Doubtful')
  ),
  outs_tonight as (
    select o.*, g.fd_event_id, g.tip_utc
    from outs o join g on o.team in (g.home_team, g.away_team)
  ),
  -- the injured player's role: minutes in his last 10 games played
  role as (
    select o.player_key, o.team, avg(b.minutes) as mins, count(*)::int as games
    from outs_tonight o
    join lateral (
      select bb.minutes from public.box_scores bb
      where bb.sport = p_sport and bb.player_key = o.player_key and coalesce(bb.minutes, 0) > 0
        and bb.game_date < p_date
      order by bb.game_date desc limit 10
    ) b on true
    group by o.player_key, o.team
  ),
  team_dates as (
    select distinct b.team, b.game_date from public.box_scores b
    where b.sport = p_sport and b.game_date < p_date
  ),
  streak as (  -- how many of his team's most recent games he has missed in a row
    select o.player_key,
           coalesce((select count(*) from (
              select td.game_date,
                     exists (select 1 from public.box_scores x where x.sport = p_sport and x.team = o.team
                               and x.game_date = td.game_date and x.player_key = o.player_key
                               and coalesce(x.minutes, 0) > 0) as played
              from team_dates td where td.team = o.team order by td.game_date desc limit 15) t
            where not t.played
              and t.game_date > coalesce((select max(y.game_date) from public.box_scores y
                                           where y.sport = p_sport and y.player_key = o.player_key
                                             and coalesce(y.minutes, 0) > 0 and y.game_date < p_date), '1900-01-01')), 0)::int as missed
    from outs_tonight o
  ),
  snaps as (  -- teammates' props tonight
    select s.fd_event_id, s.player, s.stat, s.line, s.price, s.side, s.fetched_at
    from public.prop_snapshots s join g on g.fd_event_id = s.fd_event_id
    where s.fetched_at <= g.tip_utc and s.stat <> 'anytime_td'
  ),
  props as (
    select sn.fd_event_id, sn.player, sn.stat, public.player_key(sn.player) as pkey,
           (array_agg(sn.line order by sn.fetched_at) filter (where sn.side = 'over'))[1] as open_line,
           (array_agg(sn.line order by sn.fetched_at desc) filter (where sn.side = 'over'))[1] as line_now,
           (array_agg(sn.price order by sn.fetched_at desc) filter (where sn.side = 'over'))[1] as over_price,
           (array_agg(sn.price order by sn.fetched_at desc) filter (where sn.side = 'under'))[1] as under_price
    from snaps sn group by sn.fd_event_id, sn.player, sn.stat
  )
  select o.player, o.team, o.status, o.status_since, o.detail,
         r.mins, r.games, st.missed,
         p.player, tm.position, p.stat, p.fd_event_id, o.tip_utc,
         p.open_line,
         (select x.line from snaps x where x.fd_event_id = p.fd_event_id and x.player = p.player and x.stat = p.stat
            and x.side = 'over' and x.fetched_at <= o.status_since order by x.fetched_at desc limit 1),
         p.line_now, p.over_price, p.under_price,
         ww.avg_with, ww.avg_without, ww.n_without
  from outs_tonight o
  join role r on r.player_key = o.player_key and r.team = o.team
  join streak st on st.player_key = o.player_key
  join public.players tm on tm.sport = p_sport and tm.team = o.team and tm.player_key <> o.player_key
  join props p on p.pkey = tm.player_key and p.fd_event_id = o.fd_event_id
  cross join lateral (
    select avg((b.stats ->> p.stat)::double precision) filter (where o_played) as avg_with,
           avg((b.stats ->> p.stat)::double precision) filter (where not o_played) as avg_without,
           (count(*) filter (where not o_played))::int as n_without
    from (
      select bb.stats,
             exists (select 1 from public.box_scores z where z.sport = p_sport and z.team = o.team
                       and z.game_date = bb.game_date and z.player_key = o.player_key
                       and coalesce(z.minutes, 0) > 0) as o_played
      from public.box_scores bb
      where bb.sport = p_sport and bb.player_key = tm.player_key and bb.team = o.team
        and coalesce(bb.minutes, 0) > 0 and bb.game_date < p_date and bb.stats ? p.stat
    ) b
  ) ww
  where r.mins >= 20
    and (select public.has_active_subscription())
  order by o.status_since desc, r.mins desc, p.player, p.stat;
$function$;

revoke execute on function public.injury_watch(text, date) from public, anon;
grant execute on function public.injury_watch(text, date) to authenticated;
