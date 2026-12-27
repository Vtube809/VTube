# VTube — Google Cloud Feature Status

| Feature | Backend API / Schema | Frontend UI Wired | Cloud Infra Provisioned |
|---|---|---|---|
| Purple VTube PWA shell & brand assets | Allowlisted Express routes (`index.html`, `app.css`, `app.js`, `sw.js`, icons) | Updated single transparent header row + even action rail + bottom nav | Ready (`Dockerfile` + `cloudbuild.yaml`) |
| Health & public config (`/api/health`, `/api/config`) | Implemented | Wired on boot (`app.js`) with honest preview fallback | Ready |
| Cloud SQL PostgreSQL schema (`0001_vtube_cloudsql.sql`) | Written (18 tables + seeds) | N/A | Pending GCP login / `setup-gcp.sh` |
| Firebase Auth verification + profile/wallet auto-upsert | Implemented (`server/auth.js`) | Dynamic Firebase Web SDK wired (`Login / Sign up` sheet + Logout) | Pending Firebase Console setup & Web config env vars |
| Feed (`For You`, `Following`, `Trending`, `Live` coming soon) | Implemented (`/api/feed` + search `q` & `category`) | Wired (`app.js`) | Pending DB |
| GCS V4 Signed URL upload (10–30s, MIME/size, 3/day cap) | Implemented (`/api/videos/upload-url`, `/complete`) | Wired (`Create` page + browser duration check + AI toggle + download toggle) | Pending GCS bucket |
| Playback & creator/admin download toggle | Implemented (`/api/videos/:id`, `/download`) | Wired (video player + play/pause + download button) | Pending GCS bucket |
| Like / Save / Follow / Comments | Implemented | Wired (action rail + Comments bottom sheet) | Pending DB |
| View validation + rolling 30d metrics + lifetime views | Implemented (`/api/videos/:id/view`, `/api/me`) | Wired (3s watch tracking + Creator Dashboard progress bars) | Pending DB |
| Profile Edit & Inbox | Implemented (`PATCH /api/me`, `GET /api/me/saved`, `GET /api/inbox`) | Wired (`Edit Profile` sheet + `Inbox` page) | Pending DB |
| Creator eligibility check (1k followers / 500k views / 1k hrs) | Implemented (`/api/creator/apply`) | Wired (progress bars + Apply button when eligible) | Pending DB |
| Coins & gifts (transactional + immutable ledger + idempotency) | Implemented (`/api/gifts`, `/api/gifts/send`) | Wired (Gift drawer sheet; virtual coins only) | Pending DB |
| Retention auto-delete (7/12/18/30 days) | Implemented (`/api/internal/run-retention`) | Shown in Profile & Inbox Deletion History | Pending Cloud Scheduler |
| Reports, Admin moderation & app settings (`ads_enabled`, etc.) | Implemented (`/api/reports`, `/api/admin/*`) | Admin panel UI not built yet | Pending DB |
| Video transcoding / automated AI moderation | Not implemented | Not implemented | Future milestone |
| Live streaming | Clearly marked coming soon | Coming soon tab | Future milestone |
| Cash conversion for coins | Disabled by design | Disabled notice shown | N/A |
