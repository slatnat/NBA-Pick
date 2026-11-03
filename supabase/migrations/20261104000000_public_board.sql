-- get_public_board(): everything the logged-out home page shows, live.
--
-- Per sport: the current view (NBA tonight, NFL the coming 7 days) -- games,
-- lines and when we last polled; if that view is empty, the most recent
-- slate instead, clearly marked as not live. Plus the biggest line moves
-- (player, his own team, line, open) and last night's graded totals.
--
-- Only lines and movement are public. No prices, fair %, Kalshi or grades.
create or replace function public.get_public_board()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'America/New_York')::date;
  out jsonb := '{}'::jsonb;
  s text;
  v_from date;
  v_to date;
  v_live boolean;
  v_lines integer;
begin
  foreach s in array array['NBA', 'NFL'] loop
    v_from := today;
    v_to := case when s = 'NFL' then today + 6 else today end;
    select count(*) into v_lines from public.get_ledger(v_from, v_to, s);
    v_live := v_lines > 0;
    if not v_live then
      v_from := public.last_slate_date(s, today);
      v_to := v_from;
    end if;

    out := out || jsonb_build_object(s, (
      with l as (
        select * from public.get_ledger(coalesce(v_from, today), coalesce(v_to, today), s)
      )
      select jsonb_build_object(
        'live', v_live,
        'from', v_from,
        'to', v_to,
        'next', public.next_slate_date(s, today - 1),
        'games', (select count(distinct fd_event_id) from l),
        'lines', (select count(*) from l),
        'updated', (select max(g.last_polled_at) from public.games g where g.sport = s),
        'movers', coalesce((
          select jsonb_agg(m order by abs(m.move) desc, m.player)
          from (
            select * from (
              -- one row per player (his biggest move), then the top 4
              select distinct on (l.player)
                     l.player, l.stat, coalesce(l.player_team, l.home_team) as team, l.team_color as color,
                     l.opponent, l.line, l.open_line, l.line_move as move, l.tip_utc,
                     (select x.jersey from public.players x
                       where x.sport = s and x.player_key = public.player_key(l.player) and x.jersey is not null
                       order by (x.team = l.player_team) desc, x.updated_at desc limit 1) as jersey
              from l
              where l.line_move is not null and l.line_move <> 0 and l.stat <> 'anytime_td'
              order by l.player, abs(l.line_move) desc
            ) per_player
            order by abs(move) desc, player
            limit 4
          ) m
        ), '[]'::jsonb)
      )
    ));
  end loop;

  return out || jsonb_build_object(
    'graded', (
      select jsonb_build_object('date', max(g.game_date), 'lines', count(*),
                                'overs', count(*) filter (where g.result = 'over'),
                                'unders', count(*) filter (where g.result = 'under'))
      from public.graded g
      where g.game_date = (select max(game_date) from public.graded)
    ),
    'kalshi_matched', (
      select count(*) from public.get_ledger(today, today + 6, null) x
      where x.kalshi_bid is not null and x.kalshi_ask - x.kalshi_bid <= 0.06
    ),
    'now', now()
  );
end;
$$;

revoke execute on function public.get_public_board() from public;
grant execute on function public.get_public_board() to anon, authenticated;
