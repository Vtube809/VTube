const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const admin = require("firebase-admin");
const { Storage } = require("@google-cloud/storage");

const app = express();
const port = Number(process.env.PORT || 8080);
const projectId = process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT;
const bucketName = process.env.VTUBE_MEDIA_BUCKET;

if (!admin.apps.length) {
  admin.initializeApp({ projectId });
}

const db = admin.firestore();
const storage = new Storage({ projectId });
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",").map((value) => value.trim()).filter(Boolean);

app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error("Origin is not allowed by VTube API"));
  }
}));
app.use(express.json({ limit: "64kb" }));
app.use("/api", rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false }));

function requireBucket(req, res, next) {
  if (!bucketName) return res.status(503).json({ error: "Media storage is not configured" });
  next();
}

async function requireAuth(req, res, next) {
  try {
    const header = req.get("authorization") || "";
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match) return res.status(401).json({ error: "Sign-in required" });
    req.user = await admin.auth().verifyIdToken(match[1]);
    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired sign-in token" });
  }
}

app.get("/healthz", (_req, res) => res.json({ ok: true, service: "vtube-api" }));

app.get("/api/me", requireAuth, async (req, res) => {
  const ref = db.collection("users").doc(req.user.uid);
  const snapshot = await ref.get();
  res.json({
    uid: req.user.uid,
    profile: snapshot.exists ? snapshot.data() : null
  });
});

app.get("/api/videos", async (req, res) => {
  const requested = Number(req.query.limit || 20);
  const limit = Number.isFinite(requested) ? Math.min(Math.max(requested, 1), 30) : 20;
  const snapshot = await db.collection("videos")
    .where("status", "==", "published")
    .orderBy("createdAt", "desc")
    .limit(limit)
    .get();

  res.json({
    videos: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
  });
});

app.post("/api/videos/upload-url", requireAuth, requireBucket, async (req, res) => {
  const { title = "", caption = "", contentType = "" } = req.body || {};
  const safeTitle = String(title).trim().slice(0, 100);
  const safeCaption = String(caption).trim().slice(0, 500);
  const allowedTypes = ["video/mp4", "video/webm"];

  if (!safeTitle) return res.status(400).json({ error: "Video title is required" });
  if (!allowedTypes.includes(contentType)) {
    return res.status(400).json({ error: "Only MP4 and WebM videos are supported" });
  }

  const videoRef = db.collection("videos").doc();
  const objectName = `uploads/${req.user.uid}/${videoRef.id}`;
  const file = storage.bucket(bucketName).file(objectName);
  const [uploadUrl] = await file.getSignedUrl({
    version: "v4",
    action: "write",
    expires: Date.now() + 10 * 60 * 1000,
    contentType
  });

  await videoRef.set({
    ownerUid: req.user.uid,
    title: safeTitle,
    caption: safeCaption,
    objectName,
    contentType,
    status: "uploading",
    createdAt: admin.firestore.FieldValue.serverTimestamp()
  });

  res.status(201).json({
    videoId: videoRef.id,
    uploadUrl,
    method: "PUT",
    requiredHeaders: { "Content-Type": contentType },
    expiresInSeconds: 600
  });
});

app.post("/api/videos/:videoId/complete", requireAuth, requireBucket, async (req, res) => {
  const ref = db.collection("videos").doc(req.params.videoId);
  const snapshot = await ref.get();
  if (!snapshot.exists || snapshot.data().ownerUid !== req.user.uid) {
    return res.status(404).json({ error: "Video not found" });
  }

  const video = snapshot.data();
  if (video.status !== "uploading") {
    return res.status(409).json({ error: "Video is not awaiting upload completion" });
  }

  const file = storage.bucket(bucketName).file(video.objectName);
  const [exists] = await file.exists();
  if (!exists) return res.status(400).json({ error: "Upload was not found in storage" });

  await ref.update({
    status: "pending_review",
    uploadedAt: admin.firestore.FieldValue.serverTimestamp()
  });

  res.json({ ok: true, status: "pending_review" });
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: "Unexpected server error" });
});

app.listen(port, () => console.log(`VTube API listening on ${port}`));