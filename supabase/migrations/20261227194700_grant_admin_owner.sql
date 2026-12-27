-- Grant admin role to the VTube owner profile (server-side migration, no secrets/passwords).
update public.profiles
set role = 'admin', updated_at = now()
where username = 'user_7cbf80027fdf';
