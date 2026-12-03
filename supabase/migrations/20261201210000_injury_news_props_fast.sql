-- injury_news_props(): same output as before, rewritten to group each
-- event's line snapshots once per injury instead of once per teammate (the
-- first version hit the statement timeout on a month of data).
create or replace function public.injury_news_props(p_from date, p_to date)
returns table(
  seen_at timestamptz, out_player text, out_key text, out_status text, out_mins double precision,
  team text, fd_event_id text, tip_utc timestamptz, slate_date date, home_team text, away_team text,
  player text, stat text, line double precision, over_price double precision, under_price double precision
)
language sql
stable security definer
set search_path to ''
as $function$
  with gm as (
    select g.fd_event_id, g.tip_utc, (g.tip_utc at time zone 'America/New_York')::date as d, g.home_team, g.away_team
    from public.games g
    where g.sport = 'NBA' and g.fd_event_id is not null
      and g.tip_utc >= (p_from::timestamp at time zone 'America/New_York')
      and g.tip_utc <  ((p_to + 1)::timestamp at time zone 'America/New_York')
  ),
  news as (
    select distinct on (e.player_key, gm.fd_event_id)
           e.player, e.player_key, e.team, e.seen_at, e.new_status, gm.fd_event_id, gm.tip_utc, gm.d, gm.home_team, gm.away_team
    from public.injury_events e
    join gm on e.team in (gm.home_team, gm.away_team)
     and e.seen_at between gm.tip_utc - interval '20 hours' and gm.tip_utc
    where e.sport = 'NBA' and e.new_status in ('Out', 'Doubtful')
    order by e.player_key, gm.fd_event_id, e.seen_at
  ),
  regular as (
    select n.* from news n
    where (select avg(b.minutes) from (
             select x.minutes from public.box_scores x
             where x.sport = 'NBA' and x.player_key = n.player_key and coalesce(x.minutes, 0) > 0 and x.game_date < n.d
             order by x.game_date desc limit 10) b) >= 24
  ),
  mins as (
    select r.player_key, r.fd_event_id, (select avg(b.minutes) from (
             select x.minutes from public.box_scores x
             where x.sport = 'NBA' and x.player_key = r.player_key and coalesce(x.minutes, 0) > 0 and x.game_date < r.d
             order by x.game_date desc limit 10) b) as m
    from regular r
  ),
  lines as (
    select r.player_key as out_key, r.fd_event_id, sn.player, sn.stat,
           (array_agg(sn.line  order by sn.fetched_at desc) filter (where sn.side = 'over'))[1]  as line,
           (array_agg(sn.price order by sn.fetched_at desc) filter (where sn.side = 'over'))[1]  as over_price,
           (array_agg(sn.price order by sn.fetched_at desc) filter (where sn.side = 'under'))[1] as under_price,
           (array_agg(sn.line  order by sn.fetched_at desc) filter (where sn.side = 'under'))[1] as under_line
    from regular r
    join public.prop_snapshots sn on sn.fd_event_id = r.fd_event_id and sn.fetched_at <= r.seen_at
    where sn.stat <> 'anytime_td'
    group by r.player_key, r.fd_event_id, sn.player, sn.stat
  )
  select r.seen_at, r.player, r.player_key, r.new_status, mi.m, r.team, r.fd_event_id, r.tip_utc, r.d,
         r.home_team, r.away_team, l.player, l.stat, l.line, l.over_price, l.under_price
  from regular r
  join mins mi on mi.player_key = r.player_key and mi.fd_event_id = r.fd_event_id
  join lines l on l.out_key = r.player_key and l.fd_event_id = r.fd_event_id
  join public.players pl on pl.sport = 'NBA' and pl.team = r.team
   and pl.player_key = public.player_key(l.player) and pl.player_key <> r.player_key
  where l.line is not null and l.line = l.under_line;
$function$;
revoke execute on function public.injury_news_props(date, date) from public, anon, authenticated;
