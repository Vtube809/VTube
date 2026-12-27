# VTube Google Cloud backend starter

This is a **starter API**, not a production-ready launch. It is kept on the `google-cloud-backend` branch so the current `main` branch and live Render prototype remain unchanged.

## Architecture

- Cloud Run: runs this Node.js API.
- Firebase Authentication: issues user ID tokens; the API verifies them with Firebase Admin.
- Firestore: stores user and video metadata.
- Cloud Storage: stores uploaded video objects.
- GitHub: source control only; it is not the live application database.

This starter uses Firestore rather than Cloud SQL to avoid requiring a continuously running database instance for the first MVP. Firestore and Cloud Storage can still incur usage charges; check current pricing and configure budgets before enabling paid resources.

## Required Google Cloud setup (not performed)

1. Confirm the selected project is `vtube-entertainment-2026`.
2. Create or select a billing account only after reviewing pricing and accepting the payment terms. Cloud Run deployment may require billing.
3. Enable the APIs needed for Cloud Run, Artifact Registry, Cloud Build, Firestore, Firebase Authentication and Cloud Storage.
4. Create a Firestore database in Native mode.
5. Create a Cloud Storage bucket in a suitable region. Keep it private; do not make the bucket public.
6. Add Firebase to this same Google Cloud project and enable the chosen sign-in providers.
7. Deploy this service to Cloud Run with a dedicated service account. Grant only the permissions it needs: Firestore access and object creation/read access to the selected media bucket.
8. Set `VTUBE_MEDIA_BUCKET` and `ALLOWED_ORIGINS` on the Cloud Run service.

## Local development

Use Application Default Credentials; never put service-account JSON keys in GitHub or in frontend code.

```bash
cd backend
npm install
gcloud auth application-default login
export GOOGLE_CLOUD_PROJECT=vtube-entertainment-2026
export VTUBE_MEDIA_BUCKET=YOUR_GCS_BUCKET_NAME
export ALLOWED_ORIGINS=http://localhost:3000
npm start
```

Health check: `GET /healthz`

Authenticated endpoint: `GET /api/me` with `Authorization: Bearer FIREBASE_ID_TOKEN`.

## Upload flow

1. Signed-in client requests `POST /api/videos/upload-url` with `title`, `caption`, and `contentType`.
2. API returns a short-lived signed PUT URL and records an `uploading` Firestore document.
3. Client uploads the file directly to the private Cloud Storage bucket using the returned URL and required Content-Type header.
4. Client calls `POST /api/videos/:videoId/complete`.
5. API checks that the object exists and marks it `pending_review`. It is intentionally not published automatically.

## Current limitations

- The existing frontend is not yet connected to these endpoints.
- Video moderation, admin review/publish tools, creator limits, pagination, comments, likes, follows, gifts, notifications, and creator analytics are not implemented here.
- Add Firestore indexes/rules and test authorization, upload size limits, abuse controls, retention, moderation, and deletion before public launch.
- Do not put private credentials, service-account keys, Firebase Admin keys, or payment details in the repository.
- No Google Cloud resources, APIs, billing, or deployments are created by adding these source files.