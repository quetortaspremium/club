-- Public, read-only club offer shown to visitors before they register.
create or replace function public.get_club_info()
returns json language sql stable security definer set search_path = '' as $$
  select json_build_object('goal', stamps_goal, 'reward', reward_text)
  from public.app_settings where id;
$$;

revoke all on function public.get_club_info() from public;
grant execute on function public.get_club_info() to anon;
