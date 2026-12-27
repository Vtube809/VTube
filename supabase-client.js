// Browser Supabase adapter for VTube (loaded ONLY when window.VTUBE_SUPABASE is configured).
// Uses public anon/publishable key protected by PostgreSQL Row Level Security (RLS).

let supabase = null;
let videosBucket = 'vtube-videos';

export function isSupabaseConfigured() {
  const cfg = window.VTUBE_SUPABASE;
  return Boolean(cfg && cfg.url && cfg.anonKey && cfg.url.startsWith('https://'));
}

export async function initSupabase(onAuthChange) {
  if (!isSupabaseConfigured()) return null;
  const cfg = window.VTUBE_SUPABASE;
  videosBucket = cfg.videosBucket || 'vtube-videos';

  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
  supabase = createClient(cfg.url, cfg.anonKey);

  const { data: { session } } = await supabase.auth.getSession();
  supabase.auth.onAuthStateChange((_event, nextSession) => {
    if (typeof onAuthChange === 'function') onAuthChange(nextSession?.user || null);
  });
  return session?.user || null;
}

export async function signInWithEmail(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.user;
}

export async function signUpWithEmail(email, password) {
  const redirectTo = `${window.location.origin}${window.location.pathname}`;
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: redirectTo },
  });
  if (error) throw error;
  return data.user;
}

export async function signOutUser() {
  if (!supabase) return;
  await supabase.auth.signOut();
}

export async function fetchFeed({ tab = 'foryou', category = 'all', q = '', userId = null, limit = 15 } = {}) {
  if (tab === 'live') return { items: [], comingSoon: true };

  let followingIds = [];
  if (tab === 'following') {
    if (!userId) return { items: [] };
    const { data: frows, error: ferr } = await supabase
      .from('follows')
      .select('following_id')
      .eq('follower_id', userId);
    if (ferr) throw ferr;
    followingIds = (frows || []).map((r) => r.following_id);
    if (!followingIds.length) return { items: [] };
  }

  let query = supabase
    .from('videos')
    .select('id, creator_id, storage_path, caption, category, duration_seconds, is_ai_generated, ai_label, allow_download, allow_comments, admin_download_override, total_views, valid_views, like_count, comment_count, published_at, expires_at, profiles!videos_creator_id_fkey(username, display_name, is_creator)')
    .eq('status', 'published')
    .limit(limit);

  if (tab === 'following') {
    query = query.in('creator_id', followingIds);
  }
  if (category && category !== 'all') {
    query = query.eq('category', category);
  }
  if (q) {
    query = query.ilike('caption', `%${q}%`);
  }
  if (tab === 'trending') {
    query = query.order('valid_views', { ascending: false }).order('like_count', { ascending: false });
  } else {
    query = query.order('published_at', { ascending: false, nullsFirst: false });
  }

  const { data, error } = await query;
  if (error) throw error;

  const videoIds = (data || []).map((v) => v.id);
  const creatorIds = [...new Set((data || []).map((v) => v.creator_id))];
  const likedSet = new Set();
  const savedSet = new Set();
  const followSet = new Set();

  if (userId && videoIds.length) {
    const [likesRes, savesRes, followsRes] = await Promise.all([
      supabase.from('video_likes').select('video_id').eq('user_id', userId).in('video_id', videoIds),
      supabase.from('video_saves').select('video_id').eq('user_id', userId).in('video_id', videoIds),
      supabase.from('follows').select('following_id').eq('follower_id', userId).in('following_id', creatorIds),
    ]);
    (likesRes.data || []).forEach((r) => likedSet.add(r.video_id));
    (savesRes.data || []).forEach((r) => savedSet.add(r.video_id));
    (followsRes.data || []).forEach((r) => followSet.add(r.following_id));
  }

  const items = (data || []).map((v) => {
    const { data: pub } = supabase.storage.from(videosBucket).getPublicUrl(v.storage_path);
    const prof = v.profiles || {};
    const allowDownload = typeof v.admin_download_override === 'boolean'
      ? v.admin_download_override
      : Boolean(v.allow_download);
    return {
      id: v.id,
      creatorId: v.creator_id,
      creator: {
        id: v.creator_id,
        username: prof.username || 'creator',
        displayName: prof.display_name || 'VTube Creator',
        isVerifiedCreator: Boolean(prof.is_creator),
      },
      caption: v.caption || '',
      category: v.category || 'entertainment',
      durationSeconds: Number(v.duration_seconds || 0),
      isAiGenerated: Boolean(v.is_ai_generated),
      aiLabel: v.is_ai_generated ? v.ai_label || 'AI Generated' : null,
      allowComments: Boolean(v.allow_comments),
      allowDownload,
      totalViews: Number(v.total_views || 0),
      likeCount: Number(v.like_count || 0),
      commentCount: Number(v.comment_count || 0),
      likedByMe: likedSet.has(v.id),
      savedByMe: savedSet.has(v.id),
      followingCreator: followSet.has(v.creator_id),
      playbackUrl: pub?.publicUrl || null,
      publishedAt: v.published_at,
    };
  });

  return { items };
}

export async function toggleLike(videoId, userId, currentlyLiked) {
  if (currentlyLiked) {
    const { error } = await supabase.from('video_likes').delete().eq('user_id', userId).eq('video_id', videoId);
    if (error) throw error;
    return { liked: false };
  }
  const { error } = await supabase.from('video_likes').insert({ user_id: userId, video_id: videoId });
  if (error) throw error;
  return { liked: true };
}

export async function toggleSave(videoId, userId, currentlySaved) {
  if (currentlySaved) {
    const { error } = await supabase.from('video_saves').delete().eq('user_id', userId).eq('video_id', videoId);
    if (error) throw error;
    return { saved: false };
  }
  const { error } = await supabase.from('video_saves').insert({ user_id: userId, video_id: videoId });
  if (error) throw error;
  return { saved: true };
}

export async function toggleFollow(creatorId, userId, currentlyFollowing) {
  if (currentlyFollowing) {
    const { error } = await supabase.from('follows').delete().eq('follower_id', userId).eq('following_id', creatorId);
    if (error) throw error;
    return { following: false };
  }
  const { error } = await supabase.from('follows').insert({ follower_id: userId, following_id: creatorId });
  if (error) throw error;
  return { following: true };
}

export async function fetchComments(videoId) {
  const { data, error } = await supabase
    .from('comments')
    .select('id, body, created_at, profiles!comments_user_id_fkey(username)')
    .eq('video_id', videoId)
    .eq('is_hidden', false)
    .order('created_at', { ascending: false })
    .limit(30);
  if (error) throw error;
  return (data || []).map((c) => ({
    id: c.id,
    body: c.body,
    created_at: c.created_at,
    username: c.profiles?.username || 'member',
  }));
}

export async function postComment(videoId, userId, body) {
  const { error } = await supabase.from('comments').insert({ video_id: videoId, user_id: userId, body });
  if (error) throw error;
}

export async function uploadVideoToSupabase({ file, durationSeconds, caption, category, isAiGenerated, allowDownload, userId }) {
  const extMap = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };
  const ext = extMap[file.type] || 'mp4';
  const fileId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const storagePath = `${userId}/${fileId}.${ext}`;

  const { error: uploadErr } = await supabase.storage
    .from(videosBucket)
    .upload(storagePath, file, { contentType: file.type, upsert: false });
  if (uploadErr) throw uploadErr;

  const { data, error: dbErr } = await supabase
    .from('videos')
    .insert({
      creator_id: userId,
      storage_path: storagePath,
      caption,
      category,
      duration_seconds: durationSeconds,
      is_ai_generated: Boolean(isAiGenerated),
      ai_label: isAiGenerated ? 'AI Generated' : null,
      allow_download: Boolean(allowDownload),
      status: 'processing',
      moderation: 'pending',
    })
    .select('id, status, moderation')
    .single();
  if (dbErr) throw dbErr;
  return data;
}

export async function fetchMe(userId) {
  const [profRes, walletRes, followersRes, activeVideosRes, deletionsRes, retentionSettingRes] = await Promise.all([
    supabase.from('profiles').select('id, username, display_name, bio, role, is_creator, creator_status').eq('id', userId).single(),
    supabase.from('coin_wallets').select('balance').eq('user_id', userId).maybeSingle(),
    supabase.from('follows').select('*', { count: 'exact', head: true }).eq('following_id', userId),
    supabase.from('videos').select('id, total_views, valid_views, published_at, expires_at, status').eq('creator_id', userId).eq('status', 'published'),
    supabase.from('video_deletion_history').select('id, video_id, deletion_type, reason, caption_snapshot, views_at_deletion, views_count_for_metrics, created_at').eq('creator_id', userId).order('created_at', { ascending: false }).limit(50),
    supabase.from('app_settings').select('value').eq('key', 'auto_delete_retention').maybeSingle(),
  ]);
  if (profRes.error) throw profRes.error;
  const p = profRes.data;
  const followers = followersRes.count || 0;
  const activeVideos = activeVideosRes.data || [];
  const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;

  // Deleted/expired videos are strictly excluded from both Monthly and Lifetime views.
  const lifetimeViews = activeVideos.reduce((s, r) => s + Number(r.total_views || 0), 0);
  const monthlyViews = activeVideos
    .filter((v) => v.published_at && new Date(v.published_at).getTime() >= thirtyDaysAgo)
    .reduce((s, r) => s + Number(r.valid_views || 0), 0);
  const watchHours30d = 0;

  let adminDeletionRecords = [];
  if (p.role === 'admin') {
    const adminRecRes = await supabase
      .from('video_deletion_history')
      .select('id, video_id, creator_id, deletion_type, reason, caption_snapshot, views_at_deletion, created_at')
      .eq('deletion_type', 'admin')
      .order('created_at', { ascending: false })
      .limit(50);
    adminDeletionRecords = adminRecRes.data || [];
  }

  return {
    profile: {
      id: p.id,
      username: p.username,
      displayName: p.display_name,
      bio: p.bio,
      role: p.role,
      isCreator: p.is_creator,
      creatorStatus: p.creator_status,
    },
    wallet: { coins: Number(walletRes.data?.balance || 0), cashConversionEnabled: false },
    dashboard: {
      followers,
      monthlyViews,
      lifetimeViews,
      watchHours30d,
      eligibility: {
        eligible: followers >= 1000 && monthlyViews >= 500000 && watchHours30d >= 1000,
      },
    },
    deletionHistory: deletionsRes.data || [],
    autoDeleteEnabled: retentionSettingRes.data?.value?.enabled !== false,
    adminDeletionRecords,
  };
}

export async function setAutoDeleteEnabled(enabled) {
  const { data, error } = await supabase.rpc('admin_set_auto_delete', { p_enabled: Boolean(enabled) });
  if (error) throw error;
  return data;
}

export async function runRetentionNow() {
  const { data, error } = await supabase.rpc('run_video_retention');
  if (error) throw error;
  return data;
}

export async function adminDeleteVideo(videoId, reason = 'Removed by admin') {
  const { data, error } = await supabase.rpc('admin_delete_video', { p_video_id: videoId, p_reason: reason });
  if (error) throw error;
  return data;
}

export async function updateMyProfile(userId, { displayName, username, bio }) {
  const { error } = await supabase
    .from('profiles')
    .update({
      display_name: displayName.trim().slice(0, 80),
      username: username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24),
      bio: bio.trim().slice(0, 500),
    })
    .eq('id', userId);
  if (error) throw error;
}
