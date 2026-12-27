#!/usr/bin/env bash
set -euo pipefail

# Free-tier-friendly Google Cloud Run deploy for VTube.
# Skips paid Cloud SQL (db-f1-micro) so the service scales to 0 when idle.
#
# Run in Google Cloud Shell:
#   PROJECT_ID=vtube-entertainment-2026 bash gcp/setup-gcp-free.sh

PROJECT_ID="${PROJECT_ID:-}"
REGION="${REGION:-asia-south1}"
SERVICE_NAME="${SERVICE_NAME:-vtube-app}"

if [[ -z "${PROJECT_ID}" ]]; then
  echo "Usage: PROJECT_ID=your-gcp-project-id bash gcp/setup-gcp-free.sh"
  exit 1
fi

echo "==> Setting project: ${PROJECT_ID} (${REGION})"
gcloud config set project "${PROJECT_ID}"

echo "==> Enabling free-tier-friendly APIs (Cloud Run, Cloud Build, Artifact Registry)..."
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com

echo "==> Deploying VTube to Cloud Run (scale-to-zero, NO Cloud SQL bill)..."
gcloud run deploy "${SERVICE_NAME}" \
  --source . \
  --region="${REGION}" \
  --platform=managed \
  --allow-unauthenticated \
  --min-instances=0 \
  --max-instances=2 \
  --memory=256Mi \
  --cpu=1 \
  --port=8080 \
  --set-env-vars="NODE_ENV=production,GOOGLE_CLOUD_PROJECT=${PROJECT_ID},FIREBASE_PROJECT_ID=${PROJECT_ID},DAILY_UPLOAD_LIMIT=3,MAX_UPLOAD_BYTES=52428800,AUTO_PUBLISH_UPLOADS=false"

SERVICE_URL="$(gcloud run services describe "${SERVICE_NAME}" --region="${REGION}" --format='value(status.url)')"
echo ""
echo "============================================================"
echo "VTube Free-Tier Cloud Run URL: ${SERVICE_URL}"
echo "Health Check: ${SERVICE_URL}/api/health"
echo "Note: Cloud SQL skipped to avoid 24/7 database charges."
echo "When ready for full backend (DB + Storage + Auth), run gcp/setup-gcp.sh."
echo "============================================================"
