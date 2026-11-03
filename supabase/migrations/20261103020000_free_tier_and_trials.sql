-- Free tier + one-trial-per-person.

-- Set by the Stripe webhook the first time a subscription starts (trial or
-- paid). Checkout only offers the 7-day trial while this is false.
alter table public.profiles
  add column if not exists trial_used boolean not null default false;

-- get_ledger_free(): what a signed-in FREE member may see. Every line and how
-- it moved, plus results. No prices, no fair %, no hold, no model output.
-- security definer so it can read past the subscriber-only RLS; it only
-- returns these columns, and only to signed-in users.
create or replace function public.get_ledger_free(p_from date, p_to date)
returns table (
  slate_date   date,
  tip_utc      timestamptz,
  fd_event_id  text,
  game         text,
  away_team    text,
  home_team    text,
  player       text,
  stat         text,
  line         double precision,
  open_line    double precision,
  line_move    double precision,
  polls        integer,
  last_seen    timestamptz,
  actual       double precision,
  result       text
)
language sql
stable
security definer
set search_path = ''
as $$
  select l.slate_date, l.tip_utc, l.fd_event_id, l.game, l.away_team, l.home_team,
         l.player, l.stat, l.line, l.open_line, l.line_move, l.polls, l.last_seen,
         l.actual, l.result
  from public.get_ledger(p_from, p_to) l
  where (select auth.uid()) is not null
    and p_to - p_from <= 7;  -- free tier: a week at a time, no bulk export
$$;

revoke execute on function public.get_ledger_free(date, date) from public, anon;
grant execute on function public.get_ledger_free(date, date) to authenticated;
