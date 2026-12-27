// Core VTube business rules (pure functions, unit-tested).

export const VIDEO_MIN_DURATION_SEC = 10;
export const VIDEO_MAX_DURATION_SEC = 30;
export const CREATOR_ELIGIBILITY = Object.freeze({
  minFollowers: 1000,
  minValidViews30d: 500_000,
  minWatchHours30d: 1000,
});

/**
 * Retention days based on total views:
 * 0-99 -> 7 days
 * 100-999 -> 12 days
 * 1,000-99,999 -> 18 days
 * 100,000+ -> 30 days
 */
export function retentionDaysForViews(views) {
  const safeViews = Math.max(0, Number(views) || 0);
  if (safeViews >= 100_000) return 30;
  if (safeViews >= 1_000) return 18;
  if (safeViews >= 100) return 12;
  return 7;
}

export function computeExpiresAt(baseDate, views) {
  const base = baseDate instanceof Date ? baseDate : new Date(baseDate);
  const days = retentionDaysForViews(views);
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
}

export function isDurationValid(durationSeconds) {
  const d = Number(durationSeconds);
  return Number.isFinite(d) && d >= VIDEO_MIN_DURATION_SEC && d <= VIDEO_MAX_DURATION_SEC;
}

/**
 * Creator controls download availability; admin can override (true/false/null).
 */
export function resolveDownloadAllowed({ allowDownload, adminDownloadOverride }) {
  if (typeof adminDownloadOverride === 'boolean') return adminDownloadOverride;
  return Boolean(allowDownload);
}

/**
 * A view counts as valid once the viewer watches at least 3 seconds or 30% of the video.
 */
export function isViewValid(watchSeconds, durationSeconds) {
  const watched = Number(watchSeconds);
  const duration = Number(durationSeconds);
  if (!Number.isFinite(watched) || watched <= 0) return false;
  if (!Number.isFinite(duration) || duration <= 0) return watched >= 3;
  return watched >= Math.min(3, duration * 0.3);
}

export function checkCreatorEligibility({ followers, validViews30d, watchHours30d }) {
  const f = Number(followers) || 0;
  const v = Number(validViews30d) || 0;
  const w = Number(watchHours30d) || 0;
  return {
    eligible:
      f >= CREATOR_ELIGIBILITY.minFollowers &&
      v >= CREATOR_ELIGIBILITY.minValidViews30d &&
      w >= CREATOR_ELIGIBILITY.minWatchHours30d,
    requirements: CREATOR_ELIGIBILITY,
    progress: {
      followers: f,
      validViews30d: v,
      watchHours30d: Number(w.toFixed(2)),
    },
  };
}

export function sanitizeUsername(raw, fallbackSuffix) {
  const base = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 18);
  const candidate = base.length >= 3 ? base : `user_${String(fallbackSuffix).slice(0, 12)}`;
  return candidate.slice(0, 24);
}
