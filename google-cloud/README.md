# VTube Google Cloud setup

Project ID: `vtube-entertainment-2026`

This folder contains a **read-only preflight check**. It does not enable APIs, link billing, create databases or buckets, create service accounts, or deploy anything.

## Run the preflight in Google Cloud Shell

1. Open https://console.cloud.google.com/?project=vtube-entertainment-2026
2. Tap the Cloud Shell terminal icon (`>_`) near the top-right.
3. In Cloud Shell, run:

```bash
git clone -b google-cloud-backend https://github.com/Vtube809/VTube.git
cd VTube/google-cloud
bash preflight.sh vtube-entertainment-2026
```

4. Review the output before any provisioning. It reports the signed-in account, project state, billing link status and relevant enabled APIs.

## Before provisioning

- Billing is currently not linked to this project. Cloud Run deployment and use of storage/database may require a billing account and can incur charges.
- Do not link billing or create resources until the owner has reviewed pricing and explicitly approved the expected spend.
- Never paste passwords, OTPs, access tokens, service-account private keys, or billing details into chat or GitHub.
- Keep the existing Render site and GitHub `main` branch unchanged until the new deployment has been tested.

## Intended VTube MVP architecture

- Cloud Run: Node.js API in `backend/`
- Firebase Authentication: sign-in and ID tokens
- Firestore: user and video metadata
- Cloud Storage: private video objects

The API starter is in `backend/`. It is not yet production-ready and is not connected to the existing static frontend. Upload moderation, admin review, creator rules, feed interactions, rate/size limits, security rules and end-to-end tests remain to be implemented.
