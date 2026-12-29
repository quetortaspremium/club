-- Loyalty club schema for Que Tortas Premium.
-- Tables are locked with RLS and no policies: the browser can only call the RPCs below.

create extension if not exists pgcrypto with schema extensions;

create table public.app_settings (
  id boolean primary key default true check (id),
  stamps_goal int not null default 8 check (stamps_goal between 2 and 30),
  reward_text text not null default '1 café gratis',
  staff_pin_hash text not null
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  token uuid not null unique default gen_random_uuid(),
  card_code text not null unique,
  full_name text not null check (char_length(full_name) between 3 and 80),
  email text not null unique check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  doc_number text not null unique check (doc_number ~ '^[0-9]{5,12}$'),
  birth_month smallint check (birth_month between 1 and 12),
  birth_day smallint check (birth_day between 1 and 31),
  marketing_opt_in boolean not null default false,
  data_consent_at timestamptz not null,
  consent_version text not null,
  created_at timestamptz not null default now()
);

create table public.stamp_events (
  id bigint generated always as identity primary key,
  customer_id uuid not null references public.customers(id) on delete cascade,
  kind text not null check (kind in ('stamp', 'redeem')),
  created_at timestamptz not null default now()
);
create index stamp_events_customer_idx on public.stamp_events(customer_id, created_at desc);

create table public.suggestions (
  id bigint generated always as identity primary key,
  customer_id uuid references public.customers(id) on delete set null,
  message text not null check (char_length(message) between 3 and 1000),
  created_at timestamptz not null default now()
);

create table public.staff_attempts (
  id bigint generated always as identity primary key,
  success boolean not null,
  created_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;
alter table public.customers enable row level security;
alter table public.stamp_events enable row level security;
alter table public.suggestions enable row level security;
alter table public.staff_attempts enable row level security;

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
    'rewards_redeemed', b.redeems
  ) from s, b;
$$;

create or replace function public._new_card_code()
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  code text;
begin
  loop
    code := '';
    for i in 1..6 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.customers where card_code = code);
  end loop;
  return code;
end $$;

create or replace function public._check_pin(p_pin text)
returns text language plpgsql volatile security definer set search_path = '' as $$
-- Returns 'ok', 'pin_invalid' or 'pin_locked'. It never raises, so the attempt row
-- is committed and the lockout counter works.
declare
  recent_failures int;
  ok boolean;
begin
  select count(*) into recent_failures from public.staff_attempts
   where not success and created_at > now() - interval '5 minutes';
  if recent_failures >= 5 then
    return 'pin_locked';
  end if;
  select staff_pin_hash = extensions.crypt(coalesce(p_pin, ''), staff_pin_hash)
    into ok from public.app_settings where id;
  insert into public.staff_attempts(success) values (coalesce(ok, false));
  return case when coalesce(ok, false) then 'ok' else 'pin_invalid' end;
end $$;

create or replace function public._find_customer(p_code text)
returns public.customers language plpgsql stable security definer set search_path = '' as $$
declare
  c public.customers;
  code text := upper(regexp_replace(coalesce(p_code, ''), '^QTP:', '', 'i'));
begin
  select * into c from public.customers where card_code = trim(code);
  if c.id is null then
    raise exception 'card_not_found' using errcode = 'P0001';
  end if;
  return c;
end $$;

revoke all on function public._card_json(public.customers) from public, anon, authenticated;
revoke all on function public._new_card_code() from public, anon, authenticated;
revoke all on function public._check_pin(text) from public, anon, authenticated;
revoke all on function public._find_customer(text) from public, anon, authenticated;

-- ---------- customer RPCs ----------

create or replace function public.register_customer(
  p_full_name text, p_email text, p_doc_number text,
  p_birth_month int, p_birth_day int,
  p_marketing_opt_in boolean, p_data_consent boolean, p_consent_version text
) returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  c public.customers;
  v_email text := lower(trim(p_email));
  v_doc text := regexp_replace(coalesce(p_doc_number, ''), '[^0-9]', '', 'g');
begin
  if not coalesce(p_data_consent, false) then
    raise exception 'consent_required' using errcode = 'P0001';
  end if;

  select * into c from public.customers where email = v_email or doc_number = v_doc limit 1;
  if c.id is not null then
    if c.email = v_email and c.doc_number = v_doc then
      return json_build_object('token', c.token, 'recovered', true);
    end if;
    raise exception 'already_registered' using errcode = 'P0001';
  end if;

  insert into public.customers(
    card_code, full_name, email, doc_number, birth_month, birth_day,
    marketing_opt_in, data_consent_at, consent_version
  ) values (
    public._new_card_code(), trim(p_full_name), v_email, v_doc,
    nullif(p_birth_month, 0), nullif(p_birth_day, 0),
    coalesce(p_marketing_opt_in, false), now(), coalesce(p_consent_version, 'v1')
  ) returning * into c;

  return json_build_object('token', c.token, 'recovered', false);
end $$;

create or replace function public.get_card(p_token uuid)
returns json language plpgsql stable security definer set search_path = '' as $$
declare c public.customers;
begin
  select * into c from public.customers where token = p_token;
  if c.id is null then
    raise exception 'card_not_found' using errcode = 'P0001';
  end if;
  return public._card_json(c);
end $$;

create or replace function public.submit_suggestion(p_token uuid, p_message text)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  insert into public.suggestions(customer_id, message)
  values ((select id from public.customers where token = p_token), trim(p_message));
end $$;

-- ---------- cashier RPCs ----------

create or replace function public.staff_verify_pin(p_pin text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare v text := public._check_pin(p_pin);
begin
  if v <> 'ok' then return json_build_object('error', v); end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.staff_lookup(p_pin text, p_code text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare v text := public._check_pin(p_pin);
begin
  if v <> 'ok' then return json_build_object('error', v); end if;
  return public._card_json(public._find_customer(p_code));
end $$;

create or replace function public.staff_add_stamp(p_pin text, p_code text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  c public.customers;
  v text := public._check_pin(p_pin);
begin
  if v <> 'ok' then return json_build_object('error', v); end if;
  c := public._find_customer(p_code);
  -- Guard against an accidental double scan of the same purchase.
  if exists (select 1 from public.stamp_events
              where customer_id = c.id and kind = 'stamp'
                and created_at > now() - interval '20 seconds') then
    raise exception 'too_soon' using errcode = 'P0001';
  end if;
  insert into public.stamp_events(customer_id, kind) values (c.id, 'stamp');
  return public._card_json(c);
end $$;

create or replace function public.staff_redeem(p_pin text, p_code text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  c public.customers;
  card json;
  v text := public._check_pin(p_pin);
begin
  if v <> 'ok' then return json_build_object('error', v); end if;
  c := public._find_customer(p_code);
  card := public._card_json(c);
  if (card->>'balance')::int < (card->>'goal')::int then
    raise exception 'not_enough_stamps' using errcode = 'P0001';
  end if;
  insert into public.stamp_events(customer_id, kind) values (c.id, 'redeem');
  return public._card_json(c);
end $$;

revoke all on function public.register_customer(text, text, text, int, int, boolean, boolean, text) from public;
revoke all on function public.get_card(uuid) from public;
revoke all on function public.submit_suggestion(uuid, text) from public;
revoke all on function public.staff_verify_pin(text) from public;
revoke all on function public.staff_lookup(text, text) from public;
revoke all on function public.staff_add_stamp(text, text) from public;
revoke all on function public.staff_redeem(text, text) from public;

grant execute on function public.register_customer(text, text, text, int, int, boolean, boolean, text) to anon;
grant execute on function public.get_card(uuid) to anon;
grant execute on function public.submit_suggestion(uuid, text) to anon;
grant execute on function public.staff_verify_pin(text) to anon;
grant execute on function public.staff_lookup(text, text) to anon;
grant execute on function public.staff_add_stamp(text, text) to anon;
grant execute on function public.staff_redeem(text, text) to anon;
