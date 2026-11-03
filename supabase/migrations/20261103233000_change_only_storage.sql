-- Change-only storage.
--
-- Polling two sports every 15-60 minutes and writing every line every time
-- would pass the free database limit within weeks. From here on the collector
-- writes a FanDuel market (both sides together) or a Kalshi quote only when it
-- changed since the last stored value. "When did we last look" lives on the
-- games row instead of being inferred from the newest snapshot.

alter table public.games add column if not exists last_polled_at timestamptz;

-- Latest stored row per (player, stat, side) for one FanDuel event.
create or replace function public.latest_snapshot(p_fd_event_id text)
returns table (player text, stat text, side text, line double precision, price double precision)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (s.player, s.stat, s.side) s.player, s.stat, s.side, s.line, s.price
  from public.prop_snapshots s
  where s.fd_event_id = p_fd_event_id
  order by s.player, s.stat, s.side, s.fetched_at desc;
$$;
revoke execute on function public.latest_snapshot(text) from public, anon, authenticated;

-- Last quote per Kalshi contract, to decide whether a new one is a change.
create table if not exists public.kalshi_latest (
  ticker     text primary key,
  yes_bid    double precision,
  yes_ask    double precision,
  fetched_at timestamptz not null
);
alter table public.kalshi_latest enable row level security;
revoke all on public.kalshi_latest from anon, authenticated;
