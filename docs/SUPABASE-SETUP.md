# VTube — Supabase Free Tier Setup Guide (No Credit Card Needed)

Is guide se aap **₹0 Free Tier** pe VTube ka real Auth, Database, aur Video Storage chalu kar sakte hain.

## Step 1: Supabase Project banayein
1. https://supabase.com/dashboard kholein aur free account se login karein.
2. **New project** click karein:
   - **Name:** `vtube`
   - **Region:** **`Mumbai (ap-south-1)`** *(India ke liye best speed)*
   - **Database password:** strong password save karke rakhein.
3. Project ready hone ka ~1 minute wait karein.

## Step 2: Database Schema run karein
1. Left menu → **SQL Editor** → **New query**.
2. Repo ki file [0001_vtube_schema.sql](../supabase/migrations/0001_vtube_schema.sql) ka poora SQL copy karke paste karein aur **Run** dabaiye.
3. Isse 18 tables, Row Level Security (RLS), 3-videos/day upload cap trigger, anti-tamper triggers, aur default gifts/settings ban jayenge.

## Step 3: Video Storage Bucket banayein
1. Left menu → **Storage** → **New bucket**.
2. Name: **`vtube-videos`**, **Public bucket: ON** (MVP playback ke liye).
3. Bucket ke **Policies** tab mein yeh 3 policies add karein (`storage.objects`):
   - **SELECT** (public read): `bucket_id = 'vtube-videos'`
   - **INSERT** (authenticated only, own folder): `bucket_id = 'vtube-videos' AND (storage.foldername(name))[1] = auth.uid()::text`
   - **DELETE** (authenticated only, own folder): `bucket_id = 'vtube-videos' AND (storage.foldername(name))[1] = auth.uid()::text`

## Step 4: Frontend se connect karein
1. Left menu → **Project Settings → API**.
2. Sirf yeh 2 **PUBLIC** values copy karein (aur chat mein bhej dein ya `supabase-config.js` mein daalein):
   - **Project URL** (`https://xxxx.supabase.co`)
   - **anon / publishable key**
   - ⚠️ **`service_role` key kabhi browser code ya chat mein mat bhejiye!**
3. Repo root mein `supabase-config.js` file bana kar `supabase-config.example.js` ka format use karein aur commit/push kar dein — GitHub Pages (`https://vtube809.github.io/VTube/`) par real Login, Feed, Upload, Like/Save/Follow/Comments live ho jayenge!

## Step 5: Admin role (first login ke baad)
SQL Editor mein apna user `admin` banayein:
```sql
UPDATE public.profiles SET role = 'admin' WHERE username = 'your_username';
```
