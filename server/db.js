import pg from 'pg';
import { config } from './config.js';

const { Pool } = pg;

let pool = null;

export function getPool() {
  if (!config.databaseUrl) return null;
  if (!pool) {
    pool = new Pool({
      connectionString: config.databaseUrl,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
    pool.on('error', (err) => {
      console.error('Unexpected PostgreSQL pool error:', err.message);
    });
  }
  return pool;
}

export function requireDb(_req, res, next) {
  if (!getPool()) {
    return res.status(503).json({
      error: 'DATABASE_NOT_CONFIGURED',
      message: 'Cloud SQL DATABASE_URL is not configured on this service yet.',
    });
  }
  return next();
}

export async function query(text, params = []) {
  const activePool = getPool();
  if (!activePool) {
    const err = new Error('DATABASE_NOT_CONFIGURED');
    err.status = 503;
    throw err;
  }
  return activePool.query(text, params);
}

export async function withTransaction(fn) {
  const activePool = getPool();
  if (!activePool) {
    const err = new Error('DATABASE_NOT_CONFIGURED');
    err.status = 503;
    throw err;
  }
  const client = await activePool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function checkDbHealth() {
  const activePool = getPool();
  if (!activePool) return { ok: false, configured: false };
  try {
    await activePool.query('SELECT 1');
    return { ok: true, configured: true };
  } catch (err) {
    console.error('DB health check failed:', err.message);
    return { ok: false, configured: true };
  }
}

export async function closeDb() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
