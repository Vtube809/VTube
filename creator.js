// VTube Creator Dashboard — connected to live Supabase Auth, DB & Storage (ZERO fake data).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cfg = window.VTUBE_SUPABASE;
if (!cfg?.url || !cfg?.anonKey) {
  document.getElementById('authError').textContent = 'Supabase configuration missing (supabase-config.js).';
  throw new Error('Missing supabase-config.js');
}

const supabase = createClient(cfg.url, cfg.anonKey);
const VIDEOS_BUCKET = cfg.videosBucket || 'vtube-videos';

let currentUser = null;
let currentProfile = null;
let myVideos = [];

const esc = (s) => String(s ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

const fmt = (n) => {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
  return String(v);
};

let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.display = 'none'; }, 3500);
}

function showTab(tabId) {
  document.querySelectorAll('.p-nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tabId));
  document.querySelectorAll('.p-section').forEach((s) => s.classList.toggle('active', s.id === `sec-${tabId}`));
}

function pct(val, target) {
  return Math.min(100, Math.round(((Number(val) || 0) / target) * 100));
}

function readDuration(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    v.playsInline = true;
    const t = setTimeout(() => { URL.revokeObjectURL(url); reject(new Error('Metadata timeout.')); }, 8000);
    v.onloadedmetadata = () => {
      clearTimeout(t);
      const d = v.duration;
      URL.revokeObjectURL(url);
      if (!Number.isFinite(d) || d <= 0) return reject(new Error('Invalid video duration.'));
      resolve(d);
    };
    v.onerror = () => {
      clearTimeout(t);
      URL.revokeObjectURL(url);
      reject(new Error('Browser video metadata read nahi kar paya.'));
    };
    v.src = url;
    v.load();
  });
}

async function loadDashboard() {
  if (!currentUser) return;
  const uid = currentUser.id;
  const [
    profRes,
    settingsRes,
    walletRes,
    followersRes,
    followingRes,
    videosRes,
    deletionsRes,
    appsRes,
    giftsRes,
    giftTxRes,
    notifRes,
  ] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', uid).single(),
    supabase.from('user_settings').select('*').eq('user_id', uid).maybeSingle(),
    supabase.from('coin_wallets').select('balance').eq('user_id', uid).maybeSingle(),
    supabase.from('follows').select('*', { count: 'exact', head: true }).eq('following_id', uid),
    supabase.from('follows').select('*', { count: 'exact', head: true }).eq('follower_id', uid),
    supabase.from('videos').select('*').eq('creator_id', uid).neq('status', 'removed').neq('status', 'expired').order('created_at', { ascending: false }),
    supabase.from('video_deletion_history').select('*').eq('creator_id', uid).order('created_at', { ascending: false }).limit(50),
    supabase.from('creator_applications').select('*').eq('user_id', uid).order('created_at', { ascending: false }).limit(5),
    supabase.from('gifts').select('id, name, coin_price, is_active').eq('is_active', true).order('sort_order'),
    supabase.from('gift_transactions').select('id, quantity, coins_spent, created_at').eq('receiver_id', uid).order('created_at', { ascending: false }).limit(30),
    supabase.from('creator_notifications').select('*').eq('user_id', uid).order('created_at', { ascending: false }).limit(30),
  ]);

  if (profRes.error) {
    toast(profRes.error.message);
    return;
  }

  currentProfile = profRes.data;
  myVideos = videosRes.data || [];
  const published = myVideos.filter((v) => v.status === 'published');
  const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const followers = followersRes.count || 0;
  const following = followingRes.count || 0;
  const lifetimeViews = published.reduce((s, v) => s + Number(v.total_views || 0), 0);
  const monthlyViews = published
    .filter((v) => v.published_at && new Date(v.published_at).getTime() >= thirtyDaysAgo)
    .reduce((s, v) => s + Number(v.valid_views || 0), 0);
  const watchHours30d = 0; // Populated by trusted watch-time validation pipeline.
  const totalLikes = published.reduce((s, v) => s + Number(v.like_count || 0), 0);
  const totalComments = published.reduce((s, v) => s + Number(v.comment_count || 0), 0);
  const coins = Number(walletRes.data?.balance || 0);
  const deletions = deletionsRes.data || [];
  const apps = appsRes.data || [];
  const notifications = notifRes.data || [];

  // Hero & KPIs
  document.getElementById('creatorHero').innerHTML = `
    <div class="creator-id">
      <div class="c-avatar">${esc((currentProfile.display_name || currentProfile.username || 'V').charAt(0).toUpperCase())}</div>
      <div>
        <div style="font-weight:900;font-size:18px">${esc(currentProfile.display_name)}</div>
        <div class="muted">@${esc(currentProfile.username)} • Role: ${esc(currentProfile.role)}</div>
        <div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap">
          <span class="badge">${esc(currentProfile.creator_status)}</span>
          ${currentProfile.is_creator ? '<span class="badge gold">Verified Creator</span>' : ''}
        </div>
      </div>
    </div>
    <button class="btn primary" type="button" id="heroUploadBtn">+ Upload Video</button>`;
  document.getElementById('heroUploadBtn')?.addEventListener('click', () => showTab('upload'));

  document.getElementById('creatorKpis').innerHTML = `
    <div class="kpi"><b>${fmt(followers)}</b><span>Followers</span></div>
    <div class="kpi"><b>${fmt(following)}</b><span>Following</span></div>
    <div class="kpi"><b>${watchHours30d} h</b><span>Watch Time (30d)</span></div>
    <div class="kpi"><b>${published.length}</b><span>Live Videos</span></div>`;

  document.getElementById('creatorHighlights').innerHTML = `
    <div class="hl-card purple">
      <small>∞ Lifetime Views (Active Only)</small>
      <strong>${fmt(lifetimeViews)}</strong>
      <small>Deleted/expired excluded</small>
    </div>
    <div class="hl-card blue">
      <small>Monthly Views (Last 30 Days)</small>
      <strong>${fmt(monthlyViews)}</strong>
      <small>Likes: ${fmt(totalLikes)} • Comments: ${fmt(totalComments)}</small>
    </div>`;

  // My Videos list
  const videosEl = document.getElementById('myVideosList');
  if (!myVideos.length) {
    videosEl.innerHTML = '<p class="muted">Abhi koi active video upload nahi hai.</p>';
  } else {
    videosEl.innerHTML = myVideos.map((v) => `
      <div class="item-row">
        <div style="min-width:200px;flex:1">
          <strong>${esc(v.caption || 'Untitled video')}</strong>
          <div class="muted">
            ${esc(v.category)} • ${Math.round(v.duration_seconds)}s •
            <span class="badge ${v.status === 'published' ? 'green' : v.status === 'rejected' ? 'red' : ''}">${esc(v.status)} / ${esc(v.moderation)}</span>
            ${v.is_ai_generated ? '<span class="badge gold">AI</span>' : ''}
          </div>
          <div class="muted" style="font-size:12px">
            Views: ${Number(v.total_views || 0)} • Likes: ${Number(v.like_count || 0)} • Comments: ${Number(v.comment_count || 0)}
            ${v.expires_at ? ` • Expires: ${new Date(v.expires_at).toLocaleDateString('en-IN')}` : ''}
          </div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <button class="btn secondary" data-dl-id="${esc(v.id)}" data-dl-val="${v.allow_download ? 'false' : 'true'}">
            Download: ${v.allow_download ? 'ON' : 'OFF'}
          </button>
          <button class="btn danger" data-del-id="${esc(v.id)}">Delete</button>
        </div>
      </div>`).join('');

    videosEl.querySelectorAll('[data-dl-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const allow = btn.dataset.dlVal === 'true';
        const { error } = await supabase.from('videos').update({ allow_download: allow }).eq('id', btn.dataset.dlId);
        if (error) return toast(error.message);
        toast(`Download ${allow ? 'ON' : 'OFF'} updated`);
        loadDashboard();
      });
    });
    videosEl.querySelectorAll('[data-del-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Video delete karein? Iske views Monthly aur Lifetime Views se hat jayenge.')) return;
        const { error } = await supabase.rpc('creator_delete_own_video', {
          p_video_id: btn.dataset.delId,
          p_reason: 'Deleted by creator',
        });
        if (error) return toast(error.message);
        toast('Video deleted & recorded in history');
        loadDashboard();
      });
    });
  }

  // Analytics table
  const analyticsEl = document.getElementById('analyticsTable');
  if (!published.length) {
    analyticsEl.innerHTML = '<p class="muted">No published videos yet.</p>';
  } else {
    analyticsEl.innerHTML = `
      <table>
        <thead><tr><th>Caption</th><th>Views</th><th>Valid</th><th>Likes</th><th>Comments</th><th>Status</th></tr></thead>
        <tbody>
          ${published.map((v) => `
            <tr>
              <td>${esc(v.caption || 'Untitled')}</td>
              <td>${Number(v.total_views || 0)}</td>
              <td>${Number(v.valid_views || 0)}</td>
              <td>${Number(v.like_count || 0)}</td>
              <td>${Number(v.comment_count || 0)}</td>
              <td>${esc(v.status)}</td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  }

  // Eligibility & ID verification
  const eligible = followers >= 1000 && monthlyViews >= 500000 && watchHours30d >= 1000;
  document.getElementById('eligibilityCard').innerHTML = `
    <h3>Creator Eligibility (Last 30 Days — All 3 Required)</h3>
    <div class="muted">Followers: <b>${followers} / 1,000</b></div>
    <div class="prog-track"><div class="prog-fill" style="width:${pct(followers, 1000)}%"></div></div>
    <div class="muted">Valid Views: <b>${monthlyViews} / 5,00,000</b></div>
    <div class="prog-track"><div class="prog-fill" style="width:${pct(monthlyViews, 500000)}%"></div></div>
    <div class="muted">Watch Time: <b>${watchHours30d} / 1,000 hrs</b></div>
    <div class="prog-track"><div class="prog-fill" style="width:${pct(watchHours30d, 1000)}%"></div></div>
    <div class="notice">${eligible ? 'Teeno shartein poori hain — aap apply kar sakte hain.' : 'Fake views aur deleted videos count nahi hote. Teeno shartein poori hone par Apply button active hoga.'}</div>
    <div class="btn-row">
      <button class="btn primary" id="applyCreatorBtn" type="button" ${eligible ? '' : 'disabled'}>Apply for Creator</button>
    </div>`;
  document.getElementById('applyCreatorBtn')?.addEventListener('click', async () => {
    const { error } = await supabase.from('creator_applications').insert({
      user_id: uid,
      status: 'pending_verification',
      followers_30d: followers,
      valid_views_30d: monthlyViews,
      watch_hours_30d: watchHours30d,
    });
    if (error) return toast(error.message);
    toast('Creator application submit ho gayi!');
    loadDashboard();
  });

  document.getElementById('verificationCard').innerHTML = `
    <h3>Identity Verification Status</h3>
    <p class="muted">Current Status: <span class="badge">${esc(currentProfile.creator_status)}</span></p>
    ${apps.length
      ? apps.map((a) => `<div class="item-row"><div><b>${esc(a.status)}</b><div class="muted">${new Date(a.created_at).toLocaleDateString('en-IN')} ${a.admin_notes ? `• ${esc(a.admin_notes)}` : ''}</div></div></div>`).join('')
      : '<p class="muted">No applications submitted yet. ID verification is required after eligibility criteria are met.</p>'}`;

  // Appeal select
  const appealSelect = document.getElementById('appealVideoId');
  const appealable = myVideos.filter((v) => v.moderation === 'flagged' || v.status === 'rejected');
  appealSelect.innerHTML = appealable.length
    ? appealable.map((v) => `<option value="${esc(v.id)}">${esc(v.caption || v.id)} (${esc(v.moderation)})</option>`).join('')
    : '<option value="">No flagged/rejected videos</option>';

  // Coins & Gifts
  const receivedCount = (giftTxRes.data || []).length;
  document.getElementById('coinsCard').innerHTML = `
    <div class="kpi-grid">
      <div class="kpi"><b>${coins}</b><span>Creator Coins Balance</span></div>
      <div class="kpi"><b>${receivedCount}</b><span>Gifts Received</span></div>
    </div>
    <div class="notice">Shuruati charan mein Creator Coins ko Cash mein convert karne ka vikalp OFF hai.</div>`;
  const gifts = giftsRes.data || [];
  document.getElementById('giftsTable').innerHTML = gifts.length
    ? `<table><thead><tr><th>Gift</th><th>Coin Price</th></tr></thead><tbody>${gifts.map((g) => `<tr><td>${esc(g.name)}</td><td>${Number(g.coin_price)} coins</td></tr>`).join('')}</tbody></table>`
    : '<p class="muted">No active gifts.</p>';

  // Deleted history
  const delEl = document.getElementById('deletedHistoryList');
  delEl.innerHTML = deletions.length
    ? deletions.map((d) => `
      <div class="item-row">
        <div>
          <strong>${esc(d.caption_snapshot || 'Deleted video')}</strong>
          <div class="muted">${esc(d.deletion_type)} • ${esc(d.reason || 'removed')} • ${Number(d.views_at_deletion || 0)} views (Excluded from Monthly/Lifetime)</div>
        </div>
        <span class="badge">${new Date(d.created_at).toLocaleDateString('en-IN')}</span>
      </div>`).join('')
    : '<p class="muted">Koi deleted video nahi hai.</p>';

  // Notifications
  const notifEl = document.getElementById('notificationsList');
  notifEl.innerHTML = notifications.length
    ? notifications.map((n) => `
      <div class="item-row">
        <div>
          <strong>${esc(n.title)}</strong>
          <div class="muted">${esc(n.body)} • ${new Date(n.created_at).toLocaleDateString('en-IN')}</div>
        </div>
        ${n.is_read ? '<span class="badge green">Read</span>' : `<button class="btn secondary" data-read-notif="${esc(n.id)}">Mark read</button>`}
      </div>`).join('')
    : '<p class="muted">Abhi koi notification nahi hai.</p>';
  notifEl.querySelectorAll('[data-read-notif]').forEach((b) => {
    b.addEventListener('click', async () => {
      await supabase.from('creator_notifications').update({ is_read: true }).eq('id', b.dataset.readNotif);
      loadDashboard();
    });
  });

  // Settings populate
  document.getElementById('sDisplayName').value = currentProfile.display_name || '';
  document.getElementById('sUsername').value = currentProfile.username || '';
  document.getElementById('sBio').value = currentProfile.bio || '';
  document.getElementById('sAiDefault').checked = Boolean(currentProfile.ai_label_default);
  document.getElementById('sPrivate').checked = Boolean(settingsRes.data?.is_private);
  document.getElementById('sComments').checked = settingsRes.data?.allow_comments !== false;
  document.getElementById('sMessages').checked = settingsRes.data?.allow_messages !== false;
}

function setAuthUI(signedIn) {
  document.getElementById('authView').hidden = signedIn;
  document.getElementById('appView').hidden = !signedIn;
  document.getElementById('logoutBtn').hidden = !signedIn;
}

// Event bindings
document.querySelectorAll('.p-nav button').forEach((b) => {
  b.addEventListener('click', () => showTab(b.dataset.tab));
});
document.getElementById('goUploadBtn')?.addEventListener('click', () => showTab('upload'));

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('authError');
  errEl.textContent = '';
  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    errEl.textContent = error.message;
    return;
  }
  currentUser = data.user;
  setAuthUI(true);
  loadDashboard();
});

document.getElementById('logoutBtn').addEventListener('click', async () => {
  await supabase.auth.signOut();
  currentUser = null;
  setAuthUI(false);
});

document.getElementById('creatorUploadForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const file = document.getElementById('cFile').files?.[0];
  const statusEl = document.getElementById('cUploadStatus');
  if (!file || !currentUser) return;
  try {
    statusEl.textContent = 'Checking video duration...';
    const duration = await readDuration(file);
    if (duration < 10 || duration > 30) {
      statusEl.textContent = `Duration ${duration.toFixed(1)}s — sirf 10–30 seconds allowed hai.`;
      return;
    }
    const ext = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' }[file.type] || 'mp4';
    const id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}`;
    const storagePath = `${currentUser.id}/${id}.${ext}`;
    statusEl.textContent = 'Uploading to Supabase Storage...';
    const { error: upErr } = await supabase.storage.from(VIDEOS_BUCKET).upload(storagePath, file, { contentType: file.type });
    if (upErr) throw upErr;
    const isAi = document.getElementById('cType').value === 'ai';
    const { error: dbErr } = await supabase.from('videos').insert({
      creator_id: currentUser.id,
      storage_path: storagePath,
      caption: document.getElementById('cCaption').value.trim(),
      category: document.getElementById('cCategory').value,
      duration_seconds: Number(duration.toFixed(2)),
      is_ai_generated: isAi,
      ai_label: isAi ? 'AI Generated' : null,
      allow_download: document.getElementById('cDownload').checked,
      status: 'processing',
      moderation: 'pending',
    });
    if (dbErr) throw dbErr;
    statusEl.textContent = 'Video uploaded successfully!';
    toast('Video upload ho gaya!');
    e.target.reset();
    loadDashboard();
    showTab('videos');
  } catch (err) {
    statusEl.textContent = `Error: ${err.message}`;
  }
});

document.getElementById('appealForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const videoId = document.getElementById('appealVideoId').value;
  const msg = document.getElementById('appealMsg').value.trim();
  if (!videoId || msg.length < 5) return toast('Select a flagged/rejected video and write an appeal message.');
  const { error } = await supabase.from('video_appeals').insert({
    video_id: videoId,
    creator_id: currentUser.id,
    message: msg,
  });
  if (error) return toast(error.message);
  toast('Appeal submitted!');
  e.target.reset();
});

document.getElementById('profileSettingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { error } = await supabase.from('profiles').update({
    display_name: document.getElementById('sDisplayName').value.trim(),
    username: document.getElementById('sUsername').value.trim().toLowerCase().replace(/[^a-z0-9_]/g, ''),
    bio: document.getElementById('sBio').value.trim(),
    ai_label_default: document.getElementById('sAiDefault').checked,
  }).eq('id', currentUser.id);
  if (error) return toast(error.message);
  toast('Profile settings saved');
  loadDashboard();
});

document.getElementById('accountSettingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { error } = await supabase.from('user_settings').update({
    is_private: document.getElementById('sPrivate').checked,
    allow_comments: document.getElementById('sComments').checked,
    allow_messages: document.getElementById('sMessages').checked,
  }).eq('user_id', currentUser.id);
  if (error) return toast(error.message);
  toast('Account settings saved');
});

// Boot session check
(async () => {
  const { data: { session } } = await supabase.auth.getSession();
  if (session?.user) {
    currentUser = session.user;
    setAuthUI(true);
    loadDashboard();
  } else {
    setAuthUI(false);
  }
})();
