-- model_shadow: a projection model's prices while it is still being tested.
-- Service role only (RLS on, no policies): the site never reads this table,
-- so nothing here can reach a user. A model goes live only by being copied
-- into public.projections after its shadow record clears the bar.
create table if not exists public.model_shadow (
  id              bigserial primary key,
  sport           text not null,
  slate_date      date not null,
  fd_event_id     text not null,
  player          text not null,
  stat            text not null,
  line            double precision not null,
  model           text not null,
  projected_value double precision,
  prob_over       double precision not null,
  fair_over       double precision,
  over_price      double precision,
  under_price     double precision,
  created_at      timestamptz not null default now(),
  unique (fd_event_id, player, stat, line, model)
);
create index if not exists idx_model_shadow_date on public.model_shadow (sport, slate_date);
alter table public.model_shadow enable row level security;
