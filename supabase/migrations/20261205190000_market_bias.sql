-- market_bias(before): for each sport + market, how far the over's real hit
-- rate has sat from FanDuel's no-vig price on every graded prop before the
-- given date (one row per prop: the first form-v1 prediction, which exists
-- for every two-sided prop). Input for the bias-v1 model.
create or replace function public.market_bias(p_before date)
returns table(sport text, stat text, n integer, days integer, bias double precision)
language sql
stable security definer
set search_path to ''
as $function$
  select x.sport, x.stat, count(*)::int, count(distinct x.slate_date)::int,
         avg((x.result = 'over')::int - x.fair_over)
  from (
    select distinct on (p.fd_event_id, p.player, p.stat) p.sport, p.stat, p.slate_date, p.result, p.fair_over
    from public.edge_predictions p
    where p.model = 'form' and p.result in ('over', 'under') and p.fair_over is not null and p.slate_date < p_before
    order by p.fd_event_id, p.player, p.stat, p.is_backtest desc, p.created_at
  ) x
  group by x.sport, x.stat;
$function$;
revoke execute on function public.market_bias(date) from public, anon, authenticated;
