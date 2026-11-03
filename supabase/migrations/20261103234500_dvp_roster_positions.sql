-- ESPN's NFL box scores carry no position for most players, so the ranking
-- falls back to the player's roster position (players table) when the box
-- score has none.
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

  with box as (
    select b.*, public.position_group(p_sport, coalesce(b.position, pl.position)) as pos
    from public.box_scores b
    left join public.players pl
      on pl.sport = b.sport and pl.espn_id = b.espn_player_id
    where b.sport = p_sport
  ),
  played as (
    select opponent as defense, count(distinct espn_event_id) as games
    from box
    group by opponent
  ),
  allowed as (
    select b.opponent as defense, b.pos, s.key as stat, sum(s.value::double precision) as total
    from box b
    cross join lateral jsonb_each_text(b.stats) s
    where b.pos is not null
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
