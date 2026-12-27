-- VTube Cloud SQL (PostgreSQL 15+) initial schema
-- Adapted from the VTube full handoff kit for Google Cloud Run + Cloud SQL + Firebase Auth + Cloud Storage.
-- Never run destructive edits on an applied production migration; add a new numbered migration instead.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM ('user', 'moderator', 'admin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.video_status AS ENUM ('processing', 'published', 'rejected', 'removed', 'expired');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.moderation_status AS ENUM ('pending', 'approved', 'flagged', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.creator_status AS ENUM (
    'not_eligible',
    'eligible',
    'pending_verification',
    'pending_review',
    'approved',
    'rejected',
    'suspended'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.coin_entry_type AS ENUM (
    'purchase',
    'gift_sent',
    'gift_received',
    'admin_adjustment',
    'refund'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid text UNIQUE NOT NULL,
  username text UNIQUE NOT NULL CHECK (char_length(username) BETWEEN 3 AND 24),
  display_name text NOT NULL DEFAULT 'VTube Member',
  email text,
  avatar_object_path text,
  bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 500),
  role public.app_role NOT NULL DEFAULT 'user',
  is_creator boolean NOT NULL DEFAULT false,
  creator_status public.creator_status NOT NULL DEFAULT 'not_eligible',
  ai_label_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS profiles_firebase_uid_idx ON public.profiles(firebase_uid);

CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_private boolean NOT NULL DEFAULT false,
  allow_comments boolean NOT NULL DEFAULT true,
  allow_messages boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.follows (
  follower_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  following_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, following_id),
  CHECK (follower_id <> following_id)
);
CREATE INDEX IF NOT EXISTS follows_following_idx ON public.follows(following_id);

CREATE TABLE IF NOT EXISTS public.videos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  gcs_object_path text NOT NULL,
  thumbnail_object_path text,
  mime_type text NOT NULL CHECK (mime_type IN ('video/mp4', 'video/webm', 'video/quicktime')),
  file_size_bytes bigint NOT NULL CHECK (file_size_bytes > 0),
  caption text NOT NULL DEFAULT '' CHECK (char_length(caption) <= 1000),
  category text NOT NULL DEFAULT 'entertainment',
  duration_seconds numeric(5,2) NOT NULL CHECK (duration_seconds BETWEEN 10 AND 30),
  status public.video_status NOT NULL DEFAULT 'processing',
  moderation public.moderation_status NOT NULL DEFAULT 'pending',
  is_ai_generated boolean NOT NULL DEFAULT false,
  ai_label text,
  allow_download boolean NOT NULL DEFAULT false,
  allow_comments boolean NOT NULL DEFAULT true,
  admin_download_override boolean,
  total_views bigint NOT NULL DEFAULT 0 CHECK (total_views >= 0),
  valid_views bigint NOT NULL DEFAULT 0 CHECK (valid_views >= 0),
  like_count bigint NOT NULL DEFAULT 0 CHECK (like_count >= 0),
  comment_count bigint NOT NULL DEFAULT 0 CHECK (comment_count >= 0),
  published_at timestamptz,
  expires_at timestamptz,
  deleted_by uuid REFERENCES public.profiles(id),
  deleted_at timestamptz,
  deletion_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS videos_feed_idx ON public.videos(status, published_at DESC);
CREATE INDEX IF NOT EXISTS videos_trending_idx ON public.videos(status, valid_views DESC, published_at DESC);
CREATE INDEX IF NOT EXISTS videos_creator_idx ON public.videos(creator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS videos_expiry_idx ON public.videos(expires_at) WHERE status = 'published';

CREATE TABLE IF NOT EXISTS public.video_likes (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, video_id)
);

CREATE TABLE IF NOT EXISTS public.comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES public.comments(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  is_hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS comments_video_idx ON public.comments(video_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.video_saves (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, video_id)
);

CREATE TABLE IF NOT EXISTS public.video_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  viewer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  watch_seconds numeric(8,2) NOT NULL DEFAULT 0 CHECK (watch_seconds >= 0 AND watch_seconds <= 300),
  is_valid boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS video_views_video_date_idx ON public.video_views(video_id, created_at DESC);
CREATE INDEX IF NOT EXISTS video_views_valid_date_idx ON public.video_views(created_at DESC) WHERE is_valid;

CREATE TABLE IF NOT EXISTS public.creator_metrics_daily (
  creator_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  metric_date date NOT NULL,
  valid_views bigint NOT NULL DEFAULT 0,
  watch_seconds numeric(14,2) NOT NULL DEFAULT 0,
  follower_count bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (creator_id, metric_date)
);

CREATE TABLE IF NOT EXISTS public.creator_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status public.creator_status NOT NULL DEFAULT 'pending_verification',
  followers_30d bigint NOT NULL DEFAULT 0,
  valid_views_30d bigint NOT NULL DEFAULT 0,
  watch_hours_30d numeric(12,2) NOT NULL DEFAULT 0,
  id_verification_object_path text,
  admin_notes text,
  reviewed_by uuid REFERENCES public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  video_id uuid REFERENCES public.videos(id) ON DELETE CASCADE,
  comment_id uuid REFERENCES public.comments(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 2 AND 120),
  details text CHECK (details IS NULL OR char_length(details) <= 2000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'actioned', 'dismissed')),
  reviewed_by uuid REFERENCES public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (video_id IS NOT NULL OR comment_id IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS public.moderation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id uuid REFERENCES public.videos(id) ON DELETE SET NULL,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  source text NOT NULL CHECK (source IN ('ai', 'user_report', 'admin', 'system')),
  decision text NOT NULL,
  reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.coin_wallets (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  balance bigint NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.coin_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  entry_type public.coin_entry_type NOT NULL,
  amount bigint NOT NULL CHECK (amount > 0),
  related_user_id uuid REFERENCES public.profiles(id),
  video_id uuid REFERENCES public.videos(id) ON DELETE SET NULL,
  idempotency_key text UNIQUE,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS coin_ledger_user_date_idx ON public.coin_ledger(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.gifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  name text NOT NULL,
  image_path text,
  coin_price bigint NOT NULL CHECK (coin_price > 0),
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.gift_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES public.profiles(id),
  receiver_id uuid NOT NULL REFERENCES public.profiles(id),
  video_id uuid REFERENCES public.videos(id) ON DELETE SET NULL,
  gift_id uuid NOT NULL REFERENCES public.gifts(id),
  quantity int NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 100),
  coins_spent bigint NOT NULL CHECK (coins_spent > 0),
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.app_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.video_deletion_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id uuid,
  creator_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  deleted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  deletion_type text NOT NULL CHECK (deletion_type IN ('creator', 'admin', 'automatic')),
  reason text,
  views_at_deletion bigint NOT NULL DEFAULT 0,
  views_count_for_metrics boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS video_deletion_history_creator_idx ON public.video_deletion_history(creator_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.retention_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expired_count int NOT NULL DEFAULT 0,
  storage_deleted_count int NOT NULL DEFAULT 0,
  errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

-- Seed default app settings (safe/idempotent)
INSERT INTO public.app_settings (key, value) VALUES
  ('ads_enabled', '{"enabled": false, "publisher_id": "", "placements": {"feed": "", "banner": ""}}'::jsonb),
  ('upload_limit', '{"daily_max": 3, "min_duration_sec": 10, "max_duration_sec": 30, "max_file_bytes": 52428800}'::jsonb),
  ('maintenance_mode', '{"enabled": false, "message": ""}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- Seed initial virtual gifts (no cash conversion at launch)
INSERT INTO public.gifts (slug, name, coin_price, is_active, sort_order) VALUES
  ('rose', 'Rose', 10, true, 1),
  ('sparkle', 'Sparkle', 25, true, 2),
  ('crown', 'Crown', 100, true, 3),
  ('trophy', 'Trophy', 250, true, 4)
ON CONFLICT (slug) DO NOTHING;
