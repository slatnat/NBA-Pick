-- Jersey numbers for the players on one dashboard page, matched the same way
-- get_ledger matches players (normalized name, preferring a given team).
create or replace function public.player_jerseys(p_sport text, p_players text[], p_teams text[] default null)
returns table (player text, jersey text, team text)
language sql
stable
set search_path = ''
as $$
  select distinct on (n.player) n.player, x.jersey, x.team
  from unnest(p_players) as n(player)
  join public.players x
    on x.sport = p_sport and x.player_key = public.player_key(n.player)
  where x.jersey is not null
  order by n.player, (p_teams is not null and x.team = any(p_teams)) desc, x.updated_at desc;
$$;
revoke execute on function public.player_jerseys(text, text[], text[]) from public, anon;
grant execute on function public.player_jerseys(text, text[], text[]) to authenticated;
