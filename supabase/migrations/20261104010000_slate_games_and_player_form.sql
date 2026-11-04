-- slate_games(): every scheduled game in a view, and whether FanDuel has
-- posted props for it yet, so the dashboard can say "props not posted yet"
-- instead of silently leaving a game out. Schedule facts only; any signed-in user.
create or replace function public.slate_games(p_sport text, p_from date, p_to date)
returns table (espn_event_id text, short_name text, tip_utc timestamptz, home_team text, away_team text, lines integer)
language sql
stable
security definer
set search_path = ''
as $$
  select g.espn_event_id, g.short_name, g.tip_utc, g.home_team, g.away_team,
         (select count(distinct (s.player, s.stat))::int from public.prop_snapshots s where s.fd_event_id = g.fd_event_id)
  from public.games g
  where g.sport = p_sport
    and g.tip_utc >= (p_from::timestamp     at time zone 'America/New_York')
    and g.tip_utc <  ((p_to + 1)::timestamp at time zone 'America/New_York')
    and (select auth.uid()) is not null
  order by g.tip_utc, g.short_name;
$$;
revoke execute on function public.slate_games(text, date, date) from public, anon;
grant execute on function public.slate_games(text, date, date) to authenticated;

-- player_form(): each player's season and last-5 average for a stat, from the
-- box scores, for the "why this grade" panel. Pro only.
create or replace function public.player_form(p_sport text, p_players text[], p_stats text[])
returns table (player text, stat text, games integer, season_avg double precision, last5_avg double precision)
language sql
stable
security definer
set search_path = ''
as $$
  with req as (
    select distinct n.player, public.player_key(n.player) as pkey, st.stat
    from unnest(p_players) as n(player) cross join unnest(p_stats) as st(stat)
  ),
  g as (
    select r.player, r.stat, (b.stats ->> r.stat)::double precision as v,
           row_number() over (partition by r.player, r.stat order by b.game_date desc) as rn
    from req r
    join public.box_scores b
      on b.sport = p_sport and b.player_key = r.pkey and b.stats ? r.stat
    where coalesce(b.minutes, 1) > 0
  )
  select g.player, g.stat, count(*)::int, avg(g.v), avg(g.v) filter (where g.rn <= 5)
  from g
  where (select public.has_active_subscription())
  group by g.player, g.stat;
$$;
revoke execute on function public.player_form(text, text[], text[]) from public, anon;
grant execute on function public.player_form(text, text[], text[]) to authenticated;
