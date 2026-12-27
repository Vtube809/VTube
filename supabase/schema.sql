-- VTube MVP schema for Supabase (PostgreSQL)
-- Apply in Supabase SQL Editor. Never expose service_role keys in the browser.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique,
  display_name text not null default 'VTube Member',
  avatar_url text,
  bio text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.videos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  description text not null default '',
  storage_path text not null,
  duration_seconds numeric(5,2) not null check (duration_seconds between 10 and 30),
  ai_generated boolean not null default false,
  allow_download boolean not null default false,
  visibility text not null default 'public' check (visibility in ('public','private')),
  created_at timestamptz not null default now()
);

create table if not exists public.follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);

create table if not exists public.video_likes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  video_id uuid not null references public.videos(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, video_id)
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  video_id uuid not null references public.videos(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index if not exists videos_created_at_idx on public.videos(created_at desc);
create index if not exists videos_user_id_idx on public.videos(user_id);
create index if not exists comments_video_created_idx on public.comments(video_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.videos enable row level security;
alter table public.follows enable row level security;
alter table public.video_likes enable row level security;
alter table public.comments enable row level security;

drop policy if exists "Profiles are readable" on public.profiles;
create policy "Profiles are readable" on public.profiles for select using (true);
drop policy if exists "Users create own profile" on public.profiles;
create policy "Users create own profile" on public.profiles for insert to authenticated with check (auth.uid() = id);
drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile" on public.profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "Public videos readable" on public.videos;
create policy "Public videos readable" on public.videos for select using (visibility = 'public' or auth.uid() = user_id);
drop policy if exists "Users upload own videos" on public.videos;
create policy "Users upload own videos" on public.videos for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users update own videos" on public.videos;
create policy "Users update own videos" on public.videos for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users delete own videos" on public.videos;
create policy "Users delete own videos" on public.videos for delete to authenticated using (auth.uid() = user_id);

drop policy if exists "Follows readable" on public.follows;
create policy "Follows readable" on public.follows for select using (true);
drop policy if exists "Follow as self" on public.follows;
create policy "Follow as self" on public.follows for insert to authenticated with check (auth.uid() = follower_id);
drop policy if exists "Unfollow as self" on public.follows;
create policy "Unfollow as self" on public.follows for delete to authenticated using (auth.uid() = follower_id);

drop policy if exists "Likes readable" on public.video_likes;
create policy "Likes readable" on public.video_likes for select using (true);
drop policy if exists "Like as self" on public.video_likes;
create policy "Like as self" on public.video_likes for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Unlike as self" on public.video_likes;
create policy "Unlike as self" on public.video_likes for delete to authenticated using (auth.uid() = user_id);

drop policy if exists "Comments readable" on public.comments;
create policy "Comments readable" on public.comments for select using (true);
drop policy if exists "Comment as self" on public.comments;
create policy "Comment as self" on public.comments for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Delete own comments" on public.comments;
create policy "Delete own comments" on public.comments for delete to authenticated using (auth.uid() = user_id);

-- Create a profile row automatically whenever a new Auth user signs up.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'username', 'user_' || substr(new.id::text, 1, 8)),
    coalesce(new.raw_user_meta_data->>'display_name', 'VTube Member')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- Storage: create a PUBLIC bucket named "vtube-videos" in Storage UI.
-- Add policies on storage.objects:
-- INSERT authenticated with bucket_id='vtube-videos' and (storage.foldername(name))[1] = auth.uid()::text
-- SELECT for public bucket reads.
-- DELETE authenticated with bucket_id='vtube-videos' and (storage.foldername(name))[1] = auth.uid()::text.
