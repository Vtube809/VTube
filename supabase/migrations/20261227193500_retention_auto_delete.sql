-- VTube automatic video retention by views + Admin ON/OFF toggle + immutable deletion history
-- Tiers:
--   0 - 99 views         -> 7 days
--   100 - 999 views      -> 12 days
--   1,000 - 99,999 views -> 18 days
--   100,000+ views       -> 30 days (including 1L-10L and 10L+)

-- 1) Admin ON/OFF setting for auto-delete retention
insert into public.app_settings (key, value)
values ('auto_delete_retention', '{"enabled": true}'::jsonb)
on conflict (key) do nothing;

-- 2) Snapshot caption in deletion history so creators & admins always know which video was removed
alter table public.video_deletion_history
  add column if not exists caption_snapshot text;

-- 3) Helper function: retention days from view count
create or replace function public.retention_days_for_views(p_views bigint)
returns int language sql immutable
as $$
  select case
    when coalesce(p_views, 0) >= 100000 then 30
    when coalesce(p_views, 0) >= 1000 then 18
    when coalesce(p_views, 0) >= 100 then 12
    else 7
  end;
$$;

-- 4) Automatically recalculate expires_at whenever published_at or total_views changes
create or replace function public.sync_video_expires_at()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  base_ts timestamptz;
  computed_exp timestamptz;
begin
  if new.status = 'published' then
    base_ts := coalesce(new.published_at, now());
    computed_exp := base_ts + make_interval(days => public.retention_days_for_views(new.total_views));
    if new.expires_at is null or computed_exp > new.expires_at then
      new.expires_at := computed_exp;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sync_video_expires_at on public.videos;
create trigger trg_sync_video_expires_at
before insert or update of total_views, published_at, status on public.videos
for each row execute procedure public.sync_video_expires_at();

-- Backfill expires_at for any currently published videos missing it
update public.videos
set expires_at = coalesce(published_at, created_at, now()) + make_interval(days => public.retention_days_for_views(total_views))
where status = 'published' and expires_at is null;

-- 5) Admin-only RPC: toggle Auto Delete ON/OFF
create or replace function public.admin_set_auto_delete(p_enabled boolean)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  result_val jsonb;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;

  result_val := jsonb_build_object('enabled', coalesce(p_enabled, false));
  insert into public.app_settings (key, value, updated_by, updated_at)
  values ('auto_delete_retention', result_val, auth.uid(), now())
  on conflict (key) do update set
    value = excluded.value,
    updated_by = excluded.updated_by,
    updated_at = now();

  return result_val;
end;
$$;

-- 6) Admin-only RPC: remove a video & permanently archive the deletion record (excluded from Monthly/Lifetime views)
create or replace function public.admin_delete_video(p_video_id uuid, p_reason text default 'Removed by admin')
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v record;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;

  select * into v from public.videos where id = p_video_id for update;
  if not found then
    raise exception 'VIDEO_NOT_FOUND';
  end if;

  perform set_config('vtube.auto_publish', 'on', true);
  update public.videos
  set
    status = 'removed',
    deleted_by = auth.uid(),
    deleted_at = now(),
    deletion_reason = left(coalesce(nullif(trim(p_reason), ''), 'Removed by admin'), 500),
    updated_at = now()
  where id = v.id;
  perform set_config('vtube.auto_publish', 'off', true);

  insert into public.video_deletion_history (
    video_id, creator_id, deleted_by, deletion_type, reason,
    caption_snapshot, views_at_deletion, views_count_for_metrics
  ) values (
    v.id, v.creator_id, auth.uid(), 'admin',
    left(coalesce(nullif(trim(p_reason), ''), 'Removed by admin'), 500),
    v.caption, v.total_views, false
  );

  return jsonb_build_object('deleted', true, 'video_id', v.id, 'views_at_deletion', v.total_views);
end;
$$;

-- 7) Retention runner RPC (safe for pg_cron or admin trigger): expires overdue published videos when ON
create or replace function public.run_video_retention()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  enabled boolean := true;
  v record;
  expired_count int := 0;
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;

  select coalesce((value->>'enabled')::boolean, true) into enabled
  from public.app_settings
  where key = 'auto_delete_retention';

  if not enabled then
    return jsonb_build_object('enabled', false, 'expired_count', 0);
  end if;

  perform set_config('vtube.auto_publish', 'on', true);
  for v in
    select id, creator_id, caption, total_views
    from public.videos
    where status = 'published'
      and expires_at is not null
      and expires_at <= now()
    for update skip locked
    limit 200
  loop
    update public.videos
    set
      status = 'expired',
      deleted_at = now(),
      deletion_reason = 'retention_expired',
      updated_at = now()
    where id = v.id;

    insert into public.video_deletion_history (
      video_id, creator_id, deleted_by, deletion_type, reason,
      caption_snapshot, views_at_deletion, views_count_for_metrics
    ) values (
      v.id, v.creator_id, null, 'automatic', 'retention_expired',
      v.caption, v.total_views, false
    );

    expired_count := expired_count + 1;
  end loop;
  perform set_config('vtube.auto_publish', 'off', true);

  return jsonb_build_object('enabled', true, 'expired_count', expired_count);
end;
$$;

-- 8) Creator deletion history & public app_settings grants
-- Ensure auto_delete_retention setting is readable by admins/app (already filtered by RLS)
drop policy if exists "app settings public read" on public.app_settings;
create policy "app settings public read" on public.app_settings
  for select using (key in ('ads_enabled','maintenance_mode','upload_limit','auto_delete_retention') or public.is_admin());

-- Ensure no client DELETE/UPDATE on video_deletion_history (admin records remain immutable)
revoke insert, update, delete on public.video_deletion_history from anon, authenticated;

-- Allow authenticated callers to invoke RPCs (internal checks enforce is_admin())
grant execute on function public.retention_days_for_views(bigint) to anon, authenticated;
grant execute on function public.admin_set_auto_delete(boolean) to authenticated;
grant execute on function public.admin_delete_video(uuid, text) to authenticated;
grant execute on function public.run_video_retention() to authenticated;
