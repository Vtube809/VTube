-- VTube Three-Portal Platform Migration (Public App + Creator Dashboard + Admin Dashboard)
-- All data, toggles, approvals, appeals, and audit logs are real PostgreSQL state.
-- Default safety state at launch: monetization OFF, cash conversion OFF, ads OFF.

-- 1) Platform settings seeds (idempotent)
insert into public.app_settings (key, value) values
  ('monetization', '{"enabled": false}'::jsonb),
  ('registration', '{"enabled": true}'::jsonb),
  ('ai_policy', '{"label_required": true, "auto_flag_enabled": true}'::jsonb),
  ('coin_settings', '{"cash_conversion_enabled": false, "min_gift_coins": 10}'::jsonb)
on conflict (key) do nothing;

-- Expand public-readable safe settings keys
drop policy if exists "app settings public read" on public.app_settings;
create policy "app settings public read" on public.app_settings
  for select using (
    key in (
      'ads_enabled',
      'maintenance_mode',
      'upload_limit',
      'auto_delete_retention',
      'monetization',
      'registration',
      'ai_policy',
      'coin_settings'
    )
    or public.is_admin()
  );

-- 2) Immutable Admin Activity Audit Logs
create table if not exists public.admin_activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_type text,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists admin_activity_logs_created_idx on public.admin_activity_logs(created_at desc);

alter table public.admin_activity_logs enable row level security;
drop policy if exists "admin reads activity logs" on public.admin_activity_logs;
create policy "admin reads activity logs" on public.admin_activity_logs
  for select to authenticated using (public.is_admin());
grant select on public.admin_activity_logs to authenticated;
revoke insert, update, delete on public.admin_activity_logs from anon, authenticated;

-- 3) Creator Video Appeals
create table if not exists public.video_appeals (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.videos(id) on delete cascade,
  creator_id uuid not null references public.profiles(id) on delete cascade,
  message text not null check (char_length(message) between 5 and 2000),
  status text not null default 'open' check (status in ('open','approved','rejected')),
  admin_notes text,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.video_appeals enable row level security;
drop policy if exists "creator reads own appeals" on public.video_appeals;
create policy "creator reads own appeals" on public.video_appeals
  for select to authenticated using (creator_id = auth.uid() or public.is_admin());
drop policy if exists "creator creates own appeal" on public.video_appeals;
create policy "creator creates own appeal" on public.video_appeals
  for insert to authenticated with check (creator_id = auth.uid());
grant select, insert on public.video_appeals to authenticated;

-- 4) Creator Notifications
create table if not exists public.creator_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  body text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists creator_notifications_user_idx on public.creator_notifications(user_id, created_at desc);
alter table public.creator_notifications enable row level security;
drop policy if exists "user reads own notifications" on public.creator_notifications;
create policy "user reads own notifications" on public.creator_notifications
  for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists "user marks own notification read" on public.creator_notifications;
create policy "user marks own notification read" on public.creator_notifications
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, update (is_read) on public.creator_notifications to authenticated;

-- Helper: write audit log
create or replace function public.log_admin_action(
  p_action text,
  p_target_type text default null,
  p_target_id text default null,
  p_details jsonb default '{}'::jsonb
)
returns void language plpgsql security definer set search_path = public
as $$
begin
  insert into public.admin_activity_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), p_action, p_target_type, p_target_id, coalesce(p_details, '{}'::jsonb));
end;
$$;

-- 5) Admin live KPI stats RPC
create or replace function public.admin_get_dashboard_stats()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  total_users bigint;
  total_creators bigint;
  total_videos bigint;
  total_views bigint;
  total_coins bigint;
  pending_videos bigint;
  flagged_videos bigint;
  pending_apps bigint;
  open_reports bigint;
  open_appeals bigint;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;

  select count(*) into total_users from public.profiles;
  select count(*) into total_creators from public.profiles where is_creator = true or creator_status = 'approved';
  select count(*) into total_videos from public.videos where status in ('published','processing');
  select coalesce(sum(total_views), 0) into total_views from public.videos where status = 'published';
  select coalesce(sum(balance), 0) into total_coins from public.coin_wallets;
  select count(*) into pending_videos from public.videos where moderation = 'pending' and status = 'processing';
  select count(*) into flagged_videos from public.videos where moderation = 'flagged';
  select count(*) into pending_apps from public.creator_applications where status in ('pending_verification','pending_review');
  select count(*) into open_reports from public.reports where status in ('open','reviewing');
  select count(*) into open_appeals from public.video_appeals where status = 'open';

  return jsonb_build_object(
    'total_users', total_users,
    'total_creators', total_creators,
    'total_videos', total_videos,
    'total_views', total_views,
    'total_coins', total_coins,
    'pending_videos', pending_videos,
    'flagged_videos', flagged_videos,
    'pending_applications', pending_apps,
    'open_reports', open_reports,
    'open_appeals', open_appeals
  );
end;
$$;

-- 6) Admin update any allowed platform setting (logged)
create or replace function public.admin_update_setting(p_key text, p_value jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;

  if p_key not in (
    'ads_enabled',
    'maintenance_mode',
    'upload_limit',
    'auto_delete_retention',
    'monetization',
    'registration',
    'ai_policy',
    'coin_settings'
  ) then
    raise exception 'INVALID_SETTING_KEY: %', p_key;
  end if;

  insert into public.app_settings (key, value, updated_by, updated_at)
  values (p_key, p_value, auth.uid(), now())
  on conflict (key) do update set
    value = excluded.value,
    updated_by = excluded.updated_by,
    updated_at = now();

  perform public.log_admin_action('setting_updated', 'app_settings', p_key, p_value);
  return jsonb_build_object('key', p_key, 'value', p_value);
end;
$$;

-- 7) Admin moderate video (approve / flag / reject) + optional download override
create or replace function public.admin_moderate_video(
  p_video_id uuid,
  p_decision text,
  p_reason text default null,
  p_download_override boolean default null
)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v record;
  next_status public.video_status;
  pub_at timestamptz;
  exp_at timestamptz;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;
  if p_decision not in ('approved','flagged','rejected') then
    raise exception 'INVALID_DECISION';
  end if;

  select * into v from public.videos where id = p_video_id for update;
  if not found then
    raise exception 'VIDEO_NOT_FOUND';
  end if;

  if p_decision = 'approved' then
    next_status := 'published';
    pub_at := coalesce(v.published_at, now());
    exp_at := pub_at + make_interval(days => public.retention_days_for_views(v.total_views));
  elsif p_decision = 'rejected' then
    next_status := 'rejected';
    pub_at := v.published_at;
    exp_at := v.expires_at;
  else
    next_status := 'processing';
    pub_at := v.published_at;
    exp_at := v.expires_at;
  end if;

  perform set_config('vtube.auto_publish', 'on', true);
  update public.videos
  set
    moderation = p_decision::public.moderation_status,
    status = next_status,
    published_at = pub_at,
    expires_at = exp_at,
    admin_download_override = coalesce(p_download_override, v.admin_download_override),
    updated_at = now()
  where id = v.id;
  perform set_config('vtube.auto_publish', 'off', true);

  insert into public.moderation_events (video_id, actor_id, source, decision, reason)
  values (v.id, auth.uid(), 'admin', p_decision, p_reason);

  insert into public.creator_notifications (user_id, title, body)
  values (
    v.creator_id,
    'Video moderation update: ' || p_decision,
    coalesce(nullif(trim(p_reason), ''), 'Your video status was updated to ' || p_decision || '.')
  );

  perform public.log_admin_action('video_moderated', 'video', v.id::text, jsonb_build_object('decision', p_decision, 'reason', p_reason));
  return jsonb_build_object('id', v.id, 'status', next_status, 'moderation', p_decision);
end;
$$;

-- 8) Admin review creator application
create or replace function public.admin_review_creator_application(
  p_app_id uuid,
  p_decision text,
  p_notes text default null
)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  app_row record;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;
  if p_decision not in ('approved','rejected','suspended') then
    raise exception 'INVALID_DECISION';
  end if;

  select * into app_row from public.creator_applications where id = p_app_id for update;
  if not found then
    raise exception 'APPLICATION_NOT_FOUND';
  end if;

  update public.creator_applications
  set
    status = p_decision::public.creator_status,
    admin_notes = left(coalesce(p_notes, ''), 1000),
    reviewed_by = auth.uid(),
    reviewed_at = now()
  where id = app_row.id;

  update public.profiles
  set
    is_creator = (p_decision = 'approved'),
    creator_status = p_decision::public.creator_status,
    updated_at = now()
  where id = app_row.user_id;

  insert into public.creator_notifications (user_id, title, body)
  values (
    app_row.user_id,
    'Creator application: ' || p_decision,
    coalesce(nullif(trim(p_notes), ''), 'Your creator application status is now ' || p_decision || '.')
  );

  perform public.log_admin_action('creator_application_reviewed', 'creator_application', app_row.id::text, jsonb_build_object('decision', p_decision));
  return jsonb_build_object('id', app_row.id, 'status', p_decision);
end;
$$;

-- 9) Admin update user role
create or replace function public.admin_set_user_role(p_user_id uuid, p_role public.app_role)
returns jsonb language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;

  update public.profiles
  set role = p_role, updated_at = now()
  where id = p_user_id;

  perform public.log_admin_action('user_role_changed', 'profile', p_user_id::text, jsonb_build_object('role', p_role));
  return jsonb_build_object('user_id', p_user_id, 'role', p_role);
end;
$$;

-- 10) Admin resolve report & update gift
create or replace function public.admin_resolve_report(p_report_id uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;
  if p_status not in ('reviewing','actioned','dismissed') then
    raise exception 'INVALID_STATUS';
  end if;

  update public.reports
  set status = p_status, reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_report_id;

  perform public.log_admin_action('report_resolved', 'report', p_report_id::text, jsonb_build_object('status', p_status));
  return jsonb_build_object('id', p_report_id, 'status', p_status);
end;
$$;

create or replace function public.admin_update_gift(p_gift_id uuid, p_is_active boolean, p_coin_price bigint)
returns jsonb language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY';
  end if;
  if coalesce(p_coin_price, 0) <= 0 then
    raise exception 'INVALID_PRICE';
  end if;

  update public.gifts
  set is_active = coalesce(p_is_active, is_active), coin_price = p_coin_price
  where id = p_gift_id;

  perform public.log_admin_action('gift_updated', 'gift', p_gift_id::text, jsonb_build_object('is_active', p_is_active, 'coin_price', p_coin_price));
  return jsonb_build_object('id', p_gift_id, 'is_active', p_is_active, 'coin_price', p_coin_price);
end;
$$;

-- 11) Creator self-delete video (excluded from Monthly/Lifetime views & eligibility!)
create or replace function public.creator_delete_own_video(p_video_id uuid, p_reason text default 'Deleted by creator')
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v record;
begin
  select * into v from public.videos where id = p_video_id for update;
  if not found then
    raise exception 'VIDEO_NOT_FOUND';
  end if;
  if v.creator_id <> auth.uid() and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  perform set_config('vtube.auto_publish', 'on', true);
  update public.videos
  set
    status = 'removed',
    deleted_by = auth.uid(),
    deleted_at = now(),
    deletion_reason = left(coalesce(nullif(trim(p_reason), ''), 'Deleted by creator'), 500),
    updated_at = now()
  where id = v.id;
  perform set_config('vtube.auto_publish', 'off', true);

  insert into public.video_deletion_history (
    video_id, creator_id, deleted_by, deletion_type, reason,
    caption_snapshot, views_at_deletion, views_count_for_metrics
  ) values (
    v.id, v.creator_id, auth.uid(), 'creator',
    left(coalesce(nullif(trim(p_reason), ''), 'Deleted by creator'), 500),
    v.caption, v.total_views, false
  );

  return jsonb_build_object('deleted', true, 'video_id', v.id);
end;
$$;

grant execute on function public.admin_get_dashboard_stats() to authenticated;
grant execute on function public.admin_update_setting(text, jsonb) to authenticated;
grant execute on function public.admin_moderate_video(uuid, text, text, boolean) to authenticated;
grant execute on function public.admin_review_creator_application(uuid, text, text) to authenticated;
grant execute on function public.admin_set_user_role(uuid, public.app_role) to authenticated;
grant execute on function public.admin_resolve_report(uuid, text) to authenticated;
grant execute on function public.admin_update_gift(uuid, boolean, bigint) to authenticated;
grant execute on function public.creator_delete_own_video(uuid, text) to authenticated;
