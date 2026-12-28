import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config, getCapabilityStatus } from './config.js';
import { checkDbHealth, closeDb, query, requireDb, withTransaction } from './db.js';
import {
  createSignedReadUrl,
  createSignedUploadUrl,
  deleteVideoObject,
  getObjectMetadata,
  isStorageConfigured,
} from './storage.js';
import { optionalAuth, requireAuth, requireRole } from './auth.js';
import {
  checkCreatorEligibility,
  computeExpiresAt,
  isDurationValid,
  isViewValid,
  resolveDownloadAllowed,
} from './rules.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MIME_EXT = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
};

const app = express();
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: false, // Prototype index.html uses inline scripts/handlers; tighten when refactoring frontend.
    crossOriginEmbedderPolicy: false,
  }),
);
app.use(express.json({ limit: '256kb' }));

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api', apiLimiter);

const writeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
});

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function isUuid(id) {
  return typeof id === 'string' && UUID_RE.test(id);
}

function safeEqualSecret(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(expected));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function getDailyUploadMax() {
  const result = await query(
    "SELECT value FROM public.app_settings WHERE key = 'upload_limit' LIMIT 1",
  );
  const configured = Number(result.rows[0]?.value?.daily_max);
  return Number.isFinite(configured) && configured > 0 ? configured : config.dailyUploadLimit;
}

async function formatVideoRow(row, currentUserId = null) {
  const playbackUrl = isStorageConfigured()
    ? await createSignedReadUrl(row.gcs_object_path)
    : null;
  const downloadAllowed = resolveDownloadAllowed({
    allowDownload: row.allow_download,
    adminDownloadOverride: row.admin_download_override,
  });
  return {
    id: row.id,
    creatorId: row.creator_id,
    creator: {
      id: row.creator_id,
      username: row.username,
      displayName: row.display_name,
      isVerifiedCreator: Boolean(row.is_creator),
    },
    caption: row.caption,
    category: row.category,
    durationSeconds: Number(row.duration_seconds),
    isAiGenerated: Boolean(row.is_ai_generated),
    aiLabel: row.is_ai_generated ? row.ai_label || 'AI Generated' : null,
    allowComments: Boolean(row.allow_comments),
    allowDownload: downloadAllowed,
    totalViews: Number(row.total_views),
    likeCount: Number(row.like_count),
    commentCount: Number(row.comment_count),
    likedByMe: Boolean(row.liked_by_me),
    savedByMe: Boolean(row.saved_by_me),
    followingCreator: Boolean(row.following_creator),
    playbackUrl,
    publishedAt: row.published_at,
    expiresAt: currentUserId && row.creator_id === currentUserId ? row.expires_at : undefined,
  };
}

// ---------------------------------------------------------------------------
// Health & safe public config
// ---------------------------------------------------------------------------
app.get(
  '/api/health',
  asyncHandler(async (_req, res) => {
    const db = await checkDbHealth();
    res.json({
      ok: true,
      service: 'vtube',
      capabilities: getCapabilityStatus(),
      database: db,
    });
  }),
);

app.get('/api/config', (_req, res) => {
  res.json({
    firebase: config.firebaseWebConfig,
    limits: {
      minDurationSeconds: 10,
      maxDurationSeconds: 30,
      dailyUploadLimit: config.dailyUploadLimit,
      maxUploadBytes: config.maxUploadBytes,
    },
    features: {
      liveStreaming: false,
      cashConversion: false,
    },
  });
});

// ---------------------------------------------------------------------------
// Public feed & video details
// ---------------------------------------------------------------------------
app.get(
  '/api/feed',
  requireDb,
  optionalAuth,
  asyncHandler(async (req, res) => {
    const tab = String(req.query.tab || 'foryou').toLowerCase();
    if (tab === 'live') {
      return res.json({
        tab: 'live',
        comingSoon: true,
        items: [],
        nextCursor: null,
        message: 'Live streaming is planned for a future release.',
      });
    }

    const limit = Math.min(Math.max(Number.parseInt(String(req.query.limit || '10'), 10) || 10, 1), 25);
    const offset = Math.max(Number.parseInt(String(req.query.offset || '0'), 10) || 0, 0);
    const viewerId = req.user?.id || null;

    if (tab === 'following' && !viewerId) {
      return res.status(401).json({ error: 'AUTH_REQUIRED_FOR_FOLLOWING' });
    }

    const params = [viewerId];
    let whereClause = "v.status = 'published' AND (v.expires_at IS NULL OR v.expires_at > now())";
    let orderBy = 'v.published_at DESC NULLS LAST, v.created_at DESC';

    if (tab === 'following') {
      whereClause += ' AND EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = $1 AND f.following_id = v.creator_id)';
    } else if (tab === 'trending') {
      orderBy = 'v.valid_views DESC, v.like_count DESC, v.published_at DESC NULLS LAST';
    }

    const category = String(req.query.category || '').trim().toLowerCase();
    if (category && category !== 'all') {
      params.push(category);
      whereClause += ` AND LOWER(v.category) = $${params.length}`;
    }

    const q = String(req.query.q || '').trim().slice(0, 80);
    if (q) {
      params.push(`%${q}%`);
      const idx = params.length;
      whereClause += ` AND (v.caption ILIKE $${idx} OR p.username ILIKE $${idx} OR p.display_name ILIKE $${idx})`;
    }

    params.push(limit, offset);
    const limitIdx = params.length - 1;
    const offsetIdx = params.length;

    const result = await query(
      `SELECT v.*, p.username, p.display_name, p.is_creator,
              EXISTS(SELECT 1 FROM public.video_likes vl WHERE vl.video_id = v.id AND vl.user_id = $1) AS liked_by_me,
              EXISTS(SELECT 1 FROM public.video_saves vs WHERE vs.video_id = v.id AND vs.user_id = $1) AS saved_by_me,
              EXISTS(SELECT 1 FROM public.follows f WHERE f.following_id = v.creator_id AND f.follower_id = $1) AS following_creator
       FROM public.videos v
       JOIN public.profiles p ON p.id = v.creator_id
       WHERE ${whereClause}
       ORDER BY ${orderBy}
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      params,
    );

    const items = await Promise.all(result.rows.map((row) => formatVideoRow(row, viewerId)));
    res.json({
      tab,
      items,
      nextOffset: result.rows.length === limit ? offset + limit : null,
    });
  }),
);

app.get(
  '/api/videos/:id',
  requireDb,
  optionalAuth,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return res.status(400).json({ error: 'INVALID_VIDEO_ID' });

    const viewerId = req.user?.id || null;
    const result = await query(
      `SELECT v.*, p.username, p.display_name, p.is_creator,
              EXISTS(SELECT 1 FROM public.video_likes vl WHERE vl.video_id = v.id AND vl.user_id = $2) AS liked_by_me,
              EXISTS(SELECT 1 FROM public.video_saves vs WHERE vs.video_id = v.id AND vs.user_id = $2) AS saved_by_me,
              EXISTS(SELECT 1 FROM public.follows f WHERE f.following_id = v.creator_id AND f.follower_id = $2) AS following_creator
       FROM public.videos v
       JOIN public.profiles p ON p.id = v.creator_id
       WHERE v.id = $1
         AND (
           (v.status = 'published' AND (v.expires_at IS NULL OR v.expires_at > now()))
           OR v.creator_id = $2
           OR $3::boolean
         )
       LIMIT 1`,
      [id, viewerId, Boolean(req.user && ['moderator', 'admin'].includes(req.user.role))],
    );
    if (!result.rows.length) return res.status(404).json({ error: 'VIDEO_NOT_FOUND' });
    res.json(await formatVideoRow(result.rows[0], viewerId));
  }),
);

app.get(
  '/api/videos/:id/download',
  requireDb,
  optionalAuth,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return res.status(400).json({ error: 'INVALID_VIDEO_ID' });
    const result = await query(
      "SELECT id, creator_id, gcs_object_path, allow_download, admin_download_override, mime_type FROM public.videos WHERE id = $1 AND status = 'published' LIMIT 1",
      [id],
    );
    if (!result.rows.length) return res.status(404).json({ error: 'VIDEO_NOT_FOUND' });
    const video = result.rows[0];
    const allowed =
      resolveDownloadAllowed({
        allowDownload: video.allow_download,
        adminDownloadOverride: video.admin_download_override,
      }) || req.user?.id === video.creator_id || req.user?.role === 'admin';
    if (!allowed) return res.status(403).json({ error: 'DOWNLOAD_DISABLED' });
    const ext = MIME_EXT[video.mime_type] || 'mp4';
    const downloadUrl = await createSignedReadUrl(video.gcs_object_path, {
      downloadFilename: `vtube-${video.id}.${ext}`,
    });
    res.json({ downloadUrl });
  }),
);

// ---------------------------------------------------------------------------
// Authenticated uploads (GCS V4 Signed URL) & deletion
// ---------------------------------------------------------------------------
app.post(
  '/api/videos/upload-url',
  requireDb,
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const { mimeType, fileSizeBytes, durationSeconds, caption = '', category = 'entertainment', isAiGenerated = false, allowDownload = false, allowComments = true } = req.body || {};

    if (!config.allowedVideoMimeTypes.has(mimeType)) {
      return res.status(400).json({ error: 'INVALID_MIME_TYPE', allowed: [...config.allowedVideoMimeTypes] });
    }
    const size = Number(fileSizeBytes);
    if (!Number.isFinite(size) || size <= 0 || size > config.maxUploadBytes) {
      return res.status(400).json({ error: 'INVALID_FILE_SIZE', maxBytes: config.maxUploadBytes });
    }
    if (!isDurationValid(durationSeconds)) {
      return res.status(400).json({ error: 'INVALID_DURATION', message: 'Video duration must be between 10 and 30 seconds.' });
    }

    const dailyMax = await getDailyUploadMax();
    const countRes = await query(
      `SELECT count(*)::int AS cnt
       FROM public.videos
       WHERE creator_id = $1
         AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
      [req.user.id],
    );
    if (countRes.rows[0].cnt >= dailyMax) {
      return res.status(429).json({
        error: 'DAILY_UPLOAD_LIMIT_REACHED',
        message: `Daily upload cap is ${dailyMax} videos per day.`,
      });
    }

    const videoId = crypto.randomUUID();
    const ext = MIME_EXT[mimeType];
    const objectPath = `videos/${req.user.id}/${videoId}.${ext}`;
    const signed = await createSignedUploadUrl({
      objectPath,
      contentType: mimeType,
      maxBytes: config.maxUploadBytes,
    });

    await query(
      `INSERT INTO public.videos (
         id, creator_id, gcs_object_path, mime_type, file_size_bytes,
         caption, category, duration_seconds, is_ai_generated, ai_label,
         allow_download, allow_comments, status, moderation
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'processing','pending')`,
      [
        videoId,
        req.user.id,
        objectPath,
        mimeType,
        Math.round(size),
        String(caption).slice(0, 1000),
        String(category).slice(0, 50),
        Number(durationSeconds),
        Boolean(isAiGenerated),
        isAiGenerated ? 'AI Generated' : null,
        Boolean(allowDownload),
        Boolean(allowComments),
      ],
    );

    res.status(201).json({
      videoId,
      objectPath,
      uploadUrl: signed.url,
      expiresAt: signed.expiresAt,
      requiredHeaders: {
        'Content-Type': mimeType,
        'x-goog-content-length-range': `1,${config.maxUploadBytes}`,
      },
    });
  }),
);

app.post(
  '/api/videos/:id/complete',
  requireDb,
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return res.status(400).json({ error: 'INVALID_VIDEO_ID' });

    const existing = await query('SELECT * FROM public.videos WHERE id = $1 LIMIT 1', [id]);
    if (!existing.rows.length) return res.status(404).json({ error: 'VIDEO_NOT_FOUND' });
    const video = existing.rows[0];
    if (video.creator_id !== req.user.id) return res.status(403).json({ error: 'FORBIDDEN' });
    if (video.status !== 'processing') {
      return res.json({ videoId: video.id, status: video.status, moderation: video.moderation });
    }

    const meta = await getObjectMetadata(video.gcs_object_path);
    if (!meta) return res.status(400).json({ error: 'UPLOAD_OBJECT_MISSING' });
    if (meta.sizeBytes <= 0 || meta.sizeBytes > config.maxUploadBytes) {
      await deleteVideoObject(video.gcs_object_path).catch(() => {});
      return res.status(400).json({ error: 'UPLOAD_SIZE_INVALID' });
    }
    if (!config.allowedVideoMimeTypes.has(meta.contentType)) {
      await deleteVideoObject(video.gcs_object_path).catch(() => {});
      return res.status(400).json({ error: 'UPLOAD_MIME_INVALID' });
    }

    const publishNow = config.autoPublishUploads;
    const now = new Date();
    const expiresAt = computeExpiresAt(now, 0);

    const updated = await query(
      `UPDATE public.videos
       SET file_size_bytes = $2,
           status = $3::public.video_status,
           moderation = $4::public.moderation_status,
           published_at = CASE WHEN $3 = 'published' THEN $5::timestamptz ELSE NULL END,
           expires_at = CASE WHEN $3 = 'published' THEN $6::timestamptz ELSE NULL END,
           updated_at = now()
       WHERE id = $1
       RETURNING id, status, moderation, published_at, expires_at`,
      [
        video.id,
        meta.sizeBytes,
        publishNow ? 'published' : 'processing',
        publishNow ? 'approved' : 'pending',
        now.toISOString(),
        expiresAt.toISOString(),
      ],
    );
    res.json(updated.rows[0]);
  }),
);

app.delete(
  '/api/videos/:id',
  requireDb,
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return res.status(400).json({ error: 'INVALID_VIDEO_ID' });

    const policyViolation = Boolean(req.body?.policyViolation);
    const reason = String(req.body?.reason || '').slice(0, 500) || null;

    const deleted = await withTransaction(async (client) => {
      const found = await client.query('SELECT * FROM public.videos WHERE id = $1 FOR UPDATE', [id]);
      if (!found.rows.length) return { error: 404 };
      const video = found.rows[0];
      const isAdmin = req.user.role === 'admin';
      if (video.creator_id !== req.user.id && !isAdmin) return { error: 403 };

      const deletionType = isAdmin && video.creator_id !== req.user.id ? 'admin' : 'creator';
      // Creator deletion excludes views; admin deletion retains views except policy violations.
      const viewsCountForMetrics = deletionType === 'admin' ? !policyViolation : false;

      await client.query(
        `UPDATE public.videos
         SET status = 'removed', deleted_by = $2, deleted_at = now(), deletion_reason = $3, updated_at = now()
         WHERE id = $1`,
        [video.id, req.user.id, reason],
      );
      await client.query(
        `INSERT INTO public.video_deletion_history (
           video_id, creator_id, deleted_by, deletion_type, reason, views_at_deletion, views_count_for_metrics
         ) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [video.id, video.creator_id, req.user.id, deletionType, reason, video.total_views, viewsCountForMetrics],
      );
      return { video, deletionType, viewsCountForMetrics };
    });

    if (deleted.error === 404) return res.status(404).json({ error: 'VIDEO_NOT_FOUND' });
    if (deleted.error === 403) return res.status(403).json({ error: 'FORBIDDEN' });

    await deleteVideoObject(deleted.video.gcs_object_path).catch((err) => {
      console.error('Failed to delete GCS video object:', err.message);
    });
    res.json({
      deleted: true,
      videoId: deleted.video.id,
      deletionType: deleted.deletionType,
      viewsCountForMetrics: deleted.viewsCountForMetrics,
    });
  }),
);

// ---------------------------------------------------------------------------
// Social actions: like, save, follow, comments, views
// ---------------------------------------------------------------------------
app.post(
  '/api/videos/:id/like',
  requireDb,
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return res.status(400).json({ error: 'INVALID_VIDEO_ID' });
    const likeCount = await withTransaction(async (client) => {
      const ins = await client.query(
        'INSERT INTO public.video_likes (user_id, video_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING video_id',
        [req.user.id, id],
      );
      if (ins.rows.length > 0) {
        const up = await client.query(
          'UPDATE public.videos SET like_count = like_count + 1 WHERE id = $1 RETURNING like_count',
          [id],
        );
        return Number(up.rows[0]?.like_count || 0);
      }
      const cur = await client.query('SELECT like_count FROM public.videos WHERE id = $1', [id]);
      return Number(cur.rows[0]?.like_count || 0);
    });
    res.json({ liked: true, likeCount });
  }),
);

app.delete(
  '/api/videos/:id/like',
  requireDb,
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return res.status(400).json({ error: 'INVALID_VIDEO_ID' });
    const likeCount = await withTransaction(async (client) => {
      const del = await client.query(
        'DELETE FROM public.video_likes WHERE user_id = $1 AND video_id = $2 RETURNING video_id',
        [req.user.id, id],
      );
      if (del.rows.length > 0) {
        const up = await client.query(
          'UPDATE public.videos SET like_count = GREATEST(0, like_count - 1) WHERE id = $1 RETURNING like_count',
          [id],
        );
        return Number(up.rows[0]?.like_count || 0);
      }
      const cur = await client.query('SELECT like_count FROM public.videos WHERE id = $1', [id]);
      return Number(cur.rows[0]?.like_count || 0);
    });
    res.json({ liked: false, likeCount });
  }),
);

app.post(
  '/api/videos/:id/save',
  requireDb,
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return res.status(400).json({ error: 'INVALID_VIDEO_ID' });
    await query(
      'INSERT INTO public.video_saves (user_id, video_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [req.user.id, id],
    );
    res.json({ saved: true });
  }),
);

app.delete(
  '/api/videos/:id/save',
  requireDb,
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return res.status(400).json({ error: 'INVALID_VIDEO_ID' });
    await query('DELETE FROM public.video_saves WHERE user_id = $1 AND video_id = $2', [
      req.user.id,
      id,
    ]);
    res.json({ saved: false });
  }),
);

app.post(
  '/api/users/:id/follow',
  requireDb,
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return res.status(400).json({ error: 'INVALID_USER_ID' });
    if (id === req.user.id) return res.status(400).json({ error: 'CANNOT_FOLLOW_SELF' });
    await query(
      'INSERT INTO public.follows (follower_id, following_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [req.user.id, id],
    );
    res.json({ following: true });
  }),
);

app.delete(
  '/api/users/:id/follow',
  requireDb,
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return res.status(400).json({ error: 'INVALID_USER_ID' });
    await query('DELETE FROM public.follows WHERE follower_id = $1 AND following_id = $2', [
      req.user.id,
      id,
    ]);
    res.json({ following: false });
  }),
);

app.get(
  '/api/videos/:id/comments',
  requireDb,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return res.status(400).json({ error: 'INVALID_VIDEO_ID' });
    const limit = Math.min(Math.max(Number.parseInt(String(req.query.limit || '20'), 10) || 20, 1), 50);
    const offset = Math.max(Number.parseInt(String(req.query.offset || '0'), 10) || 0, 0);
    const result = await query(
      `SELECT c.id, c.body, c.parent_id, c.created_at, p.id AS user_id, p.username, p.display_name
       FROM public.comments c
       JOIN public.profiles p ON p.id = c.user_id
       WHERE c.video_id = $1 AND c.is_hidden = false
       ORDER BY c.created_at DESC
       LIMIT $2 OFFSET $3`,
      [id, limit, offset],
    );
    res.json({ items: result.rows, nextOffset: result.rows.length === limit ? offset + limit : null });
  }),
);

app.post(
  '/api/videos/:id/comments',
  requireDb,
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return res.status(400).json({ error: 'INVALID_VIDEO_ID' });
    const body = String(req.body?.body || '').trim();
    if (!body || body.length > 2000) {
      return res.status(400).json({ error: 'INVALID_COMMENT_BODY' });
    }
    const created = await withTransaction(async (client) => {
      const video = await client.query(
        "SELECT allow_comments FROM public.videos WHERE id = $1 AND status = 'published' FOR UPDATE",
        [id],
      );
      if (!video.rows.length) return { error: 404 };
      if (!video.rows[0].allow_comments) return { error: 403 };
      const ins = await client.query(
        'INSERT INTO public.comments (video_id, user_id, body) VALUES ($1, $2, $3) RETURNING id, body, created_at',
        [id, req.user.id, body],
      );
      await client.query('UPDATE public.videos SET comment_count = comment_count + 1 WHERE id = $1', [id]);
      return { comment: ins.rows[0] };
    });
    if (created.error === 404) return res.status(404).json({ error: 'VIDEO_NOT_FOUND' });
    if (created.error === 403) return res.status(403).json({ error: 'COMMENTS_DISABLED' });
    res.status(201).json(created.comment);
  }),
);

app.delete(
  '/api/comments/:id',
  requireDb,
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return res.status(400).json({ error: 'INVALID_COMMENT_ID' });
    const result = await withTransaction(async (client) => {
      const found = await client.query('SELECT * FROM public.comments WHERE id = $1 FOR UPDATE', [id]);
      if (!found.rows.length) return { error: 404 };
      const comment = found.rows[0];
      if (comment.user_id !== req.user.id && !['moderator', 'admin'].includes(req.user.role)) {
        return { error: 403 };
      }
      await client.query('DELETE FROM public.comments WHERE id = $1', [id]);
      await client.query('UPDATE public.videos SET comment_count = GREATEST(0, comment_count - 1) WHERE id = $1', [comment.video_id]);
      return { ok: true };
    });
    if (result.error === 404) return res.status(404).json({ error: 'COMMENT_NOT_FOUND' });
    if (result.error === 403) return res.status(403).json({ error: 'FORBIDDEN' });
    res.json({ deleted: true });
  }),
);

app.post(
  '/api/videos/:id/view',
  requireDb,
  optionalAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return res.status(400).json({ error: 'INVALID_VIDEO_ID' });
    const watchSeconds = Math.min(Math.max(Number(req.body?.watchSeconds) || 0, 0), 300);

    const outcome = await withTransaction(async (client) => {
      const found = await client.query(
        "SELECT id, creator_id, duration_seconds, total_views, valid_views, published_at, expires_at FROM public.videos WHERE id = $1 AND status = 'published' FOR UPDATE",
        [id],
      );
      if (!found.rows.length) return null;
      const video = found.rows[0];
      const valid = isViewValid(watchSeconds, video.duration_seconds);
      await client.query(
        'INSERT INTO public.video_views (video_id, viewer_id, watch_seconds, is_valid) VALUES ($1, $2, $3, $4)',
        [video.id, req.user?.id || null, watchSeconds, valid],
      );
      const nextTotalViews = Number(video.total_views) + 1;
      const nextValidViews = Number(video.valid_views) + (valid ? 1 : 0);
      const baseDate = video.published_at || new Date();
      const computedExpiry = computeExpiresAt(baseDate, nextTotalViews);
      const nextExpiry =
        !video.expires_at || computedExpiry > new Date(video.expires_at)
          ? computedExpiry
          : new Date(video.expires_at);

      await client.query(
        'UPDATE public.videos SET total_views = $2, valid_views = $3, expires_at = $4, updated_at = now() WHERE id = $1',
        [video.id, nextTotalViews, nextValidViews, nextExpiry.toISOString()],
      );
      if (valid) {
        await client.query(
          `INSERT INTO public.creator_metrics_daily (creator_id, metric_date, valid_views, watch_seconds)
           VALUES ($1, CURRENT_DATE, 1, $2)
           ON CONFLICT (creator_id, metric_date)
           DO UPDATE SET
             valid_views = public.creator_metrics_daily.valid_views + 1,
             watch_seconds = public.creator_metrics_daily.watch_seconds + EXCLUDED.watch_seconds`,
          [video.creator_id, watchSeconds],
        );
      }
      return { totalViews: nextTotalViews, validView: valid };
    });

    if (!outcome) return res.status(404).json({ error: 'VIDEO_NOT_FOUND' });
    res.json(outcome);
  }),
);

// ---------------------------------------------------------------------------
// Profile, Creator Dashboard, Gifts & Coins (transactional ledger)
// ---------------------------------------------------------------------------
app.get(
  '/api/me',
  requireDb,
  requireAuth,
  asyncHandler(async (req, res) => {
    const [walletRes, followersRes, metrics30dRes, lifetimeRes, deletionsRes] = await Promise.all([
      query('SELECT balance FROM public.coin_wallets WHERE user_id = $1', [req.user.id]),
      query('SELECT count(*)::int AS cnt FROM public.follows WHERE following_id = $1', [req.user.id]),
      query(
        `SELECT COALESCE(sum(valid_views), 0)::bigint AS valid_views,
                COALESCE(sum(watch_seconds), 0)::numeric AS watch_seconds
         FROM public.creator_metrics_daily
         WHERE creator_id = $1 AND metric_date >= CURRENT_DATE - INTERVAL '30 days'`,
        [req.user.id],
      ),
      query(
        `SELECT COALESCE(sum(total_views), 0)::bigint AS active_views
         FROM public.videos
         WHERE creator_id = $1 AND status <> 'removed'`,
        [req.user.id],
      ),
      query(
        `SELECT id, video_id, deletion_type, reason, views_at_deletion, views_count_for_metrics, created_at
         FROM public.video_deletion_history
         WHERE creator_id = $1
         ORDER BY created_at DESC
         LIMIT 50`,
        [req.user.id],
      ),
    ]);

    const followers = followersRes.rows[0].cnt;
    const validViews30d = Number(metrics30dRes.rows[0].valid_views || 0);
    const watchHours30d = Number(metrics30dRes.rows[0].watch_seconds || 0) / 3600;

    res.json({
      profile: {
        id: req.user.id,
        username: req.user.username,
        displayName: req.user.display_name,
        bio: req.user.bio,
        role: req.user.role,
        isCreator: req.user.is_creator,
        creatorStatus: req.user.creator_status,
      },
      wallet: {
        coins: Number(walletRes.rows[0]?.balance || 0),
        cashConversionEnabled: false,
      },
      dashboard: {
        followers,
        monthlyViews: validViews30d,
        lifetimeViews: Number(lifetimeRes.rows[0].active_views || 0),
        watchHours30d: Number(watchHours30d.toFixed(2)),
        eligibility: checkCreatorEligibility({ followers, validViews30d, watchHours30d }),
      },
      deletionHistory: deletionsRes.rows,
    });
  }),
);

app.patch(
  '/api/me',
  requireDb,
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const { displayName, username, bio } = req.body || {};
    const updates = [];
    const params = [req.user.id];

    if (typeof displayName === 'string') {
      const cleanName = displayName.trim().slice(0, 80);
      if (!cleanName) return res.status(400).json({ error: 'INVALID_DISPLAY_NAME' });
      params.push(cleanName);
      updates.push(`display_name = $${params.length}`);
    }

    if (typeof username === 'string') {
      const cleanUser = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
      if (cleanUser.length < 3 || cleanUser.length > 24) {
        return res.status(400).json({ error: 'INVALID_USERNAME', message: 'Username must be 3-24 characters (a-z, 0-9, _).' });
      }
      params.push(cleanUser);
      updates.push(`username = $${params.length}`);
    }

    if (typeof bio === 'string') {
      params.push(bio.trim().slice(0, 500));
      updates.push(`bio = $${params.length}`);
    }

    if (!updates.length) return res.status(400).json({ error: 'NO_CHANGES' });
    updates.push('updated_at = now()');

    try {
      const updated = await query(
        `UPDATE public.profiles SET ${updates.join(', ')} WHERE id = $1
         RETURNING id, username, display_name, bio, role, is_creator, creator_status`,
        params,
      );
      const row = updated.rows[0];
      res.json({
        profile: {
          id: row.id,
          username: row.username,
          displayName: row.display_name,
          bio: row.bio,
          role: row.role,
          isCreator: row.is_creator,
          creatorStatus: row.creator_status,
        },
      });
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ error: 'USERNAME_TAKEN' });
      }
      throw err;
    }
  }),
);

app.get(
  '/api/me/saved',
  requireDb,
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT v.*, p.username, p.display_name, p.is_creator,
              EXISTS(SELECT 1 FROM public.video_likes vl WHERE vl.video_id = v.id AND vl.user_id = $1) AS liked_by_me,
              true AS saved_by_me,
              EXISTS(SELECT 1 FROM public.follows f WHERE f.following_id = v.creator_id AND f.follower_id = $1) AS following_creator
       FROM public.video_saves vs
       JOIN public.videos v ON v.id = vs.video_id
       JOIN public.profiles p ON p.id = v.creator_id
       WHERE vs.user_id = $1 AND v.status = 'published'
       ORDER BY vs.created_at DESC
       LIMIT 30`,
      [req.user.id],
    );
    const items = await Promise.all(result.rows.map((row) => formatVideoRow(row, req.user.id)));
    res.json({ items });
  }),
);

app.get(
  '/api/inbox',
  requireDb,
  requireAuth,
  asyncHandler(async (req, res) => {
    const [giftsRes, commentsRes, deletionsRes] = await Promise.all([
      query(
        `SELECT gt.id, gt.quantity, gt.coins_spent, gt.created_at, g.name AS gift_name, p.username AS sender_username
         FROM public.gift_transactions gt
         JOIN public.gifts g ON g.id = gt.gift_id
         JOIN public.profiles p ON p.id = gt.sender_id
         WHERE gt.receiver_id = $1
         ORDER BY gt.created_at DESC
         LIMIT 20`,
        [req.user.id],
      ),
      query(
        `SELECT c.id, c.body, c.created_at, c.video_id, p.username AS commenter_username
         FROM public.comments c
         JOIN public.videos v ON v.id = c.video_id
         JOIN public.profiles p ON p.id = c.user_id
         WHERE v.creator_id = $1 AND c.user_id <> $1 AND c.is_hidden = false
         ORDER BY c.created_at DESC
         LIMIT 20`,
        [req.user.id],
      ),
      query(
        `SELECT id, deletion_type, reason, views_at_deletion, views_count_for_metrics, created_at
         FROM public.video_deletion_history
         WHERE creator_id = $1
         ORDER BY created_at DESC
         LIMIT 10`,
        [req.user.id],
      ),
    ]);
    res.json({
      gifts: giftsRes.rows,
      comments: commentsRes.rows,
      deletions: deletionsRes.rows,
    });
  }),
);

app.post(
  '/api/creator/apply',
  requireDb,
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const [followersRes, metrics30dRes] = await Promise.all([
      query('SELECT count(*)::int AS cnt FROM public.follows WHERE following_id = $1', [req.user.id]),
      query(
        `SELECT COALESCE(sum(valid_views), 0)::bigint AS valid_views,
                COALESCE(sum(watch_seconds), 0)::numeric AS watch_seconds
         FROM public.creator_metrics_daily
         WHERE creator_id = $1 AND metric_date >= CURRENT_DATE - INTERVAL '30 days'`,
        [req.user.id],
      ),
    ]);
    const followers = followersRes.rows[0].cnt;
    const validViews30d = Number(metrics30dRes.rows[0].valid_views || 0);
    const watchHours30d = Number(metrics30dRes.rows[0].watch_seconds || 0) / 3600;
    const check = checkCreatorEligibility({ followers, validViews30d, watchHours30d });
    if (!check.eligible) {
      return res.status(400).json({ error: 'NOT_ELIGIBLE', ...check });
    }
    const ins = await query(
      `INSERT INTO public.creator_applications (user_id, status, followers_30d, valid_views_30d, watch_hours_30d)
       VALUES ($1, 'pending_verification', $2, $3, $4)
       RETURNING id, status, created_at`,
      [req.user.id, followers, validViews30d, watchHours30d],
    );
    await query(
      "UPDATE public.profiles SET creator_status = 'pending_verification', updated_at = now() WHERE id = $1",
      [req.user.id],
    );
    res.status(201).json(ins.rows[0]);
  }),
);

app.get(
  '/api/gifts',
  requireDb,
  asyncHandler(async (_req, res) => {
    const result = await query(
      'SELECT id, slug, name, image_path, coin_price FROM public.gifts WHERE is_active = true ORDER BY sort_order ASC',
    );
    res.json({ items: result.rows, cashConversionEnabled: false });
  }),
);

app.post(
  '/api/gifts/send',
  requireDb,
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const { giftId, receiverId, videoId = null, quantity = 1, idempotencyKey } = req.body || {};
    if (!isUuid(giftId) || !isUuid(receiverId)) {
      return res.status(400).json({ error: 'INVALID_GIFT_REQUEST' });
    }
    if (videoId !== null && !isUuid(videoId)) {
      return res.status(400).json({ error: 'INVALID_VIDEO_ID' });
    }
    if (receiverId === req.user.id) {
      return res.status(400).json({ error: 'CANNOT_GIFT_SELF' });
    }
    const qty = Number.parseInt(String(quantity), 10);
    if (!Number.isFinite(qty) || qty < 1 || qty > 100) {
      return res.status(400).json({ error: 'INVALID_QUANTITY' });
    }
    const idemKey = idempotencyKey ? String(idempotencyKey).slice(0, 128) : null;

    const tx = await withTransaction(async (client) => {
      if (idemKey) {
        const dup = await client.query(
          'SELECT id, coins_spent FROM public.gift_transactions WHERE idempotency_key = $1 LIMIT 1',
          [idemKey],
        );
        if (dup.rows.length > 0) return { duplicate: true, transaction: dup.rows[0] };
      }

      const giftRes = await client.query(
        'SELECT id, name, coin_price FROM public.gifts WHERE id = $1 AND is_active = true LIMIT 1',
        [giftId],
      );
      if (!giftRes.rows.length) return { error: 404, code: 'GIFT_NOT_FOUND' };
      const totalCoins = BigInt(giftRes.rows[0].coin_price) * BigInt(qty);

      // Lock wallets in deterministic UUID order to prevent deadlocks.
      const orderedIds = [req.user.id, receiverId].sort();
      for (const uid of orderedIds) {
        await client.query(
          'INSERT INTO public.coin_wallets (user_id, balance) VALUES ($1, 0) ON CONFLICT DO NOTHING',
          [uid],
        );
        await client.query('SELECT user_id, balance FROM public.coin_wallets WHERE user_id = $1 FOR UPDATE', [uid]);
      }

      const senderWallet = await client.query(
        'SELECT balance FROM public.coin_wallets WHERE user_id = $1',
        [req.user.id],
      );
      if (BigInt(senderWallet.rows[0].balance) < totalCoins) {
        return { error: 400, code: 'INSUFFICIENT_COINS' };
      }

      const updatedSender = await client.query(
        'UPDATE public.coin_wallets SET balance = balance - $2, updated_at = now() WHERE user_id = $1 RETURNING balance',
        [req.user.id, totalCoins.toString()],
      );
      await client.query(
        'UPDATE public.coin_wallets SET balance = balance + $2, updated_at = now() WHERE user_id = $1',
        [receiverId, totalCoins.toString()],
      );

      const giftTx = await client.query(
        `INSERT INTO public.gift_transactions (sender_id, receiver_id, video_id, gift_id, quantity, coins_spent, idempotency_key)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING id, coins_spent, created_at`,
        [req.user.id, receiverId, videoId, giftId, qty, totalCoins.toString(), idemKey],
      );

      await client.query(
        `INSERT INTO public.coin_ledger (user_id, entry_type, amount, related_user_id, video_id, idempotency_key, note)
         VALUES ($1,'gift_sent',$2,$3,$4,$5,$6)`,
        [req.user.id, totalCoins.toString(), receiverId, videoId, idemKey ? `${idemKey}:sent` : null, `Sent ${qty}x ${giftRes.rows[0].name}`],
      );
      await client.query(
        `INSERT INTO public.coin_ledger (user_id, entry_type, amount, related_user_id, video_id, idempotency_key, note)
         VALUES ($1,'gift_received',$2,$3,$4,$5,$6)`,
        [receiverId, totalCoins.toString(), req.user.id, videoId, idemKey ? `${idemKey}:recv` : null, `Received ${qty}x ${giftRes.rows[0].name}`],
      );

      return {
        transaction: giftTx.rows[0],
        senderBalance: Number(updatedSender.rows[0].balance),
      };
    });

    if (tx.error) return res.status(tx.error).json({ error: tx.code });
    res.status(201).json(tx);
  }),
);

// ---------------------------------------------------------------------------
// Reports & Admin Moderation
// ---------------------------------------------------------------------------
app.post(
  '/api/reports',
  requireDb,
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const { videoId = null, commentId = null, reason, details = null } = req.body || {};
    if (!videoId && !commentId) return res.status(400).json({ error: 'TARGET_REQUIRED' });
    if ((videoId && !isUuid(videoId)) || (commentId && !isUuid(commentId))) {
      return res.status(400).json({ error: 'INVALID_TARGET_ID' });
    }
    const cleanReason = String(reason || '').trim().slice(0, 120);
    if (cleanReason.length < 2) return res.status(400).json({ error: 'REASON_REQUIRED' });

    const ins = await query(
      `INSERT INTO public.reports (reporter_id, video_id, comment_id, reason, details)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING id, status, created_at`,
      [req.user.id, videoId, commentId, cleanReason, details ? String(details).slice(0, 2000) : null],
    );
    res.status(201).json(ins.rows[0]);
  }),
);

app.get(
  '/api/admin/overview',
  requireDb,
  requireAuth,
  requireRole('moderator', 'admin'),
  asyncHandler(async (_req, res) => {
    const [pendingVideos, openReports, settings] = await Promise.all([
      query(
        `SELECT v.id, v.caption, v.duration_seconds, v.is_ai_generated, v.moderation, v.created_at, p.username
         FROM public.videos v
         JOIN public.profiles p ON p.id = v.creator_id
         WHERE v.moderation IN ('pending', 'flagged')
         ORDER BY v.created_at ASC
         LIMIT 50`,
      ),
      query(
        `SELECT id, video_id, comment_id, reason, details, status, created_at
         FROM public.reports
         WHERE status IN ('open', 'reviewing')
         ORDER BY created_at ASC
         LIMIT 50`,
      ),
      query('SELECT key, value, updated_at FROM public.app_settings ORDER BY key'),
    ]);
    res.json({
      pendingVideos: pendingVideos.rows,
      openReports: openReports.rows,
      settings: settings.rows,
    });
  }),
);

app.post(
  '/api/admin/videos/:id/moderate',
  requireDb,
  requireAuth,
  requireRole('moderator', 'admin'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return res.status(400).json({ error: 'INVALID_VIDEO_ID' });
    const { decision, reason = null, adminDownloadOverride = undefined } = req.body || {};
    if (!['approved', 'flagged', 'rejected'].includes(decision)) {
      return res.status(400).json({ error: 'INVALID_DECISION' });
    }

    const updated = await withTransaction(async (client) => {
      const found = await client.query('SELECT * FROM public.videos WHERE id = $1 FOR UPDATE', [id]);
      if (!found.rows.length) return null;
      const video = found.rows[0];
      const nextStatus =
        decision === 'approved' ? 'published' : decision === 'rejected' ? 'rejected' : 'processing';
      const now = new Date();
      const publishedAt = decision === 'approved' ? video.published_at || now : video.published_at;
      const expiresAt =
        decision === 'approved' ? computeExpiresAt(publishedAt, video.total_views) : video.expires_at;
      const overrideVal =
        typeof adminDownloadOverride === 'boolean' || adminDownloadOverride === null
          ? adminDownloadOverride
          : video.admin_download_override;

      const row = await client.query(
        `UPDATE public.videos
         SET moderation = $2::public.moderation_status,
             status = $3::public.video_status,
             published_at = $4,
             expires_at = $5,
             admin_download_override = $6,
             updated_at = now()
         WHERE id = $1
         RETURNING id, status, moderation, published_at, expires_at, admin_download_override`,
        [id, decision, nextStatus, publishedAt, expiresAt, overrideVal],
      );
      await client.query(
        `INSERT INTO public.moderation_events (video_id, actor_id, source, decision, reason)
         VALUES ($1, $2, 'admin', $3, $4)`,
        [id, req.user.id, decision, reason ? String(reason).slice(0, 500) : null],
      );
      return row.rows[0];
    });

    if (!updated) return res.status(404).json({ error: 'VIDEO_NOT_FOUND' });
    res.json(updated);
  }),
);

app.patch(
  '/api/admin/settings/:key',
  requireDb,
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const allowedKeys = new Set(['ads_enabled', 'upload_limit', 'maintenance_mode']);
    const { key } = req.params;
    if (!allowedKeys.has(key)) return res.status(400).json({ error: 'INVALID_SETTING_KEY' });
    const value = req.body?.value;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return res.status(400).json({ error: 'INVALID_SETTING_VALUE' });
    }
    const result = await query(
      `INSERT INTO public.app_settings (key, value, updated_by, updated_at)
       VALUES ($1, $2::jsonb, $3, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()
       RETURNING key, value, updated_at`,
      [key, JSON.stringify(value), req.user.id],
    );
    res.json(result.rows[0]);
  }),
);

// ---------------------------------------------------------------------------
// Internal Cloud Scheduler job: retention auto-delete (7/12/18/30 days)
// ---------------------------------------------------------------------------
app.post(
  '/api/internal/run-retention',
  requireDb,
  asyncHandler(async (req, res) => {
    const provided = req.headers['x-cron-secret'];
    if (!config.internalCronSecret || !safeEqualSecret(provided, config.internalCronSecret)) {
      return res.status(403).json({ error: 'FORBIDDEN' });
    }

    const runRes = await query('INSERT INTO public.retention_runs DEFAULT VALUES RETURNING id');
    const runId = runRes.rows[0].id;
    let expiredCount = 0;
    let storageDeletedCount = 0;
    const errors = [];

    const candidates = await query(
      `SELECT id, creator_id, gcs_object_path, total_views
       FROM public.videos
       WHERE status = 'published' AND expires_at IS NOT NULL AND expires_at <= now()
       LIMIT 200`,
    );

    for (const video of candidates.rows) {
      try {
        await withTransaction(async (client) => {
          await client.query(
            `UPDATE public.videos SET status = 'expired', deleted_at = now(), deletion_reason = 'retention_expired', updated_at = now()
             WHERE id = $1 AND status = 'published'`,
            [video.id],
          );
          await client.query(
            `INSERT INTO public.video_deletion_history (
               video_id, creator_id, deleted_by, deletion_type, reason, views_at_deletion, views_count_for_metrics
             ) VALUES ($1,$2,NULL,'automatic','retention_expired',$3,false)`,
            [video.id, video.creator_id, video.total_views],
          );
        });
        expiredCount += 1;
        if (isStorageConfigured()) {
          await deleteVideoObject(video.gcs_object_path);
          storageDeletedCount += 1;
        }
      } catch (err) {
        errors.push({ videoId: video.id, message: err.message });
      }
    }

    await query(
      `UPDATE public.retention_runs
       SET expired_count = $2, storage_deleted_count = $3, errors = $4::jsonb, completed_at = now()
       WHERE id = $1`,
      [runId, expiredCount, storageDeletedCount, JSON.stringify(errors)],
    );

    res.json({ runId, expiredCount, storageDeletedCount, errors });
  }),
);

// ---------------------------------------------------------------------------
// Strict allowlist for static PWA assets (never expose server/, gcp/, .env)
// ---------------------------------------------------------------------------
const STATIC_FILES = new Map([
  ['/', { file: 'index.html', cache: 'no-cache' }],
  ['/index.html', { file: 'index.html', cache: 'no-cache' }],
  ['/app.css', { file: 'app.css', cache: 'no-cache', type: 'text/css' }],
  ['/app.js', { file: 'app.js', cache: 'no-cache', type: 'application/javascript' }],
  ['/portal.css', { file: 'portal.css', cache: 'no-cache', type: 'text/css' }],
  ['/creator.html', { file: 'creator.html', cache: 'no-cache', type: 'text/html' }],
  ['/creator.js', { file: 'creator.js', cache: 'no-cache', type: 'application/javascript' }],
  ['/admin.html', { file: 'admin.html', cache: 'no-cache', type: 'text/html' }],
  ['/admin.js', { file: 'admin.js', cache: 'no-cache', type: 'application/javascript' }],
  ['/supabase-client.js', { file: 'supabase-client.js', cache: 'no-cache', type: 'application/javascript' }],
  ['/supabase-config.js', { file: 'supabase-config.js', cache: 'no-cache', type: 'application/javascript' }],
  ['/sw.js', { file: 'sw.js', cache: 'no-cache' }],
  ['/manifest.webmanifest', { file: 'manifest.webmanifest', cache: 'no-cache', type: 'application/manifest+json' }],
  ['/vtube-logo-transparent.png', { file: 'vtube-logo-transparent.png', cache: 'public, max-age=86400' }],
  ['/vtube-icon-192-transparent.png', { file: 'vtube-icon-192-transparent.png', cache: 'public, max-age=86400' }],
  ['/vtube-icon-512-transparent.png', { file: 'vtube-icon-512-transparent.png', cache: 'public, max-age=86400' }],
  ['/vtube-master-logo.png', { file: 'vtube-master-logo.png', cache: 'public, max-age=86400' }],
  ['/vtube-icon-192.png', { file: 'vtube-icon-192.png', cache: 'public, max-age=86400' }],
  ['/vtube-icon-512.png', { file: 'vtube-icon-512.png', cache: 'public, max-age=86400' }],
]);

app.get(Array.from(STATIC_FILES.keys()), (req, res) => {
  const entry = STATIC_FILES.get(req.path);
  res.setHeader('Cache-Control', entry.cache);
  if (entry.type) res.type(entry.type);
  res.sendFile(path.join(ROOT_DIR, entry.file));
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API_NOT_FOUND' });
});

app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) {
    console.error('Unhandled server error:', err);
  }
  res.status(status).json({
    error: status >= 500 ? 'INTERNAL_SERVER_ERROR' : err.message,
  });
});

const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(`VTube server listening on port ${config.port}`);
});

const shutdown = async () => {
  console.log('Shutting down gracefully...');
  server.close(async () => {
    await closeDb();
    process.exit(0);
  });
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
