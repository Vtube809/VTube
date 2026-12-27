# VTube — Google Cloud Deployment Guide

Is setup mein **poora VTube stack** Google Cloud par shift kiya gaya hai:
- **Cloud Run** — single container (`Dockerfile`) jo PWA frontend + Express API (`/api/*`) host karta hai
- **Cloud SQL (PostgreSQL 16)** — `gcp/migrations/0001_vtube_cloudsql.sql` (18+ tables: profiles, videos, likes, saves, comments, follows, views, daily metrics, creator applications, reports, moderation events, coin wallets, immutable coin ledger, gifts, deletion history, retention runs)
- **Cloud Storage (GCS)** — private buckets (`videos`, `avatars`) with V4 signed URLs for direct upload/playback/download
- **Firebase Auth** — ID token verification (`firebase-admin` server-side)
- **Cloud Scheduler** — hourly retention auto-delete job (`POST /api/internal/run-retention`)

> **Important:** Existing root files (`index.html`, `sw.js`, `manifest.webmanifest`, PNG logos, `supabase/`, `BACKEND-SETUP.md`) delete nahi kiye gaye hain. Koi secret GitHub par commit nahi hoga.

---

## Step 1: Google Cloud Project ready karein
1. https://console.cloud.google.com/ par project banayein (ya existing project select karein) aur **Billing enable** karein.
2. Google Cloud Shell kholein (ya apne computer par `gcloud auth login` run karein).
3. Apna project repo clone karein (jab aap commit/push kar dein) ya local files upload karein.

## Step 2: Automated infrastructure setup + Cloud Run deploy
```bash
export PROJECT_ID="your-gcp-project-id"
export REGION="asia-south1"   # Mumbai (recommended for India)
bash gcp/setup-gcp.sh
```
Yeh script automatically:
- Required APIs enable karta hai (Cloud Run, Cloud Build, Artifact Registry, Cloud SQL, Storage, Secret Manager, Cloud Scheduler, IAM Credentials, Identity Toolkit).
- Least-privilege runtime service account (`vtube-runner`) banata hai (JSON key download karne ki zaroorat nahi — Cloud Run identity se V4 signed URLs aur Cloud SQL connect hota hai).
- Private GCS buckets (`<project>-vtube-videos`, `<project>-vtube-avatars`) CORS ke saath banata hai.
- Cloud SQL PostgreSQL 16 (`db-f1-micro`) instance, `vtube` database, aur random-password DB user banata hai.
- `DATABASE_URL` aur `INTERNAL_CRON_SECRET` ko **Secret Manager** mein save karta hai.
- Cloud Run service (`vtube-app`) build aur deploy karta hai.

> **Cost note:** `db-f1-micro` Cloud SQL instance lagatar chalta hai (monthly cost lagti hai). Cloud Run `--min-instances=0` ke saath idle pe scale-to-zero ho jata hai. Test khatam hone par billing control ke liye instance stop/delete kar sakte hain.

## Step 3: Cloud SQL Schema Migration run karein
Cloud Shell se `cloud-sql-proxy` ya `gcloud sql connect` use karein:
```bash
gcloud sql connect vtube-pg --user=vtube_app --database=vtube
```
Password Secret Manager se dekhein (locally, kabhi chat mein mat paste karein), phir psql prompt par:
```sql
\i gcp/migrations/0001_vtube_cloudsql.sql
```
Verify:
```sql
\dt
```

## Step 4: Firebase Auth enable karein
1. https://console.firebase.google.com/ par jayein → **Add project** → apna existing GCP project select karein.
2. **Authentication → Sign-in method** → Email/Password (aur optional Google) enable karein.
3. **Authorized domains** mein apna Cloud Run URL add karein (e.g. `vtube-app-xxxx.a.run.app`).
4. **Project settings → Web app** ke public values (`FIREBASE_WEB_API_KEY`, `FIREBASE_WEB_AUTH_DOMAIN`, `FIREBASE_WEB_APP_ID`) Cloud Run env vars mein set karein:
```bash
gcloud run services update vtube-app --region=asia-south1 \
  --update-env-vars="FIREBASE_WEB_API_KEY=...,FIREBASE_WEB_AUTH_DOMAIN=...,FIREBASE_WEB_APP_ID=..."
```

## Step 5: Retention Auto-Delete (Cloud Scheduler) setup karein
```bash
SERVICE_URL="$(gcloud run services describe vtube-app --region=asia-south1 --format='value(status.url)')"
CRON_SECRET="$(gcloud secrets versions access latest --secret=vtube-cron-secret)"

gcloud scheduler jobs create http vtube-retention-hourly \
  --location=asia-south1 \
  --schedule="0 * * * *" \
  --uri="${SERVICE_URL}/api/internal/run-retention" \
  --http-method=POST \
  --headers="x-cron-secret=${CRON_SECRET}"
```

## Step 6: Verify karein
- `${SERVICE_URL}/api/health` → `ok: true`, `database.ok: true`, aur saari `capabilities: true` aani chahiye.
- `${SERVICE_URL}/` → VTube PWA feed UI load hoga.
- `${SERVICE_URL}/api/config` → safe public Firebase config + upload limits.

## Admin Role kaise grant karein (trusted server-side only)
First login ke baad apna account DB mein `admin` set karein:
```sql
UPDATE public.profiles SET role = 'admin' WHERE email = 'your-admin-email@example.com';
```

## Local dev run (bina Cloud SQL ke health check + static UI)
```bash
npm install
npm test
npm start
# Open http://localhost:8080/api/health
```
