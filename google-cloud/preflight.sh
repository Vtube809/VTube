#!/usr/bin/env bash
set -euo pipefail

PROJECT_ID="${1:-vtube-entertainment-2026}"

echo "VTube Google Cloud preflight (read-only)"
echo "Project: ${PROJECT_ID}"
echo

if ! command -v gcloud >/dev/null 2>&1; then
  echo "ERROR: gcloud CLI is not installed. Open Google Cloud Shell and run this script there."
  exit 1
fi

if ! gcloud auth list --filter=status:ACTIVE --format='value(account)' | grep -q .; then
  echo "ERROR: No active Google Cloud login. Run: gcloud auth login"
  exit 1
fi

gcloud config set project "${PROJECT_ID}" --quiet >/dev/null
echo "Active account:"
gcloud auth list --filter=status:ACTIVE --format='value(account)'
echo

echo "Project details:"
gcloud projects describe "${PROJECT_ID}" --format='yaml(projectId,projectNumber,lifecycleState)'
echo

echo "Billing link status:"
gcloud billing projects describe "${PROJECT_ID}" --format='yaml(billingAccountName,billingEnabled)' || true
echo

echo "Enabled APIs relevant to VTube:"
gcloud services list --enabled --project="${PROJECT_ID}" \
  --filter='name:(run.googleapis.com OR cloudbuild.googleapis.com OR artifactregistry.googleapis.com OR firestore.googleapis.com OR storage.googleapis.com OR firebase.googleapis.com OR identitytoolkit.googleapis.com)' \
  --format='table(name)'
echo

echo "No APIs were enabled, no buckets/databases/services were created, and no deployment was run."
echo "Share this output (hide your email address if you prefer) so the next setup step can be planned safely."
