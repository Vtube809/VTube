// VTube FFmpeg Transcoding Worker
// Converts raw uploaded videos (HEVC/H.265, MOV, HDR, MP4) into universal
// H.264/AAC faststart MP4 + JPEG thumbnail in Supabase Storage.
//
// IMPORTANT: Run ONLY on a trusted backend server (Render/Cloud Run/Railway/VPS).
// NEVER expose SUPABASE_SERVICE_ROLE_KEY in browser code or commit it to GitHub.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createClient } from '@supabase/supabase-js';

const execFileAsync = promisify(execFile);

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const VIDEOS_BUCKET = process.env.VIDEOS_BUCKET || 'vtube-videos';
const POLL_INTERVAL_MS = Number.parseInt(process.env.POLL_INTERVAL_MS || '15000', 10);
const AUTO_PUBLISH = process.env.AUTO_PUBLISH_AFTER_TRANSCODE === 'true';

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing required env vars: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function retentionDaysForViews(views = 0) {
  if (views >= 100_000) return 30;
  if (views >= 1_000) return 18;
  if (views >= 100) return 12;
  return 7;
}

async function probeDurationSeconds(filePath) {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    filePath,
  ]);
  const d = Number.parseFloat(stdout.trim());
  return Number.isFinite(d) ? d : null;
}

async function transcodeToH264(inputPath, outputPath) {
  await execFileAsync('ffmpeg', [
    '-y',
    '-i', inputPath,
    // Limit to 720p vertical/horizontal while preserving aspect ratio
    '-vf', "scale='min(720,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '24',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    '-c:a', 'aac',
    '-b:a', '128k',
    '-ac', '2',
    '-t', '30',
    outputPath,
  ], { maxBuffer: 10 * 1024 * 1024 });
}

async function generateThumbnail(inputPath, thumbPath) {
  await execFileAsync('ffmpeg', [
    '-y',
    '-ss', '00:00:01',
    '-i', inputPath,
    '-vframes', '1',
    '-q:v', '4',
    thumbPath,
  ], { maxBuffer: 5 * 1024 * 1024 });
}

async function processVideo(video) {
  // Skip already transcoded files
  if (video.storage_path.endsWith('.h264.mp4')) return;

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vtube-ff-'));
  const rawPath = path.join(tmpDir, 'input');
  const outPath = path.join(tmpDir, 'output.mp4');
  const thumbPath = path.join(tmpDir, 'thumb.jpg');

  try {
    console.log(`[worker] Downloading ${video.id} (${video.storage_path})`);
    const { data: blob, error: dlErr } = await supabase.storage
      .from(VIDEOS_BUCKET)
      .download(video.storage_path);
    if (dlErr || !blob) throw dlErr || new Error('Download returned empty blob');

    const buf = Buffer.from(await blob.arrayBuffer());
    await fs.writeFile(rawPath, buf);

    const probedDuration = await probeDurationSeconds(rawPath);
    if (probedDuration !== null && (probedDuration < 9.5 || probedDuration > 31)) {
      console.warn(`[worker] Rejecting ${video.id}: invalid duration ${probedDuration.toFixed(2)}s`);
      await supabase
        .from('videos')
        .update({ status: 'rejected', moderation: 'rejected', deletion_reason: 'invalid_duration' })
        .eq('id', video.id);
      return;
    }

    console.log(`[worker] Transcoding ${video.id} -> H.264/AAC MP4...`);
    await transcodeToH264(rawPath, outPath);
    await generateThumbnail(outPath, thumbPath).catch((err) => {
      console.warn(`[worker] Thumbnail skipped for ${video.id}:`, err.message);
    });

    const basePath = video.storage_path.replace(/\.[^.]+$/, '');
    const newVideoPath = `${basePath}.h264.mp4`;
    const newThumbPath = `${basePath}.thumb.jpg`;

    const outBuf = await fs.readFile(outPath);
    const { error: upErr } = await supabase.storage
      .from(VIDEOS_BUCKET)
      .upload(newVideoPath, outBuf, { contentType: 'video/mp4', upsert: true });
    if (upErr) throw upErr;

    let uploadedThumbPath = null;
    try {
      const thumbBuf = await fs.readFile(thumbPath);
      const { error: tErr } = await supabase.storage
        .from(VIDEOS_BUCKET)
        .upload(newThumbPath, thumbBuf, { contentType: 'image/jpeg', upsert: true });
      if (!tErr) uploadedThumbPath = newThumbPath;
    } catch {
      // Optional thumbnail
    }

    const finalDuration = Math.min(30, Math.max(10, Number((probedDuration ?? video.duration_seconds).toFixed(2))));
    const updatePayload = {
      storage_path: newVideoPath,
      thumbnail_path: uploadedThumbPath,
      duration_seconds: finalDuration,
    };

    if (AUTO_PUBLISH) {
      const now = new Date();
      const expires = new Date(now.getTime() + retentionDaysForViews(video.total_views || 0) * 86400 * 1000);
      updatePayload.status = 'published';
      updatePayload.moderation = 'approved';
      updatePayload.published_at = now.toISOString();
      updatePayload.expires_at = expires.toISOString();
    }

    const { error: dbErr } = await supabase
      .from('videos')
      .update(updatePayload)
      .eq('id', video.id);
    if (dbErr) throw dbErr;

    console.log(`[worker] Done ${video.id} -> ${newVideoPath}`);
  } catch (err) {
    console.error(`[worker] Failed ${video.id}:`, err.message);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function runLoop() {
  console.log(`[worker] VTube FFmpeg worker started (bucket=${VIDEOS_BUCKET}, autoPublish=${AUTO_PUBLISH})`);
  while (true) {
    try {
      const { data: videos, error } = await supabase
        .from('videos')
        .select('id, storage_path, duration_seconds, total_views')
        .eq('status', 'processing')
        .not('storage_path', 'like', '%.h264.mp4')
        .order('created_at', { ascending: true })
        .limit(3);

      if (error) {
        console.error('[worker] Poll error:', error.message);
      } else if (videos?.length) {
        for (const video of videos) {
          await processVideo(video);
        }
      }
    } catch (err) {
      console.error('[worker] Unexpected loop error:', err.message);
    }
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
}

runLoop();
