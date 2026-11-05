-- prune_history(): nightly housekeeping so the free 500 MB database lasts.
--
-- Everything the site shows about a finished game comes from its OPENING and
-- CLOSING (last pre-tip) line per market, and from the last pre-tip Kalshi
-- quote. Once a game is 2+ days old, every snapshot in between is dropped.
-- Recent games keep their full history so movement is visible while it matters.
create or replace function public.prune_history()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
  ends as (
    select s.fd_event_id, s.player, s.stat,
           min(s.fetched_at) as first_at,
           max(s.fetched_at) filter (where s.fetched_at <= g.tip_utc) as last_at
    from public.prop_snapshots s
    join g on g.fd_event_id = s.fd_event_id
    group by s.fd_event_id, s.player, s.stat
  )
  delete from public.prop_snapshots s
  using ends e
  where s.fd_event_id = e.fd_event_id and s.player = e.player and s.stat = e.stat
    and s.fetched_at <> e.first_at
    and s.fetched_at is distinct from e.last_at;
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
$$;
revoke execute on function public.prune_history() from public, anon, authenticated;
