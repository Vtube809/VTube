-- Publish existing pending videos uploaded during MVP setup
-- and add a toggleable app_settings flag ('auto_publish_uploads') for future uploads.
-- Set enabled = false in app_settings whenever you want strict manual pre-moderation.

insert into public.app_settings (key, value)
values ('auto_publish_uploads', '{"enabled": true}'::jsonb)
on conflict (key) do update set value = '{"enabled": true}'::jsonb, updated_at = now();

-- Allow trusted transaction-local trigger context (vtube.auto_publish = 'on')
-- while still blocking clients from tampering with privileged video fields.
create or replace function public.protect_video_privileged_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if current_setting('vtube.auto_publish', true) = 'on' then
    new.updated_at := now();
    return new;
  end if;

  if auth.uid() is not null and not public.is_moderator_or_admin() then
    new.status := old.status;
    new.moderation := old.moderation;
    new.admin_download_override := old.admin_download_override;
    new.total_views := old.total_views;
    new.valid_views := old.valid_views;
    new.like_count := old.like_count;
    new.comment_count := old.comment_count;
    new.published_at := old.published_at;
    new.expires_at := old.expires_at;
    new.deleted_by := old.deleted_by;
    new.deleted_at := old.deleted_at;
    new.deletion_reason := old.deletion_reason;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

update public.videos
set
  status = 'published',
  moderation = 'approved',
  published_at = coalesce(published_at, now()),
  expires_at = coalesce(expires_at, now() + interval '7 days'),
  updated_at = now()
where status = 'processing' and moderation = 'pending';

create or replace function public.auto_publish_video_if_enabled()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  enabled boolean := false;
begin
  select coalesce((value->>'enabled')::boolean, false) into enabled
  from public.app_settings
  where key = 'auto_publish_uploads';

  if enabled and new.status = 'processing' and new.moderation = 'pending' then
    perform set_config('vtube.auto_publish', 'on', true);
    update public.videos
    set
      status = 'published',
      moderation = 'approved',
      published_at = now(),
      expires_at = now() + interval '7 days',
      updated_at = now()
    where id = new.id;
    perform set_config('vtube.auto_publish', 'off', true);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_auto_publish_video on public.videos;
create trigger trg_auto_publish_video
after insert on public.videos
for each row execute procedure public.auto_publish_video_if_enabled();
