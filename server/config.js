const requiredInt = (value, fallback) => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export const config = {
  env: process.env.NODE_ENV || 'development',
  port: requiredInt(process.env.PORT, 8080),
  databaseUrl: process.env.DATABASE_URL || '',
  gcsVideosBucket: process.env.GCS_VIDEOS_BUCKET || '',
  gcsAvatarsBucket: process.env.GCS_AVATARS_BUCKET || '',
  gcpProjectId: process.env.GOOGLE_CLOUD_PROJECT || process.env.GCP_PROJECT_ID || '',
  firebaseProjectId: process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || '',
  firebaseWebConfig: {
    apiKey: process.env.FIREBASE_WEB_API_KEY || '',
    authDomain: process.env.FIREBASE_WEB_AUTH_DOMAIN || '',
    projectId: process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || '',
    appId: process.env.FIREBASE_WEB_APP_ID || '',
  },
  internalCronSecret: process.env.INTERNAL_CRON_SECRET || '',
  signedUrlTtlMinutes: requiredInt(process.env.SIGNED_URL_TTL_MINUTES, 15),
  maxUploadBytes: requiredInt(process.env.MAX_UPLOAD_BYTES, 50 * 1024 * 1024),
  dailyUploadLimit: requiredInt(process.env.DAILY_UPLOAD_LIMIT, 3),
  allowedVideoMimeTypes: new Set(['video/mp4', 'video/webm', 'video/quicktime']),
  autoPublishUploads: process.env.AUTO_PUBLISH_UPLOADS === 'true',
  publicOrigin: process.env.PUBLIC_ORIGIN || '',
};

export function getCapabilityStatus() {
  return {
    databaseConfigured: Boolean(config.databaseUrl),
    storageConfigured: Boolean(config.gcsVideosBucket),
    firebaseAuthConfigured: Boolean(config.firebaseProjectId),
    cronSecretConfigured: Boolean(config.internalCronSecret),
  };
}
