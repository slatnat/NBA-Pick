-- Refer-a-friend.
--
-- Every member gets a short code (linedrift.app/join?ref=CODE). A friend who
-- signs up through it is linked to the referrer. When that friend's FIRST
-- PAID invoice clears (not the $0 trial invoice), the Stripe webhook gives the
-- referrer a $5 credit on their next bill and marks the referral 'credited'.
--
-- Nothing here is writable from the browser. The signup trigger links the
-- referral; the webhook (service role) converts and credits it.

-- ---------------------------------------------------------------- codes
create or replace function public.new_referral_code()
returns text
language sql
volatile
set search_path = ''
as $$
  -- 8 chars, no 0/O/1/I so codes read cleanly out loud.
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '')
  from generate_series(1, 8);
$$;

alter table public.profiles
  add column if not exists referral_code text,
  add column if not exists referred_by   uuid references public.profiles (id) on delete set null;

update public.profiles set referral_code = public.new_referral_code() where referral_code is null;

alter table public.profiles
  alter column referral_code set default public.new_referral_code(),
  alter column referral_code set not null;

create unique index if not exists profiles_referral_code_key on public.profiles (referral_code);
create index if not exists profiles_referred_by_idx on public.profiles (referred_by);

-- A person can't refer themselves.
alter table public.profiles drop constraint if exists profiles_no_self_referral;
alter table public.profiles add constraint profiles_no_self_referral check (referred_by is distinct from id);

-- ------------------------------------------------------------ referrals
create table if not exists public.referrals (
  id                    bigint generated always as identity primary key,
  referrer_id           uuid not null references public.profiles (id) on delete cascade,
  referee_id            uuid not null unique references public.profiles (id) on delete cascade,
  status                text not null default 'pending'
                          check (status in ('pending', 'converted', 'credited')),
  credit_cents          integer,
  stripe_balance_txn_id text unique,          -- idempotency: one credit per referral, ever
  created_at            timestamptz not null default now(),
  converted_at          timestamptz,
  check (referrer_id <> referee_id)
);

create index if not exists referrals_referrer_idx on public.referrals (referrer_id, created_at desc);

alter table public.referrals enable row level security;
revoke all on public.referrals from anon, authenticated;
grant select on public.referrals to authenticated;

-- Referrers see who they brought in (status only; the page shows no emails).
drop policy if exists "referrals: referrer reads own" on public.referrals;
create policy "referrals: referrer reads own"
  on public.referrals for select to authenticated
  using (referrer_id = (select auth.uid()));

-- ------------------------------------------------- signup links referral
-- The signup form passes the ?ref code through as user metadata ('ref').
-- Metadata is user-supplied, so it is only ever used as a lookup key; an
-- unknown or own code is ignored and signup still succeeds.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_referrer uuid;
begin
  select p.id into v_referrer
  from public.profiles p
  where p.referral_code = upper(nullif(trim(new.raw_user_meta_data ->> 'ref'), ''))
    and p.id <> new.id;

  insert into public.profiles (id, email, full_name, referred_by)
  values (new.id, new.email, new.raw_user_meta_data ->> 'full_name', v_referrer)
  on conflict (id) do nothing;

  if v_referrer is not null then
    insert into public.referrals (referrer_id, referee_id)
    values (v_referrer, new.id)
    on conflict (referee_id) do nothing;
  end if;

  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.new_referral_code() from public, anon, authenticated;

-- Summary for the Refer-a-Friend card: counts only.
create or replace function public.get_referral_summary()
returns table (referral_code text, signed_up integer, converted integer, credit_cents integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    p.referral_code,
    (select count(*)::int from public.referrals r where r.referrer_id = p.id),
    (select count(*)::int from public.referrals r where r.referrer_id = p.id and r.status <> 'pending'),
    (select coalesce(sum(r.credit_cents), 0)::int from public.referrals r where r.referrer_id = p.id and r.status = 'credited')
  from public.profiles p
  where p.id = (select auth.uid());
$$;

revoke execute on function public.get_referral_summary() from public, anon;
grant execute on function public.get_referral_summary() to authenticated;
