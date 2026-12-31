-- Register with name, mobile number and birthday, and let the owner follow up customers.
-- Applied to the live project in two steps (004_phone_and_customers and
-- 005_join_with_phone_and_birthday); this file holds the resulting state.
-- register_customer stays until the page that uses join_club is published.

alter table public.customers alter column doc_number drop not null;
alter table public.customers alter column email drop not null;
alter table public.customers
  add column phone text unique check (phone ~ '^3[0-9]{9}$'),
  add column whatsapp_opt_in_at timestamptz; -- null means promotions by WhatsApp are not authorized

-- Failed recoveries, so nobody can guess a birthday to take over a card.
create table public.recovery_failures (
  id bigint generated always as identity primary key,
  customer_id uuid not null references public.customers(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index recovery_failures_customer_idx on public.recovery_failures(customer_id, created_at desc);
alter table public.recovery_failures enable row level security;

-- ---------- internal helpers (not exposed) ----------

create or replace function public._card_json(c public.customers)
returns json language sql stable security definer set search_path = '' as $$
  with s as (select stamps_goal, reward_text from public.app_settings where id),
  b as (
    select
      count(*) filter (where kind = 'stamp') as stamps,
      count(*) filter (where kind = 'redeem') as redeems
    from public.stamp_events where customer_id = c.id
  )
  select json_build_object(
    'first_name', split_part(c.full_name, ' ', 1),
    'card_code', c.card_code,
    'goal', s.stamps_goal,
    'reward', s.reward_text,
    'balance', b.stamps - b.redeems * s.stamps_goal,
    'rewards_redeemed', b.redeems,
    'needs_phone', c.phone is null
  ) from s, b;
$$;

-- Accepts 3001234567, 300 123 4567 and +57 300 123 4567.
create or replace function public._clean_phone(p_phone text)
returns text language plpgsql immutable set search_path = '' as $$
declare digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  if length(digits) = 12 and left(digits, 2) = '57' then digits := substr(digits, 3); end if;
  if digits !~ '^3[0-9]{9}$' then
    raise exception 'phone_invalid' using errcode = 'P0001';
  end if;
  return digits;
end $$;

create or replace function public._check_birthday(p_month int, p_day int)
returns void language plpgsql immutable set search_path = '' as $$
begin
  perform pg_catalog.make_date(2000, p_month, p_day); -- leap year, so Feb 29 is valid
  if p_month is null or p_day is null then raise exception 'missing'; end if;
exception when others then
  raise exception 'birthday_invalid' using errcode = 'P0001';
end $$;

revoke all on function public._clean_phone(text) from public, anon, authenticated;
revoke all on function public._check_birthday(int, int) from public, anon, authenticated;

-- ---------- customer RPCs ----------

create function public.join_club(
  p_full_name text, p_phone text, p_birth_month int, p_birth_day int,
  p_whatsapp_opt_in boolean, p_data_consent boolean, p_consent_version text
) returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  c public.customers;
  v_phone text := public._clean_phone(p_phone);
  v_promos boolean := coalesce(p_whatsapp_opt_in, false);
begin
  if not coalesce(p_data_consent, false) then
    raise exception 'consent_required' using errcode = 'P0001';
  end if;
  perform public._check_birthday(p_birth_month, p_birth_day);

  select * into c from public.customers where phone = v_phone for update;
  if c.id is not null then
    -- Errors are returned, not raised, so the failed attempt is committed and counted.
    if (select count(*) from public.recovery_failures
         where customer_id = c.id and created_at > now() - interval '1 hour') >= 5 then
      return json_build_object('error', 'recovery_locked');
    end if;
    if c.birth_month is distinct from p_birth_month or c.birth_day is distinct from p_birth_day then
      insert into public.recovery_failures(customer_id) values (c.id);
      return json_build_object('error', 'phone_registered');
    end if;
    if v_promos then
      update public.customers set whatsapp_opt_in_at = coalesce(whatsapp_opt_in_at, now()) where id = c.id;
    end if;
    return json_build_object('token', c.token, 'recovered', true);
  end if;

  insert into public.customers(
    card_code, full_name, phone, birth_month, birth_day, whatsapp_opt_in_at, data_consent_at, consent_version
  ) values (
    public._new_card_code(), trim(p_full_name), v_phone, p_birth_month, p_birth_day,
    case when v_promos then now() end, now(), coalesce(p_consent_version, 'v2')
  ) returning * into c;
  return json_build_object('token', c.token, 'recovered', false);
end $$;

-- Customers who joined before the phone was requested complete their data once.
create function public.complete_profile(
  p_token uuid, p_phone text, p_birth_month int, p_birth_day int,
  p_whatsapp_opt_in boolean, p_data_consent boolean, p_consent_version text
) returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  c public.customers;
  v_phone text := public._clean_phone(p_phone);
begin
  if not coalesce(p_data_consent, false) then
    raise exception 'consent_required' using errcode = 'P0001';
  end if;
  perform public._check_birthday(p_birth_month, p_birth_day);
  select * into c from public.customers where token = p_token for update;
  if c.id is null then raise exception 'card_not_found' using errcode = 'P0001'; end if;
  if c.phone is not null then return public._card_json(c); end if;
  if exists (select 1 from public.customers where phone = v_phone) then
    raise exception 'phone_taken' using errcode = 'P0001';
  end if;
  update public.customers
     set phone = v_phone, birth_month = p_birth_month, birth_day = p_birth_day,
         whatsapp_opt_in_at = case when coalesce(p_whatsapp_opt_in, false) then now() end,
         data_consent_at = now(), consent_version = p_consent_version
   where id = c.id returning * into c;
  return public._card_json(c);
end $$;

-- ---------- owner RPCs ----------

create or replace function public.owner_customers(p_pin text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a record;
begin
  select * into a from public._auth_staff(p_pin);
  if a.status <> 'ok' then return json_build_object('error', a.status); end if;
  perform public._require_owner(a.staff);
  return (
    select json_build_object(
      'goal', s.stamps_goal,
      'reward', s.reward_text,
      'customers', (
        select coalesce(json_agg(r order by r.days_away desc, r.full_name), '[]'::json) from (
          select c.id, c.full_name, c.card_code,
                 coalesce(e.stamps, 0) - coalesce(e.redeems, 0) * s.stamps_goal as balance,
                 coalesce(e.redeems, 0) as redeems,
                 e.last_visit is not null as has_visits,
                 (now() at time zone 'America/Bogota')::date
                   - (coalesce(e.last_visit, c.created_at) at time zone 'America/Bogota')::date as days_away,
                 -- The number is only shared when the customer authorized promotions by WhatsApp.
                 case when c.whatsapp_opt_in_at is not null then c.phone end as phone
          from public.customers c
          left join (
            select customer_id, max(created_at) as last_visit,
                   count(*) filter (where kind = 'stamp') as stamps,
                   count(*) filter (where kind = 'redeem') as redeems
            from public.stamp_events group by customer_id
          ) e on e.customer_id = c.id) r))
    from public.app_settings s where s.id);
end $$;

create or replace function public.owner_stop_promotions(p_pin text, p_customer_id uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a record;
begin
  select * into a from public._auth_staff(p_pin);
  if a.status <> 'ok' then return json_build_object('error', a.status); end if;
  perform public._require_owner(a.staff);
  update public.customers set marketing_opt_in = false, whatsapp_opt_in_at = null where id = p_customer_id;
  if not found then raise exception 'card_not_found' using errcode = 'P0001'; end if;
  return json_build_object('ok', true);
end $$;

revoke all on function public.join_club(text, text, int, int, boolean, boolean, text) from public;
revoke all on function public.complete_profile(uuid, text, int, int, boolean, boolean, text) from public;
revoke all on function public.owner_customers(text) from public;
revoke all on function public.owner_stop_promotions(text, uuid) from public;
grant execute on function public.join_club(text, text, int, int, boolean, boolean, text) to anon;
grant execute on function public.complete_profile(uuid, text, int, int, boolean, boolean, text) to anon;
grant execute on function public.owner_customers(text) to anon;
grant execute on function public.owner_stop_promotions(text, uuid) to anon;
