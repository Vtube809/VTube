// VTube Admin Panel — strict role-gated control center backed by live Supabase RPCs.
// ZERO fake/demo data. Non-admins are signed out and denied access immediately.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cfg = window.VTUBE_SUPABASE;
if (!cfg?.url || !cfg?.anonKey) {
  document.getElementById('authError').textContent = 'Supabase configuration missing (supabase-config.js).';
  throw new Error('Missing supabase-config.js');
}

const supabase = createClient(cfg.url, cfg.anonKey);
let settingsMap = {};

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

function setAuthUI(signedIn) {
  document.getElementById('authView').hidden = signedIn;
  document.getElementById('appView').hidden = !signedIn;
  document.getElementById('logoutBtn').hidden = !signedIn;
}

function makeToggleRow({ id, label, desc, checked }) {
  return `
    <div class="toggle-row">
      <div>
        <strong>${esc(label)}</strong>
        <div class="muted">${esc(desc)}</div>
      </div>
      <label class="switch">
        <input type="checkbox" id="${esc(id)}" ${checked ? 'checked' : ''}>
        <span class="slider"></span>
      </label>
    </div>`;
}

async function updateSetting(key, value, label) {
  const { error } = await supabase.rpc('admin_update_setting', { p_key: key, p_value: value });
  if (error) {
    toast(`Error: ${error.message}`);
    return false;
  }
  settingsMap[key] = value;
  toast(`${label} updated`);
  return true;
}

async function verifyAdminAccess(user) {
  const { data: prof, error } = await supabase
    .from('profiles')
    .select('id, username, role')
    .eq('id', user.id)
    .single();
  if (error || !prof || prof.role !== 'admin') {
    await supabase.auth.signOut();
    return false;
  }
  return true;
}

async function loadAllAdminData() {
  const [
    statsRes,
    settingsRes,
    videosRes,
    usersRes,
    appsRes,
    reportsRes,
    appealsRes,
    deletionsRes,
    giftsRes,
    logsRes,
  ] = await Promise.all([
    supabase.rpc('admin_get_dashboard_stats'),
    supabase.from('app_settings').select('key, value'),
    supabase.from('videos').select('id, creator_id, caption, category, duration_seconds, status, moderation, is_ai_generated, allow_download, admin_download_override, total_views, expires_at, created_at, profiles!videos_creator_id_fkey(username)').order('created_at', { ascending: false }).limit(50),
    supabase.from('profiles').select('id, username, display_name, role, is_creator, creator_status, created_at').order('created_at', { ascending: false }).limit(100),
    supabase.from('creator_applications').select('id, user_id, status, followers_30d, valid_views_30d, watch_hours_30d, admin_notes, created_at').order('created_at', { ascending: false }).limit(50),
    supabase.from('reports').select('*').order('created_at', { ascending: false }).limit(50),
    supabase.from('video_appeals').select('*').order('created_at', { ascending: false }).limit(50),
    supabase.from('video_deletion_history').select('*').order('created_at', { ascending: false }).limit(50),
    supabase.from('gifts').select('*').order('sort_order', { ascending: true }),
    supabase.from('admin_activity_logs').select('*').order('created_at', { ascending: false }).limit(100),
  ]);

  settingsMap = {};
  (settingsRes.data || []).forEach((row) => { settingsMap[row.key] = row.value || {}; });

  const stats = statsRes.data || {};
  document.getElementById('adminKpis').innerHTML = `
    <div class="kpi"><b>${fmt(stats.total_users)}</b><span>Total Users</span></div>
    <div class="kpi"><b>${fmt(stats.total_videos)}</b><span>Total Videos</span></div>
    <div class="kpi"><b>${fmt(stats.total_views)}</b><span>Total Views</span></div>
    <div class="kpi"><b>${fmt(stats.total_creators)}</b><span>Total Creators</span></div>
    <div class="kpi"><b>${fmt(stats.total_coins)}</b><span>Total Coins</span></div>`;

  const autoDeleteOn = settingsMap.auto_delete_retention?.enabled !== false;
  const monetizationOn = Boolean(settingsMap.monetization?.enabled);
  const registrationOn = settingsMap.registration?.enabled !== false;
  const aiLabelReq = settingsMap.ai_policy?.label_required !== false;
  const autoPublishOn = Boolean(settingsMap.auto_publish_uploads?.enabled);
  const maintenanceOn = Boolean(settingsMap.maintenance_mode?.enabled);

  document.getElementById('quickToggles').innerHTML = [
    makeToggleRow({ id: 'tgAutoDelete', label: 'Auto Delete (Video Retention)', desc: 'Automatically expire videos by views (7 / 12 / 18 / 30 days)', checked: autoDeleteOn }),
    makeToggleRow({ id: 'tgMonetization', label: 'Monetization', desc: 'Default OFF at launch', checked: monetizationOn }),
    makeToggleRow({ id: 'tgRegistration', label: 'User Registration', desc: 'Allow new users to sign up', checked: registrationOn }),
    makeToggleRow({ id: 'tgAiLabel', label: 'AI Video Label Policy', desc: 'Require visible AI label on AI-generated videos', checked: aiLabelReq }),
    makeToggleRow({ id: 'tgMaintenance', label: 'Maintenance Mode', desc: 'Pause platform writes during maintenance', checked: maintenanceOn }),
  ].join('');

  document.getElementById('tgAutoDelete')?.addEventListener('change', (e) =>
    updateSetting('auto_delete_retention', { enabled: e.target.checked }, 'Auto Delete'),
  );
  document.getElementById('tgMonetization')?.addEventListener('change', (e) =>
    updateSetting('monetization', { enabled: e.target.checked }, 'Monetization'),
  );
  document.getElementById('tgRegistration')?.addEventListener('change', (e) =>
    updateSetting('registration', { enabled: e.target.checked }, 'Registration'),
  );
  document.getElementById('tgAiLabel')?.addEventListener('change', (e) =>
    updateSetting('ai_policy', { ...settingsMap.ai_policy, label_required: e.target.checked }, 'AI Label Policy'),
  );
  document.getElementById('tgMaintenance')?.addEventListener('change', (e) =>
    updateSetting('maintenance_mode', { enabled: e.target.checked, message: '' }, 'Maintenance Mode'),
  );

  // Videos management
  const videos = videosRes.data || [];
  const videosEl = document.getElementById('adminVideosList');
  videosEl.innerHTML = videos.length
    ? videos.map((v) => `
      <div class="item-row">
        <div style="flex:1;min-width:220px">
          <strong>${esc(v.caption || 'Untitled video')}</strong>
          <div class="muted">@${esc(v.profiles?.username || 'creator')} • ${esc(v.category)} • ${Math.round(v.duration_seconds)}s • Views: ${Number(v.total_views || 0)}</div>
          <div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap">
            <span class="badge ${v.status === 'published' ? 'green' : v.status === 'rejected' || v.status === 'removed' ? 'red' : ''}">${esc(v.status)}</span>
            <span class="badge">${esc(v.moderation)}</span>
            ${v.is_ai_generated ? '<span class="badge gold">AI Generated</span>' : ''}
          </div>
        </div>
        <div class="btn-row" style="margin:0">
          <button class="btn success" data-mod-id="${esc(v.id)}" data-decision="approved">Approve</button>
          <button class="btn secondary" data-mod-id="${esc(v.id)}" data-decision="flagged">Flag</button>
          <button class="btn danger" data-mod-id="${esc(v.id)}" data-decision="rejected">Reject</button>
          <button class="btn danger" data-admin-del="${esc(v.id)}">Delete</button>
        </div>
      </div>`).join('')
    : '<p class="muted">No videos found.</p>';

  videosEl.querySelectorAll('[data-mod-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const { error } = await supabase.rpc('admin_moderate_video', {
        p_video_id: btn.dataset.modId,
        p_decision: btn.dataset.decision,
        p_reason: `Admin decision: ${btn.dataset.decision}`,
      });
      if (error) return toast(error.message);
      toast(`Video marked ${btn.dataset.decision}`);
      loadAllAdminData();
    });
  });
  videosEl.querySelectorAll('[data-admin-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const reason = prompt('Reason for admin deletion:', 'Policy review removal');
      if (reason === null) return;
      const { error } = await supabase.rpc('admin_delete_video', {
        p_video_id: btn.dataset.adminDel,
        p_reason: reason || 'Removed by admin',
      });
      if (error) return toast(error.message);
      toast('Video deleted & permanently logged');
      loadAllAdminData();
    });
  });

  // Users table
  const users = usersRes.data || [];
  document.getElementById('adminUsersTable').innerHTML = `
    <table>
      <thead><tr><th>Username</th><th>Display Name</th><th>Creator</th><th>Role</th></tr></thead>
      <tbody>
        ${users.map((u) => `
          <tr>
            <td>@${esc(u.username)}</td>
            <td>${esc(u.display_name)}</td>
            <td>${u.is_creator ? '<span class="badge gold">Yes</span>' : esc(u.creator_status)}</td>
            <td>
              <select data-role-user="${esc(u.id)}" style="width:auto;margin:0;padding:6px 8px">
                <option value="user" ${u.role === 'user' ? 'selected' : ''}>user</option>
                <option value="moderator" ${u.role === 'moderator' ? 'selected' : ''}>moderator</option>
                <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>admin</option>
              </select>
            </td>
          </tr>`).join('')}
      </tbody>
    </table>`;
  document.querySelectorAll('[data-role-user]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const { error } = await supabase.rpc('admin_set_user_role', {
        p_user_id: sel.dataset.roleUser,
        p_role: sel.value,
      });
      if (error) return toast(error.message);
      toast('User role updated');
      loadAllAdminData();
    });
  });

  // Creator applications
  const apps = appsRes.data || [];
  const appsEl = document.getElementById('adminAppsList');
  appsEl.innerHTML = apps.length
    ? apps.map((a) => `
      <div class="item-row">
        <div>
          <strong>User: ${esc(a.user_id.slice(0, 8))}...</strong> <span class="badge">${esc(a.status)}</span>
          <div class="muted">Followers: ${a.followers_30d} • Views(30d): ${a.valid_views_30d} • Watch: ${a.watch_hours_30d}h</div>
        </div>
        <div class="btn-row" style="margin:0">
          <button class="btn success" data-app-id="${esc(a.id)}" data-app-dec="approved">Approve</button>
          <button class="btn danger" data-app-id="${esc(a.id)}" data-app-dec="rejected">Reject</button>
        </div>
      </div>`).join('')
    : '<p class="muted">No creator applications yet.</p>';
  appsEl.querySelectorAll('[data-app-id]').forEach((b) => {
    b.addEventListener('click', async () => {
      const { error } = await supabase.rpc('admin_review_creator_application', {
        p_app_id: b.dataset.appId,
        p_decision: b.dataset.appDec,
        p_notes: `Reviewed by admin: ${b.dataset.appDec}`,
      });
      if (error) return toast(error.message);
      toast(`Application ${b.dataset.appDec}`);
      loadAllAdminData();
    });
  });

  // Reports & Appeals
  const reports = reportsRes.data || [];
  const repEl = document.getElementById('adminReportsList');
  repEl.innerHTML = reports.length
    ? reports.map((r) => `
      <div class="item-row">
        <div>
          <strong>${esc(r.reason)}</strong> <span class="badge">${esc(r.status)}</span>
          <div class="muted">${esc(r.details || '')}</div>
        </div>
        <div class="btn-row" style="margin:0">
          <button class="btn success" data-rep-id="${esc(r.id)}" data-rep-st="actioned">Actioned</button>
          <button class="btn secondary" data-rep-id="${esc(r.id)}" data-rep-st="dismissed">Dismiss</button>
        </div>
      </div>`).join('')
    : '<p class="muted">No open reports.</p>';
  repEl.querySelectorAll('[data-rep-id]').forEach((b) => {
    b.addEventListener('click', async () => {
      const { error } = await supabase.rpc('admin_resolve_report', { p_report_id: b.dataset.repId, p_status: b.dataset.repSt });
      if (error) return toast(error.message);
      toast('Report updated');
      loadAllAdminData();
    });
  });

  const appeals = appealsRes.data || [];
  document.getElementById('adminAppealsList').innerHTML = appeals.length
    ? appeals.map((a) => `<div class="item-row"><div><strong>Video ${esc(a.video_id.slice(0, 8))}...</strong> <span class="badge">${esc(a.status)}</span><div class="muted">${esc(a.message)}</div></div></div>`).join('')
    : '<p class="muted">No appeals submitted.</p>';

  // Retention controls & permanent deleted records
  document.getElementById('retentionControlCard').innerHTML = `
    ${makeToggleRow({ id: 'retToggle', label: 'Auto Delete System', desc: 'Automatically remove expired videos based on view count tiers', checked: autoDeleteOn })}
    <div class="btn-row">
      <button class="btn primary" type="button" id="runRetentionBtn">Run Auto-Delete Cleanup Now</button>
    </div>`;
  document.getElementById('retToggle')?.addEventListener('change', (e) =>
    updateSetting('auto_delete_retention', { enabled: e.target.checked }, 'Auto Delete'),
  );
  document.getElementById('runRetentionBtn')?.addEventListener('click', async () => {
    const { data, error } = await supabase.rpc('run_video_retention');
    if (error) return toast(error.message);
    toast(`Cleanup done: ${data.expired_count || 0} videos expired`);
    loadAllAdminData();
  });

  const deletions = deletionsRes.data || [];
  document.getElementById('adminDeletedRecords').innerHTML = deletions.length
    ? deletions.map((d) => `
      <div class="item-row">
        <div>
          <strong>${esc(d.caption_snapshot || 'Deleted video')}</strong>
          <div class="muted">${esc(d.deletion_type)} • ${esc(d.reason || 'removed')} • ${Number(d.views_at_deletion || 0)} views (Excluded from metrics)</div>
        </div>
        <span class="badge">${new Date(d.created_at).toLocaleDateString('en-IN')}</span>
      </div>`).join('')
    : '<p class="muted">No deletion records yet.</p>';

  // Monetization & Ads
  document.getElementById('monetizationCard').innerHTML =
    makeToggleRow({ id: 'monToggle', label: 'Platform Monetization', desc: 'Kept OFF at launch until enabled by Admin', checked: monetizationOn });
  document.getElementById('monToggle')?.addEventListener('change', (e) =>
    updateSetting('monetization', { enabled: e.target.checked }, 'Monetization'),
  );
  const ads = settingsMap.ads_enabled || {};
  document.getElementById('adsEnabled').checked = Boolean(ads.enabled);
  document.getElementById('adsPublisherId').value = ads.publisher_id || '';
  document.getElementById('adsFeedUnit').value = ads.placements?.feed || '';
  document.getElementById('adsBannerUnit').value = ads.placements?.banner || '';

  // Coins & Gifts
  const coinCfg = settingsMap.coin_settings || { cash_conversion_enabled: false, min_gift_coins: 10 };
  document.getElementById('coinSettingsCard').innerHTML = `
    <div class="notice">Cash conversion is <strong>${coinCfg.cash_conversion_enabled ? 'ON' : 'OFF'}</strong> (virtual coins only at launch).</div>`;
  const gifts = giftsRes.data || [];
  const giftsEl = document.getElementById('adminGiftsList');
  giftsEl.innerHTML = gifts.map((g) => `
    <div class="item-row">
      <div><strong>${esc(g.name)}</strong> <span class="badge ${g.is_active ? 'green' : 'red'}">${g.is_active ? 'Active' : 'Disabled'}</span></div>
      <div style="display:flex;gap:8px;align-items:center">
        <input type="number" min="1" value="${Number(g.coin_price)}" data-gift-price="${esc(g.id)}" style="width:90px;margin:0;padding:6px 8px">
        <button class="btn secondary" data-gift-save="${esc(g.id)}" data-gift-active="${g.is_active ? 'true' : 'false'}">Save</button>
      </div>
    </div>`).join('');
  giftsEl.querySelectorAll('[data-gift-save]').forEach((b) => {
    b.addEventListener('click', async () => {
      const priceInput = giftsEl.querySelector(`[data-gift-price="${b.dataset.giftSave}"]`);
      const price = Number.parseInt(priceInput.value, 10);
      const { error } = await supabase.rpc('admin_update_gift', {
        p_gift_id: b.dataset.giftSave,
        p_is_active: b.dataset.giftActive === 'true',
        p_coin_price: price,
      });
      if (error) return toast(error.message);
      toast('Gift updated');
      loadAllAdminData();
    });
  });

  // Upload & platform flags
  const up = settingsMap.upload_limit || { daily_max: 3, max_file_bytes: 52428800 };
  document.getElementById('dailyMax').value = up.daily_max || 3;
  document.getElementById('maxBytesMb').value = Math.round((up.max_file_bytes || 52428800) / (1024 * 1024));
  document.getElementById('platformFlagsCard').innerHTML = `
    <h3>Status Snapshot</h3>
    <p class="muted">Auto-Publish Uploads: <b>${autoPublishOn ? 'ON' : 'OFF'}</b> • Maintenance: <b>${maintenanceOn ? 'ON' : 'OFF'}</b></p>`;

  // Activity Logs
  const logs = logsRes.data || [];
  document.getElementById('adminLogsTable').innerHTML = logs.length
    ? `<table><thead><tr><th>Action</th><th>Target</th><th>Details</th><th>Date</th></tr></thead><tbody>
      ${logs.map((l) => `<tr><td><b>${esc(l.action)}</b></td><td>${esc(l.target_type || '')} ${esc(String(l.target_id || '').slice(0, 8))}</td><td class="muted">${esc(JSON.stringify(l.details || {}))}</td><td>${new Date(l.created_at).toLocaleString('en-IN')}</td></tr>`).join('')}
      </tbody></table>`
    : '<p class="muted">No admin actions logged yet.</p>';
}

// Event bindings
document.querySelectorAll('.p-nav button').forEach((b) => {
  b.addEventListener('click', () => showTab(b.dataset.tab));
});
document.getElementById('refreshBtn')?.addEventListener('click', loadAllAdminData);

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('authError');
  errEl.textContent = '';
  const { data, error } = await supabase.auth.signInWithPassword({
    email: document.getElementById('loginEmail').value.trim(),
    password: document.getElementById('loginPassword').value,
  });
  if (error) {
    errEl.textContent = error.message;
    return;
  }
  const ok = await verifyAdminAccess(data.user);
  if (!ok) {
    errEl.textContent = 'Access denied: yeh account admin nahi hai.';
    return;
  }
  setAuthUI(true);
  loadAllAdminData();
});

document.getElementById('logoutBtn').addEventListener('click', async () => {
  await supabase.auth.signOut();
  setAuthUI(false);
});

document.getElementById('adsSettingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  await updateSetting('ads_enabled', {
    enabled: document.getElementById('adsEnabled').checked,
    publisher_id: document.getElementById('adsPublisherId').value.trim(),
    placements: {
      feed: document.getElementById('adsFeedUnit').value.trim(),
      banner: document.getElementById('adsBannerUnit').value.trim(),
    },
  }, 'Google Ads settings');
});

document.getElementById('uploadLimitForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  await updateSetting('upload_limit', {
    daily_max: Number.parseInt(document.getElementById('dailyMax').value, 10) || 3,
    min_duration_sec: 10,
    max_duration_sec: 30,
    max_file_bytes: (Number.parseInt(document.getElementById('maxBytesMb').value, 10) || 50) * 1024 * 1024,
  }, 'Upload limits');
});

// Boot session check
(async () => {
  const { data: { session } } = await supabase.auth.getSession();
  if (session?.user && (await verifyAdminAccess(session.user))) {
    setAuthUI(true);
    loadAllAdminData();
  } else {
    setAuthUI(false);
  }
})();
