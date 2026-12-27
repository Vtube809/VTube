#!/usr/bin/env bash
set -euo pipefail

# Provision VTube infrastructure on Google Cloud.
# Run from Google Cloud Shell or a terminal logged into `gcloud auth login`.
#
# Required:
#   PROJECT_ID=your-gcp-project-id
# Optional:
#   REGION=asia-south1
#   SERVICE_NAME=vtube-app
#   SQL_INSTANCE=vtube-pg
#   DB_NAME=vtube
#   DB_USER=vtube_app

PROJECT_ID="${PROJECT_ID:-}"
REGION="${REGION:-asia-south1}"
SERVICE_NAME="${SERVICE_NAME:-vtube-app}"
ARTIFACT_REPO="${ARTIFACT_REPO:-vtube}"
SQL_INSTANCE="${SQL_INSTANCE:-vtube-pg}"
DB_NAME="${DB_NAME:-vtube}"
DB_USER="${DB_USER:-vtube_app}"
SA_NAME="vtube-runner"
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
VIDEOS_BUCKET="${VIDEOS_BUCKET:-${PROJECT_ID}-vtube-videos}"
AVATARS_BUCKET="${AVATARS_BUCKET:-${PROJECT_ID}-vtube-avatars}"

if [[ -z "${PROJECT_ID}" ]]; then
  echo "Usage: PROJECT_ID=your-gcp-project-id bash gcp/setup-gcp.sh"
  exit 1
fi

echo "==> Setting active project: ${PROJECT_ID} (${REGION})"
gcloud config set project "${PROJECT_ID}"

echo "==> Enabling required Google Cloud APIs..."
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  sqladmin.googleapis.com \
  storage.googleapis.com \
  secretmanager.googleapis.com \
  cloudscheduler.googleapis.com \
  iamcredentials.googleapis.com \
  identitytoolkit.googleapis.com

echo "==> Creating Artifact Registry repository (${ARTIFACT_REPO})..."
gcloud artifacts repositories describe "${ARTIFACT_REPO}" --location="${REGION}" >/dev/null 2>&1 || \
  gcloud artifacts repositories create "${ARTIFACT_REPO}" \
    --repository-format=docker \
    --location="${REGION}" \
    --description="VTube container images"

echo "==> Creating Cloud Run runtime service account (${SA_EMAIL})..."
gcloud iam service-accounts describe "${SA_EMAIL}" >/dev/null 2>&1 || \
  gcloud iam service-accounts create "${SA_NAME}" --display-name="VTube Cloud Run Runtime"

for ROLE in \
  roles/cloudsql.client \
  roles/secretmanager.secretAccessor \
  roles/iam.serviceAccountTokenCreator; do
  gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
    --member="serviceAccount:${SA_EMAIL}" \
    --role="${ROLE}" >/dev/null
done

echo "==> Creating Cloud Storage buckets..."
if ! gcloud storage buckets describe "gs://${VIDEOS_BUCKET}" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://${VIDEOS_BUCKET}" \
    --location="${REGION}" \
    --uniform-bucket-level-access \
    --public-access-prevention
fi
gcloud storage buckets update "gs://${VIDEOS_BUCKET}" --cors-file=gcp/gcs-cors.json
gcloud storage buckets add-iam-policy-binding "gs://${VIDEOS_BUCKET}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/storage.objectAdmin" >/dev/null

if ! gcloud storage buckets describe "gs://${AVATARS_BUCKET}" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://${AVATARS_BUCKET}" \
    --location="${REGION}" \
    --uniform-bucket-level-access \
    --public-access-prevention
fi
gcloud storage buckets add-iam-policy-binding "gs://${AVATARS_BUCKET}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/storage.objectAdmin" >/dev/null

echo "==> Creating Cloud SQL PostgreSQL instance (${SQL_INSTANCE}) if missing..."
if ! gcloud sql instances describe "${SQL_INSTANCE}" >/dev/null 2>&1; then
  gcloud sql instances create "${SQL_INSTANCE}" \
    --database-version=POSTGRES_16 \
    --tier=db-f1-micro \
    --region="${REGION}" \
    --storage-size=10GB \
    --storage-auto-increase
fi

gcloud sql databases describe "${DB_NAME}" --instance="${SQL_INSTANCE}" >/dev/null 2>&1 || \
  gcloud sql databases create "${DB_NAME}" --instance="${SQL_INSTANCE}"

DB_PASSWORD="$(openssl rand -base64 24 | tr -d '/+=')"
if ! gcloud sql users list --instance="${SQL_INSTANCE}" --format="value(name)" | grep -qx "${DB_USER}"; then
  gcloud sql users create "${DB_USER}" --instance="${SQL_INSTANCE}" --password="${DB_PASSWORD}"
  DATABASE_URL="postgresql://${DB_USER}:${DB_PASSWORD}@localhost/${DB_NAME}?host=/cloudsql/${PROJECT_ID}:${REGION}:${SQL_INSTANCE}"
  echo "==> Saving DATABASE_URL to Secret Manager (vtube-database-url)..."
  gcloud secrets describe vtube-database-url >/dev/null 2>&1 || \
    gcloud secrets create vtube-database-url --replication-policy="automatic"
  printf '%s' "${DATABASE_URL}" | gcloud secrets versions add vtube-database-url --data-file=-
else
  echo "NOTE: DB user '${DB_USER}' already exists; skipping password rotation and secret overwrite."
fi

if ! gcloud secrets describe vtube-cron-secret >/dev/null 2>&1; then
  CRON_SECRET="$(openssl rand -hex 32)"
  gcloud secrets create vtube-cron-secret --replication-policy="automatic"
  printf '%s' "${CRON_SECRET}" | gcloud secrets versions add vtube-cron-secret --data-file=-
fi

echo "==> Building & deploying Cloud Run service (${SERVICE_NAME})..."
gcloud run deploy "${SERVICE_NAME}" \
  --source . \
  --region="${REGION}" \
  --platform=managed \
  --allow-unauthenticated \
  --service-account="${SA_EMAIL}" \
  --min-instances=0 \
  --max-instances=5 \
  --memory=512Mi \
  --cpu=1 \
  --port=8080 \
  --add-cloudsql-instances="${PROJECT_ID}:${REGION}:${SQL_INSTANCE}" \
  --set-env-vars="NODE_ENV=production,GOOGLE_CLOUD_PROJECT=${PROJECT_ID},FIREBASE_PROJECT_ID=${PROJECT_ID},GCS_VIDEOS_BUCKET=${VIDEOS_BUCKET},GCS_AVATARS_BUCKET=${AVATARS_BUCKET},DAILY_UPLOAD_LIMIT=3,MAX_UPLOAD_BYTES=52428800,AUTO_PUBLISH_UPLOADS=false" \
  --set-secrets="DATABASE_URL=vtube-database-url:latest,INTERNAL_CRON_SECRET=vtube-cron-secret:latest"

SERVICE_URL="$(gcloud run services describe "${SERVICE_NAME}" --region="${REGION}" --format='value(status.url)')"
echo ""
echo "============================================================"
echo "VTube Cloud Run URL: ${SERVICE_URL}"
echo "Next manual steps:"
echo "  1. Run schema migration gcp/migrations/0001_vtube_cloudsql.sql on Cloud SQL DB '${DB_NAME}'."
echo "  2. Enable Firebase Auth (Email/Password or Google) in Firebase Console for project '${PROJECT_ID}'."
echo "  3. Set up Cloud Scheduler hourly POST to ${SERVICE_URL}/api/internal/run-retention with x-cron-secret header."
echo "  4. Update gcp/gcs-cors.json with your exact Cloud Run / custom domain origin."
echo "============================================================"
