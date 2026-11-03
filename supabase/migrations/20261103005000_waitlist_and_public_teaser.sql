-- Public-page support: a waitlist, and a tiny read-only teaser of tonight.

-- -----------------------------------------------------------------------------
-- waitlist: anyone can add an email; nobody but the service role can read it.
-- -----------------------------------------------------------------------------
create table if not exists public.waitlist (
  id          bigserial primary key,
  email       text not null,
  source      text,
  created_at  timestamptz not null default now(),
  constraint waitlist_email_format check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254)
);
create unique index if not exists waitlist_email_unique on public.waitlist (lower(email));

alter table public.waitlist enable row level security;
revoke all on public.waitlist from anon, authenticated;
grant insert (email, source) on public.waitlist to anon, authenticated;
grant usage on sequence public.waitlist_id_seq to anon, authenticated;

drop policy if exists "waitlist: anyone can join" on public.waitlist;
create policy "waitlist: anyone can join"
  on public.waitlist for insert to anon, authenticated
  with check (source is null or length(source) <= 40);

-- -----------------------------------------------------------------------------
-- get_public_teaser(): what the landing page may show logged-out visitors.
-- Counts plus the four biggest line moves tonight: player, market, opening and
-- latest line. No prices, no fair %, nothing a subscriber pays for.
-- security definer so it can read past RLS; it returns only these fields.
-- -----------------------------------------------------------------------------
create or replace function public.get_public_teaser(p_date date default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with d as (
    select coalesce(p_date, (now() at time zone 'America/New_York')::date) as day
  ),
  g as (
    select gm.fd_event_id, gm.tip_utc, gm.home_team
    from public.games gm, d
    where gm.tip_utc >= (d.day::timestamp at time zone 'America/New_York')
      and gm.tip_utc <  ((d.day + 1)::timestamp at time zone 'America/New_York')
      and gm.fd_event_id is not null
  ),
  s as (
    select sn.fd_event_id, sn.player, sn.stat, sn.line, sn.fetched_at,
           g.home_team,
           row_number() over (partition by sn.fd_event_id, sn.player, sn.stat order by sn.fetched_at desc) as rl,
           row_number() over (partition by sn.fd_event_id, sn.player, sn.stat order by sn.fetched_at asc)  as rf
    from public.prop_snapshots sn
    join g on g.fd_event_id = sn.fd_event_id
    where sn.side = 'over' and sn.fetched_at <= g.tip_utc
  ),
  m as (
    select player, stat, home_team,
           max(line) filter (where rl = 1) as line,
           max(line) filter (where rf = 1) as open_line
    from s group by fd_event_id, player, stat, home_team
  )
  select jsonb_build_object(
    'date',   (select day from d),
    'games',  (select count(*) from g),
    'lines',  (select count(*) from m),
    'updated',(select max(fetched_at) from s),
    'movers', coalesce((
      select jsonb_agg(x order by abs(x.line - x.open_line) desc, x.player)
      from (
        select player, stat, home_team as team, line, open_line
        from m where line <> open_line
        order by abs(line - open_line) desc, player
        limit 4
      ) x), '[]'::jsonb)
  );
$$;

revoke execute on function public.get_public_teaser(date) from public;
grant execute on function public.get_public_teaser(date) to anon, authenticated;
