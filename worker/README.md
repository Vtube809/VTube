# VTube FFmpeg Transcoding Worker

Yeh server-side worker creators ke raw videos (Android/iPhone **HEVC/H.265**, **MOV**, **HDR**, etc.) ko automatically universal **H.264/AAC faststart MP4 (max 720p)** + **JPEG thumbnail** mein convert karta hai — taaki creators ko WhatsApp se re-save na karna pade aur har phone pe videos smoothly play hon.

## Required Environment Variables (server-side only!)
- `SUPABASE_URL` — `https://bfjhibfwalagvuzddnbd.supabase.co`
- `SUPABASE_SERVICE_ROLE_KEY` — Supabase **Settings → API → service_role (secret)** *(kabhi GitHub ya browser mein mat daalna!)*
- `VIDEOS_BUCKET` — `vtube-videos` (default)
- `AUTO_PUBLISH_AFTER_TRANSCODE` — `false` (default, moderation ke liye) ya `true` (testing ke liye)

## Deploy options
- **Render (Docker Background Worker):** repo connect karein → Root Directory: `worker` → Runtime: `Docker` → env vars set karein.
- **Railway / Fly.io / Google Cloud Run Jobs / VPS:** `docker build -t vtube-ffmpeg ./worker && docker run --env-file .env vtube-ffmpeg`.

> **Note:** Free GitHub Pages aur Supabase Edge Functions `ffmpeg` binary run nahi karte, isliye transcoding ke liye yeh alag Docker worker rakha gaya hai.
