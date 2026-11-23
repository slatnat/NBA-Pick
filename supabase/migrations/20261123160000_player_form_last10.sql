-- player_form(): add each player's last 10 values for the stat (newest
-- first), so a card can say how often he cleared tonight's line, and a
-- p_before date so a past slate only counts games played before it.
drop function if exists public.player_form(text, text[], text[]);

create or replace function public.player_form(p_sport text, p_players text[], p_stats text[], p_before date default null)
returns table(player text, stat text, games integer, season_avg double precision, last5_avg double precision, last10 double precision[])
language sql
stable security definer
set search_path to ''
as $function$
  with req as (
    select distinct n.player, public.player_key(n.player) as pkey, st.stat
    from unnest(p_players) as n(player) cross join unnest(p_stats) as st(stat)
  ),
  g as (
    select r.player, r.stat, (b.stats ->> r.stat)::double precision as v, b.game_date,
           row_number() over (partition by r.player, r.stat order by b.game_date desc) as rn
    from req r
    join public.box_scores b
      on b.sport = p_sport and b.player_key = r.pkey and b.stats ? r.stat
    where coalesce(b.minutes, 1) > 0
      and (p_before is null or b.game_date < p_before)
  )
  select g.player, g.stat, count(*)::int, avg(g.v), avg(g.v) filter (where g.rn <= 5),
         array_agg(g.v order by g.game_date desc) filter (where g.rn <= 10)
  from g
  where (select public.has_active_subscription())
  group by g.player, g.stat;
$function$;

revoke execute on function public.player_form(text, text[], text[], date) from public, anon;
grant execute on function public.player_form(text, text[], text[], date) to authenticated;
