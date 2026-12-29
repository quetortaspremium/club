-- One PIN per staff member, stamp attribution and a daily stamp limit per customer.
-- Existing cashier RPC signatures are kept, so the published page keeps working.

create table public.staff_members (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 40),
  pin_hash text not null,
  is_owner boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.staff_members enable row level security;

-- The PIN in use until now becomes the owner's PIN.
insert into public.staff_members(name, pin_hash, is_owner)
select 'Administrador', staff_pin_hash, true from public.app_settings where id;

alter table public.app_settings
  add column daily_stamp_limit int not null default 2 check (daily_stamp_limit between 1 and 20);

alter table public.stamp_events add column staff_id uuid references public.staff_members(id);
create index stamp_events_created_idx on public.stamp_events(created_at desc);

-- ---------- internal helpers (not exposed) ----------

create or replace function public._auth_staff(p_pin text, out status text, out staff public.staff_members)
language plpgsql volatile security definer set search_path = '' as $$
-- status is 'ok', 'pin_invalid' or 'pin_locked'. It never raises, so the attempt row
-- is committed and the lockout counter works.
begin
  if (select count(*) from public.staff_attempts
       where not success and created_at > now() - interval '5 minutes') >= 5 then
    status := 'pin_locked';
    return;
  end if;
  select * into staff from public.staff_members m
   where m.active and m.pin_hash = extensions.crypt(coalesce(p_pin, ''), m.pin_hash)
   limit 1;
  insert into public.staff_attempts(success) values (staff.id is not null);
  status := case when staff.id is not null then 'ok' else 'pin_invalid' end;
end $$;

create or replace function public._new_staff_pin()
returns text language plpgsql volatile security definer set search_path = '' as $$
declare pin text;
begin
  loop
    pin := (10000000 + ('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint % 90000000)::text;
    exit when not exists (select 1 from public.staff_members where pin_hash = extensions.crypt(pin, pin_hash));
  end loop;
  return pin;
end $$;

create or replace function public._require_owner(p_staff public.staff_members)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(p_staff.is_owner, false) then
    raise exception 'owner_only' using errcode = 'P0001';
  end if;
end $$;

revoke all on function public._auth_staff(text) from public, anon, authenticated;
revoke all on function public._new_staff_pin() from public, anon, authenticated;
revoke all on function public._require_owner(public.staff_members) from public, anon, authenticated;

-- ---------- cashier RPCs ----------

create or replace function public.staff_verify_pin(p_pin text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a record;
begin
  select * into a from public._auth_staff(p_pin);
  if a.status <> 'ok' then return json_build_object('error', a.status); end if;
  return json_build_object('ok', true, 'name', (a.staff).name, 'is_owner', (a.staff).is_owner);
end $$;

create or replace function public.staff_lookup(p_pin text, p_code text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a record;
begin
  select * into a from public._auth_staff(p_pin);
  if a.status <> 'ok' then return json_build_object('error', a.status); end if;
  return public._card_json(public._find_customer(p_code));
end $$;

create or replace function public.staff_add_stamp(p_pin text, p_code text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  a record;
  c public.customers;
begin
  select * into a from public._auth_staff(p_pin);
  if a.status <> 'ok' then return json_build_object('error', a.status); end if;
  c := public._find_customer(p_code);
  perform 1 from public.customers where id = c.id for update; -- serialize simultaneous scans
  -- Guard against an accidental double scan of the same purchase.
  if exists (select 1 from public.stamp_events
              where customer_id = c.id and kind = 'stamp'
                and created_at > now() - interval '20 seconds') then
    raise exception 'too_soon' using errcode = 'P0001';
  end if;
  if (select count(*) from public.stamp_events
       where customer_id = c.id and kind = 'stamp'
         and (created_at at time zone 'America/Bogota')::date = (now() at time zone 'America/Bogota')::date)
     >= (select daily_stamp_limit from public.app_settings where id) then
    raise exception 'daily_limit' using errcode = 'P0001';
  end if;
  insert into public.stamp_events(customer_id, kind, staff_id) values (c.id, 'stamp', (a.staff).id);
  return public._card_json(c);
end $$;

create or replace function public.staff_redeem(p_pin text, p_code text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  a record;
  c public.customers;
  card json;
begin
  select * into a from public._auth_staff(p_pin);
  if a.status <> 'ok' then return json_build_object('error', a.status); end if;
  c := public._find_customer(p_code);
  perform 1 from public.customers where id = c.id for update; -- serialize simultaneous redeems
  card := public._card_json(c);
  if (card->>'balance')::int < (card->>'goal')::int then
    raise exception 'not_enough_stamps' using errcode = 'P0001';
  end if;
  insert into public.stamp_events(customer_id, kind, staff_id) values (c.id, 'redeem', (a.staff).id);
  return public._card_json(c);
end $$;

-- ---------- owner RPCs ----------

create or replace function public.owner_overview(p_pin text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a record;
begin
  select * into a from public._auth_staff(p_pin);
  if a.status <> 'ok' then return json_build_object('error', a.status); end if;
  perform public._require_owner(a.staff);
  return json_build_object(
    'staff', (
      select json_agg(json_build_object(
        'id', m.id, 'name', m.name, 'is_owner', m.is_owner, 'active', m.active,
        'stamps_today', (select count(*) from public.stamp_events e
           where e.staff_id = m.id and e.kind = 'stamp'
             and (e.created_at at time zone 'America/Bogota')::date = (now() at time zone 'America/Bogota')::date)
      ) order by m.is_owner desc, m.active desc, m.name)
      from public.staff_members m),
    'events', (
      select coalesce(json_agg(r order by r.created_at desc), '[]'::json) from (
        select e.created_at, e.kind, coalesce(m.name, 'Sin registro') as staff,
               split_part(c.full_name, ' ', 1) as customer, c.card_code
        from public.stamp_events e
        join public.customers c on c.id = e.customer_id
        left join public.staff_members m on m.id = e.staff_id
        order by e.created_at desc limit 50) r));
end $$;

create or replace function public.owner_add_staff(p_pin text, p_name text)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  a record;
  new_pin text;
begin
  select * into a from public._auth_staff(p_pin);
  if a.status <> 'ok' then return json_build_object('error', a.status); end if;
  perform public._require_owner(a.staff);
  new_pin := public._new_staff_pin();
  insert into public.staff_members(name, pin_hash)
  values (trim(p_name), extensions.crypt(new_pin, extensions.gen_salt('bf')));
  return json_build_object('name', trim(p_name), 'new_pin', new_pin);
end $$;

create or replace function public.owner_reset_pin(p_pin text, p_staff_id uuid)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  a record;
  new_pin text;
  v_name text;
begin
  select * into a from public._auth_staff(p_pin);
  if a.status <> 'ok' then return json_build_object('error', a.status); end if;
  perform public._require_owner(a.staff);
  new_pin := public._new_staff_pin();
  update public.staff_members set pin_hash = extensions.crypt(new_pin, extensions.gen_salt('bf'))
   where id = p_staff_id returning name into v_name;
  if v_name is null then raise exception 'staff_not_found' using errcode = 'P0001'; end if;
  return json_build_object('name', v_name, 'new_pin', new_pin);
end $$;

create or replace function public.owner_set_staff_active(p_pin text, p_staff_id uuid, p_active boolean)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare a record;
begin
  select * into a from public._auth_staff(p_pin);
  if a.status <> 'ok' then return json_build_object('error', a.status); end if;
  perform public._require_owner(a.staff);
  update public.staff_members set active = p_active where id = p_staff_id and not is_owner;
  if not found then raise exception 'staff_not_found' using errcode = 'P0001'; end if;
  return json_build_object('ok', true);
end $$;

revoke all on function public.owner_overview(text) from public;
revoke all on function public.owner_add_staff(text, text) from public;
revoke all on function public.owner_reset_pin(text, uuid) from public;
revoke all on function public.owner_set_staff_active(text, uuid, boolean) from public;
grant execute on function public.owner_overview(text) to anon;
grant execute on function public.owner_add_staff(text, text) to anon;
grant execute on function public.owner_reset_pin(text, uuid) to anon;
grant execute on function public.owner_set_staff_active(text, uuid, boolean) to anon;

-- The shared PIN is no longer used.
drop function public._check_pin(text);
alter table public.app_settings drop column staff_pin_hash;
