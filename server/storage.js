import { Storage } from '@google-cloud/storage';
import { config } from './config.js';

let storage = null;

function getStorage() {
  if (!storage) {
    storage = new Storage(config.gcpProjectId ? { projectId: config.gcpProjectId } : undefined);
  }
  return storage;
}

export function isStorageConfigured() {
  return Boolean(config.gcsVideosBucket);
}

export async function createSignedUploadUrl({ objectPath, contentType, maxBytes }) {
  if (!config.gcsVideosBucket) {
    const err = new Error('STORAGE_NOT_CONFIGURED');
    err.status = 503;
    throw err;
  }
  const expires = Date.now() + config.signedUrlTtlMinutes * 60 * 1000;
  const file = getStorage().bucket(config.gcsVideosBucket).file(objectPath);
  const [url] = await file.getSignedUrl({
    version: 'v4',
    action: 'write',
    expires,
    contentType,
    extensionHeaders: {
      'x-goog-content-length-range': `1,${maxBytes}`,
    },
  });
  return { url, expiresAt: new Date(expires).toISOString() };
}

export async function createSignedReadUrl(objectPath, { downloadFilename = null } = {}) {
  if (!config.gcsVideosBucket || !objectPath) return null;
  const expires = Date.now() + config.signedUrlTtlMinutes * 60 * 1000;
  const file = getStorage().bucket(config.gcsVideosBucket).file(objectPath);
  const options = {
    version: 'v4',
    action: 'read',
    expires,
  };
  if (downloadFilename) {
    const safeName = String(downloadFilename).replace(/[^a-zA-Z0-9._-]/g, '_');
    options.responseDisposition = `attachment; filename="${safeName}"`;
  }
  const [url] = await file.getSignedUrl(options);
  return url;
}

export async function getObjectMetadata(objectPath) {
  if (!config.gcsVideosBucket) {
    const err = new Error('STORAGE_NOT_CONFIGURED');
    err.status = 503;
    throw err;
  }
  const file = getStorage().bucket(config.gcsVideosBucket).file(objectPath);
  const [exists] = await file.exists();
  if (!exists) return null;
  const [metadata] = await file.getMetadata();
  return {
    contentType: metadata.contentType || '',
    sizeBytes: Number(metadata.size || 0),
  };
}

export async function deleteVideoObject(objectPath) {
  if (!config.gcsVideosBucket || !objectPath) return false;
  const file = getStorage().bucket(config.gcsVideosBucket).file(objectPath);
  await file.delete({ ignoreNotFound: true });
  return true;
}
