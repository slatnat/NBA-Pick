-- edge_board(sport, from, to): latest live prediction per model per prop
-- across a date range (NFL boards cover the week). Pro only.
drop function if exists public.edge_board(text, date);
create or replace function public.edge_board(p_sport text, p_from date, p_to date)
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
  where p.sport = p_sport and p.slate_date between p_from and p_to and not p.is_backtest
    and (select public.has_active_subscription())
  order by p.model_version, p.fd_event_id, p.player, p.stat, p.created_at desc;
$function$;
revoke execute on function public.edge_board(text, date, date) from public, anon;
grant execute on function public.edge_board(text, date, date) to authenticated;
