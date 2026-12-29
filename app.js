// VTube frontend: supports Supabase Free Tier (default recommended) or Cloud Run API.
// Graceful demo fallback when neither backend is configured yet.
import * as supa from './supabase-client.js';

const state = {
  mode: 'demo', // 'supabase' | 'cloudrun' | 'demo'
  capabilities: {
    databaseConfigured: false,
    storageConfigured: false,
    firebaseAuthConfigured: false,
    cronSecretConfigured: false,
  },
  config: null,
  firebaseAuth: null,
  firebaseUser: null,
  supabaseUser: null,
  idToken: null,
  me: null,
  tab: 'foryou',
  feedItems: [],
  activeCommentVideoId: null,
  activeGiftTarget: null,
  activeCategory: 'all',
  deferredPrompt: null,
  trackedViews: new Set(),
  activeFeedItem: null,
  isMuted: false,
};

function currentUserId() {
  if (state.mode === 'supabase') return state.supabaseUser?.id || null;
  return state.me?.profile?.id || null;
}

function isSignedIn() {
  return state.mode === 'supabase' ? Boolean(state.supabaseUser) : Boolean(state.firebaseUser);
}

const ICON = {
  heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20.5S4 15.2 4 9.2A4.7 4.7 0 0 1 12 6a4.7 4.7 0 0 1 8 3.2c0 6-8 11.3-8 11.3z"/></svg>',
  heartFill: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 20.5S4 15.2 4 9.2A4.7 4.7 0 0 1 12 6a4.7 4.7 0 0 1 8 3.2c0 6-8 11.3-8 11.3z"/></svg>',
  comment: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a8 8 0 0 1-8 8 8.4 8.4 0 0 1-3.5-.8L4 20l1-4.7A7.9 7.9 0 0 1 4 12a8 8 0 0 1 8-8 8 8 0 0 1 9 8z"/></svg>',
  bookmark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 4h12a1 1 0 0 1 1 1v16l-7-4-7 4V5a1 1 0 0 1 1-1z"/></svg>',
  bookmarkFill: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 4h12a1 1 0 0 1 1 1v16l-7-4-7 4V5a1 1 0 0 1 1-1z"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 5l7 7-7 7M21 12H9a5 5 0 0 0-5 5v2"/></svg>',
  gift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8M12 8v13M12 8c-2 0-4-1.2-4-2.8C8 3.9 9 3 10.2 3c1.1 0 1.8 1 1.8 2.5C12 4 12.7 3 13.8 3 15 3 16 3.9 16 5.2 16 6.8 14 8 12 8z"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
};

const DEMO_CARDS = [
  {
    id: 'demo-gyan',
    isPreview: true,
    creatorId: null,
    creator: { username: 'GyanPatiOfficial', displayName: 'GyanPati', isVerifiedCreator: true },
    theme: 'theme-purple',
    emoji: '🧠',
    headline: 'Aaj ka Gyan Prashna!',
    subtext: 'Bharat ka pehla satellite kaunsa tha? Comment mein batayein 👇',
    caption: 'आज का ज्ञान प्रश्न! क्या आप सही जवाब दे पाएंगे? #VTube #Knowledge',
    category: 'knowledge',
    durationSeconds: 20,
    isAiGenerated: false,
    aiLabel: null,
    allowComments: true,
    allowDownload: false,
    totalViews: 52400,
    likeCount: 4820,
    commentCount: 312,
    likedByMe: false,
    savedByMe: false,
    followingCreator: false,
    playbackUrl: null,
  },
  {
    id: 'demo-comedy',
    isPreview: true,
    creatorId: null,
    creator: { username: 'DesiMasti', displayName: 'DesiMasti', isVerifiedCreator: true },
    theme: 'theme-pink',
    emoji: '😂',
    headline: 'Monday Morning Alarm vs Me',
    subtext: '5 minute aur sone ke chakkar mein sidha 10 baj gaye!',
    caption: 'Har student aur office wale ki kahani 😅 #Comedy #VTubeShorts',
    category: 'comedy',
    durationSeconds: 15,
    isAiGenerated: false,
    aiLabel: null,
    allowComments: true,
    allowDownload: false,
    totalViews: 128900,
    likeCount: 14200,
    commentCount: 640,
    likedByMe: false,
    savedByMe: false,
    followingCreator: false,
    playbackUrl: null,
  },
  {
    id: 'demo-ai',
    isPreview: true,
    creatorId: null,
    creator: { username: 'NeonStudioAI', displayName: 'NeonStudioAI', isVerifiedCreator: false },
    theme: 'theme-blue',
    emoji: '🎨',
    headline: 'Future Mumbai in 2099',
    subtext: 'Neon skyline concept — transparent AI label enabled',
    caption: 'AI se banaya gaya 2099 ka Mumbai! Kaisa laga? #AIArt #VTube',
    category: 'animation',
    durationSeconds: 24,
    isAiGenerated: true,
    aiLabel: 'AI Generated',
    allowComments: true,
    allowDownload: false,
    totalViews: 84300,
    likeCount: 9150,
    commentCount: 428,
    likedByMe: false,
    savedByMe: false,
    followingCreator: false,
    playbackUrl: null,
  },
  {
    id: 'demo-music',
    isPreview: true,
    creatorId: null,
    creator: { username: 'RhythmVibes', displayName: 'RhythmVibes', isVerifiedCreator: true },
    theme: 'theme-gold',
    emoji: '🎬',
    headline: '30 Sec Creator Challenge',
    subtext: 'Apna 10–30 sec video Create tab se upload karne ke liye ready!',
    caption: 'Watch • Create • Share — Swipe up for more shorts ✨ #VTube',
    category: 'entertainment',
    durationSeconds: 30,
    isAiGenerated: false,
    aiLabel: null,
    allowComments: true,
    allowDownload: false,
    totalViews: 39100,
    likeCount: 3420,
    commentCount: 195,
    likedByMe: false,
    savedByMe: false,
    followingCreator: false,
    playbackUrl: null,
  },
];

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatCount(n) {
  const num = Number(n) || 0;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.display = 'none'; }, 3500);
}

async function apiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (state.idToken) headers.Authorization = `Bearer ${state.idToken}`;
  if (options.body && typeof options.body === 'object' && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(options.body);
  }
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || data.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = data.error;
    throw err;
  }
  return data;
}

// ---------------------------------------------------------------------------
// Navigation & Sheets
// ---------------------------------------------------------------------------
function showPage(id) {
  document.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.id === id));
  document.querySelectorAll('.bottom-nav button').forEach((b) => {
    b.classList.toggle('active', b.dataset.page === id);
  });
  document.body.classList.toggle('home-active', id === 'home');
  const header = document.getElementById('topHeader');
  header.classList.toggle('solid', id !== 'home');
  window.scrollTo(0, 0);

  if (id !== 'home') {
    pauseAllVideos();
  } else if (state.activeFeedItem) {
    activateCard(state.activeFeedItem, getActiveCardElement());
  }

  if (id === 'inbox') loadInbox();
  if (id === 'profile') renderProfile();
  if (id === 'explore') loadExploreResults();
}

function openSheet(title, bodyHtml) {
  document.getElementById('sheetTitle').textContent = title;
  document.getElementById('sheetBody').innerHTML = bodyHtml;
  document.getElementById('sheetBackdrop').classList.add('open');
}

function closeSheet() {
  document.getElementById('sheetBackdrop').classList.remove('open');
}

// ---------------------------------------------------------------------------
// Feed rendering & actions
// ---------------------------------------------------------------------------
let activeFeedObserver = null;

function syncFixedActionRail(item) {
  const rail = document.getElementById('fixedActions');
  if (!rail) return;
  if (!item) {
    state.activeFeedItem = null;
    rail.hidden = true;
    return;
  }
  state.activeFeedItem = item;
  rail.hidden = false;

  const initial = (item.creator?.displayName || item.creator?.username || 'V').charAt(0).toUpperCase();
  const avatarEl = document.getElementById('railAvatar');
  const followBtn = document.getElementById('railFollowBtn');
  const viewCount = document.getElementById('railViewCount');
  const likeBtn = document.getElementById('railLikeBtn');
  const likeCount = document.getElementById('railLikeCount');
  const commentBtn = document.getElementById('railCommentBtn');
  const commentCount = document.getElementById('railCommentCount');
  const saveBtn = document.getElementById('railSaveBtn');
  const shareBtn = document.getElementById('railShareBtn');
  const giftBtn = document.getElementById('railGiftBtn');

  if (avatarEl) avatarEl.textContent = initial;
  if (followBtn) {
    followBtn.classList.toggle('following', Boolean(item.followingCreator));
    followBtn.textContent = item.followingCreator ? '✓' : '+';
  }
  if (viewCount) viewCount.textContent = formatCount(item.totalViews);
  if (likeBtn) {
    likeBtn.classList.toggle('liked', Boolean(item.likedByMe));
    likeBtn.innerHTML = item.likedByMe ? ICON.heartFill : ICON.heart;
  }
  if (likeCount) likeCount.textContent = formatCount(item.likeCount);
  if (commentBtn) commentBtn.innerHTML = ICON.comment;
  if (commentCount) commentCount.textContent = formatCount(item.commentCount);
  if (saveBtn) {
    saveBtn.classList.toggle('saved', Boolean(item.savedByMe));
    saveBtn.innerHTML = item.savedByMe ? ICON.bookmarkFill : ICON.bookmark;
  }
  if (shareBtn) shareBtn.innerHTML = ICON.share;
  if (giftBtn) giftBtn.innerHTML = ICON.gift;
}

function getActiveCardElement() {
  if (!state.activeFeedItem) return null;
  const escapedId = window.CSS && CSS.escape
    ? CSS.escape(state.activeFeedItem.id)
    : state.activeFeedItem.id;
  return document.querySelector(`.feed-card[data-id="${escapedId}"]`);
}

function wireFixedActionRail() {
  const rail = document.getElementById('fixedActions');
  if (!rail || rail.dataset.wired === 'true') return;
  rail.dataset.wired = 'true';

  document.getElementById('soundHint')?.addEventListener('click', () => {
    unmuteActiveVideo();
  });

  document.getElementById('railFollowBtn')?.addEventListener('click', () => {
    if (state.activeFeedItem) handleFollow(state.activeFeedItem, getActiveCardElement());
  });
  document.getElementById('railLikeBtn')?.addEventListener('click', () => {
    if (state.activeFeedItem) handleLike(state.activeFeedItem, getActiveCardElement());
  });
  document.getElementById('railCommentBtn')?.addEventListener('click', () => {
    if (state.activeFeedItem) openCommentsSheet(state.activeFeedItem);
  });
  document.getElementById('railSaveBtn')?.addEventListener('click', () => {
    if (state.activeFeedItem) handleSave(state.activeFeedItem, getActiveCardElement());
  });
  document.getElementById('railShareBtn')?.addEventListener('click', () => {
    if (state.activeFeedItem) shareVideo(state.activeFeedItem);
  });
  document.getElementById('railGiftBtn')?.addEventListener('click', () => {
    if (state.activeFeedItem) openGiftSheet(state.activeFeedItem);
  });
}

function pauseAllVideos(exceptVideo = null) {
  document.querySelectorAll('#feedScroller video').forEach((v) => {
    if (v !== exceptVideo) {
      v.pause();
      const card = v.closest('.feed-card');
      card?.querySelector('[data-action="play"]')?.classList.remove('hidden');
    }
  });
}

let activeVideoEl = null;
let autoUnmuteBound = false;
let lastUnmuteAt = 0;

function setSoundHint(visible) {
  const hint = document.getElementById('soundHint');
  if (hint) hint.hidden = !visible;
}

function unmuteActiveVideo() {
  const v = activeVideoEl;
  const wasMuted = Boolean(v && v.muted);
  state.isMuted = false;
  if (wasMuted) lastUnmuteAt = Date.now();
  if (!v) {
    setSoundHint(false);
    return;
  }
  v.muted = false;
  const playPromise = v.play();
  if (playPromise && typeof playPromise.then === 'function') {
    playPromise
      .then(() => {
        v.closest('.feed-card')?.querySelector('[data-action="play"]')?.classList.add('hidden');
        setSoundHint(false);
      })
      .catch(() => {
        // Never leave video frozen/stopped if browser rejects unmuted playback.
        v.muted = true;
        v.play().then(() => {
          v.closest('.feed-card')?.querySelector('[data-action="play"]')?.classList.add('hidden');
          setSoundHint(true);
        }).catch(() => {});
      });
  } else {
    setSoundHint(false);
  }
}

function bindAutoUnmuteOnFirstGesture() {
  if (autoUnmuteBound) return;
  autoUnmuteBound = true;
  const onGesture = (e) => {
    // Wait until a clean click gesture so Chrome permits unmuted playback without pausing the video.
    if (e.target && e.target.closest && e.target.closest('#installPopup')) return;
    unmuteActiveVideo();
    document.removeEventListener('click', onGesture, true);
    document.removeEventListener('keydown', onGesture, true);
  };
  document.addEventListener('click', onGesture, { capture: true, passive: true });
  document.addEventListener('keydown', onGesture, { capture: true, passive: true });
}

function activateCard(item, card) {
  if (!item) return;
  syncFixedActionRail(item);
  const videoEl = card?.querySelector('video') || null;
  const playBtn = card?.querySelector('[data-action="play"]') || null;
  activeVideoEl = videoEl;

  pauseAllVideos(videoEl);
  if (!videoEl || !document.body.classList.contains('home-active')) {
    setSoundHint(false);
    return;
  }

  videoEl.muted = Boolean(state.isMuted);
  const playPromise = videoEl.play();
  if (playPromise && typeof playPromise.then === 'function') {
    playPromise
      .then(() => {
        playBtn?.classList.add('hidden');
        setSoundHint(Boolean(videoEl.muted));
      })
      .catch(() => {
        // Mobile browsers block unmuted autoplay before the first tap; play muted briefly and auto-unmute on first click.
        videoEl.muted = true;
        bindAutoUnmuteOnFirstGesture();
        videoEl.play().then(() => {
          playBtn?.classList.add('hidden');
          setSoundHint(true);
        }).catch(() => {
          playBtn?.classList.remove('hidden');
          setSoundHint(false);
        });
      });
  }
}

function renderFeedCards(items, { statusNote = null } = {}) {
  const container = document.getElementById('feedScroller');
  wireFixedActionRail();
  if (activeFeedObserver) {
    activeFeedObserver.disconnect();
    activeFeedObserver = null;
  }

  if (state.tab === 'live') {
    syncFixedActionRail(null);
    container.innerHTML = `
      <div class="live-empty">
        <span class="badge">COMING SOON</span>
        <h2>VTube Live</h2>
        <p class="muted" style="max-width:300px">Live streaming abhi development mein hai. Abhi For You aur Trending tabs mein 10–30s short videos dekhein.</p>
      </div>`;
    return;
  }

  if (!items.length) {
    syncFixedActionRail(null);
    container.innerHTML = `
      <div class="live-empty">
        <span class="badge">NO VIDEOS YET</span>
        <h3>${state.tab === 'following' ? 'Abhi kisi creator ko follow nahi kiya' : 'Feed khaali hai'}</h3>
        <p class="muted" style="max-width:300px">${statusNote || 'Pehla 10–30 second ka video upload karein ya baad mein check karein.'}</p>
        <button class="primary" type="button" data-go-create>＋ Video Upload Karein</button>
      </div>`;
    const btn = container.querySelector('[data-go-create]');
    if (btn) btn.addEventListener('click', () => showPage('create'));
    return;
  }

  container.innerHTML = items.map((v) => {
    const handle = escapeHtml(v.creator?.username || 'creator');
    const verified = v.creator?.isVerifiedCreator ? '<span class="verified" title="Verified Creator">●</span>' : '';
    const chipHtml = statusNote ? `<div class="status-chip">${escapeHtml(statusNote)}</div>` : '';
    const mediaHtml = v.playbackUrl
      ? `<video src="${escapeHtml(v.playbackUrl)}" playsinline webkit-playsinline x5-playsinline x5-video-player-fullscreen="false" loop preload="metadata" controlsList="nodownload noplaybackrate" disablePictureInPicture disableRemotePlayback data-video-id="${escapeHtml(v.id)}"></video>`
      : `<div class="creator-visual ${escapeHtml(v.theme || 'theme-purple')}">
           <div class="reel-orb a"></div>
           <div class="reel-orb b"></div>
           <div class="reel-centerpiece">
             <div class="reel-emoji">${escapeHtml(v.emoji || '🎬')}</div>
             <div class="reel-headline">${escapeHtml(v.headline || v.creator?.displayName || 'VTube Short')}</div>
             <div class="reel-sub">${escapeHtml(v.subtext || v.caption || '')}</div>
           </div>
         </div>
         <div class="demo-progress"><span style="animation-duration:${Math.max(10, Math.round(v.durationSeconds || 18))}s"></span></div>`;

    return `
      <article class="feed-card" data-id="${escapeHtml(v.id)}">
        ${chipHtml}
        ${mediaHtml}
        <div class="stage"></div>
        <button class="play-btn hidden" type="button" aria-label="Play / Pause" data-action="play">${ICON.play}</button>

        <div class="video-meta">
          <div class="creator-line">
            <div class="creator-meta-avatar">${escapeHtml((v.creator?.displayName || v.creator?.username || 'V').charAt(0).toUpperCase())}</div>
            <div class="creator-identity">
              <div class="creator-handle-row">
                <span class="handle">@${handle}</span>
                ${verified}
                <button class="follow-pill ${v.followingCreator ? 'following' : ''}" type="button" data-action="follow">${v.followingCreator ? 'Following' : 'Follow'}</button>
              </div>
              ${v.isAiGenerated ? `<span class="ai-badge">${escapeHtml(v.aiLabel || 'AI Generated')}</span>` : ''}
            </div>
          </div>
          <p>${escapeHtml(v.caption)}</p>
          ${(v.isPreview || v.allowDownload) ? `<div class="meta-sub">
            ${v.isPreview ? '<span style="opacity:.7">Demo</span>' : ''}
            ${v.allowDownload ? '<button type="button" style="background:none;color:#ffd45a;padding:0;font-weight:700" data-action="download">Download</button>' : ''}
          </div>` : ''}
        </div>
      </article>`;
  }).join('');

  const firstCard = container.querySelector('.feed-card');
  activateCard(items[0], firstCard);

  container.querySelectorAll('.feed-card').forEach((card) => {
    const id = card.dataset.id;
    const item = items.find((x) => x.id === id);
    if (!item) return;

    const videoEl = card.querySelector('video');
    const playBtn = card.querySelector('[data-action="play"]');
    if (videoEl) {
      const togglePlay = () => {
        if (videoEl.paused) {
          state.isMuted = false;
          pauseAllVideos(videoEl);
          videoEl.muted = false;
          const p = videoEl.play();
          if (p && typeof p.then === 'function') {
            p.then(() => {
              setSoundHint(false);
              playBtn?.classList.add('hidden');
            }).catch(() => {
              videoEl.muted = true;
              videoEl.play().then(() => {
                setSoundHint(true);
                playBtn?.classList.add('hidden');
              }).catch(() => {
                playBtn?.classList.remove('hidden');
              });
            });
          } else {
            setSoundHint(false);
            playBtn?.classList.add('hidden');
          }
        } else if (videoEl.muted) {
          unmuteActiveVideo();
        } else if (Date.now() - lastUnmuteAt < 800) {
          return;
        } else {
          videoEl.pause();
          playBtn?.classList.remove('hidden');
        }
      };
      videoEl.addEventListener('click', togglePlay);
      playBtn?.addEventListener('click', togglePlay);
      videoEl.addEventListener('timeupdate', () => {
        if (!item.isPreview && videoEl.currentTime >= 3 && !state.trackedViews.has(item.id)) {
          state.trackedViews.add(item.id);
          apiFetch(`/api/videos/${item.id}/view`, {
            method: 'POST',
            body: { watchSeconds: Math.min(videoEl.currentTime, 30) },
          }).catch(() => {});
        }
      });
    } else if (item.isPreview) {
      const visualEl = card.querySelector('.creator-visual');
      const toggleDemo = () => {
        const paused = card.classList.toggle('reel-card-paused');
        playBtn?.classList.toggle('hidden', !paused);
      };
      visualEl?.addEventListener('click', toggleDemo);
      playBtn?.addEventListener('click', toggleDemo);
    }

    card.querySelectorAll('[data-action="follow"]').forEach((btn) =>
      btn.addEventListener('click', () => handleFollow(item, card)),
    );
    card.querySelector('[data-action="download"]')?.addEventListener('click', () => handleDownload(item));
  });

  if ('IntersectionObserver' in window) {
    activeFeedObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.55) {
            const match = items.find((x) => x.id === entry.target.dataset.id);
            if (match && state.activeFeedItem?.id !== match.id) {
              activateCard(match, entry.target);
            }
          }
        }
      },
      { root: container, threshold: [0.55] },
    );
    container.querySelectorAll('.feed-card').forEach((card) => activeFeedObserver.observe(card));
  }

  // Fallback for fast Android flick scrolling: keep ONLY the center-most video playing.
  let scrollSnapTimer = null;
  container.onscroll = () => {
    clearTimeout(scrollSnapTimer);
    scrollSnapTimer = setTimeout(() => {
      const rect = container.getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      let bestCard = null;
      let bestDist = Infinity;
      container.querySelectorAll('.feed-card').forEach((card) => {
        const cRect = card.getBoundingClientRect();
        const dist = Math.abs(cRect.top + cRect.height / 2 - midY);
        if (dist < bestDist) {
          bestDist = dist;
          bestCard = card;
        }
      });
      if (bestCard) {
        const match = items.find((x) => x.id === bestCard.dataset.id);
        if (match) activateCard(match, bestCard);
      }
    }, 100);
  };
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseAllVideos();
});

async function loadFeed() {
  if (state.tab === 'live') {
    renderFeedCards([]);
    return;
  }
  if (state.mode === 'supabase') {
    if (state.tab === 'following' && !state.supabaseUser) {
      renderFeedCards([], { statusNote: 'Following feed dekhne ke liye login karein.' });
      return;
    }
    try {
      const data = await supa.fetchFeed({
        tab: state.tab,
        userId: currentUserId(),
        limit: 15,
      });
      const liveItems = data.items || [];
      if (!liveItems.length && (state.tab === 'foryou' || state.tab === 'trending')) {
        state.feedItems = state.tab === 'trending'
          ? [...DEMO_CARDS].sort((a, b) => b.totalViews - a.totalViews)
          : [...DEMO_CARDS];
        renderFeedCards(state.feedItems);
        return;
      }
      state.feedItems = liveItems;
      renderFeedCards(state.feedItems);
    } catch (err) {
      console.warn('Supabase feed fallback to demo:', err.message);
      state.feedItems = state.tab === 'trending'
        ? [...DEMO_CARDS].sort((a, b) => b.totalViews - a.totalViews)
        : state.tab === 'following'
          ? DEMO_CARDS.filter((c) => c.followingCreator)
          : [...DEMO_CARDS];
      renderFeedCards(state.feedItems);
    }
    return;
  }
  if (!state.capabilities.databaseConfigured) {
    state.feedItems = state.tab === 'trending'
      ? [...DEMO_CARDS].sort((a, b) => b.totalViews - a.totalViews)
      : state.tab === 'following'
        ? DEMO_CARDS.filter((c) => c.followingCreator)
        : [...DEMO_CARDS];
    renderFeedCards(state.feedItems);
    return;
  }
  if (state.tab === 'following' && !state.firebaseUser) {
    renderFeedCards([], { statusNote: 'Following feed dekhne ke liye login karein.' });
    return;
  }
  try {
    const data = await apiFetch(`/api/feed?tab=${encodeURIComponent(state.tab)}&limit=10`);
    state.feedItems = data.items || [];
    renderFeedCards(state.feedItems);
  } catch (err) {
    showToast(`Feed load error: ${err.message}`);
    renderFeedCards([], { statusNote: err.message });
  }
}

function requireSignedIn(actionLabel) {
  if (state.mode === 'supabase') {
    if (!state.supabaseUser) {
      openAuthSheet();
      return false;
    }
    return true;
  }
  if (!state.capabilities.databaseConfigured || !state.capabilities.firebaseAuthConfigured) {
    showToast(`${actionLabel} Supabase setup ke baad live hoga (docs/SUPABASE-SETUP.md).`);
    return false;
  }
  if (!state.firebaseUser) {
    openAuthSheet();
    return false;
  }
  return true;
}

async function handleLike(item) {
  if (item.isPreview) {
    item.likedByMe = !item.likedByMe;
    item.likeCount = Math.max(0, item.likeCount + (item.likedByMe ? 1 : -1));
    syncFixedActionRail(item);
    return;
  }
  if (!requireSignedIn('Like')) return;
  try {
    let nextLiked;
    let nextCount = item.likeCount;
    if (state.mode === 'supabase') {
      const res = await supa.toggleLike(item.id, currentUserId(), item.likedByMe);
      nextLiked = res.liked;
      nextCount = Math.max(0, item.likeCount + (nextLiked ? 1 : -1));
    } else {
      const res = await apiFetch(`/api/videos/${item.id}/like`, { method: item.likedByMe ? 'DELETE' : 'POST' });
      nextLiked = res.liked;
      nextCount = res.likeCount;
    }
    item.likedByMe = nextLiked;
    item.likeCount = nextCount;
    syncFixedActionRail(item);
  } catch (err) {
    showToast(err.message);
  }
}

async function handleSave(item) {
  if (item.isPreview) {
    item.savedByMe = !item.savedByMe;
    syncFixedActionRail(item);
    showToast(item.savedByMe ? 'Saved (demo)' : 'Unsaved (demo)');
    return;
  }
  if (!requireSignedIn('Save')) return;
  try {
    const res = state.mode === 'supabase'
      ? await supa.toggleSave(item.id, currentUserId(), item.savedByMe)
      : await apiFetch(`/api/videos/${item.id}/save`, { method: item.savedByMe ? 'DELETE' : 'POST' });
    item.savedByMe = res.saved;
    syncFixedActionRail(item);
    showToast(res.saved ? 'Video save ho gaya' : 'Saved se hata diya');
  } catch (err) {
    showToast(err.message);
  }
}

async function handleFollow(item, card) {
  if (item.isPreview) {
    item.followingCreator = !item.followingCreator;
    const pill = card?.querySelector('.follow-pill');
    if (pill) {
      pill.classList.toggle('following', item.followingCreator);
      pill.textContent = item.followingCreator ? 'Following' : 'Follow';
    }
    syncFixedActionRail(item);
    showToast(item.followingCreator ? `@${item.creator.username} followed (demo)` : 'Unfollowed (demo)');
    return;
  }
  if (!requireSignedIn('Follow')) return;
  try {
    const res = state.mode === 'supabase'
      ? await supa.toggleFollow(item.creatorId, currentUserId(), item.followingCreator)
      : await apiFetch(`/api/users/${item.creatorId}/follow`, { method: item.followingCreator ? 'DELETE' : 'POST' });
    item.followingCreator = res.following;
    const pill = card?.querySelector('.follow-pill');
    if (pill) {
      pill.classList.toggle('following', res.following);
      pill.textContent = res.following ? 'Following' : 'Follow';
    }
    syncFixedActionRail(item);
  } catch (err) {
    showToast(err.message);
  }
}

async function handleDownload(item) {
  try {
    const data = await apiFetch(`/api/videos/${item.id}/download`);
    if (data.downloadUrl) window.open(data.downloadUrl, '_blank', 'noopener');
  } catch (err) {
    showToast(err.message);
  }
}

function shareVideo(item) {
  const baseUrl = `${location.origin}${location.pathname}`;
  const url = item.isPreview
    ? baseUrl
    : `${baseUrl}?video=${encodeURIComponent(item.id)}&open=chrome`;
  if (navigator.share) {
    navigator.share({ title: 'VTube', text: item.caption || 'VTube par video dekhein — Chrome mein kholkar app install karein', url }).catch(() => {});
  } else if (navigator.clipboard) {
    navigator.clipboard.writeText(url).then(() => showToast('Link copy ho gaya!')).catch(() => showToast(url));
  } else {
    showToast('Browser share option use karein');
  }
}

// ---------------------------------------------------------------------------
// Comments & Gifts Sheets
// ---------------------------------------------------------------------------
async function openCommentsSheet(item) {
  if (item.isPreview) {
    openSheet('Comments', '<p class="muted">Comments Supabase connect hone par live honge (<code>docs/SUPABASE-SETUP.md</code>).</p>');
    return;
  }
  state.activeCommentVideoId = item.id;
  openSheet('Comments', '<p class="muted">Loading comments...</p>');
  try {
    const comments = state.mode === 'supabase'
      ? await supa.fetchComments(item.id)
      : (await apiFetch(`/api/videos/${item.id}/comments`)).items || [];
    const listHtml = comments.length
      ? comments.map((c) => `
          <div class="comment-item">
            <b>@${escapeHtml(c.username)}</b>
            <p>${escapeHtml(c.body)}</p>
          </div>`).join('')
      : '<p class="muted">Abhi koi comment nahi hai.</p>';

    openSheet(
      `Comments (${comments.length})`,
      `
        <form id="commentForm">
          <input type="text" id="commentInput" maxlength="2000" placeholder="Comment likhein..." required>
          <button class="primary" type="submit">Post Comment</button>
        </form>
        <div style="margin-top:12px">${listHtml}</div>
      `,
    );
    document.getElementById('commentForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!requireSignedIn('Comment')) return;
      const body = document.getElementById('commentInput').value.trim();
      if (!body) return;
      try {
        if (state.mode === 'supabase') {
          await supa.postComment(item.id, currentUserId(), body);
        } else {
          await apiFetch(`/api/videos/${item.id}/comments`, { method: 'POST', body: { body } });
        }
        showToast('Comment post ho gaya');
        openCommentsSheet(item);
      } catch (err) {
        showToast(err.message);
      }
    });
  } catch (err) {
    openSheet('Comments', `<p class="muted">${escapeHtml(err.message)}</p>`);
  }
}

async function openGiftSheet(item) {
  if (item.isPreview || !item.creatorId) {
    openSheet('Virtual Gifts', '<p class="muted">Virtual gifts Cloud SQL + Coin Wallet connect hone par live honge. Launch par cash conversion disabled hai.</p>');
    return;
  }
  if (!requireSignedIn('Gift')) return;
  openSheet('Virtual Gifts', '<p class="muted">Loading gifts...</p>');
  try {
    const data = await apiFetch('/api/gifts');
    const grid = (data.items || []).map((g) => `
      <button type="button" class="gift-card" data-gift-id="${escapeHtml(g.id)}">
        <b>${escapeHtml(g.name)}</b>
        <span>${Number(g.coin_price)} coins</span>
      </button>`).join('');
    openSheet(
      'Send Virtual Gift',
      `<p class="muted">Sirf virtual coins — abhi cash conversion disabled hai.</p><div class="gift-grid">${grid}</div>`,
    );
    document.querySelectorAll('[data-gift-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const idem = `gift-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
          await apiFetch('/api/gifts/send', {
            method: 'POST',
            body: {
              giftId: btn.dataset.giftId,
              receiverId: item.creatorId,
              videoId: item.id,
              quantity: 1,
              idempotencyKey: idem,
            },
          });
          showToast('Gift bhej diya gaya!');
          closeSheet();
          refreshMe();
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  } catch (err) {
    openSheet('Virtual Gifts', `<p class="muted">${escapeHtml(err.message)}</p>`);
  }
}

// ---------------------------------------------------------------------------
// Firebase Auth (loaded dynamically ONLY when Web API Key is configured)
// ---------------------------------------------------------------------------
async function initFirebaseIfConfigured() {
  const fb = state.config?.firebase;
  if (!fb?.apiKey || !fb?.projectId) return;
  try {
    const [{ initializeApp }, authMod] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js'),
    ]);
    const app = initializeApp(fb);
    const auth = authMod.getAuth(app);
    state.firebaseAuth = { auth, ...authMod };
    authMod.onAuthStateChanged(auth, async (user) => {
      state.firebaseUser = user;
      state.idToken = user ? await user.getIdToken() : null;
      if (user) {
        await refreshMe();
      } else {
        state.me = null;
      }
      renderProfile();
      if (state.tab === 'following') loadFeed();
    });
  } catch (err) {
    console.warn('Firebase Web SDK failed to initialize:', err.message);
  }
}

function openAuthSheet() {
  if (state.mode !== 'supabase' && !state.firebaseAuth) {
    openSheet(
      'Login / Sign up',
      `<p class="muted">Free Supabase Auth connect karne ke liye apna <strong>Project URL</strong> aur <strong>anon / publishable key</strong> <code>supabase-config.js</code> mein add karein.</p>
       <p class="muted">Guide: <code>docs/SUPABASE-SETUP.md</code></p>`,
    );
    return;
  }

  openSheet(
    'Login / Sign up',
    `
      <form id="authForm">
        <label>Email</label>
        <input type="email" id="authEmail" required placeholder="you@example.com">
        <label>Password</label>
        <input type="password" id="authPassword" required minlength="6" placeholder="Min 6 characters">
        <div class="btn-row">
          <button class="primary" type="submit" data-mode="login">Login</button>
          <button class="secondary" type="submit" data-mode="signup">Create Account</button>
        </div>
      </form>
    `,
  );

  let mode = 'login';
  document.querySelectorAll('#authForm [data-mode]').forEach((b) => {
    b.addEventListener('click', () => { mode = b.dataset.mode; });
  });
  document.getElementById('authForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('authEmail').value.trim();
    const password = document.getElementById('authPassword').value;
    try {
      if (state.mode === 'supabase') {
        if (mode === 'signup') {
          await supa.signUpWithEmail(email, password);
          showToast('Account ban gaya! Email confirm karein (agar OTP/link enabled ho).');
        } else {
          await supa.signInWithEmail(email, password);
          showToast('Login successful!');
        }
      } else {
        const { auth, signInWithEmailAndPassword, createUserWithEmailAndPassword } = state.firebaseAuth;
        if (mode === 'signup') {
          await createUserWithEmailAndPassword(auth, email, password);
          showToast('Account ban gaya!');
        } else {
          await signInWithEmailAndPassword(auth, email, password);
          showToast('Login successful!');
        }
      }
      closeSheet();
    } catch (err) {
      showToast(err.message);
    }
  });
}

async function refreshMe() {
  if (state.mode === 'supabase') {
    if (!state.supabaseUser) return;
    try {
      state.me = await supa.fetchMe(state.supabaseUser.id);
      renderProfile();
    } catch (err) {
      console.warn('Supabase refreshMe failed:', err.message);
    }
    return;
  }
  if (!state.idToken || !state.capabilities.databaseConfigured) return;
  try {
    state.me = await apiFetch('/api/me');
    renderProfile();
  } catch (err) {
    console.warn('refreshMe failed:', err.message);
  }
}

// ---------------------------------------------------------------------------
// Create Video Upload Flow (10–30s validation + GCS V4 signed PUT)
// ---------------------------------------------------------------------------
function parseMp4DurationBox(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let best = null;
  for (let i = 4; i + 28 < bytes.length; i += 1) {
    const c0 = bytes[i];
    const c1 = bytes[i + 1];
    const c2 = bytes[i + 2];
    const c3 = bytes[i + 3];
    // mvhd (Movie Header)
    if (c0 === 0x6d && c1 === 0x76 && c2 === 0x68 && c3 === 0x64) {
      const boxSize = view.getUint32(i - 4, false);
      if (boxSize < 100 || boxSize > 512) continue;
      const version = bytes[i + 4];
      if (version === 0 && i + 24 <= bytes.length) {
        const timescale = view.getUint32(i + 16, false);
        const duration = view.getUint32(i + 20, false);
        if (timescale > 0 && duration > 0) {
          const seconds = duration / timescale;
          if (seconds > 0 && seconds < 3600) return seconds;
        }
      } else if (version === 1 && i + 36 <= bytes.length) {
        const timescale = view.getUint32(i + 24, false);
        const hi = BigInt(view.getUint32(i + 28, false));
        const lo = BigInt(view.getUint32(i + 32, false));
        const duration = (hi << 32n) | lo;
        if (timescale > 0 && duration > 0n) {
          const seconds = Number(duration) / timescale;
          if (seconds > 0 && seconds < 3600) return seconds;
        }
      }
    }
    // mdhd (Media Header fallback when mvhd duration is 0)
    if (c0 === 0x6d && c1 === 0x64 && c2 === 0x68 && c3 === 0x64) {
      const boxSize = view.getUint32(i - 4, false);
      if (boxSize < 32 || boxSize > 128) continue;
      const version = bytes[i + 4];
      let seconds = null;
      if (version === 0 && i + 24 <= bytes.length) {
        const timescale = view.getUint32(i + 16, false);
        const duration = view.getUint32(i + 20, false);
        if (timescale > 0 && duration > 0) seconds = duration / timescale;
      } else if (version === 1 && i + 36 <= bytes.length) {
        const timescale = view.getUint32(i + 24, false);
        const hi = BigInt(view.getUint32(i + 28, false));
        const lo = BigInt(view.getUint32(i + 32, false));
        const duration = (hi << 32n) | lo;
        if (timescale > 0 && duration > 0n) seconds = Number(duration) / timescale;
      }
      if (seconds !== null && seconds > 0 && seconds < 3600) {
        best = best === null ? seconds : Math.max(best, seconds);
      }
    }
  }
  return best;
}

async function readMoovBoxFromFile(file) {
  let offset = 0;
  let steps = 0;
  while (offset + 8 <= file.size && steps < 64) {
    steps += 1;
    const hdrBuf = await file.slice(offset, Math.min(file.size, offset + 16)).arrayBuffer();
    if (hdrBuf.byteLength < 8) break;
    const view = new DataView(hdrBuf);
    let size = view.getUint32(0, false);
    const type = String.fromCharCode(
      view.getUint8(4),
      view.getUint8(5),
      view.getUint8(6),
      view.getUint8(7),
    );
    let headerLen = 8;
    if (size === 1) {
      if (hdrBuf.byteLength < 16) break;
      const hi = BigInt(view.getUint32(8, false));
      const lo = BigInt(view.getUint32(12, false));
      size = Number((hi << 32n) | lo);
      headerLen = 16;
    } else if (size === 0) {
      size = file.size - offset;
    }
    if (size < headerLen || offset + size > file.size) break;
    if (type === 'moov') {
      const moovLen = Math.min(size, 8 * 1024 * 1024);
      const moovBuf = await file.slice(offset, offset + moovLen).arrayBuffer();
      const parsed = parseMp4DurationBox(moovBuf);
      if (parsed !== null) return parsed;
      return null;
    }
    offset += size;
  }
  return null;
}

async function readMp4DurationFromBytes(file) {
  const fromMoov = await readMoovBoxFromFile(file);
  if (fromMoov !== null) return fromMoov;

  const chunkSize = 4 * 1024 * 1024;
  // Raw camera/AI MP4s often place moov/mvhd at the start OR the very end of the file.
  const headBuf = await file.slice(0, Math.min(file.size, chunkSize)).arrayBuffer();
  const fromHead = parseMp4DurationBox(headBuf);
  if (fromHead !== null) return fromHead;
  if (file.size > chunkSize) {
    const start = Math.max(0, file.size - chunkSize);
    const tailBuf = await file.slice(start, file.size).arrayBuffer();
    const fromTail = parseMp4DurationBox(tailBuf);
    if (fromTail !== null) return fromTail;
  }
  return null;
}

async function readWebmDurationFromBytes(file) {
  const headBuf = await file.slice(0, Math.min(file.size, 256 * 1024)).arrayBuffer();
  const bytes = new Uint8Array(headBuf);
  const view = new DataView(headBuf);
  let timecodeScale = 1000000; // default 1ms in ns
  for (let i = 0; i + 12 < bytes.length; i += 1) {
    // TimecodeScale element: 0x2A 0xD7 0xB1
    if (bytes[i] === 0x2a && bytes[i + 1] === 0xd7 && bytes[i + 2] === 0xb1) {
      const lenByte = bytes[i + 3];
      const len = lenByte & 0x7f;
      if (len >= 1 && len <= 8 && i + 4 + len <= bytes.length) {
        let val = 0;
        for (let j = 0; j < len; j += 1) val = val * 256 + bytes[i + 4 + j];
        if (val > 0) timecodeScale = val;
      }
    }
    // Duration element: 0x44 0x89 (float32 size 0x84 or float64 size 0x88)
    if (bytes[i] === 0x44 && bytes[i + 1] === 0x89) {
      const sz = bytes[i + 2];
      let raw = null;
      if (sz === 0x84 && i + 7 <= bytes.length) raw = view.getFloat32(i + 3, false);
      else if (sz === 0x88 && i + 11 <= bytes.length) raw = view.getFloat64(i + 3, false);
      if (raw !== null && Number.isFinite(raw) && raw > 0) {
        const seconds = (raw * timecodeScale) / 1e9;
        if (seconds > 0 && seconds < 3600) return seconds;
      }
    }
  }
  return null;
}

function readVideoDurationViaElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    let settled = false;
    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      v.removeAttribute('src');
      try { v.load(); } catch {}
      URL.revokeObjectURL(url);
      fn(val);
    };
    const timer = setTimeout(() => {
      finish(reject, new Error('Video metadata timeout.'));
    }, 12000);
    v.preload = 'metadata';
    v.muted = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.onloadedmetadata = () => {
      const d = v.duration;
      if (!Number.isFinite(d) || d <= 0) {
        finish(reject, new Error('Invalid video duration.'));
        return;
      }
      finish(resolve, d);
    };
    v.onerror = () => {
      finish(reject, new Error('Browser could not decode video metadata.'));
    };
    v.src = url;
    v.load();
  });
}

async function readVideoDuration(file) {
  try {
    return await readVideoDurationViaElement(file);
  } catch {
    // Fallback for Android HEVC/H.265, camera MP4/MOV, or WebM whose codec the browser won't decode.
    try {
      const parsedMp4 = await readMp4DurationFromBytes(file);
      if (parsedMp4 !== null) return parsedMp4;
    } catch {
      // Continue to WebM fallback
    }
    try {
      const parsedWebm = await readWebmDurationFromBytes(file);
      if (parsedWebm !== null) return parsedWebm;
    } catch {
      // Fall through to helpful error message
    }
    throw new Error('Video duration read nahi ho payi — dusra standard MP4 (H.264) try karein.');
  }
}

function setBgUploadState({ visible, text = '', progress = null, isError = false }) {
  const bar = document.getElementById('bgUploadBar');
  const textEl = document.getElementById('bgUploadText');
  const fillEl = document.getElementById('bgUploadFill');
  const closeEl = document.getElementById('bgUploadClose');
  if (!bar || !textEl || !fillEl || !closeEl) return;

  bar.hidden = !visible;
  bar.classList.toggle('error', isError);
  textEl.textContent = text;
  closeEl.hidden = !isError;

  if (progress === null) {
    fillEl.classList.add('indeterminate');
    fillEl.style.width = '';
  } else {
    fillEl.classList.remove('indeterminate');
    fillEl.style.width = `${Math.max(0, Math.min(100, progress))}%`;
  }
}

function wireCreateForm() {
  const form = document.getElementById('uploadForm');
  if (!form) return;

  document.getElementById('bgUploadClose')?.addEventListener('click', () => {
    setBgUploadState({ visible: false });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!requireSignedIn('Video upload')) return;
    if (state.mode !== 'supabase' && !state.capabilities.storageConfigured) {
      showToast('Storage configure hone ke baad upload live hoga.');
      return;
    }

    const fileInput = document.getElementById('videoFile');
    const file = fileInput.files?.[0];
    if (!file) {
      showToast('Pehle video file select karein.');
      return;
    }

    // Capture form values right away so the Create screen can close immediately.
    const caption = document.getElementById('videoCaption').value.trim();
    const category = document.getElementById('videoCategory').value;
    const isAiGenerated = document.getElementById('videoType').value === 'ai';
    const allowDownload = document.getElementById('allowDownload').checked;
    const userId = currentUserId();
    const statusEl = document.getElementById('uploadStatus');

    statusEl.textContent = '';
    form.reset();
    showPage('home');
    setBgUploadState({ visible: true, text: 'Video check ho raha hai...', progress: 12 });

    try {
      const duration = await readVideoDuration(file);
      if (duration < 10 || duration > 30) {
        const msg = `Duration ${duration.toFixed(1)}s hai — sirf 10–30 seconds allowed hai.`;
        setBgUploadState({ visible: true, text: msg, progress: 0, isError: true });
        showToast(msg);
        return;
      }

      if (state.mode === 'supabase') {
        setBgUploadState({ visible: true, text: 'Uploading video...', progress: null });
        const done = await supa.uploadVideoToSupabase({
          file,
          durationSeconds: Number(duration.toFixed(2)),
          caption,
          category,
          isAiGenerated,
          allowDownload,
          userId,
        });
        setBgUploadState({ visible: true, text: 'Upload complete!', progress: 100 });
        showToast(
          done.status === 'published'
            ? 'Video publish ho gaya!'
            : 'Video upload ho gaya — review ke liye queued hai.',
        );
        setTimeout(() => setBgUploadState({ visible: false }), 1200);
        loadFeed();
        return;
      }

      setBgUploadState({ visible: true, text: 'Preparing upload...', progress: 25 });
      const uploadMeta = await apiFetch('/api/videos/upload-url', {
        method: 'POST',
        body: {
          mimeType: file.type,
          fileSizeBytes: file.size,
          durationSeconds: Number(duration.toFixed(2)),
          caption,
          category,
          isAiGenerated,
          allowDownload,
        },
      });

      setBgUploadState({ visible: true, text: 'Uploading video...', progress: null });
      const putRes = await fetch(uploadMeta.uploadUrl, {
        method: 'PUT',
        headers: uploadMeta.requiredHeaders,
        body: file,
      });
      if (!putRes.ok) throw new Error(`Storage upload failed (${putRes.status})`);

      setBgUploadState({ visible: true, text: 'Finalizing...', progress: 90 });
      const done = await apiFetch(`/api/videos/${uploadMeta.videoId}/complete`, { method: 'POST' });
      setBgUploadState({ visible: true, text: 'Upload complete!', progress: 100 });
      showToast(
        done.status === 'published'
          ? 'Video publish ho gaya!'
          : 'Video upload ho gaya — review ke liye queued hai.',
      );
      setTimeout(() => setBgUploadState({ visible: false }), 1200);
      loadFeed();
    } catch (err) {
      const msg = `Upload error: ${err.message}`;
      setBgUploadState({ visible: true, text: msg, progress: 0, isError: true });
      showToast(msg);
    }
  });
}

// ---------------------------------------------------------------------------
// Explore, Inbox & Profile
// ---------------------------------------------------------------------------
async function loadExploreResults() {
  const list = document.getElementById('exploreResults');
  if (!list) return;
  const q = document.getElementById('searchInput')?.value.trim() || '';
  if (state.mode === 'supabase') {
    try {
      const data = await supa.fetchFeed({
        tab: 'trending',
        category: state.activeCategory,
        q,
        userId: currentUserId(),
        limit: 20,
      });
      if (!data.items.length) {
        list.innerHTML = '<p class="muted">Koi video nahi mila.</p>';
        return;
      }
      list.innerHTML = data.items.map((v) => `
        <div class="video-list-item">
          <div>
            <b>@${escapeHtml(v.creator.username)}</b>
            <div class="muted">${escapeHtml(v.caption || 'Untitled video')}</div>
          </div>
          <span class="muted">${formatCount(v.totalViews)} views</span>
        </div>`).join('');
    } catch (err) {
      list.innerHTML = `<p class="muted">${escapeHtml(err.message)}</p>`;
    }
    return;
  }
  if (!state.capabilities.databaseConfigured) {
    list.innerHTML = '<p class="muted">Real search aur category feed Supabase connect hone par live honge (<code>docs/SUPABASE-SETUP.md</code>).</p>';
    return;
  }
  try {
    const params = new URLSearchParams({ tab: 'trending', limit: '20' });
    if (state.activeCategory && state.activeCategory !== 'all') params.set('category', state.activeCategory);
    if (q) params.set('q', q);
    const data = await apiFetch(`/api/feed?${params.toString()}`);
    if (!data.items.length) {
      list.innerHTML = '<p class="muted">Koi video nahi mila.</p>';
      return;
    }
    list.innerHTML = data.items.map((v) => `
      <div class="video-list-item">
        <div>
          <b>@${escapeHtml(v.creator.username)}</b>
          <div class="muted">${escapeHtml(v.caption || 'Untitled video')}</div>
        </div>
        <span class="muted">${formatCount(v.totalViews)} views</span>
      </div>`).join('');
  } catch (err) {
    list.innerHTML = `<p class="muted">${escapeHtml(err.message)}</p>`;
  }
}

async function loadInbox() {
  const el = document.getElementById('inboxContent');
  if (!el) return;
  if (!isSignedIn() || state.mode === 'demo') {
    el.innerHTML = '<div class="panel"><p class="muted">Notifications, comments, aur gifts dekhne ke liye login karein (Supabase setup ke baad).</p></div>';
    return;
  }
  if (state.mode === 'supabase') {
    el.innerHTML = '<div class="panel"><p class="muted">Logged in! Gifts, comments, aur deletion history aapke Profile aur videos par sync ho rahi hain.</p></div>';
    return;
  }
  el.innerHTML = '<div class="panel"><p class="muted">Loading inbox...</p></div>';
  try {
    const data = await apiFetch('/api/inbox');
    const sections = [];
    if (data.gifts.length) {
      sections.push(`<div class="panel"><h3>Gifts Received</h3>${data.gifts.map((g) => `<div class="comment-item"><b>@${escapeHtml(g.sender_username)}</b><p>${g.quantity}x ${escapeHtml(g.gift_name)} (${g.coins_spent} coins)</p></div>`).join('')}</div>`);
    }
    if (data.comments.length) {
      sections.push(`<div class="panel"><h3>Recent Comments</h3>${data.comments.map((c) => `<div class="comment-item"><b>@${escapeHtml(c.commenter_username)}</b><p>${escapeHtml(c.body)}</p></div>`).join('')}</div>`);
    }
    if (data.deletions.length) {
      sections.push(`<div class="panel"><h3>Deletion History</h3>${data.deletions.map((d) => `<div class="comment-item"><b>${escapeHtml(d.deletion_type)}</b><p>${escapeHtml(d.reason || 'removed')} • ${d.views_at_deletion} views (${d.views_count_for_metrics ? 'counted' : 'excluded'})</p></div>`).join('')}</div>`);
    }
    el.innerHTML = sections.length ? sections.join('') : '<div class="panel"><p class="muted">Abhi koi notification nahi hai.</p></div>';
  } catch (err) {
    el.innerHTML = `<div class="panel"><p class="muted">${escapeHtml(err.message)}</p></div>`;
  }
}

function pct(val, target) {
  return Math.min(100, Math.round(((Number(val) || 0) / target) * 100));
}

function renderProfile() {
  const el = document.getElementById('profileContent');
  if (!el) return;
  if (!state.me) {
    const setupMsg = state.mode === 'supabase' || (state.capabilities.databaseConfigured && state.capabilities.firebaseAuthConfigured)
      ? 'Login ya Sign up karke apna profile aur Creator Dashboard access karein.'
      : 'Free Supabase backend connect karne ke liye docs/SUPABASE-SETUP.md follow karein.';
    el.innerHTML = `
      <div class="panel">
        <b>VTube Member</b>
        <p class="muted">${setupMsg}</p>
        <button class="primary" type="button" id="openAuthBtn">Login / Sign up</button>
      </div>
      <div class="panel">
        <h3>Creator Dashboard (Rolling 30 Days)</h3>
        <div class="metric-grid">
          <div class="metric"><b>0</b>Followers</div>
          <div class="metric"><b>0</b>Monthly Views</div>
          <div class="metric"><b>0</b>Lifetime Views</div>
          <div class="metric"><b>0 h</b>Watch Time</div>
        </div>
        <p class="muted" style="margin-top:10px">Eligibility: 1,000 followers • 500,000 valid views • 1,000 watch hours (rolling 30d).</p>
      </div>`;
    document.getElementById('openAuthBtn')?.addEventListener('click', openAuthSheet);
    return;
  }

  const { profile, wallet, dashboard, deletionHistory, autoDeleteEnabled, adminDeletionRecords = [] } = state.me;
  const elig = dashboard.eligibility;
  const isAdmin = profile.role === 'admin';
  el.innerHTML = `
    <div class="panel">
      <b>${escapeHtml(profile.displayName)}</b> <span class="muted">@${escapeHtml(profile.username)}</span>
      <p class="muted">${escapeHtml(profile.bio || 'No bio yet')}</p>
      <div class="metric-grid" style="margin-top:8px">
        <div class="metric"><b>${wallet.coins}</b>Virtual Coins</div>
        <div class="metric"><b>${escapeHtml(profile.creatorStatus)}</b>Creator Status</div>
      </div>
      <div class="btn-row">
        <button class="secondary" type="button" id="editProfileBtn">Edit Profile</button>
        <button class="secondary" type="button" id="signOutBtn">Logout</button>
      </div>
    </div>
    <div class="panel">
      <h3>Creator Dashboard (Rolling 30 Days)</h3>
      <div class="metric-grid">
        <div class="metric"><b>${formatCount(dashboard.followers)}</b>Followers</div>
        <div class="metric"><b>${formatCount(dashboard.monthlyViews)}</b>Monthly Views</div>
        <div class="metric"><b>${formatCount(dashboard.lifetimeViews)}</b>Lifetime Views</div>
        <div class="metric"><b>${dashboard.watchHours30d} h</b>Watch Time</div>
      </div>
      <p class="muted" style="margin-top:8px">डिलीट या Expired हुए वीडियो के Views Monthly और Lifetime Views में नहीं जुड़ते।</p>
      <div style="margin-top:12px" class="muted">
        Followers (${dashboard.followers} / 1,000)
        <div class="progress-track"><div class="progress-fill" style="width:${pct(dashboard.followers, 1000)}%"></div></div>
        Valid Views (${dashboard.monthlyViews} / 500,000)
        <div class="progress-track"><div class="progress-fill" style="width:${pct(dashboard.monthlyViews, 500000)}%"></div></div>
        Watch Hours (${dashboard.watchHours30d} / 1,000 h)
        <div class="progress-track"><div class="progress-fill" style="width:${pct(dashboard.watchHours30d, 1000)}%"></div></div>
      </div>
      ${elig.eligible ? '<button class="primary" type="button" id="applyCreatorBtn">Apply for Creator Verification</button>' : '<p class="muted">Monetization automatically enable nahi hota — eligibility ke baad ID verification + admin approval zaroori hai.</p>'}
    </div>
    <div class="panel">
      <h3>Video Retention Rules (Views ke hisaab se)</h3>
      <p class="muted">0–99 Views: 7 दिन • 100–999: 12 दिन • 1,000–99,999: 18 दिन • 1 लाख–10 लाख+: 30 दिन</p>
    </div>
    ${isAdmin ? `
    <div class="panel">
      <h3>Admin Auto-Delete Control</h3>
      <p class="muted">Status: <b style="color:${autoDeleteEnabled ? '#53f3a0' : '#ff6b81'}">${autoDeleteEnabled ? 'ON' : 'OFF'}</b></p>
      <div class="btn-row">
        <button class="primary" type="button" id="toggleAutoDeleteBtn">${autoDeleteEnabled ? 'Turn Auto-Delete OFF' : 'Turn Auto-Delete ON'}</button>
        <button class="secondary" type="button" id="runRetentionBtn">Run Check Now</button>
      </div>
      <h4 style="margin:14px 0 6px;font-size:14px">Admin Deleted Records (${adminDeletionRecords.length})</h4>
      ${adminDeletionRecords.length
        ? adminDeletionRecords.map((d) => `<div class="comment-item"><b>${escapeHtml(d.caption_snapshot || 'Deleted video')}</b><p>${escapeHtml(d.reason || 'Removed by admin')} • ${Number(d.views_at_deletion || 0)} views • ${new Date(d.created_at).toLocaleDateString('en-IN')}</p></div>`).join('')
        : '<p class="muted">Abhi koi admin-deleted record nahi hai.</p>'}
    </div>` : ''}
    <div class="panel">
      <h3>Deleted Video History</h3>
      ${deletionHistory.length
        ? deletionHistory.map((d) => `<div class="comment-item"><b>${escapeHtml(d.caption_snapshot || d.deletion_type)}</b><p>${escapeHtml(d.deletion_type)} • ${escapeHtml(d.reason || 'removed')} • ${Number(d.views_at_deletion || 0)} views (Monthly/Lifetime se excluded) • ${new Date(d.created_at).toLocaleDateString('en-IN')}</p></div>`).join('')
        : '<p class="muted">Koi deleted video nahi hai.</p>'}
    </div>`;

  document.getElementById('toggleAutoDeleteBtn')?.addEventListener('click', async () => {
    try {
      await supa.setAutoDeleteEnabled(!autoDeleteEnabled);
      showToast(`Auto-Delete ab ${!autoDeleteEnabled ? 'ON' : 'OFF'} hai`);
      refreshMe();
    } catch (err) {
      showToast(err.message);
    }
  });
  document.getElementById('runRetentionBtn')?.addEventListener('click', async () => {
    try {
      const res = await supa.runRetentionNow();
      showToast(`Check complete: ${res.expired_count || 0} videos expired`);
      refreshMe();
      loadFeed();
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('signOutBtn')?.addEventListener('click', () => {
    if (state.mode === 'supabase') {
      supa.signOutUser();
    } else {
      state.firebaseAuth?.signOut(state.firebaseAuth.auth);
    }
  });
  document.getElementById('editProfileBtn')?.addEventListener('click', () => {
    openSheet(
      'Edit Profile',
      `<form id="editProfileForm">
         <label>Display Name</label>
         <input type="text" id="epName" value="${escapeHtml(profile.displayName)}" maxlength="80" required>
         <label>Username</label>
         <input type="text" id="epUser" value="${escapeHtml(profile.username)}" maxlength="24" required>
         <label>Bio</label>
         <textarea id="epBio" maxlength="500">${escapeHtml(profile.bio || '')}</textarea>
         <button class="primary" type="submit">Save Changes</button>
       </form>`,
    );
    document.getElementById('editProfileForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const payload = {
          displayName: document.getElementById('epName').value,
          username: document.getElementById('epUser').value,
          bio: document.getElementById('epBio').value,
        };
        if (state.mode === 'supabase') {
          await supa.updateMyProfile(currentUserId(), payload);
        } else {
          await apiFetch('/api/me', { method: 'PATCH', body: payload });
        }
        showToast('Profile update ho gaya');
        closeSheet();
        refreshMe();
      } catch (err) {
        showToast(err.message);
      }
    });
  });
  document.getElementById('applyCreatorBtn')?.addEventListener('click', async () => {
    try {
      await apiFetch('/api/creator/apply', { method: 'POST' });
      showToast('Creator application submit ho gayi!');
      refreshMe();
    } catch (err) {
      showToast(err.message);
    }
  });
}

// ---------------------------------------------------------------------------
// PWA Install Banner
// ---------------------------------------------------------------------------
function isInstalled() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.matchMedia('(display-mode: fullscreen)').matches
    || window.navigator.standalone === true;
}

function detectBrowserEnv() {
  const ua = navigator.userAgent || '';
  const isAndroid = /Android/i.test(ua);
  const isInApp = /FBAN|FBAV|Instagram|WhatsApp|Telegram|Line\/|MicroMessenger|Snapchat|Twitter|wv\)|; wv\)/i.test(ua);
  const isOtherAndroidBrowser = /VivoBrowser|HeyTapBrowser|ColorOSBrowser|OppoBrowser|RealmeBrowser|HuaweiBrowser|MQQBrowser|QQBrowser|EdgA|OPR|SamsungBrowser|UCBrowser|MiuiBrowser|YaBrowser|Firefox|Brave|DuckDuckGo/i.test(ua);
  const isChromeAndroid = isAndroid && /Chrome\/\d+/i.test(ua) && !isInApp && !isOtherAndroidBrowser;
  return { isAndroid, isInApp, isOtherAndroidBrowser, isChromeAndroid };
}

function buildChromeIntentUrl(targetHref) {
  const url = new URL(targetHref);
  url.searchParams.delete('open');
  const cleanUrl = url.toString();
  const pathWithQuery = `${url.host}${url.pathname}${url.search}${url.hash}`;
  return `intent://${pathWithQuery}#Intent;scheme=${url.protocol.replace(':', '')};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(cleanUrl)};end`;
}

function copyCurrentShareLink() {
  const url = new URL(location.href);
  url.searchParams.delete('open');
  const text = url.toString();
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text)
      .then(() => showToast('Link copy ho gaya! Chrome mein paste karein.'))
      .catch(() => showToast(text));
  } else {
    showToast('Browser menu se link copy karein');
  }
}

function wirePwaInstall() {
  const banner = document.getElementById('installBanner');
  const chromeBanner = document.getElementById('chromeBanner');
  const openChromeBtn = document.getElementById('openChromeBtn');
  const copyRefLinkBtn = document.getElementById('copyRefLinkBtn');
  const closeChromeBanner = document.getElementById('closeChromeBanner');
  const closeInstallBanner = document.getElementById('closeInstallBanner');

  const popup = document.getElementById('installPopup');
  const popupTitle = document.getElementById('installPopupTitle');
  const popupDesc = document.getElementById('installPopupDesc');
  const popupChromeBtn = document.getElementById('installPopupChromeBtn');
  const popupNativeBtn = document.getElementById('installPopupNativeBtn');
  const popupRow = document.getElementById('installPopupRow');
  const popupCopyBtn = document.getElementById('installPopupCopyBtn');

  const params = new URLSearchParams(location.search);
  const isReferLink = params.has('ref') || params.has('video') || params.get('open') === 'chrome';
  const { isAndroid, isInApp, isOtherAndroidBrowser, isChromeAndroid } = detectBrowserEnv();

  const hideAllInstallUI = () => {
    banner?.classList.remove('show');
    if (chromeBanner) chromeBanner.hidden = true;
    if (popup) popup.hidden = true;
  };

  if (isInstalled()) {
    hideAllInstallUI();
    return;
  }

  const intentUrl = buildChromeIntentUrl(location.href);
  if (openChromeBtn) openChromeBtn.href = intentUrl;
  if (popupChromeBtn) popupChromeBtn.href = intentUrl;

  const isNonChromeAndroid = isAndroid && !isChromeAndroid;

  const showCenteredPopup = (mode) => {
    if (!popup || isInstalled()) return;
    // Never show double install prompts at the same time.
    banner?.classList.remove('show');
    if (chromeBanner) chromeBanner.hidden = true;
    if (mode === 'chrome-redirect') {
      if (popupTitle) popupTitle.textContent = 'Chrome mein Kholein & Install Karein';
      if (popupDesc) popupDesc.textContent = 'Is browser mein kuch buttons aur App Install properly kaam nahi karte. Neeche tap karke Chrome mein kholein!';
      if (popupChromeBtn) popupChromeBtn.hidden = false;
      if (popupNativeBtn) popupNativeBtn.hidden = true;
      if (popupRow) popupRow.hidden = false;
      if (popupCopyBtn) popupCopyBtn.hidden = false;
    } else {
      if (popupTitle) popupTitle.textContent = 'VTube App Install Karein';
      if (popupDesc) popupDesc.textContent = 'Fast full-screen videos aur smooth experience ke liye VTube ko apne mobile mein install karein.';
      if (popupChromeBtn) popupChromeBtn.hidden = true;
      if (popupNativeBtn) popupNativeBtn.hidden = false;
      if (popupRow) popupRow.hidden = true;
      if (popupCopyBtn) popupCopyBtn.hidden = true;
    }
    popup.hidden = false;
    // Keep background video playing clearly behind the popup
    if (activeVideoEl && activeVideoEl.paused && document.body.classList.contains('home-active')) {
      activeVideoEl.play().catch(() => {
        activeVideoEl.muted = true;
        activeVideoEl.play().catch(() => {});
      });
    }
  };

  popupCopyBtn?.addEventListener('click', copyCurrentShareLink);
  copyRefLinkBtn?.addEventListener('click', copyCurrentShareLink);

  // On vivo/Oppo/Miui/Samsung/UC or in-app browsers (WhatsApp/Instagram/Facebook/Telegram),
  // show ONLY the centered popup (no duplicate bottom banner).
  if (isNonChromeAndroid) {
    banner?.classList.remove('show');
    if (chromeBanner) chromeBanner.hidden = true;
    showCenteredPopup('chrome-redirect');

    // Attempt a single automatic jump to Chrome when opened via a shared/referral link.
    try {
      const key = 'vtube_chrome_redirect_done';
      if ((isReferLink || isInApp || isOtherAndroidBrowser) && !sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1');
        if (isReferLink) {
          setTimeout(() => {
            window.location.href = intentUrl;
          }, 450);
        }
      }
    } catch {
      // sessionStorage blocked; popup button remains available
    }
  }

  popupChromeBtn?.addEventListener('click', () => {
    setTimeout(() => {
      if (popup) popup.hidden = true;
    }, 300);
  });

  closeChromeBanner?.addEventListener('click', () => {
    if (chromeBanner) chromeBanner.hidden = true;
  });

  closeInstallBanner?.addEventListener('click', () => {
    banner?.classList.remove('show');
    try { sessionStorage.setItem('vtube_install_dismissed', '1'); } catch {}
  });

  const canShowInstall = () => {
    if (isInstalled()) return false;
    if (isNonChromeAndroid) return false;
    try {
      if (sessionStorage.getItem('vtube_install_dismissed') === '1') return false;
    } catch {}
    return true;
  };

  const triggerNativeInstall = async () => {
    // Close the popup automatically as soon as user clicks Install
    hideAllInstallUI();
    unmuteActiveVideo();
    if (state.deferredPrompt) {
      state.deferredPrompt.prompt();
      await state.deferredPrompt.userChoice;
      state.deferredPrompt = null;
    } else {
      showToast('Chrome menu ⋮ mein "Install app" ya "Add to Home screen" chunein.');
    }
  };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredPrompt = e;
    if (canShowInstall()) {
      if (isReferLink || (popup && !popup.hidden)) {
        showCenteredPopup('native-install');
      } else {
        banner?.classList.add('show');
      }
    }
  });

  // When a customer opens a referral link directly in Chrome, show ONLY the centered install popup.
  if (isChromeAndroid && isReferLink && canShowInstall()) {
    setTimeout(() => {
      if (canShowInstall()) showCenteredPopup('native-install');
    }, 900);
  }

  document.getElementById('installBtn')?.addEventListener('click', triggerNativeInstall);
  popupNativeBtn?.addEventListener('click', triggerNativeInstall);

  window.addEventListener('appinstalled', () => {
    hideAllInstallUI();
    state.deferredPrompt = null;
    showToast('VTube install ho gaya!');
  });

  document.addEventListener('visibilitychange', () => {
    if (isInstalled()) hideAllInstallUI();
  });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
async function boot() {
  document.querySelectorAll('.bottom-nav button').forEach((b) => {
    b.addEventListener('click', () => showPage(b.dataset.page));
  });
  document.querySelectorAll('.tab').forEach((t) => {
    t.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((x) => x.classList.remove('active'));
      t.classList.add('active');
      state.tab = t.dataset.tab;
      loadFeed();
    });
  });
  document.getElementById('notifBtn')?.addEventListener('click', () => showPage('inbox'));
  document.getElementById('searchBtn')?.addEventListener('click', () => showPage('explore'));
  document.getElementById('sheetClose')?.addEventListener('click', closeSheet);
  document.getElementById('sheetBackdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'sheetBackdrop') closeSheet();
  });

  document.querySelectorAll('.explore-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.explore-card').forEach((c) => c.classList.remove('active'));
      btn.classList.add('active');
      state.activeCategory = btn.dataset.category;
      loadExploreResults();
    });
  });
  document.getElementById('searchForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    loadExploreResults();
  });

  wireCreateForm();
  wirePwaInstall();

  if (supa.isSupabaseConfigured()) {
    state.mode = 'supabase';
    try {
      const user = await supa.initSupabase(async (nextUser) => {
        state.supabaseUser = nextUser;
        if (nextUser) {
          await refreshMe();
        } else {
          state.me = null;
        }
        renderProfile();
        if (state.tab === 'following') loadFeed();
      });
      state.supabaseUser = user;
      if (user) await refreshMe();
    } catch (err) {
      console.warn('Supabase init failed:', err.message);
      state.mode = 'demo';
    }
  } else {
    try {
      const [health, cfg] = await Promise.all([
        apiFetch('/api/health').catch(() => null),
        apiFetch('/api/config').catch(() => null),
      ]);
      if (health?.capabilities) {
        state.capabilities = health.capabilities;
        if (health.capabilities.databaseConfigured) state.mode = 'cloudrun';
      }
      if (cfg) state.config = cfg;
    } catch {
      // Graceful demo fallback
    }
    await initFirebaseIfConfigured();
  }

  await loadFeed();
  renderProfile();
}

boot();
