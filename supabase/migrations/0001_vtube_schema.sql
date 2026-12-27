-- VTube full Supabase PostgreSQL schema (hardened RLS + triggers)
-- Run in Supabase Dashboard -> SQL Editor (Mumbai ap-south-1 recommended).
-- Safe for a fresh project. Never expose the service_role key in browser code or GitHub.

create extension if not exists pgcrypto;

do $$ begin
  create type public.app_role as enum ('user','moderator','admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.video_status as enum ('processing','published','rejected','removed','expired');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.moderation_status as enum ('pending','approved','flagged','rejected');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.creator_status as enum ('not_eligible','eligible','pending_verification','pending_review','approved','rejected','suspended');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.coin_entry_type as enum ('purchase','gift_sent','gift_received','admin_adjustment','refund');
exception when duplicate_object then null; end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (char_length(username) between 3 and 24),
  display_name text not null default 'VTube Member',
  avatar_path text,
  bio text not null default '' check (char_length(bio) <= 500),
  role public.app_role not null default 'user',
  is_creator boolean not null default false,
  creator_status public.creator_status not null default 'not_eligible',
  ai_label_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  is_private boolean not null default false,
  allow_comments boolean not null default true,
  allow_messages boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);
create index if not exists follows_following_idx on public.follows(following_id);

create table if not exists public.videos (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  storage_path text not null,
  thumbnail_path text,
  caption text not null default '' check (char_length(caption) <= 1000),
  category text not null default 'entertainment',
  duration_seconds numeric(5,2) not null check (duration_seconds between 10 and 30),
  status public.video_status not null default 'processing',
  moderation public.moderation_status not null default 'pending',
  is_ai_generated boolean not null default false,
  ai_label text,
  allow_download boolean not null default false,
  allow_comments boolean not null default true,
  admin_download_override boolean,
  total_views bigint not null default 0 check (total_views >= 0),
  valid_views bigint not null default 0 check (valid_views >= 0),
  like_count bigint not null default 0 check (like_count >= 0),
  comment_count bigint not null default 0 check (comment_count >= 0),
  published_at timestamptz,
  expires_at timestamptz,
  deleted_by uuid references public.profiles(id),
  deleted_at timestamptz,
  deletion_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists videos_feed_idx on public.videos(status, published_at desc);
create index if not exists videos_trending_idx on public.videos(status, valid_views desc, like_count desc);
create index if not exists videos_creator_idx on public.videos(creator_id, created_at desc);
create index if not exists videos_expiry_idx on public.videos(expires_at) where status = 'published';

create table if not exists public.video_likes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  video_id uuid not null references public.videos(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, video_id)
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.videos(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  parent_id uuid references public.comments(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists comments_video_idx on public.comments(video_id, created_at desc);

create table if not exists public.video_saves (
  user_id uuid not null references public.profiles(id) on delete cascade,
  video_id uuid not null references public.videos(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, video_id)
);

create table if not exists public.video_views (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.videos(id) on delete cascade,
  viewer_id uuid references public.profiles(id) on delete set null,
  watch_seconds numeric(8,2) not null default 0,
  is_valid boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists video_views_video_date_idx on public.video_views(video_id, created_at desc);
create index if not exists video_views_valid_date_idx on public.video_views(created_at desc) where is_valid;

create table if not exists public.creator_metrics_daily (
  creator_id uuid not null references public.profiles(id) on delete cascade,
  metric_date date not null,
  valid_views bigint not null default 0,
  watch_seconds numeric(14,2) not null default 0,
  follower_count bigint not null default 0,
  primary key (creator_id, metric_date)
);

create table if not exists public.creator_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  status public.creator_status not null default 'pending_verification',
  followers_30d bigint not null default 0,
  valid_views_30d bigint not null default 0,
  watch_hours_30d numeric(12,2) not null default 0,
  id_verification_storage_path text,
  admin_notes text,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles(id) on delete set null,
  video_id uuid references public.videos(id) on delete cascade,
  comment_id uuid references public.comments(id) on delete cascade,
  reason text not null,
  details text,
  status text not null default 'open' check (status in ('open','reviewing','actioned','dismissed')),
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check (video_id is not null or comment_id is not null)
);

create table if not exists public.moderation_events (
  id uuid primary key default gen_random_uuid(),
  video_id uuid references public.videos(id) on delete set null,
  actor_id uuid references public.profiles(id) on delete set null,
  source text not null check (source in ('ai','user_report','admin','system')),
  decision text not null,
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.coin_wallets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  balance bigint not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.coin_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  entry_type public.coin_entry_type not null,
  amount bigint not null check (amount > 0),
  related_user_id uuid references public.profiles(id),
  video_id uuid references public.videos(id) on delete set null,
  idempotency_key text unique,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists coin_ledger_user_date_idx on public.coin_ledger(user_id, created_at desc);

create table if not exists public.gifts (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  image_path text,
  coin_price bigint not null check (coin_price > 0),
  is_active boolean not null default true,
  sort_order int not null default 0
);

create table if not exists public.gift_transactions (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id),
  receiver_id uuid not null references public.profiles(id),
  video_id uuid references public.videos(id) on delete set null,
  gift_id uuid not null references public.gifts(id),
  quantity int not null default 1 check (quantity between 1 and 100),
  coins_spent bigint not null check (coins_spent > 0),
  idempotency_key text unique,
  created_at timestamptz not null default now()
);

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);

create table if not exists public.video_deletion_history (
  id uuid primary key default gen_random_uuid(),
  video_id uuid,
  creator_id uuid references public.profiles(id) on delete set null,
  deleted_by uuid references public.profiles(id) on delete set null,
  deletion_type text not null check (deletion_type in ('creator','admin','automatic')),
  reason text,
  views_at_deletion bigint not null default 0,
  views_count_for_metrics boolean not null default true,
  created_at timestamptz not null default now()
);

-- Helper role functions
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin') $$;

create or replace function public.is_moderator_or_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.profiles where id = auth.uid() and role in ('moderator','admin')) $$;

-- Auto-create profile, settings, and coin wallet on signup
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
declare uname text;
begin
  uname := 'user_' || substr(replace(new.id::text,'-',''),1,12);
  insert into public.profiles(id, username, display_name)
  values(new.id, uname, coalesce(new.raw_user_meta_data->>'display_name','VTube Member'))
  on conflict (id) do nothing;
  insert into public.user_settings(user_id) values(new.id) on conflict do nothing;
  insert into public.coin_wallets(user_id) values(new.id) on conflict do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

-- Security trigger: block non-admins from escalating role or creator verification status
create or replace function public.protect_profile_privileged_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.role := old.role;
    new.is_creator := old.is_creator;
    new.creator_status := old.creator_status;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists trg_protect_profile_fields on public.profiles;
create trigger trg_protect_profile_fields before update on public.profiles
for each row execute procedure public.protect_profile_privileged_fields();

-- Security trigger: enforce 3 videos/day upload cap per user (UTC day)
create or replace function public.enforce_daily_upload_limit()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  daily_max int := 3;
  today_count int;
begin
  select coalesce((value->>'daily_max')::int, 3) into daily_max
  from public.app_settings where key = 'upload_limit';

  select count(*)::int into today_count
  from public.videos
  where creator_id = new.creator_id
    and created_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';

  if today_count >= daily_max then
    raise exception 'DAILY_UPLOAD_LIMIT_REACHED: max % videos per day', daily_max;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_enforce_daily_upload_limit on public.videos;
create trigger trg_enforce_daily_upload_limit before insert on public.videos
for each row execute procedure public.enforce_daily_upload_limit();

-- Security trigger: block creators from tampering with server-controlled video fields
create or replace function public.protect_video_privileged_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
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
drop trigger if exists trg_protect_video_fields on public.videos;
create trigger trg_protect_video_fields before update on public.videos
for each row execute procedure public.protect_video_privileged_fields();

-- Keep like_count and comment_count consistent server-side
create or replace function public.sync_video_like_count()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.videos set like_count = like_count + 1 where id = new.video_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.videos set like_count = greatest(0, like_count - 1) where id = old.video_id;
    return old;
  end if;
  return null;
end;
$$;
drop trigger if exists trg_sync_video_like_count on public.video_likes;
create trigger trg_sync_video_like_count after insert or delete on public.video_likes
for each row execute procedure public.sync_video_like_count();

create or replace function public.sync_video_comment_count()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.videos set comment_count = comment_count + 1 where id = new.video_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.videos set comment_count = greatest(0, comment_count - 1) where id = old.video_id;
    return old;
  end if;
  return null;
end;
$$;
drop trigger if exists trg_sync_video_comment_count on public.comments;
create trigger trg_sync_video_comment_count after insert or delete on public.comments
for each row execute procedure public.sync_video_comment_count();

-- Row Level Security (RLS)
alter table public.profiles enable row level security;
alter table public.user_settings enable row level security;
alter table public.follows enable row level security;
alter table public.videos enable row level security;
alter table public.video_likes enable row level security;
alter table public.comments enable row level security;
alter table public.video_saves enable row level security;
alter table public.video_views enable row level security;
alter table public.creator_metrics_daily enable row level security;
alter table public.creator_applications enable row level security;
alter table public.reports enable row level security;
alter table public.moderation_events enable row level security;
alter table public.coin_wallets enable row level security;
alter table public.coin_ledger enable row level security;
alter table public.gifts enable row level security;
alter table public.gift_transactions enable row level security;
alter table public.app_settings enable row level security;
alter table public.video_deletion_history enable row level security;

drop policy if exists "profiles are viewable" on public.profiles;
create policy "profiles are viewable" on public.profiles for select using (true);
drop policy if exists "users update own profile" on public.profiles;
create policy "users update own profile" on public.profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "settings own read" on public.user_settings;
create policy "settings own read" on public.user_settings for select to authenticated using (auth.uid() = user_id);
drop policy if exists "settings own update" on public.user_settings;
create policy "settings own update" on public.user_settings for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "follows readable" on public.follows;
create policy "follows readable" on public.follows for select using (true);
drop policy if exists "follow as self" on public.follows;
create policy "follow as self" on public.follows for insert to authenticated with check (auth.uid() = follower_id);
drop policy if exists "unfollow as self" on public.follows;
create policy "unfollow as self" on public.follows for delete to authenticated using (auth.uid() = follower_id);

drop policy if exists "published videos readable" on public.videos;
create policy "published videos readable" on public.videos for select using (status = 'published' or creator_id = auth.uid() or public.is_moderator_or_admin());
drop policy if exists "creator inserts own video metadata" on public.videos;
create policy "creator inserts own video metadata" on public.videos for insert to authenticated with check (creator_id = auth.uid() and status = 'processing' and moderation = 'pending');
drop policy if exists "creator updates own video metadata" on public.videos;
create policy "creator updates own video metadata" on public.videos for update to authenticated using (creator_id = auth.uid()) with check (creator_id = auth.uid());

drop policy if exists "likes readable" on public.video_likes;
create policy "likes readable" on public.video_likes for select using (true);
drop policy if exists "like as self" on public.video_likes;
create policy "like as self" on public.video_likes for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "unlike as self" on public.video_likes;
create policy "unlike as self" on public.video_likes for delete to authenticated using (user_id = auth.uid());

drop policy if exists "visible comments readable" on public.comments;
create policy "visible comments readable" on public.comments for select using (not is_hidden or user_id = auth.uid() or public.is_moderator_or_admin());
drop policy if exists "comment as self" on public.comments;
create policy "comment as self" on public.comments for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "edit own comment" on public.comments;
create policy "edit own comment" on public.comments for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "delete own comment or admin" on public.comments;
create policy "delete own comment or admin" on public.comments for delete to authenticated using (user_id = auth.uid() or public.is_moderator_or_admin());

drop policy if exists "saves private" on public.video_saves;
create policy "saves private" on public.video_saves for select to authenticated using (user_id = auth.uid());
drop policy if exists "save own" on public.video_saves;
create policy "save own" on public.video_saves for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "unsave own" on public.video_saves;
create policy "unsave own" on public.video_saves for delete to authenticated using (user_id = auth.uid());

drop policy if exists "views not client-readable" on public.video_views;
create policy "views not client-readable" on public.video_views for select to authenticated using (viewer_id = auth.uid() or public.is_admin());
drop policy if exists "views insert disabled for clients" on public.video_views;
create policy "views insert disabled for clients" on public.video_views for insert with check (false);

drop policy if exists "metrics creator read" on public.creator_metrics_daily;
create policy "metrics creator read" on public.creator_metrics_daily for select to authenticated using (creator_id = auth.uid() or public.is_admin());

drop policy if exists "creator applications own read" on public.creator_applications;
create policy "creator applications own read" on public.creator_applications for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists "creator applies as self" on public.creator_applications;
create policy "creator applies as self" on public.creator_applications for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "reports own create/read" on public.reports;
create policy "reports own create/read" on public.reports for select to authenticated using (reporter_id = auth.uid() or public.is_moderator_or_admin());
drop policy if exists "reports submit" on public.reports;
create policy "reports submit" on public.reports for insert to authenticated with check (reporter_id = auth.uid());

drop policy if exists "moderation admin read" on public.moderation_events;
create policy "moderation admin read" on public.moderation_events for select to authenticated using (public.is_moderator_or_admin());

drop policy if exists "wallet own read" on public.coin_wallets;
create policy "wallet own read" on public.coin_wallets for select to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists "ledger own read" on public.coin_ledger;
create policy "ledger own read" on public.coin_ledger for select to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists "gifts active readable" on public.gifts;
create policy "gifts active readable" on public.gifts for select using (is_active = true or public.is_admin());

drop policy if exists "gift transactions participants read" on public.gift_transactions;
create policy "gift transactions participants read" on public.gift_transactions for select to authenticated using (sender_id = auth.uid() or receiver_id = auth.uid() or public.is_admin());

drop policy if exists "app settings public read" on public.app_settings;
create policy "app settings public read" on public.app_settings for select using (key in ('ads_enabled','maintenance_mode','upload_limit') or public.is_admin());

drop policy if exists "deletion history creator/admin read" on public.video_deletion_history;
create policy "deletion history creator/admin read" on public.video_deletion_history for select to authenticated using (creator_id = auth.uid() or public.is_admin());

-- Seeds (idempotent)
insert into public.app_settings (key, value) values
  ('ads_enabled', '{"enabled": false, "publisher_id": "", "placements": {"feed": "", "banner": ""}}'::jsonb),
  ('upload_limit', '{"daily_max": 3, "min_duration_sec": 10, "max_duration_sec": 30, "max_file_bytes": 52428800}'::jsonb),
  ('maintenance_mode', '{"enabled": false, "message": ""}'::jsonb)
on conflict (key) do nothing;

insert into public.gifts (slug, name, coin_price, is_active, sort_order) values
  ('rose', 'Rose', 10, true, 1),
  ('sparkle', 'Sparkle', 25, true, 2),
  ('crown', 'Crown', 100, true, 3),
  ('trophy', 'Trophy', 250, true, 4)
on conflict (slug) do nothing;

-- Storage setup (in Supabase Dashboard -> Storage):
-- Create bucket "vtube-videos" (Public for initial MVP playback, or Private with signed URLs).
-- Recommended policies on storage.objects:
--   SELECT: bucket_id = 'vtube-videos'
--   INSERT (authenticated): bucket_id = 'vtube-videos' and (storage.foldername(name))[1] = auth.uid()::text
--   DELETE (authenticated): bucket_id = 'vtube-videos' and (storage.foldername(name))[1] = auth.uid()::text
