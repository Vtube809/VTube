-- Backfill profiles, user_settings, and coin_wallets for any auth.users
-- created before the on_auth_user_created trigger was installed.

insert into public.profiles (id, username, display_name)
select
  u.id,
  'user_' || substr(replace(u.id::text, '-', ''), 1, 12),
  coalesce(u.raw_user_meta_data->>'display_name', split_part(coalesce(u.email, 'VTube Member'), '@', 1), 'VTube Member')
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
on conflict (id) do nothing;

insert into public.user_settings (user_id)
select p.id
from public.profiles p
left join public.user_settings s on s.user_id = p.id
where s.user_id is null
on conflict (user_id) do nothing;

insert into public.coin_wallets (user_id)
select p.id
from public.profiles p
left join public.coin_wallets w on w.user_id = p.id
where w.user_id is null
on conflict (user_id) do nothing;

-- Ensure trigger stays attached for all future signups
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();
