-- =============================================================================
-- NBA-Pick web app: profiles, Stripe subscription state, subscriber-only reads
-- =============================================================================
-- Builds ON TOP of the collector's existing tables (games, prop_snapshots,
-- graded, runs). It does not alter or recreate them, so the GitHub Actions
-- collector keeps writing exactly as before. The collector uses the secret
-- (service-role) key, which bypasses RLS, so nothing here can block its writes.
--
-- What this adds:
--   1. profiles            one row per auth user; holds Stripe ids + status
--   2. stripe_events       webhook idempotency log (Stripe retries events)
--   3. projections         optional model output, so the UI can show edges
--   4. has_active_subscription()   the single gate every read policy uses
--   5. RLS read policies   ledger tables readable only by active subscribers
--   6. get_ledger()        one call that returns the dashboard's rows
--
-- Safe to re-run: every statement is idempotent.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 0. Helper: keep updated_at current
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. profiles
-- -----------------------------------------------------------------------------
-- subscription_status mirrors Stripe's own subscription statuses, plus
-- 'inactive' for someone who has signed up but never subscribed. Mirroring
-- Stripe exactly means the webhook can copy the value straight across instead
-- of translating it, which is one less place for a bug.
create table if not exists public.profiles (
  id                      uuid primary key references auth.users (id) on delete cascade,
  email                   text,
  full_name               text,
  stripe_customer_id      text unique,
  stripe_subscription_id  text unique,
  subscription_status     text not null default 'inactive'
    check (subscription_status in (
      'inactive', 'trialing', 'active', 'past_due', 'canceled',
      'unpaid', 'incomplete', 'incomplete_expired', 'paused'
    )),
  price_id                text,
  plan_interval           text check (plan_interval in ('month', 'year')),
  current_period_end      timestamptz,
  cancel_at_period_end    boolean not null default false,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create a profile automatically whenever someone signs up. security definer
-- because the signing-up user has no insert rights on profiles (see grants).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', null)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill: anyone who signed up before this migration gets a profile too.
insert into public.profiles (id, email)
select u.id, u.email from auth.users u
on conflict (id) do nothing;

alter table public.profiles enable row level security;

-- Users can READ their own row (the dashboard shows plan + renewal date).
-- They can NEVER write it. Only the Stripe webhook, running with the
-- service-role key, changes subscription fields. If users could update their
-- own row, anyone could set subscription_status = 'active' from the browser.
revoke insert, update, delete on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;

drop policy if exists "profiles: read own row" on public.profiles;
create policy "profiles: read own row"
  on public.profiles for select
  to authenticated
  using (id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- 2. stripe_events: webhook idempotency
-- -----------------------------------------------------------------------------
-- Stripe delivers each event at least once and retries on any non-2xx. The
-- webhook inserts the event id here first; a duplicate insert means "already
-- handled, return 200". Service-role only: RLS on, no policies.
create table if not exists public.stripe_events (
  id           text primary key,          -- evt_...
  type         text not null,
  received_at  timestamptz not null default now()
);
alter table public.stripe_events enable row level security;
revoke all on public.stripe_events from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. projections (optional model output)
-- -----------------------------------------------------------------------------
-- Empty until a model writes to it. When a row exists for the same event,
-- player, stat AND line as the posted market, get_ledger() reports
-- edge = model probability - book's fair (de-vigged) probability.
-- A projection for a different line than the one posted is ignored rather
-- than compared, because a probability for 24.5 says nothing about 25.5.
create table if not exists public.projections (
  id               bigserial primary key,
  fd_event_id      text not null,
  player           text not null,
  stat             text not null,
  line             double precision not null,
  prob_over        double precision not null check (prob_over > 0 and prob_over < 1),
  projected_value  double precision,
  model            text not null,
  created_at       timestamptz not null default now(),
  unique (fd_event_id, player, stat, line, model)
);
create index if not exists idx_proj_lookup
  on public.projections (fd_event_id, player, stat, created_at desc);
alter table public.projections enable row level security;

-- -----------------------------------------------------------------------------
-- 4. The subscription gate
-- -----------------------------------------------------------------------------
-- security definer so it can read profiles regardless of the caller's own
-- policies; it only ever looks at the caller's own row via auth.uid().
--
-- Two conditions, on purpose:
--   * status is active or trialing (what Stripe says), AND
--   * the paid-through date has not passed by more than 2 days.
-- The second is a backstop. If a cancellation webhook is ever missed, the
-- status would stay 'active' forever; the date check closes access anyway.
-- The 2-day grace covers the gap between renewal and invoice.paid arriving,
-- so a paying user is not locked out for a few minutes every month.
create or replace function public.has_active_subscription()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.subscription_status in ('active', 'trialing')
      and (p.current_period_end is null
           or p.current_period_end + interval '2 days' > now())
  );
$$;

revoke execute on function public.has_active_subscription() from public, anon;
grant execute on function public.has_active_subscription() to authenticated;

-- -----------------------------------------------------------------------------
-- 5. RLS read policies on the ledger tables
-- -----------------------------------------------------------------------------
-- RLS is already enabled on games / prop_snapshots / graded (the collector
-- schema turned it on with no policies, so today nobody but the service role
-- can read anything). These policies open SELECT to active subscribers only.
-- Wrapping the function in (select ...) makes Postgres evaluate it once per
-- query instead of once per row, which matters on a table this size.
--
-- 'runs' stays private: it is collector bookkeeping, not product data.

alter table public.games          enable row level security;
alter table public.prop_snapshots enable row level security;
alter table public.graded         enable row level security;

revoke insert, update, delete on public.games, public.prop_snapshots,
  public.graded, public.projections from anon, authenticated;
revoke select on public.games, public.prop_snapshots, public.graded,
  public.projections, public.runs from anon;
grant select on public.games, public.prop_snapshots, public.graded,
  public.projections to authenticated;

drop policy if exists "games: subscribers read" on public.games;
create policy "games: subscribers read"
  on public.games for select to authenticated
  using ((select public.has_active_subscription()));

drop policy if exists "prop_snapshots: subscribers read" on public.prop_snapshots;
create policy "prop_snapshots: subscribers read"
  on public.prop_snapshots for select to authenticated
  using ((select public.has_active_subscription()));

drop policy if exists "graded: subscribers read" on public.graded;
create policy "graded: subscribers read"
  on public.graded for select to authenticated
  using ((select public.has_active_subscription()));

drop policy if exists "projections: subscribers read" on public.projections;
create policy "projections: subscribers read"
  on public.projections for select to authenticated
  using ((select public.has_active_subscription()));

-- Indexes the dashboard query needs that the collector schema lacks.
create index if not exists idx_games_tip     on public.games (tip_utc);
create index if not exists idx_games_fd_event on public.games (fd_event_id);

-- -----------------------------------------------------------------------------
-- 6. get_ledger(): the dashboard's single read
-- -----------------------------------------------------------------------------
-- Returns one row per (game, player, stat) for every slate in [p_from, p_to].
--
-- Why a function and not a view: the dashboard always asks for a date range.
-- A view would compute "latest snapshot per market" across the whole archive
-- and only then filter by date. Taking the dates as arguments filters games
-- first, so the work scales with one night (~2-5k snapshot rows), not with
-- the season (~1M by spring).
--
-- security invoker (the default), so the caller's RLS applies: a
-- non-subscriber calling this gets zero rows, not an error and not data.
--
-- Slate date is the US Eastern calendar date of tip, which is the same date
-- ESPN's scoreboard (and therefore graded.game_date) uses.
--
-- Columns:
--   line / over_price / under_price  the last pre-tip poll (decimal odds)
--   open_line                        the first poll's line
--   line_move                        line - open_line
--   fair_over                        book's de-vigged over probability:
--                                    (1/over) / (1/over + 1/under)
--   hold                             the book's margin: 1/over + 1/under - 1
--   model_prob_over / edge           only when a projection exists at this line
--   graded_line / actual / result    filled in the morning after
create or replace function public.get_ledger(p_from date, p_to date)
returns table (
  slate_date       date,
  tip_utc          timestamptz,
  espn_event_id    text,
  fd_event_id      text,
  game             text,
  away_team        text,
  home_team        text,
  player           text,
  stat             text,
  line             double precision,
  over_price       double precision,
  under_price      double precision,
  open_line        double precision,
  line_move        double precision,
  polls            integer,
  last_seen        timestamptz,
  fair_over        double precision,
  hold             double precision,
  model            text,
  model_prob_over  double precision,
  edge             double precision,
  graded_line      double precision,
  actual           double precision,
  result           text
)
language sql
stable
set search_path = ''
as $$
  with g as (
    select gm.*,
           (gm.tip_utc at time zone 'America/New_York')::date as slate_date
    from public.games gm
    where gm.tip_utc >= (p_from::timestamp       at time zone 'America/New_York')
      and gm.tip_utc <  ((p_to + 1)::timestamp   at time zone 'America/New_York')
      and gm.fd_event_id is not null
  ),
  s as (
    select sn.fd_event_id, sn.player, sn.stat, sn.side, sn.line, sn.price, sn.fetched_at,
           dense_rank() over w_desc as rk_last,
           dense_rank() over w_asc  as rk_first
    from public.prop_snapshots sn
    join g on g.fd_event_id = sn.fd_event_id
    where sn.fetched_at <= g.tip_utc
    window w_desc as (partition by sn.fd_event_id, sn.player, sn.stat order by sn.fetched_at desc),
           w_asc  as (partition by sn.fd_event_id, sn.player, sn.stat order by sn.fetched_at asc)
  ),
  m as (
    select
      s.fd_event_id, s.player, s.stat,
      max(s.line)  filter (where s.rk_last  = 1 and s.side = 'over')  as line,
      max(s.price) filter (where s.rk_last  = 1 and s.side = 'over')  as over_price,
      max(s.line)  filter (where s.rk_last  = 1 and s.side = 'under') as under_line,
      max(s.price) filter (where s.rk_last  = 1 and s.side = 'under') as under_price,
      max(s.line)  filter (where s.rk_first = 1 and s.side = 'over')  as open_line,
      count(distinct s.fetched_at)::int                               as polls,
      max(s.fetched_at)                                               as last_seen
    from s
    group by s.fd_event_id, s.player, s.stat
  ),
  -- Drop the under price if the two sides were posted at different lines;
  -- de-vigging a mismatched pair would produce a meaningless probability.
  priced as (
    select m.*,
           case when m.under_line = m.line then m.under_price end as under_ok
    from m
    where m.line is not null
  )
  select
    g.slate_date,
    g.tip_utc,
    g.espn_event_id,
    p.fd_event_id,
    g.short_name,
    g.away_team,
    g.home_team,
    p.player,
    p.stat,
    p.line,
    p.over_price,
    p.under_ok,
    p.open_line,
    p.line - p.open_line,
    p.polls,
    p.last_seen,
    fv.fair_over,
    fv.hold,
    pr.model,
    pr.prob_over,
    pr.prob_over - fv.fair_over,
    gr.line,
    gr.actual,
    gr.result
  from priced p
  join g on g.fd_event_id = p.fd_event_id
  cross join lateral (
    select
      case when p.over_price > 1 and p.under_ok > 1
           then (1 / p.over_price) / (1 / p.over_price + 1 / p.under_ok) end as fair_over,
      case when p.over_price > 1 and p.under_ok > 1
           then 1 / p.over_price + 1 / p.under_ok - 1 end                   as hold
  ) fv
  left join lateral (
    select pj.model, pj.prob_over
    from public.projections pj
    where pj.fd_event_id = p.fd_event_id
      and pj.player = p.player
      and pj.stat   = p.stat
      and pj.line   = p.line
    order by pj.created_at desc
    limit 1
  ) pr on true
  left join public.graded gr
    on gr.game_date = g.slate_date
   and gr.player    = p.player
   and gr.stat      = p.stat
  order by g.tip_utc, g.short_name, p.player, p.stat;
$$;

revoke execute on function public.get_ledger(date, date) from public, anon;
grant execute on function public.get_ledger(date, date) to authenticated;

commit;
