# VTube — Three-Portal Platform Status (Development Branch)

Branch: `dev/three-portal-platform` (`main` and live Public App remain untouched until approved).

## 1. Public Video App (`index.html`, `app.css`, `app.js`)
- Preserved existing VTube layout, master logo, transparent header tabs (`For You`, `Following`, `Trending`, `Live` coming soon), fixed right-side action rail, and bottom nav (`Home`, `Videos`, `Create`, `Inbox`, `Profile`).
- Single-video auto-play/auto-pause on vertical scroll (`IntersectionObserver` + scroll-center fallback).
- Clear full-brightness video overlay, `nodownload` attribute, MP4 `mvhd` duration parser fallback, background auto-closing upload bar.
- Daily upload cap: 3 videos/user (enforced by PostgreSQL trigger).

## 2. Creator Website / Dashboard (`creator.html`, `creator.js`, `portal.css`)
- Separate Creator Login page backed by real Supabase Auth.
- Real live Supabase data (zero fake/demo dashboard numbers):
  - Lifetime Views (active only — deleted/expired excluded), Monthly Views (last 30d), Followers, Following, Watch Time (30d), Live Videos count
  - My Videos (download ON/OFF toggle, creator self-delete RPC excluded from metrics)
  - Video Upload (10–30s duration check, AI label, category, download toggle)
  - Video Performance Analytics table
  - Creator Eligibility (`1,000 Followers`, `5,00,000 Valid Views`, `1,000 Hours Watch Time` over rolling 30 days) + `Apply for Creator` button + Identity Verification Status
  - Submit Appeal form (`video_appeals`)
  - Gifts & Creator Coins (no cash conversion at launch)
  - Deleted Videos History (Creator-only, includes caption snapshot)
  - Creator Notifications (`creator_notifications` with Mark read)
  - Profile & Account Settings (`profiles` + `user_settings`)
  - Video Retention Rules table (`7 / 12 / 18 / 30 दिन`)

## 3. Admin Website / Dashboard (`admin.html`, `admin.js`, `portal.css`)
- Separate Admin Login page with strict `role === 'admin'` verification (non-admins are signed out immediately).
- Real live Supabase data & RPCs (every action logged in immutable `admin_activity_logs`):
  - KPI strip: Total Users, Total Videos, Total Views, Total Creators, Total Coins
  - Platform Toggles: Auto Delete ON/OFF, Monetization ON/OFF (default OFF), Registration ON/OFF, AI Label Required ON/OFF, Maintenance Mode ON/OFF
  - Video Management & Moderation (Approve / Flag / Reject / Delete with reason)
  - User Management & Role switcher (`user` / `moderator` / `admin`)
  - Creator Applications (Approve / Reject with notification)
  - Reports & Appeals management
  - Auto-Delete Retention runner (`Run Auto-Delete Cleanup Now`) + Admin Deleted Video Records (immutable audit)
  - Google Ads Settings (`ads_enabled`, Publisher ID, Feed & Banner Ad Unit IDs)
  - Coins & Gifts Catalog Editor (cash conversion OFF at launch)
  - Upload Limit Settings (daily cap, max file size)
  - Immutable Admin Activity Logs table

## Backend Architecture Note
- Active live database/auth/storage is the connected **Supabase** project (`https://bfjhibfwalagvuzddnbd.supabase.co`).
- Cloud Run + Cloud SQL + GCS + Firebase Auth migration files are also preserved inside `server/` and `gcp/` for future GCP migration once billing is enabled.
- Scheduled storage-file deletion for expired videos requires a trusted server/cron job (e.g., `pg_cron` or the included `server/` Cloud Scheduler endpoint / Edge Function) once deployed.
