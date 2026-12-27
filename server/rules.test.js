import test from 'node:test';
import assert from 'node:assert/strict';
import {
  retentionDaysForViews,
  computeExpiresAt,
  isDurationValid,
  resolveDownloadAllowed,
  isViewValid,
  checkCreatorEligibility,
} from './rules.js';

test('retentionDaysForViews matches documented tiers', () => {
  assert.equal(retentionDaysForViews(0), 7);
  assert.equal(retentionDaysForViews(99), 7);
  assert.equal(retentionDaysForViews(100), 12);
  assert.equal(retentionDaysForViews(999), 12);
  assert.equal(retentionDaysForViews(1000), 18);
  assert.equal(retentionDaysForViews(99999), 18);
  assert.equal(retentionDaysForViews(100000), 30);
  assert.equal(retentionDaysForViews(2500000), 30);
});

test('computeExpiresAt adds retention window to base date', () => {
  const base = new Date('2026-01-01T00:00:00.000Z');
  assert.equal(computeExpiresAt(base, 50).toISOString(), '2026-01-08T00:00:00.000Z');
  assert.equal(computeExpiresAt(base, 1500).toISOString(), '2026-01-19T00:00:00.000Z');
});

test('isDurationValid allows only 10 to 30 seconds', () => {
  assert.equal(isDurationValid(9.99), false);
  assert.equal(isDurationValid(10), true);
  assert.equal(isDurationValid(22.5), true);
  assert.equal(isDurationValid(30), true);
  assert.equal(isDurationValid(30.01), false);
  assert.equal(isDurationValid(NaN), false);
});

test('resolveDownloadAllowed applies admin override when present', () => {
  assert.equal(resolveDownloadAllowed({ allowDownload: true, adminDownloadOverride: null }), true);
  assert.equal(resolveDownloadAllowed({ allowDownload: false, adminDownloadOverride: null }), false);
  assert.equal(resolveDownloadAllowed({ allowDownload: true, adminDownloadOverride: false }), false);
  assert.equal(resolveDownloadAllowed({ allowDownload: false, adminDownloadOverride: true }), true);
});

test('isViewValid requires watch time threshold', () => {
  assert.equal(isViewValid(0, 15), false);
  assert.equal(isViewValid(2.9, 15), false);
  assert.equal(isViewValid(3, 15), true);
  assert.equal(isViewValid(10, 20), true);
});

test('checkCreatorEligibility checks all 3 rolling 30d criteria', () => {
  assert.equal(
    checkCreatorEligibility({ followers: 1000, validViews30d: 500000, watchHours30d: 1000 }).eligible,
    true,
  );
  assert.equal(
    checkCreatorEligibility({ followers: 999, validViews30d: 500000, watchHours30d: 1000 }).eligible,
    false,
  );
  assert.equal(
    checkCreatorEligibility({ followers: 1000, validViews30d: 499999, watchHours30d: 1000 }).eligible,
    false,
  );
  assert.equal(
    checkCreatorEligibility({ followers: 1000, validViews30d: 500000, watchHours30d: 999.9 }).eligible,
    false,
  );
});
