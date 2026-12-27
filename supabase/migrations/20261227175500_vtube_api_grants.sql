-- Least-privilege Data API grants for VTube (required when automatic API grants are disabled).
-- Row Level Security (RLS) policies + triggers still enforce all row and column protections.

grant usage on schema public to anon, authenticated;

-- Public read tables (filtered by RLS)
grant select on public.profiles to anon, authenticated;
grant select on public.follows to anon, authenticated;
grant select on public.videos to anon, authenticated;
grant select on public.video_likes to anon, authenticated;
grant select on public.comments to anon, authenticated;
grant select on public.gifts to anon, authenticated;
grant select on public.app_settings to anon, authenticated;

-- Authenticated user writes (strictly enforced by RLS + anti-tamper triggers)
grant update (username, display_name, avatar_path, bio, ai_label_default) on public.profiles to authenticated;
grant select, update on public.user_settings to authenticated;

grant insert, delete on public.follows to authenticated;
grant insert, update (caption, category, is_ai_generated, ai_label, allow_download, allow_comments) on public.videos to authenticated;
grant insert, delete on public.video_likes to authenticated;
grant insert, update (body), delete on public.comments to authenticated;
grant select, insert, delete on public.video_saves to authenticated;

-- Private/read-only-for-user tables (writes reserved for trusted server/Edge Functions)
grant select on public.video_views to authenticated;
grant select on public.creator_metrics_daily to authenticated;
grant select, insert on public.creator_applications to authenticated;
grant select, insert on public.reports to authenticated;
grant select on public.moderation_events to authenticated;
grant select on public.coin_wallets to authenticated;
grant select on public.coin_ledger to authenticated;
grant select on public.gift_transactions to authenticated;
grant select on public.video_deletion_history to authenticated;

-- Sequence/UUID defaults
grant usage, select on all sequences in schema public to authenticated;
