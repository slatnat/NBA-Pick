-- Edge Finder ---------------------------------------------------------------
-- edge_predictions: every prediction any model makes, once per distinct input
-- (a new FanDuel line, or a new Kalshi quote for the Kalshi model), with the
-- time it was made and the model version. Append-only except the grading
-- columns. is_backtest rows come from a walk-forward replay of past slates
-- (each priced only with data available before that game) and are scored
-- separately from live predictions.
create table if not exists public.edge_predictions (
  id               bigserial primary key,
  created_at       timestamptz not null default now(),
  model            text not null,                        -- form | injury | kalshi
  model_version    text not null,                        -- e.g. form-v1
  is_backtest      boolean not null default false,
  input_key        text not null default '',
  sport            text not null,
  slate_date       date not null,
  tip_utc          timestamptz not null,
  fd_event_id      text not null,
  player           text not null,
  team             text,
  opponent         text,
  stat             text not null,
  line             double precision not null,
  projection       double precision,
  model_prob_over  double precision,
  fair_over        double precision,        -- FanDuel no-vig P(over) at prediction time
  over_price       double precision,        -- FanDuel decimal odds
  under_price      double precision,
  kalshi_bid       double precision,
  kalshi_ask       double precision,
  pick_side        text check (pick_side in ('over', 'under')),
  pick_venue       text check (pick_venue in ('FanDuel', 'Kalshi')),
  pick_price       double precision,        -- FanDuel decimal odds, or Kalshi cost incl. fee
  edge             double precision,        -- model P(side) minus break-even P at that price
  ev               double precision,        -- expected profit per $1 after vig/fees
  candidate        boolean not null default false,
  verdict          text not null check (verdict in ('EDGE', 'NO EDGE')),
  reason           text,
  confidence       text,
  inputs           jsonb,
  actual           double precision,
  result           text check (result in ('over', 'under', 'push', 'void')),
  profit           double precision,
  closing_line     double precision,
  graded_at        timestamptz,
  unique (model_version, is_backtest, fd_event_id, player, stat, line, input_key)
);
create index if not exists idx_edge_pred_slate on public.edge_predictions (sport, slate_date);
create index if not exists idx_edge_pred_ungraded on public.edge_predictions (slate_date) where result is null;
create index if not exists idx_edge_pred_model on public.edge_predictions (model_version, is_backtest, created_at);
alter table public.edge_predictions enable row level security;

create table if not exists public.model_performance (
  model_version     text not null,
  sport             text not null,
  source            text not null check (source in ('backtest', 'live', 'all')),
  computed_at       timestamptz not null default now(),
  first_date        date,
  last_date         date,
  n_graded          integer not null default 0,
  brier_model       double precision,
  brier_market      double precision,
  logloss_model     double precision,
  logloss_market    double precision,
  n_picks           integer not null default 0,
  wins              integer not null default 0,
  losses            integer not null default 0,
  pushes            integer not null default 0,
  units             double precision,
  roi               double precision,
  roi_lo90          double precision,
  roi_hi90          double precision,
  clv               double precision,
  independent       integer,
  calibration       jsonb,
  status            text not null default 'experimental' check (status in ('validated', 'experimental', 'failed')),
  status_reason     text,
  primary key (model_version, sport, source)
);
alter table public.model_performance enable row level security;
drop policy if exists "model performance is public" on public.model_performance;
create policy "model performance is public" on public.model_performance for select using (true);

-- Grade against each prediction's OWN line using the box score. A player who
-- never appears in a box score two days after the slate is 'void'.
create or replace function public.grade_edge_predictions()
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  n integer;
  today date := (now() at time zone 'America/New_York')::date;
begin
  with todo as (
    select p.id, p.line, p.pick_side, p.pick_venue, p.pick_price, p.candidate,
           b.v as actual, gr.line as closing_line,
           b.found, p.slate_date
    from public.edge_predictions p
    left join lateral (
      select (x.stats ->> p.stat)::double precision as v, true as found
      from public.box_scores x
      where x.sport = p.sport and x.game_date = p.slate_date
        and x.player_key = public.player_key(p.player)
        and coalesce(x.minutes, 1) > 0 and x.stats ? p.stat
      limit 1
    ) b on true
    left join public.graded gr
      on gr.sport = p.sport and gr.game_date = p.slate_date and gr.player = p.player and gr.stat = p.stat
    where p.result is null and p.slate_date < today
  ),
  res as (
    select t.*,
           case when t.actual is null then case when t.slate_date < today - 2 then 'void' end
                when t.actual > t.line then 'over'
                when t.actual < t.line then 'under'
                else 'push' end as result
    from todo t
  )
  update public.edge_predictions p
     set actual = r.actual,
         result = r.result,
         closing_line = r.closing_line,
         graded_at = now(),
         profit = case
           when not r.candidate or r.pick_side is null then null
           when r.result in ('void', 'push') then 0
           when r.result = r.pick_side then
             case when r.pick_venue = 'Kalshi' then (1 - r.pick_price) / r.pick_price else r.pick_price - 1 end
           else -1 end
    from res r
   where p.id = r.id and r.result is not null;
  get diagnostics n = row_count;
  return n;
end;
$function$;

-- Scorecards. Only the FIRST prediction per prop counts (and for picks, the
-- first candidate), so re-predicting as the line moves can't pad a record.
-- validated: >= 300 picks from >= 60 games, 90% ROI interval above zero, and
--            lower Brier than FanDuel's no-vig price.
-- failed:    >= 1000 props, worse Brier than FanDuel, 90% ROI interval below zero.
-- Only a validated model may label a prop EDGE.
create or replace function public.refresh_model_performance()
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare v_n integer;
begin
  delete from public.model_performance where true;
  with firsts as (
    select distinct on (p.model_version, p.is_backtest, p.fd_event_id, p.player, p.stat)
           p.*
    from public.edge_predictions p
    where p.result in ('over', 'under') and p.model_prob_over is not null and p.fair_over is not null
    order by p.model_version, p.is_backtest, p.fd_event_id, p.player, p.stat, p.created_at
  ),
  picks as (
    select distinct on (p.model_version, p.is_backtest, p.fd_event_id, p.player, p.stat)
           p.*
    from public.edge_predictions p
    where p.candidate and p.result in ('over', 'under', 'push')
    order by p.model_version, p.is_backtest, p.fd_event_id, p.player, p.stat, p.created_at
  ),
  srcs as (select 'backtest' as source, true as bt union all select 'live', false union all select 'all', null),
  acc as (
    select f.model_version, f.sport, s.source,
           min(f.slate_date) as first_date, max(f.slate_date) as last_date,
           count(*)::int as n_graded,
           avg(power(f.model_prob_over - (f.result = 'over')::int, 2)) as brier_model,
           avg(power(f.fair_over - (f.result = 'over')::int, 2)) as brier_market,
           avg(-ln(greatest(least(case when f.result = 'over' then f.model_prob_over else 1 - f.model_prob_over end, 0.9999), 0.0001))) as ll_model,
           avg(-ln(greatest(least(case when f.result = 'over' then f.fair_over else 1 - f.fair_over end, 0.9999), 0.0001))) as ll_market
    from firsts f join srcs s on s.bt is null or s.bt = f.is_backtest
    group by f.model_version, f.sport, s.source
  ),
  cal as (
    select model_version, sport, source,
           jsonb_agg(jsonb_build_object('bucket', b, 'n', n, 'said', said, 'hit', hit) order by b) as calibration
    from (
      select f.model_version, f.sport, s.source,
             least(floor(f.model_prob_over * 10), 9)::int as b, count(*)::int as n,
             round(avg(f.model_prob_over)::numeric, 3) as said,
             round(avg((f.result = 'over')::int)::numeric, 3) as hit
      from firsts f join srcs s on s.bt is null or s.bt = f.is_backtest
      group by 1, 2, 3, 4
    ) x group by 1, 2, 3
  ),
  pk as (
    select p.model_version, p.sport, s.source,
           count(*)::int as n_picks,
           count(*) filter (where p.profit > 0)::int as wins,
           count(*) filter (where p.profit < 0)::int as losses,
           count(*) filter (where p.profit = 0)::int as pushes,
           sum(p.profit) as units,
           avg(p.profit) as roi,
           stddev_samp(p.profit) as sd,
           count(distinct p.fd_event_id)::int as independent,
           avg(case when p.closing_line is null then null
                    when p.pick_side = 'over' then p.closing_line - p.line
                    else p.line - p.closing_line end) as clv
    from picks p join srcs s on s.bt is null or s.bt = p.is_backtest
    group by 1, 2, 3
  ),
  keys as (select model_version, sport, source from acc union select model_version, sport, source from pk)
  insert into public.model_performance
    (model_version, sport, source, first_date, last_date, n_graded, brier_model, brier_market,
     logloss_model, logloss_market, n_picks, wins, losses, pushes, units, roi, roi_lo90, roi_hi90,
     clv, independent, calibration, status, status_reason)
  select k.model_version, k.sport, k.source, a.first_date, a.last_date, coalesce(a.n_graded, 0),
         a.brier_model, a.brier_market, a.ll_model, a.ll_market,
         coalesce(p.n_picks, 0), coalesce(p.wins, 0), coalesce(p.losses, 0), coalesce(p.pushes, 0),
         p.units, p.roi,
         p.roi - 1.645 * p.sd / sqrt(greatest(p.n_picks, 1)),
         p.roi + 1.645 * p.sd / sqrt(greatest(p.n_picks, 1)),
         p.clv, p.independent, c.calibration,
         case
           when coalesce(p.n_picks, 0) >= 300 and coalesce(p.independent, 0) >= 60
                and p.roi - 1.645 * p.sd / sqrt(p.n_picks) > 0
                and a.brier_model < a.brier_market then 'validated'
           when coalesce(a.n_graded, 0) >= 1000 and a.brier_model > a.brier_market
                and coalesce(p.roi + 1.645 * p.sd / sqrt(greatest(p.n_picks, 1)), -1) < 0 then 'failed'
           else 'experimental' end,
         case
           when coalesce(p.n_picks, 0) < 300 then format('Needs 300 graded picks to be judged; has %s', coalesce(p.n_picks, 0))
           when coalesce(p.independent, 0) < 60 then format('Picks come from only %s games; needs 60', p.independent)
           when a.brier_model >= a.brier_market then 'Probabilities are less accurate than FanDuel''s own price'
           when p.roi - 1.645 * p.sd / sqrt(p.n_picks) <= 0 then 'Profit so far could still be luck (90% range includes a loss)'
           else 'Beat FanDuel''s price and profitable with 90% confidence' end
  from keys k
  left join acc a using (model_version, sport, source)
  left join pk p using (model_version, sport, source)
  left join cal c using (model_version, sport, source);
  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;

-- The board: each model's latest live prediction per prop on a slate. Pro only.
create or replace function public.edge_board(p_sport text, p_date date)
returns table(
  id bigint, created_at timestamptz, model text, model_version text, sport text, slate_date date,
  tip_utc timestamptz, fd_event_id text, player text, team text, opponent text, stat text,
  line double precision, projection double precision, model_prob_over double precision,
  fair_over double precision, over_price double precision, under_price double precision,
  kalshi_bid double precision, kalshi_ask double precision, pick_side text, pick_venue text,
  pick_price double precision, edge double precision, ev double precision, candidate boolean,
  verdict text, reason text, confidence text, actual double precision, result text, profit double precision,
  model_status text
)
language sql
stable security definer
set search_path to ''
as $function$
  select distinct on (p.model_version, p.fd_event_id, p.player, p.stat)
         p.id, p.created_at, p.model, p.model_version, p.sport, p.slate_date, p.tip_utc, p.fd_event_id,
         p.player, p.team, p.opponent, p.stat, p.line, p.projection, p.model_prob_over, p.fair_over,
         p.over_price, p.under_price, p.kalshi_bid, p.kalshi_ask, p.pick_side, p.pick_venue, p.pick_price,
         p.edge, p.ev, p.candidate, p.verdict, p.reason, p.confidence, p.actual, p.result, p.profit,
         coalesce(mp.status, 'experimental')
  from public.edge_predictions p
  left join public.model_performance mp
    on mp.model_version = p.model_version and mp.sport = p.sport and mp.source = 'all'
  where p.sport = p_sport and p.slate_date = p_date and not p.is_backtest
    and (select public.has_active_subscription())
  order by p.model_version, p.fd_event_id, p.player, p.stat, p.created_at desc;
$function$;
revoke execute on function public.edge_board(text, date) from public, anon;
grant execute on function public.edge_board(text, date) to authenticated;
revoke execute on function public.grade_edge_predictions() from public, anon, authenticated;
revoke execute on function public.refresh_model_performance() from public, anon, authenticated;

-- Walk-forward input for injury-v1: each Out/Doubtful change for an NBA
-- player averaging 24+ minutes, seen within 20 hours before his team's game,
-- with every teammate's FanDuel line and prices as they stood at that moment.
create or replace function public.injury_news_props(p_from date, p_to date)
returns table(
  seen_at timestamptz, out_player text, out_key text, out_status text, out_mins double precision,
  team text, fd_event_id text, tip_utc timestamptz, slate_date date, home_team text, away_team text,
  player text, stat text, line double precision, over_price double precision, under_price double precision
)
language sql
stable security definer
set search_path to ''
as $function$
  with ev as (
    select e.player, e.player_key, e.team, e.seen_at, e.new_status
    from public.injury_events e
    where e.sport = 'NBA' and e.new_status in ('Out', 'Doubtful')
  ),
  gm as (
    select g.fd_event_id, g.tip_utc, (g.tip_utc at time zone 'America/New_York')::date as d, g.home_team, g.away_team
    from public.games g
    where g.sport = 'NBA' and g.fd_event_id is not null
      and g.tip_utc >= (p_from::timestamp at time zone 'America/New_York')
      and g.tip_utc <  ((p_to + 1)::timestamp at time zone 'America/New_York')
  ),
  news as (
    select distinct on (ev.player_key, gm.fd_event_id) ev.*, gm.fd_event_id, gm.tip_utc, gm.d, gm.home_team, gm.away_team
    from ev join gm on ev.team in (gm.home_team, gm.away_team)
     and ev.seen_at between gm.tip_utc - interval '20 hours' and gm.tip_utc
    order by ev.player_key, gm.fd_event_id, ev.seen_at
  ),
  role as (
    select n.*, (select avg(b.minutes) from (
        select x.minutes from public.box_scores x
        where x.sport = 'NBA' and x.player_key = n.player_key and coalesce(x.minutes, 0) > 0 and x.game_date < n.d
        order by x.game_date desc limit 10) b) as mins
    from news n
  ),
  mates as (
    select r.*, pl.player_key as tkey
    from role r join public.players pl on pl.sport = 'NBA' and pl.team = r.team and pl.player_key <> r.player_key
    where r.mins >= 24
  )
  select m.seen_at, m.player, m.player_key, m.new_status, m.mins, m.team, m.fd_event_id, m.tip_utc, m.d,
         m.home_team, m.away_team, s.player, s.stat, s.line, s.over_price, s.under_price
  from mates m
  join lateral (
    select sn.player, sn.stat,
           (array_agg(sn.line  order by sn.fetched_at desc) filter (where sn.side = 'over'))[1]  as line,
           (array_agg(sn.price order by sn.fetched_at desc) filter (where sn.side = 'over'))[1]  as over_price,
           (array_agg(sn.price order by sn.fetched_at desc) filter (where sn.side = 'under'))[1] as under_price,
           (array_agg(sn.line  order by sn.fetched_at desc) filter (where sn.side = 'under'))[1] as under_line
    from public.prop_snapshots sn
    where sn.fd_event_id = m.fd_event_id and sn.fetched_at <= m.seen_at and sn.stat <> 'anytime_td'
      and public.player_key(sn.player) = m.tkey
    group by sn.player, sn.stat
  ) s on s.line is not null and s.line = s.under_line;
$function$;
revoke execute on function public.injury_news_props(date, date) from public, anon, authenticated;

-- (applied separately as edge_board_range) NFL boards span a week, so the
-- board takes a date range.
drop function if exists public.edge_board(text, date);
-- see 20261201200000_edge_board_range.sql
