-- Player database: search every rostered player, and a full profile per
-- player (game log, season numbers, upcoming lines, past lines and results).
--
-- Both are security definer because box_scores is not readable by members
-- directly. Pro-only fields (fair price, Kalshi, matchup grade) are included
-- only when the caller has an active subscription.

create index if not exists idx_box_player on public.box_scores (sport, espn_player_id, game_date desc);
create index if not exists idx_box_player_key on public.box_scores (sport, player_key, game_date desc);
create index if not exists idx_players_name_trgm on public.players (sport, name);

-- search_players(): name match across every roster, both sports by default.
create or replace function public.search_players(p_q text, p_sport text default null, p_limit integer default 12)
returns table (
  sport text, espn_id text, name text, team text, pos text, jersey text, color text,
  games integer, next_game text, next_tip timestamptz, upcoming_lines integer, last5 jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  with q as (select public.player_key(p_q) as k),
  hits as (
    select pl.*
    from public.players pl, q
    where (select auth.uid()) is not null
      and length(q.k) >= 2
      and (p_sport is null or pl.sport = p_sport)
      and pl.player_key like '%' || q.k || '%'
    order by (pl.player_key like q.k || '%') desc, pl.name
    limit least(greatest(p_limit, 1), 30)
  )
  select h.sport, h.espn_id, h.name, h.team, h.position, h.jersey, t.color,
         (select count(*)::int from public.box_scores b where b.sport = h.sport and b.espn_player_id = h.espn_id),
         ng.short_name, ng.tip_utc,
         (select count(distinct s.stat)::int from public.prop_snapshots s
            where s.fd_event_id = ng.fd_event_id and public.player_key(s.player) = h.player_key),
         (select jsonb_object_agg(k, round(v::numeric, 1)) from (
            select s.key as k, avg(s.value::double precision) as v
            from (select b.stats from public.box_scores b
                  where b.sport = h.sport and b.espn_player_id = h.espn_id
                  order by b.game_date desc limit 5) g
            cross join lateral jsonb_each_text(g.stats) s
            where s.value ~ '^-?[0-9.]+$'
            group by s.key) a)
  from hits h
  left join public.teams t on t.sport = h.sport and t.abbr = h.team
  left join lateral (
    select g.short_name, g.tip_utc, g.fd_event_id
    from public.games g
    where g.sport = h.sport and g.tip_utc > now() - interval '4 hours'
      and h.team in (g.home_team, g.away_team)
    order by g.tip_utc
    limit 1
  ) ng on true;
$$;
revoke execute on function public.search_players(text, text, integer) from public, anon;
grant execute on function public.search_players(text, text, integer) to authenticated;

-- player_profile(): everything the player page shows.
create or replace function public.player_profile(p_sport text, p_espn_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  pro boolean := public.has_active_subscription();
  pl public.players;
  today date := (now() at time zone 'America/New_York')::date;
  result jsonb;
begin
  if (select auth.uid()) is null then
    return null;
  end if;
  select * into pl from public.players where sport = p_sport and espn_id = p_espn_id;
  if not found then
    return null;
  end if;

  select jsonb_build_object(
    'pro', pro,
    'player', jsonb_build_object('sport', pl.sport, 'espn_id', pl.espn_id, 'name', pl.name, 'team', pl.team,
                                 'pos', pl.position, 'jersey', pl.jersey,
                                 'color', (select color from public.teams where sport = pl.sport and abbr = pl.team),
                                 'team_name', (select name from public.teams where sport = pl.sport and abbr = pl.team)),
    'next_game', (
      select jsonb_build_object('game', g.short_name, 'tip_utc', g.tip_utc,
                                'opponent', case when g.home_team = pl.team then g.away_team else g.home_team end,
                                'home', g.home_team = pl.team)
      from public.games g
      where g.sport = pl.sport and g.tip_utc > now() - interval '4 hours' and pl.team in (g.home_team, g.away_team)
      order by g.tip_utc limit 1),
    -- current lines for his upcoming game(s); Pro fields only for Pro
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
               'stat', l.stat, 'line', l.line, 'open_line', l.open_line, 'line_move', l.line_move,
               'tip_utc', l.tip_utc, 'game', l.game, 'opponent', l.opponent,
               'fair_over', case when pro then l.fair_over end,
               'over_price', case when pro then l.over_price end,
               'under_price', case when pro then l.under_price end,
               'kalshi_bid', case when pro then l.kalshi_bid end,
               'kalshi_ask', case when pro then l.kalshi_ask end,
               'matchup_grade', case when pro then l.matchup_grade end,
               'matchup_rank', case when pro then l.matchup_rank end,
               'matchup_n', case when pro then l.matchup_n end,
               'matchup_allowed', case when pro then l.matchup_allowed end)
             order by l.tip_utc, l.stat)
      from public.get_ledger(today, today + 7, pl.sport) l
      where public.player_key(l.player) = pl.player_key
        and (l.player_team is null or l.player_team = pl.team)
    ), '[]'::jsonb),
    -- every game this season, newest first, with the line we graded that night (if any)
    'log', coalesce((
      select jsonb_agg(x order by x.game_date desc)
      from (
        select b.game_date, b.espn_event_id, b.team, b.opponent, b.minutes, b.stats,
               (select jsonb_object_agg(gr.stat, jsonb_build_object('line', gr.line, 'result', gr.result))
                  from public.graded gr
                 where gr.sport = b.sport and gr.game_date = b.game_date
                   and public.player_key(gr.player) = b.player_key) as lines
        from public.box_scores b
        where b.sport = pl.sport
          and (b.espn_player_id = pl.espn_id or (b.espn_player_id is null and b.player_key = pl.player_key))
        order by b.game_date desc
        limit 40
      ) x
    ), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;
revoke execute on function public.player_profile(text, text) from public, anon;
grant execute on function public.player_profile(text, text) to authenticated;
