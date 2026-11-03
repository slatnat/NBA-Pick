-- History Tracker aggregate: over / under / push counts by market.
-- Aggregating in the database keeps the page fast as `graded` grows toward
-- ~150k rows a season. security invoker (default), so RLS on `graded`
-- applies: non-subscribers get no rows.

create or replace function public.get_history_summary(p_from date default null, p_to date default null)
returns table (stat text, n integer, overs integer, unders integer, pushes integer)
language sql
stable
set search_path = ''
as $$
  select g.stat,
         count(*)::int,
         count(*) filter (where g.result = 'over')::int,
         count(*) filter (where g.result = 'under')::int,
         count(*) filter (where g.result = 'push')::int
  from public.graded g
  where (p_from is null or g.game_date >= p_from)
    and (p_to   is null or g.game_date <= p_to)
  group by g.stat
  order by count(*) desc;
$$;

revoke execute on function public.get_history_summary(date, date) from public, anon;
grant execute on function public.get_history_summary(date, date) to authenticated;
