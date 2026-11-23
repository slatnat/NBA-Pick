-- board_version(): a tiny fingerprint of the newest line, Kalshi quote and
-- graded result. Open pages poll this (index-only lookups, ~1 ms) and only
-- re-render when it changes, instead of rebuilding the whole board every
-- minute. Reveals nothing but three counters.
create or replace function public.board_version()
returns text
language sql
stable security definer
set search_path to ''
as $function$
  select concat_ws('.',
    (select max(id) from public.prop_snapshots),
    (select max(id) from public.kalshi_snapshots),
    (select max(id) from public.graded));
$function$;

revoke execute on function public.board_version() from public;
grant execute on function public.board_version() to anon, authenticated;
