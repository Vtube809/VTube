import admin from 'firebase-admin';
import { config } from './config.js';
import { withTransaction } from './db.js';
import { sanitizeUsername } from './rules.js';

let firebaseInitialized = false;

function ensureFirebase() {
  if (firebaseInitialized) return true;
  if (!config.firebaseProjectId) return false;
  if (!admin.apps.length) {
    admin.initializeApp({
      projectId: config.firebaseProjectId,
    });
  }
  firebaseInitialized = true;
  return true;
}

async function verifyBearerToken(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token) return null;
  if (!ensureFirebase()) {
    const err = new Error('FIREBASE_AUTH_NOT_CONFIGURED');
    err.status = 503;
    throw err;
  }
  return admin.auth().verifyIdToken(token);
}

async function upsertProfileFromToken(decoded) {
  return withTransaction(async (client) => {
    const existing = await client.query(
      'SELECT * FROM public.profiles WHERE firebase_uid = $1 LIMIT 1',
      [decoded.uid],
    );
    if (existing.rows.length > 0) return existing.rows[0];

    const fallback = decoded.uid.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    const baseName = decoded.name || (decoded.email ? decoded.email.split('@')[0] : 'VTube Member');
    const baseUsername = sanitizeUsername(baseName, fallback);

    let profile = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidate =
        attempt === 0
          ? baseUsername
          : `${baseUsername.slice(0, 19)}_${Math.floor(1000 + Math.random() * 9000)}`;
      const inserted = await client.query(
        `INSERT INTO public.profiles (firebase_uid, username, display_name, email)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING
         RETURNING *`,
        [decoded.uid, candidate, String(baseName).slice(0, 80), decoded.email || null],
      );
      if (inserted.rows.length > 0) {
        profile = inserted.rows[0];
        break;
      }
      const raced = await client.query(
        'SELECT * FROM public.profiles WHERE firebase_uid = $1 LIMIT 1',
        [decoded.uid],
      );
      if (raced.rows.length > 0) return raced.rows[0];
    }
    if (!profile) {
      const err = new Error('USERNAME_ALLOCATION_FAILED');
      err.status = 500;
      throw err;
    }

    await client.query(
      'INSERT INTO public.user_settings (user_id) VALUES ($1) ON CONFLICT DO NOTHING',
      [profile.id],
    );
    await client.query(
      'INSERT INTO public.coin_wallets (user_id) VALUES ($1) ON CONFLICT DO NOTHING',
      [profile.id],
    );
    return profile;
  });
}

export async function optionalAuth(req, _res, next) {
  try {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ') || !ensureFirebase()) {
      req.user = null;
      return next();
    }
    const decoded = await verifyBearerToken(req);
    req.user = decoded ? await upsertProfileFromToken(decoded) : null;
    return next();
  } catch (err) {
    // Do not block public reads if a stale token is sent; log cleanly.
    console.warn('optionalAuth ignored invalid token:', err.message);
    req.user = null;
    return next();
  }
}

export async function requireAuth(req, res, next) {
  try {
    const decoded = await verifyBearerToken(req);
    if (!decoded) {
      return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Valid Firebase ID token required.' });
    }
    req.user = await upsertProfileFromToken(decoded);
    return next();
  } catch (err) {
    if (err.status === 503) {
      return res.status(503).json({
        error: 'FIREBASE_AUTH_NOT_CONFIGURED',
        message: 'FIREBASE_PROJECT_ID is not configured on this service yet.',
      });
    }
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Invalid or expired auth token.' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'UNAUTHORIZED' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient permissions.' });
    }
    return next();
  };
}
