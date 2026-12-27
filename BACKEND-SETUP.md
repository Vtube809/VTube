# VTube backend setup (MVP)

## What this adds
- Supabase Auth-ready user/profile database.
- Video metadata, follows, likes, and comments tables with Row Level Security.
- A storage bucket setup checklist for creator video uploads.

## Setup you must do once
1. Create a Supabase project at https://supabase.com/dashboard.
2. Open SQL Editor and run `supabase/schema.sql`.
3. In Storage, create a bucket named `vtube-videos` and set it to Public for the MVP.
4. Add Storage policies so authenticated users can upload/delete only inside their own folder: `<auth.uid()>/filename.mp4`. Public can read objects.
5. Copy Project URL and anon/public key from Project Settings → API.
6. Copy `supabase-config.example.js` to `supabase-config.js`, then fill those two public values.
7. Add `supabase-config.js` to the repository root only after filling it. The anon key is designed for browser use when RLS is correctly enabled.

## Security
- Never put the Supabase `service_role` key in frontend code or send it in chat.
- Do not turn off RLS.
- This is an MVP foundation, not a production security audit. Test signup, upload, ownership, and deletion before public launch.

## Current status
The existing VTube frontend remains a static prototype. These files prepare the backend but do not yet connect its buttons or feed to Supabase. The next implementation step is wiring signup/login, feed queries, and upload UI to the configured project.
