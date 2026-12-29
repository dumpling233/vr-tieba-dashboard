// Core state, data loaders, tiers/medians, avatars, Leaderboards, Card Wall, Hot Posts, Trends & Structure
window.VRApp = (function () {
  const CHART_COLORS = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)'];
  const HEX_COLORS = ['#2563eb', '#0891b2', '#7c3aed', '#d97706', '#059669', '#e11d48'];
  const DIM_NAMES = ['主题声量', '自然提及', '人群广度 UV', '互动共鸣', '时间持续'];
  const UDIM_NAMES = ['发帖贡献', '去水回帖', '跨帖广度', '社区反响', '活跃持续'];

  const state = {
    DATA: null,
    ALL_USERS: null,
    AVATARS: {},
    STREAMER_AVATARS: {},
    streamerAvatarImgs: new Map(),
    allUsersPromise: null,
    allUsersStatus: 'idle',
    avatarsPromise: null,
    streamerAvatarsPromise: null,
    cachedDynKey: '',
    cachedDynUsers: [],
    detailModal: null, // { type: 'streamer'|'user', key: string|number }
    detailHistory: [],
    PRESETS: {
      default: [25, 20, 25, 20, 10],
      entropy: [21, 28, 18, 25, 8],
      audience: [20, 15, 40, 15, 10],
      mention: [15, 45, 20, 15, 5],
    },
    UPRESETS: {
      default: [30, 25, 20, 15, 10],
      entropy: [37, 23, 12, 23, 5],
      poster: [50, 10, 10, 20, 10],
      replier: [10, 40, 30, 10, 10],
    },
    weights: [25, 20, 25, 20, 10],
    uWeights: [30, 25, 20, 15, 10],
    activeFilter: 'all',
    searchQuery: '',
    sView: 'list',
    selectedId: '',
    uFilter: 'all',
    uSort: 'uai',
    uThMin: 0,
    uView: 'list',
    uStreamerFilter: '',
    uSearchQuery: '',
    uDisplayLimit: 100,
    selectedUid: 0,
    hSort: 'sc',
    hStreamerFilter: '',
    hSearchQuery: '',
    trendSelected: [],
    currentTab: 'leaderboard',
    // Shared Battle selection state (syncs Arena <-> Battle <-> Detail buttons <-> Floating Pill)
    battleMode: 'users', // 'users' | 'streamers'
    fighterA: null,
    fighterB: null,
  };

  function esc(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function isCompactViewport() {
    return window.innerWidth <= 1024;
  }

  // ==================== FLIP LAYOUT ANIMATION ENGINE ====================
  function captureFLIP(container, selector, keyAttr) {
    const map = new Map();
    if (!container || container.classList.contains('hidden')) return map;
    const nodes = container.querySelectorAll(selector);
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const k = el.getAttribute(keyAttr);
      if (!k) continue;
      el.style.transition = 'none';
      el.style.transform = '';
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) map.set(k, { left: r.left, top: r.top, idx: i });
    }
    return map;
  }

  function playFLIP(container, selector, keyAttr, prevMap) {
    if (!container || !prevMap || prevMap.size === 0 || container.classList.contains('hidden')) return;
    const nodes = container.querySelectorAll(selector);
    const toAnimate = [];
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const k = el.getAttribute(keyAttr);
      const prev = k ? prevMap.get(k) : null;
      if (!prev) {
        el.classList.add('flip-enter');
        continue;
      }
      const cur = el.getBoundingClientRect();
      const dx = prev.left - cur.left;
      const dy = prev.top - cur.top;
      if (Math.abs(dx) > 1.2 || Math.abs(dy) > 1.2) {
        el.style.transition = 'none';
        el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
        const dir = i < prev.idx ? 'up' : i > prev.idx ? 'down' : '';
        toAnimate.push({ el, dir });
      }
    }
    if (!toAnimate.length) return;
    void container.offsetHeight;
    requestAnimationFrame(() => {
      for (const { el, dir } of toAnimate) {
        el.style.transition = 'transform 460ms cubic-bezier(0.22, 1, 0.36, 1)';
        el.style.transform = 'translate3d(0, 0, 0)';
        if (dir === 'up') el.classList.add('flip-flash-up');
        else if (dir === 'down') el.classList.add('flip-flash-down');
        el.addEventListener('transitionend', function clean() {
          el.style.transition = '';
          el.style.transform = '';
          el.removeEventListener('transitionend', clean);
        });
      }
    });
  }

  function tierColor(score) {
    if (score >= 85) return 'var(--c1)';
    if (score >= 55) return 'var(--c2)';
    if (score >= 35) return 'var(--c3)';
    if (score >= 20) return 'var(--c4)';
    return 'var(--muted)';
  }

  function hashColor(key) {
    const s = String(key || 'x');
    let h = 0;
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return HEX_COLORS[Math.abs(h) % HEX_COLORS.length];
  }

  function getAvatarDataUrl(uid) {
    const b64 = state.AVATARS && state.AVATARS[String(uid)];
    return b64 ? 'data:image/jpeg;base64,' + b64 : '';
  }

  function renderAvatarHtml(uid, name, size = 28) {
    const url = uid ? getAvatarDataUrl(uid) : '';
    if (url) {
      return `<img src="${url}" alt="${esc(name)}" class="avatar-img" style="width:${size}px;height:${size}px;" />`;
    }
    const ch = (String(name || '?').trim()[0] || '?').toUpperCase();
    const bg = hashColor(uid || name);
    const fs = Math.max(10, Math.round(size * 0.44));
    return `<span class="avatar-mono" style="width:${size}px;height:${size}px;background:${bg};font-size:${fs}px;">${esc(ch)}</span>`;
  }

  function getStreamerAvatarDataUrl(sid) {
    const b64 = state.STREAMER_AVATARS && state.STREAMER_AVATARS[String(sid)];
    return b64 ? 'data:image/jpeg;base64,' + b64 : '';
  }

  function getStreamerAvatarImg(sid) {
    const img = state.streamerAvatarImgs.get(String(sid));
    return img && img.complete && img.naturalWidth > 0 ? img : null;
  }

  function renderStreamerAvatarHtml(sid, size = 26, ringColor = '') {
    const url = sid ? getStreamerAvatarDataUrl(sid) : '';
    const ring = ringColor ? `border:2px solid ${ringColor};` : '';
    if (url) {
      return `<img src="${url}" alt="${esc(sid)}" class="avatar-img" style="width:${size}px;height:${size}px;${ring}" />`;
    }
    const ch = (String(sid || '?').trim()[0] || '?').toUpperCase();
    const bg = hashColor(sid);
    const fs = Math.max(9, Math.round(size * 0.44));
    return `<span class="avatar-mono" style="width:${size}px;height:${size}px;background:${bg};font-size:${fs}px;${ring}">${esc(ch)}</span>`;
  }

  function preloadStreamerAvatarImages() {
    for (const [sid, b64] of Object.entries(state.STREAMER_AVATARS || {})) {
      if (!b64 || state.streamerAvatarImgs.has(sid)) continue;
      const img = new Image();
      img.src = 'data:image/jpeg;base64,' + b64;
      state.streamerAvatarImgs.set(sid, img);
    }
  }

  function getUserTier(u) {
    const ut = state.DATA && state.DATA.user_tiers;
    const th = (ut && ut.thresholds) || { legend: 48, super: 29, core: 13.5, casual: 5 };
    const total = (ut && ut.total) || (state.ALL_USERS && state.ALL_USERS.length) || 4705;
    const rk = u.rk || u.dynRk || total;
    const pctBeat = Math.max(0, Math.min(99.9, (100 * (total - rk)) / Math.max(total - 1, 1)));
    const score = u.uai != null ? u.uai : (u.dyn || 0);
    if (rk === 1) return { key: 'king', icon: '👑', label: '榜首传奇', color: '#d97706', bg: 'rgba(217,119,6,0.16)', pctBeat };
    if (score >= th.legend) return { key: 'legend', icon: '👑', label: '信吧传奇', color: '#d97706', bg: 'rgba(217,119,6,0.14)', pctBeat };
    if (score >= th.super) return { key: 'super', icon: '⚔️', label: '核心大水神', color: '#7c3aed', bg: 'rgba(124,58,237,0.13)', pctBeat };
    if (score >= th.core) return { key: 'core', icon: '💪', label: '高频常客', color: '#2563eb', bg: 'rgba(37,99,235,0.12)', pctBeat };
    if (score >= th.casual) return { key: 'casual', icon: '🐛', label: '吃瓜路人', color: '#059669', bg: 'rgba(5,150,105,0.12)', pctBeat };
    return { key: 'lurker', icon: '🥚', label: '潜水底边', color: '#64748b', bg: 'rgba(100,116,139,0.12)', pctBeat };
  }

  function getUserPool() {
    return state.ALL_USERS || (state.DATA && state.DATA.active_users) || [];
  }

  function unpackUsersAll(raw) {
    const S = raw.streamers || [];
    const R = raw.roles || [];
    const P = raw.ptypes || [];
    return (raw.rows || []).map(row => {
      const daily = new Array(30).fill(0);
      const sp = row[20] || [];
      for (let i = 0; i < sp.length; i++) {
        const dIdx = sp[i][0];
        if (dIdx >= 0 && dIdx < 30) daily[dIdx] = sp[i][1];
      }
      return {
        uid: row[0],
        name: row[1],
        lvl: row[2],
        rk: row[3],
        rn: row[4],
        uai: row[5],
        s: row[6],
        th: row[7],
        fl: row[8],
        lz: row[9],
        tot: row[7] + row[8] + row[9],
        tids: row[10],
        repR: row[11],
        agR: row[12],
        days: row[13],
        tr7: row[14],
        role: R[row[15]] || '活跃吧友',
        pType: P[row[16]] || '综合吃瓜/无特定偏好',
        topS: S[row[17]] || '综合/无明显单推',
        topP: row[18],
        prefs: (row[19] || []).map(p => ({
          id: S[p[0]] || '',
          pct: p[1],
          op: p[2],
          exp: p[3],
          imp: p[4],
          sc: p[5],
          days: p[6],
        })),
        daily,
        hot: (row[21] || []).map(h => ({ r: h[0], v: h[1], d: h[2], t: h[3], tid: h[4] || 0 })),
      };
    });
  }

  async function ensureAvatarsLoaded() {
    if (Object.keys(state.AVATARS).length > 0) return state.AVATARS;
    if (state.avatarsPromise) return state.avatarsPromise;
    const ver = encodeURIComponent((state.DATA && state.DATA.window && state.DATA.window.updated_at) || Date.now());
    state.avatarsPromise = fetch('./avatars.json?v=' + ver, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(obj => {
        if (obj && obj.b) {
          state.AVATARS = obj.b;
          hydrateHeaderAndKpis();
          refreshActiveView();
          refreshOpenDetailModal();
        }
        return state.AVATARS;
      })
      .catch(() => state.AVATARS);
    return state.avatarsPromise;
  }

  async function ensureStreamerAvatarsLoaded() {
    if (Object.keys(state.STREAMER_AVATARS).length > 0) return state.STREAMER_AVATARS;
    if (state.streamerAvatarsPromise) return state.streamerAvatarsPromise;
    const ver = encodeURIComponent((state.DATA && state.DATA.window && state.DATA.window.updated_at) || Date.now());
    state.streamerAvatarsPromise = fetch('./streamer_avatars.json?v=' + ver, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(obj => {
        if (obj && obj.b) {
          state.STREAMER_AVATARS = obj.b;
          preloadStreamerAvatarImages();
          hydrateHeaderAndKpis();
          updateBattlePill();
          refreshActiveView();
          refreshOpenDetailModal();
        }
        return state.STREAMER_AVATARS;
      })
      .catch(() => state.STREAMER_AVATARS);
    return state.streamerAvatarsPromise;
  }

  async function ensureAllUsersLoaded() {
    ensureAvatarsLoaded();
    if (state.ALL_USERS) return state.ALL_USERS;
    if (state.allUsersPromise) return state.allUsersPromise;
    state.allUsersStatus = 'loading';
    if (state.currentTab === 'users') renderUsersLeaderboard();
    const ver = encodeURIComponent((state.DATA && state.DATA.window && state.DATA.window.updated_at) || Date.now());
    state.allUsersPromise = fetch('./users_all.json?v=' + ver, { cache: 'no-store' })
      .then(resp => {
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return resp.json();
      })
      .then(raw => {
        state.ALL_USERS = unpackUsersAll(raw);
        // Preserve Top 100 extended 6-post hot list from data.json
        const topHotMap = new Map((state.DATA.active_users || []).map(u => [u.uid, u.hot]));
        for (const u of state.ALL_USERS) {
          const h6 = topHotMap.get(u.uid);
          if (h6 && h6.length > u.hot.length) u.hot = h6;
        }
        state.allUsersStatus = 'ready';
        state.cachedDynKey = '';
        refreshActiveView();
        return state.ALL_USERS;
      })
      .catch(() => {
        state.allUsersStatus = 'error';
        state.allUsersPromise = null;
        if (state.currentTab === 'users') renderUsersLeaderboard();
        return (state.DATA && state.DATA.active_users) || [];
      });
    return state.allUsersPromise;
  }

  function refreshActiveView() {
    if (state.currentTab === 'leaderboard') renderLeaderboard();
    else if (state.currentTab === 'users') renderUsersLeaderboard();
    else if (state.currentTab === 'arena' && window.VRArena) window.VRArena.render();
    else if (state.currentTab === 'battle' && window.VRBattle) window.VRBattle.render();
    else if (state.currentTab === 'hotposts') renderHotPostsTab();
    else if (state.currentTab === 'trends') renderTrendsTab();
    else if (state.currentTab === 'structure') {
      renderStructureTab();
      if (window.VRVisuals) window.VRVisuals.render();
    } else if (state.currentTab === 'fans') {
      if (window.VRFans) window.VRFans.render();
    }
  }

  // ==================== BATTLE PILL & CROSS-TAB FIGHTER PICKER ====================
  function updateBattlePill() {
    const pill = document.getElementById('battle-pill');
    const txt = document.getElementById('battle-pill-text');
    if (!state.fighterA && !state.fighterB) {
      pill.classList.add('hidden');
      return;
    }
    const isS = state.battleMode === 'streamers';
    const modeTag = isS ? '[主播]' : '[吧友]';
    const chip = f => {
      if (!f) return '<span class="muted">待定</span>';
      const nm = isS ? f.id : f.name;
      const av = isS ? renderStreamerAvatarHtml(f.id, 18) : renderAvatarHtml(f.uid, nm, 18);
      return `<span style="display:inline-flex;align-items:center;gap:4px;vertical-align:middle;">${av}<span>${esc(nm)}</span></span>`;
    };
    txt.innerHTML = `<span class="muted">${modeTag}</span> ${chip(state.fighterA)} <span class="muted" style="margin:0 4px;">vs</span> ${chip(state.fighterB)}`;
    pill.classList.remove('hidden');
  }

  function setBattleFighter(mode, item, autoJumpIfBoth = false) {
    if (state.battleMode !== mode) {
      state.battleMode = mode;
      state.fighterA = null;
      state.fighterB = null;
    }
    const keyOf = x => (mode === 'streamers' ? x.id : x.uid);
    const k = keyOf(item);
    if (state.fighterA && keyOf(state.fighterA) === k) {
      state.fighterA = null;
    } else if (state.fighterB && keyOf(state.fighterB) === k) {
      state.fighterB = null;
    } else if (!state.fighterA) {
      state.fighterA = item;
    } else {
      state.fighterB = item;
    }
    updateBattlePill();
    if (autoJumpIfBoth && state.fighterA && state.fighterB) {
      closeDetailModal();
      switchTab('battle');
      if (window.VRBattle) window.VRBattle.startBattle();
    }
  }

  function sendToBattleAsA(mode, item) {
    state.battleMode = mode;
    state.fighterA = item;
    if (state.fighterB) {
      const keyOf = x => (mode === 'streamers' ? x.id : x.uid);
      if (keyOf(state.fighterB) === keyOf(item)) state.fighterB = null;
    }
    updateBattlePill();
    closeDetailModal();
    switchTab('battle');
  }

  // ==================== SHAREABLE URL HASH ROUTING & CLIPBOARD ====================
  const VALID_TABS = new Set(['leaderboard', 'users', 'arena', 'battle', 'hotposts', 'trends', 'structure', 'fans', 'method']);
  let applyingRoute = false;
  let lastSyncedHash = '';

  function safeDecodeSeg(s) {
    try { return decodeURIComponent(s); } catch (_) { return String(s || ''); }
  }

  function parseRouteFromLocation() {
    const rawHash = (window.location && window.location.hash) || '';
    const rawSearch = (window.location && window.location.search) || '';
    const searchParams = new URLSearchParams(rawSearch.replace(/^\?/, ''));

    if (rawHash && rawHash !== '#' && rawHash !== '#/') {
      const stripped = rawHash.replace(/^#\/?/, '');
      const qIdx = stripped.indexOf('?');
      const pathPart = qIdx >= 0 ? stripped.slice(0, qIdx) : stripped;
      const queryPart = qIdx >= 0 ? stripped.slice(qIdx + 1) : '';
      const segs = pathPart.split('/').filter(Boolean).map(safeDecodeSeg);
      const params = new URLSearchParams(queryPart);
      if (segs.length && VALID_TABS.has(segs[0])) {
        return {
          tab: segs[0],
          sub: segs[1] || '',
          arg: segs[2] || '',
          params,
          fromSearch: false,
          hasExplicitRoute: true,
        };
      }
    }

    const qTab = (searchParams.get('tab') || '').trim().toLowerCase();
    if (qTab && VALID_TABS.has(qTab)) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete('tab');
      return {
        tab: qTab,
        sub: (params.get('sub') || '').trim(),
        arg: (params.get('ruid') || params.get('id') || '').trim(),
        params,
        fromSearch: true,
        hasExplicitRoute: true,
      };
    }

    return {
      tab: 'leaderboard',
      sub: '',
      arg: '',
      params: new URLSearchParams(),
      fromSearch: false,
      hasExplicitRoute: false,
    };
  }

  function syncRouteHash(hashStr, opts = {}) {
    if (applyingRoute && !opts.force) return;
    if (!window.location) return;
    const normalized = hashStr ? (hashStr.startsWith('#') ? hashStr : '#' + hashStr) : '#leaderboard';
    const curSearch = window.location.search || '';
    const needStripTab = Boolean(opts.stripTabQuery && /[?&]tab=/.test(curSearch));
    if (window.location.hash === normalized && !needStripTab) {
      lastSyncedHash = normalized;
      return;
    }
    lastSyncedHash = normalized;
    try {
      let nextSearch = curSearch;
      if (needStripTab) {
        const sp = new URLSearchParams(curSearch.replace(/^\?/, ''));
        sp.delete('tab');
        const rest = sp.toString();
        nextSearch = rest ? '?' + rest : '';
      }
      const basePath = (window.location.pathname || '') + nextSearch;
      if (window.history && typeof window.history.replaceState === 'function') {
        window.history.replaceState(null, '', basePath + normalized);
      } else {
        window.location.hash = normalized;
      }
    } catch (_) {
      try { window.location.hash = normalized; } catch (__) {}
    }
  }

  function syncCurrentTabHash(opts = {}) {
    if (state.detailModal && state.detailModal.type === 'streamer') {
      syncRouteHash(`#leaderboard/${encodeURIComponent(state.detailModal.key)}`, opts);
      return;
    }
    if (state.detailModal && state.detailModal.type === 'user') {
      syncRouteHash(`#users/${state.detailModal.key}`, opts);
      return;
    }
    if (state.currentTab === 'fans' && window.VRFans && typeof window.VRFans.getCurrentHash === 'function') {
      syncRouteHash(window.VRFans.getCurrentHash(), opts);
      return;
    }
    syncRouteHash(`#${state.currentTab || 'leaderboard'}`, opts);
  }

  function flashCopyFeedback(btn) {
    if (!btn) return;
    if (!btn.dataset.origLabel) btn.dataset.origLabel = btn.textContent;
    btn.textContent = '✅ 已复制';
    if (btn._copyTimer) clearTimeout(btn._copyTimer);
    btn._copyTimer = setTimeout(() => {
      btn.textContent = btn.dataset.origLabel || '🔗 分享链接';
      btn._copyTimer = null;
    }, 1800);
  }

  async function copyShareUrl(btn) {
    syncCurrentTabHash({ force: true });
    const url = (window.location && window.location.href) || '';
    if (!url) return false;
    let ok = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(url);
        ok = true;
      }
    } catch (_) {
      ok = false;
    }
    if (!ok && document.body && typeof document.execCommand === 'function') {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch (_) {
        ok = false;
      }
    }
    flashCopyFeedback(btn);
    return ok;
  }

  async function applyRouteFromLocation(opts = {}) {
    if (!state.DATA) return;
    const route = parseRouteFromLocation();
    if (!route.hasExplicitRoute && opts.isInitial) {
      return;
    }

    applyingRoute = true;
    try {
      const targetTab = route.tab;
      const isDetailRoute = (targetTab === 'leaderboard' && route.sub) || (targetTab === 'users' && route.sub);
      if (!isDetailRoute && state.detailModal) {
        closeDetailModal({ skipHashSync: true });
      }

      if (targetTab === 'fans') {
        switchTab('fans', { fromRoute: true, skipFansRender: true });
        if (window.VRFans && typeof window.VRFans.applyRoute === 'function') {
          await window.VRFans.applyRoute(route.sub, route.arg, route.params, { stripTabQuery: route.fromSearch });
        } else if (window.VRFans) {
          await window.VRFans.render();
        }
        applyingRoute = false;
        syncCurrentTabHash({ force: true, stripTabQuery: route.fromSearch });
        return;
      }

      switchTab(targetTab, { fromRoute: true });

      if (targetTab === 'leaderboard' && route.sub) {
        const q = route.sub.trim();
        const rows = computeDynamicRows();
        const found = rows.find(r => r.id === q)
          || rows.find(r => r.id.toLowerCase() === q.toLowerCase() || (r.en && r.en.toLowerCase() === q.toLowerCase()));
        if (found) {
          state.selectedId = found.id;
          renderLeaderboard();
          openStreamerDetailModal(found, { pushHistory: false, skipHashSync: true });
        }
      } else if (targetTab === 'users' && route.sub) {
        const q = route.sub.trim();
        await ensureAllUsersLoaded();
        const users = computeDynamicUsers();
        const numUid = Number(q);
        const found = (!isNaN(numUid) && numUid > 0 ? users.find(u => Number(u.uid) === numUid) : null)
          || users.find(u => u.name === q);
        if (found) {
          state.selectedUid = found.uid;
          renderUsersLeaderboard();
          openUserDetailModal(found, { pushHistory: false, skipHashSync: true });
        }
      }
    } finally {
      applyingRoute = false;
    }
    syncCurrentTabHash({ force: true, stripTabQuery: route.fromSearch });
  }

  // ==================== UNIFIED BENTO DETAIL MODAL (ZERO DUAL SCROLLBARS) ====================
  function closeDetailModal(opts = {}) {
    const backdrop = document.getElementById('detail-modal-backdrop');
    if (backdrop && !backdrop.classList.contains('hidden')) {
      backdrop.classList.add('hidden');
      document.body.style.overflow = '';
    }
    state.detailModal = null;
    state.detailHistory = [];
    if (!opts.skipHashSync) {
      syncCurrentTabHash();
    }
  }

  function refreshOpenDetailModal() {
    if (!state.detailModal) return;
    if (state.detailModal.type === 'streamer') {
      const r = computeDynamicRows().find(x => x.id === state.detailModal.key);
      if (r) openStreamerDetailModal(r, { pushHistory: false, preserveScroll: true });
    } else if (state.detailModal.type === 'user') {
      const u = computeDynamicUsers().find(x => x.uid === state.detailModal.key);
      if (u) openUserDetailModal(u, { pushHistory: false, preserveScroll: true });
    }
  }

  function stepDetailModal(delta) {
    if (!state.detailModal || !state.DATA) return;
    if (state.detailModal.type === 'streamer') {
      const list = computeDynamicRows().filter(matchesFilter);
      const pool = list.length ? list : computeDynamicRows();
      const idx = pool.findIndex(x => x.id === state.detailModal.key);
      if (idx < 0) return;
      const next = pool[idx + delta];
      if (!next) return;
      state.selectedId = next.id;
      if (state.currentTab === 'leaderboard') renderLeaderboard();
      openStreamerDetailModal(next, { pushHistory: false });
    } else if (state.detailModal.type === 'user') {
      const list = sortFilteredUsers(computeDynamicUsers().filter(matchesUserFilter));
      const pool = list.length ? list : computeDynamicUsers();
      const idx = pool.findIndex(x => x.uid === state.detailModal.key);
      if (idx < 0) return;
      const next = pool[idx + delta];
      if (!next) return;
      state.selectedUid = next.uid;
      if (state.currentTab === 'users') renderUsersLeaderboard();
      openUserDetailModal(next, { pushHistory: false });
    }
  }

  function goBackDetailModal() {
    if (!state.detailHistory.length) return;
    const prev = state.detailHistory.pop();
    if (prev.type === 'streamer') {
      const r = computeDynamicRows().find(x => x.id === prev.key);
      if (r) openStreamerDetailModal(r, { pushHistory: false });
    } else if (prev.type === 'user') {
      const u = computeDynamicUsers().find(x => x.uid === prev.key);
      if (u) openUserDetailModal(u, { pushHistory: false });
    }
  }

  // ==================== NAVIGATION & JUMPS ====================
  function switchTab(target, opts = {}) {
    if (!VALID_TABS.has(target)) target = 'leaderboard';
    state.currentTab = target;
    if (target !== 'fans') {
      const fTip = document.getElementById('fans-trend-tooltip');
      if (fTip) fTip.classList.add('hidden');
    }
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === target));
    ['leaderboard', 'users', 'arena', 'battle', 'hotposts', 'trends', 'structure', 'fans', 'method'].forEach(t => {
      const el = document.getElementById('tab-' + t);
      if (el) {
        const show = t === target;
        el.classList.toggle('hidden', !show);
        if (show) {
          el.classList.remove('tab-enter');
          void el.offsetWidth;
          el.classList.add('tab-enter');
        }
      }
    });
    if (target === 'leaderboard') {
      renderLeaderboard();
    } else if (target === 'users') {
      renderUsersLeaderboard();
      ensureAllUsersLoaded();
    } else if (target === 'arena') {
      ensureAllUsersLoaded();
      if (window.VRArena) window.VRArena.render();
    } else if (target === 'battle') {
      ensureAllUsersLoaded();
      if (window.VRBattle) window.VRBattle.render();
    } else if (target === 'hotposts') {
      ensureAvatarsLoaded();
      renderHotPostsTab();
    } else if (target === 'trends') {
      renderTrendsTab();
    } else if (target === 'structure') {
      renderStructureTab();
      if (window.VRVisuals) window.VRVisuals.render();
    } else if (target === 'fans') {
      ensureStreamerAvatarsLoaded();
      if (!opts.skipFansRender && window.VRFans) window.VRFans.render();
    }
    if (!opts.fromRoute) {
      syncCurrentTabHash();
    }
  }

  async function jumpToUser(uid, pushHistory = false) {
    if (!state.DATA) return;
    await ensureAllUsersLoaded();
    const dynRows = computeDynamicUsers();
    const targetUser = dynRows.find(u => u.uid === uid);
    if (!targetUser) return;
    state.selectedUid = uid;
    if (state.currentTab === 'users') renderUsersLeaderboard();
    openUserDetailModal(targetUser, { pushHistory: pushHistory || Boolean(state.detailModal) });
  }

  function jumpToStreamer(sid, pushHistory = false) {
    if (!state.DATA || !state.DATA.rankings) return;
    const targetRow = computeDynamicRows().find(r => r.id === sid);
    if (!targetRow) return;
    state.selectedId = sid;
    if (state.currentTab === 'leaderboard') renderLeaderboard();
    openStreamerDetailModal(targetRow, { pushHistory: pushHistory || Boolean(state.detailModal) });
  }

  // ==================== SVG CHARTS ====================
  function renderRadarSVG(values, labels, accentVar, curWeights) {
    const W = 340, H = 226, cx = 170, cy = 117, R = 68, n = 5;
    const wSum = (curWeights || []).reduce((a, b) => a + b, 0) || 1;
    const pt = (i, ratio) => {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      return [cx + Math.cos(ang) * R * ratio, cy + Math.sin(ang) * R * ratio];
    };
    const ringsSvg = [1.0, 0.75, 0.5, 0.25].map((lv, idx) => {
      const pts = Array.from({ length: n }, (_, i) => pt(i, lv).map(v => v.toFixed(1)).join(',')).join(' ');
      const isOuter = idx === 0;
      return `<polygon points="${pts}" fill="${isOuter ? 'var(--card)' : 'none'}" stroke="var(--border)" stroke-width="${isOuter ? 1.1 : 0.9}"${isOuter ? '' : ' stroke-dasharray="2.5,2.5"'} />`;
    }).join('');
    const spokesSvg = Array.from({ length: n }, (_, i) => {
      const [x, y] = pt(i, 1.0);
      return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-width="0.9" opacity="0.8" />`;
    }).join('');
    const ticksSvg = [50, 100].map(t => `<text x="${cx + 4}" y="${(cy - R * (t / 100) + 3).toFixed(1)}" class="radar-tick">${t}</text>`).join('');
    const dataPts = values.map((v, i) => pt(i, Math.max(0, Math.min(100, Number(v) || 0)) / 100));
    const polyStr = dataPts.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
    const dotsSvg = dataPts.map((p, i) => {
      const val = Number(values[i] || 0);
      const wPct = curWeights ? Math.round((100 * curWeights[i]) / wSum) : 20;
      return `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.8" fill="${CHART_COLORS[i % CHART_COLORS.length]}" stroke="var(--card)" stroke-width="1.5"><title>${esc(labels[i])}（当前权重 ${wPct}%）：${val.toFixed(1)} / 100</title></circle>`;
    }).join('');
    const labelPos = [
      { x: cx, ny: 18, vy: 33, anchor: 'middle' },
      { x: 245, ny: 91, vy: 106, anchor: 'start' },
      { x: 215, ny: 192, vy: 207, anchor: 'start' },
      { x: 125, ny: 192, vy: 207, anchor: 'end' },
      { x: 95, ny: 91, vy: 106, anchor: 'end' },
    ];
    const labelsSvg = labels.map((name, i) => {
      const lp = labelPos[i];
      const val = Number(values[i] || 0);
      const wPct = curWeights ? Math.round((100 * curWeights[i]) / wSum) : 20;
      return `<g><title>${esc(name)}（当前权重 ${wPct}%）：${val.toFixed(1)} / 100</title><text x="${lp.x}" y="${lp.ny}" text-anchor="${lp.anchor}" class="radar-label">${esc(name)}</text><text x="${lp.x}" y="${lp.vy}" text-anchor="${lp.anchor}" class="radar-val" style="fill:${CHART_COLORS[i % CHART_COLORS.length]}">${val.toFixed(1)}</text></g>`;
    }).join('');
    return `<div class="sub-box" style="padding:8px 4px 4px;"><svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:360px;height:auto;display:block;margin:0 auto;">${ringsSvg}${spokesSvg}${ticksSvg}<polygon points="${polyStr}" fill="${accentVar}" fill-opacity="0.22" stroke="${accentVar}" stroke-width="2.2" stroke-linejoin="round" />${dotsSvg}${labelsSvg}</svg></div>`;
  }

  function renderSparklineSVG(daily, strokeVar) {
    const col = strokeVar || 'var(--c1)';
    const W = 320, H = 90, padL = 8, padR = 8, padT = 10, padB = 20;
    const maxV = Math.max(...daily, 1);
    const pts = daily.map((v, i) => [padL + (i / 29) * (W - padL - padR), H - padB - (v / maxV) * (H - padT - padB)]);
    const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
    const areaD = `${lineD} L${pts[pts.length - 1][0].toFixed(1)},${H - padB} L${pts[0][0].toFixed(1)},${H - padB} Z`;
    const labels = state.DATA.window.date_labels;
    const ticks = [0, 7, 14, 21, 29];
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;"><path d="${areaD}" fill="${col}" opacity="0.16" /><path d="${lineD}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round" />${ticks.map(idx => `<text x="${(padL + (idx / 29) * (W - padL - padR)).toFixed(1)}" y="${H - 4}" text-anchor="${idx === 0 ? 'start' : idx === 29 ? 'end' : 'middle'}">${labels[idx]}</text>`).join('')}</svg>`;
  }

  function renderCalendarHeatmapHtml(daily, rgbTriplet) {
    const win = (state.DATA && state.DATA.window) || {};
    const labels = win.date_labels || [];
    const n = (daily || []).length;
    if (!n) return '';
    const maxV = Math.max(...daily, 1);

    // Reconstruct exact Date objects anchored to window.end so weekdays & year rollovers are 100% accurate
    const endMatch = String(win.end || '').match(/(\d{4})-(\d{2})-(\d{2})/);
    const endYear = endMatch ? Number(endMatch[1]) : new Date().getFullYear();
    const endMonth = endMatch ? Number(endMatch[2]) : (new Date().getMonth() + 1);
    const endDay = endMatch ? Number(endMatch[3]) : new Date().getDate();
    const endDate = new Date(endYear, endMonth - 1, endDay);

    const wkNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const entries = daily.map((v, i) => {
      const dt = new Date(endDate.getTime());
      dt.setDate(endDate.getDate() - (n - 1 - i));
      const y = dt.getFullYear();
      const m = dt.getMonth() + 1;
      const d = dt.getDate();
      const dow = dt.getDay(); // 0=Sun..6=Sat
      const monCol = (dow + 6) % 7; // 0=Mon..6=Sun
      return { y, m, d, dow, monCol, v, label: labels[i] || `${m}-${d}` };
    });

    const first = entries[0];
    const last = entries[entries.length - 1];
    const rangeTxt = first.y === last.y
      ? (first.m === last.m ? `${first.y}年${first.m}月` : `${first.y}年${first.m}月 – ${last.m}月`)
      : `${first.y}年${first.m}月 – ${last.y}年${last.m}月`;

    const padBefore = first.monCol;
    const padAfter = (6 - last.monCol);

    const cells = [];
    for (let p = 0; p < padBefore; p++) cells.push('<div class="cal-cell cal-empty"></div>');

    entries.forEach((e, idx) => {
      const ratio = e.v > 0 ? Math.min(1, Math.sqrt(e.v / maxV)) : 0;
      const bg = e.v > 0 ? `rgba(${rgbTriplet}, ${(0.15 + 0.78 * ratio).toFixed(2)})` : 'var(--card-subtle)';
      const fgCol = ratio > 0.50 ? '#ffffff' : 'var(--fg)';
      const isMonthStart = idx === 0 || e.d === 1;
      const tip = `${e.y}-${String(e.m).padStart(2, '0')}-${String(e.d).padStart(2, '0')}（${wkNames[e.dow]}）：活跃值 ${Number(e.v).toFixed(1)}`;
      const mTag = isMonthStart ? `<span class="cal-month-tag">${e.m}月</span>` : '';
      cells.push(
        `<div class="cal-cell${isMonthStart ? ' cal-month-start' : ''}" style="background:${bg};color:${fgCol};" title="${tip}">${mTag}<span>${e.d}</span></div>`
      );
    });

    for (let p = 0; p < padAfter; p++) cells.push('<div class="cal-cell cal-empty"></div>');

    const legend = `
      <span class="cal-legend">
        <span>低</span>
        <span class="cal-legend-sq" style="background:var(--card-subtle);"></span>
        <span class="cal-legend-sq" style="background:rgba(${rgbTriplet}, 0.28);"></span>
        <span class="cal-legend-sq" style="background:rgba(${rgbTriplet}, 0.58);"></span>
        <span class="cal-legend-sq" style="background:rgba(${rgbTriplet}, 0.90);"></span>
        <span>高</span>
      </span>
    `;

    return `
      <div class="sub-box cal-wrap">
        <div class="between xs">
          <span style="font-weight:600;color:var(--fg);">📅 ${rangeTxt}</span>
          ${legend}
        </div>
        <div class="cal-weekdays">
          <span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span class="cal-wknd">六</span><span class="cal-wknd">日</span>
        </div>
        <div class="cal-heat-grid">${cells.join('')}</div>
      </div>
    `;
  }

  function renderCompositionBarHtml(segs) {
    const tot = segs.reduce((a, s) => a + Math.max(0, s.val), 0) || 1;
    const bar = segs.map(s => {
      const pct = (100 * Math.max(0, s.val)) / tot;
      return pct > 0.5 ? `<div class="stack-bar-seg" style="width:${pct.toFixed(1)}%;background:${s.color};" title="${s.label}: ${s.val.toLocaleString()} (${pct.toFixed(1)}%)"></div>` : '';
    }).join('');
    const leg = segs.map(s => {
      const pct = (100 * Math.max(0, s.val)) / tot;
      return `<span class="xs muted"><b style="color:${s.color};">●</b> ${s.label} <span class="mono" style="color:var(--fg);">${pct.toFixed(0)}%</span></span>`;
    }).join('');
    return `<div class="sub-box stack-sm"><div class="stack-bar-track">${bar}</div><div class="row" style="gap:10px;">${leg}</div></div>`;
  }

  function renderDonutPrefsSVG(prefs, topS, topP) {
    if (!prefs || !prefs.length) return '';
    const R = 36, C = 2 * Math.PI * R;
    let acc = 0;
    const slices = prefs.slice(0, 5).map((p, i) => {
      const frac = Math.max(0, Math.min(100, p.pct)) / 100;
      const len = frac * C;
      const dash = `${len.toFixed(1)} ${(C - len).toFixed(1)}`;
      const offset = (-acc * C).toFixed(1);
      acc += frac;
      return `<circle cx="50" cy="50" r="${R}" fill="none" stroke="${CHART_COLORS[i % CHART_COLORS.length]}" stroke-width="12" stroke-dasharray="${dash}" stroke-dashoffset="${offset}" transform="rotate(-90 50 50)"><title>${esc(p.id)}: ${p.pct}%</title></circle>`;
    });
    if (acc < 0.995) {
      const rem = (1 - acc) * C;
      slices.push(`<circle cx="50" cy="50" r="${R}" fill="none" stroke="var(--card-subtle)" stroke-width="12" stroke-dasharray="${rem.toFixed(1)} ${(C - rem).toFixed(1)}" stroke-dashoffset="${(-acc * C).toFixed(1)}" transform="rotate(-90 50 50)"><title>其他主播: ${((1 - acc) * 100).toFixed(1)}%</title></circle>`);
    }
    return `
      <div class="sub-box" style="display:flex;align-items:center;gap:12px;">
        <svg viewBox="0 0 100 100" style="width:94px;height:94px;flex-shrink:0;">
          <circle cx="50" cy="50" r="${R}" fill="none" stroke="var(--card-subtle)" stroke-width="12" />
          ${slices.join('')}
          <text x="50" y="47" text-anchor="middle" style="font-size:13px;font-weight:800;fill:var(--fg);font-family:ui-monospace,monospace;">${topP}%</text>
          <text x="50" y="61" text-anchor="middle" style="font-size:9.5px;fill:var(--muted);">${esc((topS || '').slice(0, 4))}</text>
        </svg>
        <div class="stack-sm" style="flex:1;min-width:0;gap:4px;">
          ${prefs.slice(0, 5).map((p, i) => `
            <div class="between xs">
              <span style="display:inline-flex;align-items:center;gap:5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;">
                <b style="color:${CHART_COLORS[i % CHART_COLORS.length]};">●</b>
                ${renderStreamerAvatarHtml(p.id, 18)}
                <span style="overflow:hidden;text-overflow:ellipsis;">${esc(p.id)}</span>
              </span>
              <span class="mono" style="font-weight:600;flex-shrink:0;">${p.pct}%</span>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  function renderHotThreadsHtml(hotList, emptyMsg, maxInit = 3) {
    if (!hotList || !hotList.length) return `<div class="xs muted">${esc(emptyMsg)}</div>`;
    const renderItem = (h, hidden) => {
      const url = h.tid ? `https://tieba.baidu.com/p/${h.tid}` : '';
      const titleHtml = url
        ? `<a href="${url}" target="_blank" rel="noopener noreferrer" class="thread-link xs" style="font-weight:500;">${esc(h.t)} <span class="muted" style="font-size:11px;">↗</span></a>`
        : `<div class="xs" style="font-weight:500;">${esc(h.t)}</div>`;
      return `<div class="sub-box${hidden ? ' hot-extra hidden' : ''}">${titleHtml}<div class="xs muted mono" style="margin-top:2px;">${h.d} · ${h.r} 回复 · ${h.v.toLocaleString()} 浏览</div></div>`;
    };
    let html = hotList.map((h, i) => renderItem(h, i >= maxInit)).join('');
    if (hotList.length > maxInit) {
      html += `<button class="link-btn hot-more-btn" data-expanded="0" style="text-align:left;">展开更多（共 ${hotList.length} 条）▾</button>`;
    }
    return html;
  }

  function bindHotMoreButtons(container) {
    container.querySelectorAll('.hot-more-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const exp = btn.dataset.expanded === '1';
        btn.dataset.expanded = exp ? '0' : '1';
        const wrap = btn.parentElement;
        wrap.querySelectorAll('.hot-extra').forEach(el => el.classList.toggle('hidden', exp));
        btn.textContent = exp ? `展开更多（共 ${wrap.querySelectorAll('.sub-box').length} 条）▾` : '收起 ▴';
      });
    });
  }

  function renderMedianCompareHtml(u) {
    const med = (state.DATA && state.DATA.user_medians && state.DATA.user_medians.active) || { rep: 7, tids: 6, agR: 10, days: 5, uai: 7.7 };
    const items = [
      { label: '回帖+楼中楼', val: u.fl + u.lz, base: Math.max(med.rep || 7, 1) },
      { label: '跨帖广度', val: u.tids, base: Math.max(med.tids || 6, 1) },
      { label: '累计获赞', val: u.agR, base: Math.max(med.agR || 10, 1) },
      { label: 'VR-UAI 指数', val: Number((u.dyn != null ? u.dyn : u.uai).toFixed(1)), base: Math.max(med.uai || 7.7, 1) },
    ];
    return items.map(it => {
      const ratio = it.val / it.base;
      const pctBar = Math.min(100, (Math.log1p(it.val) / Math.log1p(Math.max(it.val, it.base * 12))) * 100);
      const basePos = Math.min(92, (Math.log1p(it.base) / Math.log1p(Math.max(it.val, it.base * 12))) * 100);
      const ratioTxt = ratio >= 1 ? `${ratio.toFixed(1)}× 中位数` : `${Math.round(ratio * 100)}% 中位数`;
      const ratioCol = ratio >= 2 ? 'var(--success)' : ratio >= 1 ? 'var(--c1)' : 'var(--muted)';
      return `
        <div class="stack-sm" style="gap:3px;">
          <div class="between xs">
            <span class="muted">${it.label}</span>
            <span class="mono"><b style="color:${ratioCol};">${it.val.toLocaleString()}</b> <span class="muted">vs 中位 ${it.base} (${ratioTxt})</span></span>
          </div>
          <div style="position:relative;height:7px;border-radius:999px;background:var(--card-subtle);overflow:visible;">
            <div class="bar-fill" style="width:${pctBar.toFixed(1)}%;background:${ratioCol};"></div>
            <span title="活跃用户中位数 ${it.base}" style="position:absolute;top:-2px;left:${basePos.toFixed(1)}%;width:2px;height:11px;background:var(--fg);opacity:0.55;border-radius:1px;"></span>
          </div>
        </div>
      `;
    }).join('');
  }

  // ==================== HEADER & KPIS ====================
  function hydrateHeaderAndKpis() {
    const D = state.DATA;
    const w = D.window;
    const c = D.corpus;
    const top1 = D.rankings[0];
    const topU = (D.active_users && D.active_users[0]) ? D.active_users[0] : null;
    const totalScanned = (c.total_floors_scanned || 0) + (c.total_lzl_scanned || 0) + (c.older_recent_replies || 0);
    const viewsWan = ((c.total_views_raw_sum || 0) / 10000).toFixed(1);
    const top1Share = c.unique_active_uids && top1 ? (100 * top1.uv / c.unique_active_uids).toFixed(1) : '0.0';

    if (D.entropy_weights) {
      const ew = D.entropy_weights;
      state.PRESETS.entropy = [
        Math.round((ew.dim_topic || 0.2) * 100),
        Math.round((ew.dim_mention || 0.25) * 100),
        Math.round((ew.dim_uv || 0.2) * 100),
        Math.round((ew.dim_eng || 0.25) * 100),
        Math.round((ew.dim_persist || 0.1) * 100),
      ];
    }
    if (D.user_entropy_weights) {
      const uew = D.user_entropy_weights;
      state.UPRESETS.entropy = [
        Math.round((uew.udim_threads || 0.35) * 100),
        Math.round((uew.udim_replies || 0.23) * 100),
        Math.round((uew.udim_breadth || 0.13) * 100),
        Math.round((uew.udim_impact || 0.23) * 100),
        Math.round((uew.udim_persist || 0.06) * 100),
      ];
    }

    document.getElementById('window-label').textContent = `${w.start} ~ ${w.end}` + (w.updated_at ? ` · 更新于 ${w.updated_at}` : '');
    document.getElementById('kpi-threads').textContent = (c.total_month_threads || 0).toLocaleString();
    document.getElementById('kpi-threads-sub').textContent = `另含 ${c.older_active_threads || 0} 活跃旧帖`;
    document.getElementById('kpi-replies').textContent = totalScanned.toLocaleString();
    document.getElementById('kpi-replies-sub').textContent = `含 ${(c.total_lzl_scanned || 0).toLocaleString()} 条楼中楼`;
    document.getElementById('kpi-uv').textContent = (c.unique_active_uids || 0).toLocaleString();
    document.getElementById('kpi-uv-sub').textContent = `总浏览 ${viewsWan} 万次`;
    if (top1) {
      document.getElementById('kpi-top1').innerHTML = `<span style="display:inline-flex;align-items:center;gap:7px;">${renderStreamerAvatarHtml(top1.id, 26, 'var(--c1)')}<span>${esc(top1.id)} ${top1.dhi.toFixed(0)}</span></span>`;
      document.getElementById('kpi-top1-sub').textContent = `${top1Share}% 活跃吧友参与 · ρ=${(D.validation.spearman_dhi_vs_entropy_top40 || 0).toFixed(3)}`;
    }
    if (topU) {
      document.getElementById('kpi-topu').innerHTML = `<span style="display:inline-flex;align-items:center;gap:7px;">${renderAvatarHtml(topU.uid, topU.name, 26)}<span>${esc(topU.name.slice(0, 8))} ${topU.uai.toFixed(1)}</span></span>`;
      document.getElementById('kpi-topu-sub').textContent = `${topU.th}帖 / ${topU.fl + topU.lz}回 · 偏${topU.topS}(${topU.topP}%)`;
    }

    const optsHtml = D.rankings.map(r => `<option value="${esc(r.id)}">${esc(r.id)} (${esc(r.gen)})</option>`).join('');
    document.getElementById('user-streamer-filter').innerHTML = '<option value="">按偏好主播筛选：全部</option>' + optsHtml;
    document.getElementById('hotpost-streamer-filter').innerHTML = '<option value="">按关联主播筛选：全部</option>' + optsHtml;

    const labels = w.date_labels || [];
    if (labels.length >= 2) {
      document.getElementById('forum-daily-title').textContent = `全吧每日发帖总盘（${labels[0]} ~ ${labels[labels.length - 1]}）`;
    }
    const g27 = D.generation_summary['27期 (2026冬)'];
    const g28 = D.generation_summary['28期 (2026夏)'];
    const g29 = D.generation_summary['29期 (2026年末)'];
    if (g27 && g28 && g29) {
      document.getElementById('gen-subtitle').textContent =
        `27 期（${g27.op_share}%）、28 期（${g28.op_share}%）与 29 期（${g29.op_share}%）共 12 名 2026 新人合计占据全吧 ${(g27.op_share + g28.op_share + g29.op_share).toFixed(1)}% 主题帖`;
    } else if (g27 && g28) {
      document.getElementById('gen-subtitle').textContent =
        `27 期（${g27.op_share}%）与 28 期（${g28.op_share}%）共 8 名 2026 新人合计占据全吧 ${(g27.op_share + g28.op_share).toFixed(1)}% 主题帖`;
    }
    if (D.user_tiers && D.user_tiers.counts) {
      const tc = D.user_tiers.counts;
      document.getElementById('footer-tiers').textContent =
        `全吧段位分布：👑 榜首传奇 ${tc.king || 0} · 👑 信吧传奇 ${tc.legend || 0} · ⚔️ 核心大水神 ${tc.super || 0} · 💪 高频常客 ${tc.core || 0} · 🐛 吃瓜路人 ${tc.casual || 0} · 🥚 潜水底边 ${tc.lurker || 0}`;
    }
    document.getElementById('footer-note').textContent =
      `数据快照：百度贴吧 vr信吧（${w.start} ~ ${w.end}） · 更新于 ${w.updated_at || w.end} · 零外部 CDN 纯静态看板`;
  }

  // ==================== STREAMER LEADERBOARD ====================
  function computeDynamicRows() {
    const wSum = state.weights.reduce((a, b) => a + b, 0) || 1;
    const wn = state.weights.map(w => w / wSum);
    const rows = state.DATA.rankings.map(r => {
      const dyn = r.s.reduce((acc, v, i) => acc + v * wn[i], 0);
      return { ...r, dyn: Math.round(dyn * 100) / 100 };
    });
    rows.sort((a, b) => b.dyn - a.dyn);
    rows.forEach((r, idx) => { r.dynRk = idx + 1; });
    return rows;
  }

  function matchesFilter(r) {
    if (state.activeFilter === 'active' && r.st !== '现役') return false;
    if (state.activeFilter === '29' && r.gen !== '29期') return false;
    if (state.activeFilter === '28' && r.gen !== '28期') return false;
    if (state.activeFilter === '27' && r.gen !== '27期') return false;
    if (state.activeFilter === 'mid') {
      const n = parseInt(r.gen, 10);
      if (isNaN(n) || n < 17 || n > 26) return false;
    }
    if (state.activeFilter === 'old') {
      const n = parseInt(r.gen, 10);
      if (isNaN(n) || n > 16) return false;
    }
    if (state.activeFilter === 'link' && r.br !== 'Link' && r.br !== 'Star') return false;
    if (state.searchQuery) {
      const q = state.searchQuery.toLowerCase();
      if (!r.id.toLowerCase().includes(q) && !r.en.toLowerCase().includes(q) && !r.gen.toLowerCase().includes(q)) return false;
    }
    return true;
  }

  function renderLeaderboard() {
    if (!state.DATA) return;
    const rows = computeDynamicRows();
    const filtered = rows.filter(matchesFilter);
    const tbody = document.getElementById('rank-tbody');
    const mList = document.getElementById('rank-mobile-list');
    const cWall = document.getElementById('rank-card-wall');
    const tWrap = document.getElementById('rank-table-wrap');
    const mStatus = document.getElementById('rank-mobile-status');
    if (mStatus) mStatus.textContent = `命中 ${filtered.length} 位主播 · 点击任意主播展开全景详情弹窗（支持 ◀ ▶ 键快速翻页）`;

    const isWall = state.sView === 'cards';
    tWrap.classList.toggle('hidden', isWall);
    mList.classList.toggle('hidden', isWall);
    cWall.classList.toggle('hidden', !isWall);

    // Capture FLIP positions before DOM update
    const prevTbody = captureFLIP(tbody, 'tr[data-id]', 'data-id');
    const prevMobile = captureFLIP(mList, '.m-row[data-id]', 'data-id');
    const prevWall = captureFLIP(cWall, '.wall-card[data-id]', 'data-id');

    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="10" class="muted" style="text-align:center;padding:24px 12px;">未找到匹配的主播</td></tr>`;
      mList.innerHTML = `<div class="muted xs" style="text-align:center;padding:24px 12px;">未找到匹配的主播</div>`;
      cWall.innerHTML = `<div class="muted xs" style="text-align:center;padding:24px 12px;grid-column:1/-1;">未找到匹配的主播</div>`;
      return;
    }

    const tableRowsHtml = [];
    const mobileCardsHtml = [];
    const wallCardsHtml = [];
    for (const r of filtered) {
      const delta = r.rn - r.dynRk;
      const deltaHtml = delta > 0 ? `<span style="color:var(--success)">+${delta}</span>` : delta < 0 ? `<span style="color:var(--error)">${delta}</span>` : `<span class="muted">0</span>`;
      const trStyle = r.tr7 >= 1.7 ? 'style="color:var(--success);font-weight:600"' : r.tr7 <= 0.5 ? 'style="color:var(--muted)"' : '';
      const stBadge = r.st !== '现役' ? ` <span class="badge" style="padding:1px 6px;font-size:11px;color:var(--muted);">${esc(r.st.slice(0, 2))}</span>` : '';
      const col = tierColor(r.dyn);
      const selCls = r.id === state.selectedId ? 'selected' : '';
      const topFan = r.fans && r.fans[0];
      const topFanCell = topFan
        ? `<div style="display:inline-flex;align-items:center;gap:6px;max-width:168px;">${renderAvatarHtml(topFan.uid, topFan.name, 20)}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(topFan.name)}</span><span class="mono muted" style="font-size:11px;">${topFan.focus}%</span></div>`
        : `<span class="muted">—</span>`;

      tableRowsHtml.push(`
        <tr data-id="${esc(r.id)}" class="${selCls}">
          <td class="mono"><strong>${r.dynRk}</strong> <span class="xs">${deltaHtml}</span></td>
          <td>
            <div style="display:flex;align-items:center;gap:8px;">
              ${renderStreamerAvatarHtml(r.id, 28, r.dynRk <= 3 ? 'var(--gold)' : '')}
              <div>
                <strong>${esc(r.id)}</strong>${stBadge}
              </div>
            </div>
          </td>
          <td class="muted">${esc(r.gen)}</td>
          <td><div style="display:flex;align-items:center;gap:8px;"><div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, r.dyn)}%;background:${col}"></div></div><span class="mono" style="font-weight:700;width:40px;text-align:right;">${r.dyn.toFixed(1)}</span></div></td>
          <td class="num mono">${r.op}</td>
          <td class="num mono">${r.rm.toLocaleString()}</td>
          <td class="num mono">${r.uv.toLocaleString()}</td>
          <td class="num mono" ${trStyle}>${r.tr7.toFixed(2)}×</td>
          <td>${topFanCell}</td>
          <td class="muted">${esc(r.pat)} <span style="opacity:0.55;margin-left:4px;">›</span></td>
        </tr>
      `);

      mobileCardsHtml.push(`
        <div class="m-row ${selCls}" data-id="${esc(r.id)}">
          <div class="m-row-top">
            <div class="m-row-title">
              <span class="m-rk mono">${r.dynRk}</span>
              <span class="m-delta mono">${deltaHtml}</span>
              ${renderStreamerAvatarHtml(r.id, 28, r.dynRk <= 3 ? 'var(--gold)' : '')}
              <strong class="m-name">${esc(r.id)}</strong>
              <span class="m-gen">${esc(r.gen)}</span>
              ${stBadge}
            </div>
            <div class="m-row-score"><span class="mono m-score-num" style="color:${col}">${r.dyn.toFixed(1)}</span><span class="m-chev">›</span></div>
          </div>
          <div class="bar-track-sm" style="margin:6px 0 7px;"><div class="bar-fill" style="width:${Math.min(100, r.dyn)}%;background:${col}"></div></div>
          <div class="m-metrics">
            <span>主帖 <b class="mono">${r.op}</b></span>
            <span>提及 <b class="mono">${r.rm.toLocaleString()}</b></span>
            <span>UV <b class="mono">${r.uv.toLocaleString()}</b></span>
            <span ${trStyle}>7日 <b class="mono">${r.tr7.toFixed(2)}×</b></span>
          </div>
          <div class="m-row-foot"><span class="m-tag">${esc(r.pat)}</span><span class="muted">全景详情 / 热衷吧友 →</span></div>
        </div>
      `);

      wallCardsHtml.push(`
        <div class="wall-card ${selCls}" data-id="${esc(r.id)}">
          <div class="between" style="flex-wrap:nowrap;">
            <div class="row" style="gap:8px;flex-wrap:nowrap;min-width:0;">
              ${renderStreamerAvatarHtml(r.id, 38, r.dynRk <= 3 ? 'var(--gold)' : col)}
              <div style="min-width:0;">
                <div style="font-weight:700;font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(r.id)}</div>
                <div class="xs muted mono">#${r.dynRk} · ${esc(r.gen)}</div>
              </div>
            </div>
            <span class="mono" style="font-size:17px;font-weight:700;color:${col};flex-shrink:0;">${r.dyn.toFixed(1)}</span>
          </div>
          <div class="bar-track-sm"><div class="bar-fill" style="width:${Math.min(100, r.dyn)}%;background:${col}"></div></div>
          <div class="xs muted mono">主帖 ${r.op} · 提及 ${r.rm} · UV ${r.uv}</div>
          <div class="between xs">
            <span class="muted">${esc(r.pat)}</span>
            <span class="mono" ${trStyle}>${r.tr7.toFixed(2)}×</span>
          </div>
        </div>
      `);
    }

    tbody.innerHTML = tableRowsHtml.join('');
    mList.innerHTML = mobileCardsHtml.join('');
    cWall.innerHTML = wallCardsHtml.join('');

    playFLIP(tbody, 'tr[data-id]', 'data-id', prevTbody);
    playFLIP(mList, '.m-row[data-id]', 'data-id', prevMobile);
    playFLIP(cWall, '.wall-card[data-id]', 'data-id', prevWall);

    const onPick = id => {
      state.selectedId = id;
      tbody.querySelectorAll('tr[data-id]').forEach(tr => tr.classList.toggle('selected', tr.dataset.id === id));
      mList.querySelectorAll('.m-row[data-id]').forEach(c => c.classList.toggle('selected', c.dataset.id === id));
      cWall.querySelectorAll('.wall-card[data-id]').forEach(c => c.classList.toggle('selected', c.dataset.id === id));
      const picked = rows.find(x => x.id === id);
      if (picked) openStreamerDetailModal(picked, { pushHistory: false });
    };
    tbody.querySelectorAll('tr[data-id]').forEach(tr => tr.addEventListener('click', () => onPick(tr.dataset.id)));
    mList.querySelectorAll('.m-row[data-id]').forEach(card => card.addEventListener('click', () => onPick(card.dataset.id)));
    cWall.querySelectorAll('.wall-card[data-id]').forEach(card => card.addEventListener('click', () => onPick(card.dataset.id)));
  }

  function openStreamerDetailModal(r, opts = {}) {
    if (opts.pushHistory && state.detailModal && (state.detailModal.type !== 'streamer' || state.detailModal.key !== r.id)) {
      state.detailHistory.push({ ...state.detailModal });
    }
    state.detailModal = { type: 'streamer', key: r.id };

    const list = computeDynamicRows().filter(matchesFilter);
    const pool = list.length ? list : computeDynamicRows();
    const curIdx = pool.findIndex(x => x.id === r.id);
    const hasPrev = curIdx > 0;
    const hasNext = curIdx >= 0 && curIdx + 1 < pool.length;

    const topbar = document.getElementById('detail-modal-topbar');
    const bodyEl = document.getElementById('detail-modal-body');
    const prevScroll = opts.preserveScroll ? bodyEl.scrollTop : 0;

    const biliBtn = r.mid
      ? `<a href="https://space.bilibili.com/${r.mid}" target="_blank" rel="noopener noreferrer" class="btn btn-sm" title="打开 B 站主页">📺 B站主页</a>`
      : '';
    const backBtn = state.detailHistory.length
      ? `<button id="dm-back-btn" class="btn btn-sm" title="返回上一位详情">← 返回</button>`
      : '';

    topbar.innerHTML = `
      <div class="row" style="gap:10px;flex-wrap:nowrap;min-width:0;flex:1;">
        ${backBtn}
        ${renderStreamerAvatarHtml(r.id, 50, tierColor(r.dyn))}
        <div style="min-width:0;">
          <div class="row" style="gap:6px;">
            <strong style="font-size:18px;">${esc(r.id)}</strong>
            <span class="xs muted">${esc(r.en)}</span>
            <span class="badge">${esc(r.gen)} · ${esc(r.st)}</span>
          </div>
          <div class="xs muted" style="margin-top:2px;">
            ${esc(r.pat)} · VR-DHI <b class="mono" style="color:${tierColor(r.dyn)};font-size:13.5px;">${r.dyn.toFixed(2)}</b>
            <span class="mono">（当前 #${r.dynRk} · 朴素 #${r.rn}）</span>
          </div>
        </div>
      </div>
      <div class="row" style="gap:6px;">
        <button id="dm-prev-btn" class="btn btn-sm" ${hasPrev ? '' : 'disabled style="opacity:0.45;cursor:not-allowed;"'} title="上一名 (← 键)">◀ 上一名</button>
        <button id="dm-next-btn" class="btn btn-sm" ${hasNext ? '' : 'disabled style="opacity:0.45;cursor:not-allowed;"'} title="下一名 (→ 键)">下一名 ▶</button>
        ${biliBtn}
        <button class="btn btn-sm streamer-pk-btn">⚔️ 去斗虫</button>
        <button class="btn btn-sm btn-primary streamer-png-btn">📤 导出主播卡</button>
        <button id="dm-close-btn" class="btn btn-sm" title="关闭 (ESC)">✕</button>
      </div>
    `;

    const radarHtml = renderRadarSVG(r.s, DIM_NAMES, 'var(--c1)', state.weights);
    const fans = r.fans || [];
    const maxFanSc = fans.length ? Math.max(...fans.map(f => f.sc), 1) : 1;
    const fansHtml = fans.length
      ? fans.map((f, idx) => {
          const focusCol = f.focus >= 60 ? 'var(--c1)' : f.focus >= 35 ? 'var(--c3)' : 'var(--muted)';
          const uaiTag = f.u_rk > 0 ? `<span class="muted mono" style="font-size:10.5px;">#${f.u_rk}</span>` : '';
          return `
            <div class="fan-row clickable" data-fuid="${f.uid}" title="点击直接查看这位吧友完整画像">
              <div class="between xs">
                <div class="row" style="gap:6px;flex-wrap:nowrap;min-width:0;">
                  <span class="mono muted" style="font-weight:700;width:14px;">${idx + 1}.</span>
                  ${renderAvatarHtml(f.uid, f.name, 22)}
                  <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(f.name)}</strong>
                  ${f.lvl ? `<span class="muted mono" style="font-size:10.5px;">Lv.${f.lvl}</span>` : ''}
                  ${uaiTag}
                </div>
                <div class="row" style="gap:5px;flex-shrink:0;">
                  <span class="mono" style="font-weight:700;color:var(--c1);">${f.sc.toFixed(1)}分</span>
                  <span class="mono" style="font-size:10.5px;color:${focusCol};font-weight:600;">专注${f.focus}%</span>
                </div>
              </div>
              <div class="bar-track-sm" style="margin:4px 0 3px;"><div class="bar-fill" style="width:${(100 * f.sc / maxFanSc).toFixed(1)}%;background:${idx === 0 ? 'var(--c1)' : 'var(--c2)'}"></div></div>
              <div class="xs muted mono" style="font-size:11px;">专帖 ${f.op} · 显提及 ${f.exp} · 隐参与 ${f.imp} · 活跃 ${f.days}天 →</div>
            </div>
          `;
        }).join('')
      : `<div class="xs muted">近30天讨论样本较少，暂无显著高频热衷用户</div>`;

    const coHtml = r.co.length
      ? r.co.map(([name, cnt]) => `<span class="badge badge-link co-jump" data-sid="${esc(name)}" style="padding:3px 9px 3px 4px;">${renderStreamerAvatarHtml(name, 20)}<span>${esc(name)}</span><span class="mono" style="margin-left:3px;opacity:0.75;">${cnt}</span></span>`).join('')
      : `<span class="xs muted">无显著共现</span>`;

    const hotList = r.hot || [];
    const hotGridHtml = hotList.length
      ? `<div class="bento-two-sub">${hotList.map(h => {
          const url = h.tid ? `https://tieba.baidu.com/p/${h.tid}` : '';
          const titleHtml = url
            ? `<a href="${url}" target="_blank" rel="noopener noreferrer" class="thread-link xs" style="font-weight:500;">${esc(h.t)} <span class="muted" style="font-size:11px;">↗</span></a>`
            : `<div class="xs" style="font-weight:500;">${esc(h.t)}</div>`;
          return `<div class="sub-box">${titleHtml}<div class="xs muted mono" style="margin-top:3px;">${h.d} · ${h.r} 回复 · ${h.v.toLocaleString()} 浏览</div></div>`;
        }).join('')}</div>`
      : `<div class="xs muted">近30天以跨帖提及为主，无高回复单主角专帖</div>`;

    bodyEl.innerHTML = `
      <div class="bento-kpi-strip" style="text-align:center;">
        <div class="sub-box"><div class="xs muted">主帖数</div><div class="mono" style="font-weight:700;font-size:15px;margin-top:2px;">${r.op}</div></div>
        <div class="sub-box"><div class="xs muted">回复提及</div><div class="mono" style="font-weight:700;font-size:15px;margin-top:2px;">${r.rm.toLocaleString()}</div></div>
        <div class="sub-box"><div class="xs muted">独立 UV</div><div class="mono" style="font-weight:700;font-size:15px;margin-top:2px;">${r.uv.toLocaleString()}</div></div>
        <div class="sub-box"><div class="xs muted">头号作者占比</div><div class="mono" style="font-weight:700;font-size:15px;margin-top:2px;color:${r.topA >= 25 ? 'var(--warning)' : 'var(--fg)'}">${r.topA}%</div></div>
        <div class="sub-box"><div class="xs muted">峰值单日</div><div class="mono" style="font-weight:700;font-size:15px;margin-top:2px;">${r.pkDay} (${r.pkPct}%)</div></div>
        <div class="sub-box"><div class="xs muted">活跃天 / 7日势</div><div class="mono" style="font-weight:700;font-size:15px;margin-top:2px;">${r.days}天 · ${r.tr7.toFixed(2)}×</div></div>
      </div>

      <div class="bento-grid">
        <!-- Left Column: Radar + Source Composition + Co-mentions -->
        <div class="stack-md">
          <div class="bento-card">
            <div class="between xs"><span style="font-weight:600;">五维分项雷达图（0–100）</span><span class="muted">悬浮节点看权重</span></div>
            ${radarHtml}
          </div>

          <div class="bento-card">
            <div class="between xs"><span style="font-weight:600;">讨论来源结构（专帖 vs 合帖 vs 回复提及）</span><span class="muted mono">总计 ${(r.op + r.rm).toLocaleString()}</span></div>
            ${renderCompositionBarHtml([
              { label: '单主角专帖', val: r.solo, color: 'var(--c1)' },
              { label: '多主角合帖', val: Math.max(0, r.op - r.solo), color: 'var(--c3)' },
              { label: '回复提及', val: r.rm, color: 'var(--c2)' },
            ])}
            <div class="divider stack-sm" style="padding-top:10px;">
              <div class="xs" style="font-weight:600;">同帖/同楼高频共现主播</div>
              <div class="row">${coHtml}</div>
            </div>
          </div>
        </div>

        <!-- Right Column: Top 8 Dedicated Fans -->
        <div class="bento-card">
          <div class="between xs"><span style="font-weight:600;">最热衷发言吧友 TOP ${fans.length}</span><span class="muted">点击直接切换看该吧友画像</span></div>
          <div class="stack-sm">${fansHtml}</div>
        </div>

        <!-- Full-Width Bottom Row 1: 30-Day Sparkline + 7-Col Calendar Heatmap Side by Side -->
        <div class="bento-card bento-span-2">
          <div class="between xs"><span style="font-weight:600;">30 天每日讨论走势与热度日历</span><span class="muted mono">近7日势头 ${r.tr7.toFixed(2)}× · 活跃 ${r.days}/30 天</span></div>
          <div class="bento-grid" style="align-items:center;">
            <div class="sub-box">${renderSparklineSVG(r.daily, 'var(--c1)')}</div>
            <div>${renderCalendarHeatmapHtml(r.daily, '37, 99, 235')}</div>
          </div>
        </div>

        <!-- Full-Width Bottom Row 2: Top 6 Hot Threads in 2 Columns -->
        <div class="bento-card bento-span-2">
          <div class="between xs"><span style="font-weight:600;">近30天代表性高热主帖（共 ${hotList.length} 条）</span><span class="muted">点击直达贴吧原帖 ↗</span></div>
          ${hotGridHtml}
        </div>
      </div>
    `;

    // Bind Topbar & Body events
    const closeBtn = document.getElementById('dm-close-btn');
    if (closeBtn) closeBtn.addEventListener('click', closeDetailModal);
    const backEl = document.getElementById('dm-back-btn');
    if (backEl) backEl.addEventListener('click', goBackDetailModal);
    const prevEl = document.getElementById('dm-prev-btn');
    if (prevEl && hasPrev) prevEl.addEventListener('click', () => stepDetailModal(-1));
    const nextEl = document.getElementById('dm-next-btn');
    if (nextEl && hasNext) nextEl.addEventListener('click', () => stepDetailModal(1));
    const pkBtn = topbar.querySelector('.streamer-pk-btn');
    if (pkBtn) pkBtn.addEventListener('click', () => sendToBattleAsA('streamers', r));
    const pngBtn = topbar.querySelector('.streamer-png-btn');
    if (pngBtn) pngBtn.addEventListener('click', () => { if (window.VRPng) window.VRPng.exportStreamerCard(r); });

    bodyEl.querySelectorAll('.fan-row.clickable').forEach(row => {
      row.addEventListener('click', () => {
        const uid = Number(row.dataset.fuid);
        if (uid) jumpToUser(uid, true);
      });
    });
    bodyEl.querySelectorAll('.co-jump').forEach(chip => {
      chip.addEventListener('click', () => jumpToStreamer(chip.dataset.sid, true));
    });

    const backdrop = document.getElementById('detail-modal-backdrop');
    backdrop.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    bodyEl.scrollTop = prevScroll;
    if (!opts.skipHashSync) {
      syncRouteHash(`#leaderboard/${encodeURIComponent(r.id)}`);
    }
  }

  // ==================== ACTIVE USERS LEADERBOARD (VR-UAI) ====================
  function computeDynamicUsers() {
    const pool = getUserPool();
    const key = (state.ALL_USERS ? 'ALL:' : 'TOP:') + pool.length + ':' + state.uWeights.join(',');
    if (key === state.cachedDynKey && state.cachedDynUsers.length) return state.cachedDynUsers;
    const wSum = state.uWeights.reduce((a, b) => a + b, 0) || 1;
    const wn = state.uWeights.map(w => w / wSum);
    const rows = pool.map(u => {
      const dyn = u.s.reduce((acc, v, i) => acc + v * wn[i], 0);
      return { ...u, dyn: Math.round(dyn * 100) / 100 };
    });
    rows.sort((a, b) => b.dyn - a.dyn || a.rk - b.rk);
    for (let i = 0; i < rows.length; i++) rows[i].dynRk = i + 1;
    state.cachedDynKey = key;
    state.cachedDynUsers = rows;
    return rows;
  }

  function matchesUserFilter(u) {
    if (state.uThMin > 0 && u.th < state.uThMin) return false;
    if (state.uFilter === 'single' && u.pType !== '铁血单推型') return false;
    if (state.uFilter === 'core' && u.pType !== '核心主推型') return false;
    if (state.uFilter === 'multi' && u.pType !== '多推泛看型') return false;
    if (state.uFilter === 'poster' && u.role !== '高频发帖主力') return false;
    if (state.uFilter === 'impact' && u.role !== '爆帖/深度产出型') return false;
    if (state.uStreamerFilter) {
      const hasPref = (u.prefs || []).some(p => p.id === state.uStreamerFilter && p.pct >= 8);
      if (!hasPref && u.topS !== state.uStreamerFilter) return false;
    }
    if (state.uSearchQuery) {
      const q = state.uSearchQuery.toLowerCase();
      const prefHit = (u.prefs || []).some(p => p.id.toLowerCase().includes(q));
      if (!u.name.toLowerCase().includes(q) && !String(u.uid).includes(q) && !u.topS.toLowerCase().includes(q) && !prefHit) return false;
    }
    return true;
  }

  function sortFilteredUsers(arr) {
    if (state.uSort === 'uai') return arr;
    const copy = [...arr];
    const keyMap = {
      th: u => u.th,
      rep: u => u.fl + u.lz,
      tids: u => u.tids,
      agR: u => u.agR,
      repR: u => u.repR,
    };
    const fn = keyMap[state.uSort] || (u => u.dyn);
    copy.sort((a, b) => fn(b) - fn(a) || b.dyn - a.dyn);
    return copy;
  }

  function renderUsersLeaderboard() {
    if (!state.DATA) return;
    const rows = computeDynamicUsers();
    const filtered = sortFilteredUsers(rows.filter(matchesUserFilter));
    const visible = filtered.slice(0, state.uDisplayLimit);
    const tbody = document.getElementById('user-tbody');
    const mList = document.getElementById('user-mobile-list');
    const cWall = document.getElementById('user-card-wall');
    const tWrap = document.getElementById('user-table-wrap');

    const isWall = state.uView === 'cards';
    tWrap.classList.toggle('hidden', isWall);
    mList.classList.toggle('hidden', isWall);
    cWall.classList.toggle('hidden', !isWall);

    const prevUTbody = captureFLIP(tbody, 'tr[data-uid]', 'data-uid');
    const prevUMobile = captureFLIP(mList, '.m-row[data-uid]', 'data-uid');
    const prevUWall = captureFLIP(cWall, '.wall-card[data-uid]', 'data-uid');

    const statusEl = document.getElementById('user-pool-status');
    const resetEl = document.getElementById('user-reset-filters');
    const hasActiveFilter = state.uFilter !== 'all' || state.uSort !== 'uai' || state.uThMin > 0 || Boolean(state.uStreamerFilter) || Boolean(state.uSearchQuery);
    resetEl.classList.toggle('hidden', !hasActiveFilter);

    if (state.allUsersStatus === 'loading') {
      const totalHint = (state.DATA.corpus && (state.DATA.corpus.all_users_count || state.DATA.corpus.unique_active_uids)) || rows.length;
      statusEl.textContent = `正在按需加载全量 ${totalHint.toLocaleString()} 名吧友索引（先展示前 ${rows.length} 名）…`;
    } else if (state.allUsersStatus === 'ready') {
      statusEl.textContent = `全量 ${rows.length.toLocaleString()} 人可检索 · 命中 ${filtered.length.toLocaleString()} 人（展示前 ${visible.length} 名）`;
    } else if (state.allUsersStatus === 'error') {
      statusEl.textContent = `全量索引加载失败，当前展示前 ${rows.length} 名活跃吧友`;
    } else {
      statusEl.textContent = `当前展示前 ${visible.length} / ${filtered.length} 名活跃吧友`;
    }

    if (!visible.length) {
      const emptyMsg = '未找到匹配的吧友，可尝试输入昵称关键词、贴吧 UID 或放宽发帖门槛';
      tbody.innerHTML = `<tr><td colspan="9" class="muted" style="text-align:center;padding:28px 12px;">${emptyMsg}</td></tr>`;
      mList.innerHTML = `<div class="muted xs" style="text-align:center;padding:28px 12px;">${emptyMsg}</div>`;
      cWall.innerHTML = `<div class="muted xs" style="text-align:center;padding:28px 12px;grid-column:1/-1;">${emptyMsg}</div>`;
    } else {
      const tableRowsHtml = [];
      const mobileCardsHtml = [];
      const wallCardsHtml = [];
      visible.forEach((u, idx) => {
        const displayRk = state.uSort === 'uai' ? u.dynRk : idx + 1;
        const delta = u.rn - u.dynRk;
        const deltaHtml = delta > 0 ? `<span style="color:var(--success)">+${delta}</span>` : delta < 0 ? `<span style="color:var(--error)">${delta}</span>` : `<span class="muted">0</span>`;
        const focusCol = u.topP >= 60 ? 'var(--c1)' : u.topP >= 35 ? 'var(--c3)' : 'var(--muted)';
        const prefDisp = u.topP > 0
          ? `<span style="display:inline-flex;align-items:center;gap:5px;vertical-align:middle;">${renderStreamerAvatarHtml(u.topS, 20)}<span style="font-weight:600;">${esc(u.topS)}</span><span class="mono xs" style="color:${focusCol};">${u.topP}%</span></span>`
          : `<span class="muted">${esc(u.topS)}</span>`;
        const prefDispSm = u.topP > 0
          ? `<span style="display:inline-flex;align-items:center;gap:4px;vertical-align:middle;">${renderStreamerAvatarHtml(u.topS, 17)}<span style="font-weight:600;">${esc(u.topS)}</span><span class="mono xs" style="color:${focusCol};">${u.topP}%</span></span>`
          : `<span class="muted">${esc(u.topS)}</span>`;
        const col = tierColor(u.dyn);
        const selCls = u.uid === state.selectedUid ? 'selected' : '';
        const repTot = u.fl + u.lz;
        const tier = getUserTier(u);
        const tierChip = `<span class="badge" style="padding:1px 6px;font-size:10.5px;color:${tier.color};background:${tier.bg};">${tier.icon} ${tier.label}</span>`;

        tableRowsHtml.push(`
          <tr data-uid="${u.uid}" class="${selCls}">
            <td class="mono"><strong>${displayRk}</strong> <span class="xs">${deltaHtml}</span></td>
            <td>
              <div style="display:flex;align-items:center;gap:7px;">
                ${renderAvatarHtml(u.uid, u.name, 26)}
                <strong>${esc(u.name)}</strong>
                ${u.lvl ? `<span class="muted mono" style="font-size:11px;">Lv.${u.lvl}</span>` : ''}
              </div>
            </td>
            <td>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="mono" style="font-weight:700;color:${col};width:36px;">${u.dyn.toFixed(1)}</span>
                ${tierChip}
              </div>
            </td>
            <td class="num mono">${u.th}</td>
            <td class="num mono">${repTot.toLocaleString()}</td>
            <td class="num mono">${u.tids}</td>
            <td class="num mono">${u.agR.toLocaleString()}</td>
            <td>${prefDisp}</td>
            <td class="muted">${esc(u.pType)} <span style="opacity:0.55;margin-left:4px;">›</span></td>
          </tr>
        `);

        mobileCardsHtml.push(`
          <div class="m-row ${selCls}" data-uid="${u.uid}">
            <div class="m-row-top">
              <div class="m-row-title">
                <span class="m-rk mono">${displayRk}</span>
                ${renderAvatarHtml(u.uid, u.name, 26)}
                <strong class="m-name">${esc(u.name)}</strong>
                ${u.lvl ? `<span class="m-gen mono">Lv.${u.lvl}</span>` : ''}
              </div>
              <div class="m-row-score"><span class="mono m-score-num" style="color:${col}">${u.dyn.toFixed(1)}</span><span class="m-chev">›</span></div>
            </div>
            <div class="bar-track-sm" style="margin:6px 0 7px;"><div class="bar-fill" style="width:${Math.min(100, u.dyn)}%;background:${col}"></div></div>
            <div class="m-metrics">
              <span>发帖 <b class="mono">${u.th}</b></span>
              <span>回复 <b class="mono">${repTot.toLocaleString()}</b></span>
              <span>跨帖 <b class="mono">${u.tids}</b></span>
              <span>获赞 <b class="mono">${u.agR.toLocaleString()}</b></span>
            </div>
            <div class="m-row-foot">
              <span style="display:inline-flex;align-items:center;gap:4px;"><span class="muted">主推</span> ${prefDispSm}</span>
              ${tierChip}
            </div>
          </div>
        `);

        wallCardsHtml.push(`
          <div class="wall-card ${selCls}" data-uid="${u.uid}">
            <div class="between" style="flex-wrap:nowrap;">
              <div class="row" style="gap:7px;flex-wrap:nowrap;min-width:0;">
                ${renderAvatarHtml(u.uid, u.name, 36)}
                <div style="min-width:0;">
                  <div style="font-weight:700;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(u.name)}</div>
                  <div class="xs muted mono">#${displayRk} · Lv.${u.lvl || 0}</div>
                </div>
              </div>
              <div style="text-align:right;flex-shrink:0;">
                <div class="mono" style="font-size:16px;font-weight:700;color:${col};">${u.dyn.toFixed(1)}</div>
              </div>
            </div>
            <div class="between xs">${tierChip}<span class="muted">${esc(u.pType.slice(0, 4))}</span></div>
            <div class="bar-track-sm"><div class="bar-fill" style="width:${Math.min(100, u.dyn)}%;background:${col}"></div></div>
            <div class="xs muted mono">${u.th}帖 · ${repTot}回 · 跨${u.tids}帖 · ${u.agR}赞</div>
            <div class="xs" style="display:flex;align-items:center;gap:4px;"><span class="muted">主推：</span>${prefDispSm}</div>
          </div>
        `);
      });
      tbody.innerHTML = tableRowsHtml.join('');
      mList.innerHTML = mobileCardsHtml.join('');
      cWall.innerHTML = wallCardsHtml.join('');
      playFLIP(tbody, 'tr[data-uid]', 'data-uid', prevUTbody);
      playFLIP(mList, '.m-row[data-uid]', 'data-uid', prevUMobile);
      playFLIP(cWall, '.wall-card[data-uid]', 'data-uid', prevUWall);
    }

    const moreWrap = document.getElementById('user-loadmore-wrap');
    const moreBtn = document.getElementById('user-loadmore-btn');
    const remaining = filtered.length - visible.length;
    if (remaining > 0) {
      moreWrap.classList.remove('hidden');
      moreBtn.textContent = `加载更多 (+100 · 剩余 ${remaining.toLocaleString()} 人)`;
    } else {
      moreWrap.classList.add('hidden');
    }

    const onPickUser = uid => {
      state.selectedUid = uid;
      tbody.querySelectorAll('tr[data-uid]').forEach(tr => tr.classList.toggle('selected', Number(tr.dataset.uid) === uid));
      mList.querySelectorAll('.m-row[data-uid]').forEach(c => c.classList.toggle('selected', Number(c.dataset.uid) === uid));
      cWall.querySelectorAll('.wall-card[data-uid]').forEach(c => c.classList.toggle('selected', Number(c.dataset.uid) === uid));
      const chosen = rows.find(x => x.uid === uid);
      if (chosen) openUserDetailModal(chosen, { pushHistory: false });
    };
    tbody.querySelectorAll('tr[data-uid]').forEach(tr => tr.addEventListener('click', () => onPickUser(Number(tr.dataset.uid))));
    mList.querySelectorAll('.m-row[data-uid]').forEach(card => card.addEventListener('click', () => onPickUser(Number(card.dataset.uid))));
    cWall.querySelectorAll('.wall-card[data-uid]').forEach(card => card.addEventListener('click', () => onPickUser(Number(card.dataset.uid))));
  }

  function openUserDetailModal(u, opts = {}) {
    if (opts.pushHistory && state.detailModal && (state.detailModal.type !== 'user' || state.detailModal.key !== u.uid)) {
      state.detailHistory.push({ ...state.detailModal });
    }
    state.detailModal = { type: 'user', key: u.uid };

    const list = sortFilteredUsers(computeDynamicUsers().filter(matchesUserFilter));
    const pool = list.length ? list : computeDynamicUsers();
    const curIdx = pool.findIndex(x => x.uid === u.uid);
    const hasPrev = curIdx > 0;
    const hasNext = curIdx >= 0 && curIdx + 1 < pool.length;

    const topbar = document.getElementById('detail-modal-topbar');
    const bodyEl = document.getElementById('detail-modal-body');
    const prevScroll = opts.preserveScroll ? bodyEl.scrollTop : 0;

    const tier = getUserTier(u);
    const backBtn = state.detailHistory.length
      ? `<button id="dm-back-btn" class="btn btn-sm" title="返回上一位详情">← 返回</button>`
      : '';

    topbar.innerHTML = `
      <div class="row" style="gap:10px;flex-wrap:nowrap;min-width:0;flex:1;">
        ${backBtn}
        ${renderAvatarHtml(u.uid, u.name, 50)}
        <div style="min-width:0;">
          <div class="row" style="gap:6px;">
            <strong style="font-size:17px;word-break:break-all;">${esc(u.name)}</strong>
            ${u.lvl ? `<span class="badge mono">Lv.${u.lvl}</span>` : ''}
            <span class="badge" style="color:${tier.color};background:${tier.bg};font-weight:600;">${tier.icon} ${tier.label}</span>
          </div>
          <div class="xs muted" style="margin-top:2px;">
            超过 <b class="mono" style="color:var(--fg);">${tier.pctBeat.toFixed(1)}%</b> 吧友 · ${esc(u.role)} · ${esc(u.pType)} ·
            VR-UAI <b class="mono" style="color:${tierColor(u.dyn)};font-size:13.5px;">${u.dyn.toFixed(2)}</b>
            <span class="mono">(#${u.dynRk} · 发言#${u.rn} · UID:${u.uid})</span>
          </div>
        </div>
      </div>
      <div class="row" style="gap:6px;">
        <button id="dm-prev-btn" class="btn btn-sm" ${hasPrev ? '' : 'disabled style="opacity:0.45;cursor:not-allowed;"'} title="上一名 (← 键)">◀ 上一名</button>
        <button id="dm-next-btn" class="btn btn-sm" ${hasNext ? '' : 'disabled style="opacity:0.45;cursor:not-allowed;"'} title="下一名 (→ 键)">下一名 ▶</button>
        <button class="btn btn-sm user-pk-btn">⚔️ 去斗虫</button>
        <button class="btn btn-sm btn-primary user-png-btn">📤 导出完整战报图</button>
        <button id="dm-close-btn" class="btn btn-sm" title="关闭 (ESC)">✕</button>
      </div>
    `;

    const uRadarHtml = renderRadarSVG(u.s, UDIM_NAMES, 'var(--c3)', state.uWeights);
    const prefs = u.prefs || [];
    const prefsHtml = prefs.length
      ? prefs.map((p, i) => `
          <div class="fan-row clickable pref-jump" data-sid="${esc(p.id)}" title="点击直接查看 ${esc(p.id)} 完整详情">
            <div class="between xs">
              <div class="row" style="gap:7px;flex-wrap:nowrap;min-width:0;">
                ${renderStreamerAvatarHtml(p.id, 24)}
                <strong>${esc(p.id)}</strong>
              </div>
              <span class="mono" style="font-weight:700;color:${CHART_COLORS[i % CHART_COLORS.length]};">${p.pct}% <span class="muted" style="font-weight:400;">(${p.sc}分)</span></span>
            </div>
            <div class="bar-track-sm" style="margin:5px 0 3px;"><div class="bar-fill" style="width:${Math.min(100, p.pct)}%;background:${CHART_COLORS[i % CHART_COLORS.length]}"></div></div>
            <div class="xs muted mono" style="font-size:11px;">专帖 ${p.op} · 显提及 ${p.exp} · 隐参与 ${p.imp} · 活跃 ${p.days}天 →</div>
          </div>
        `).join('')
      : `<div class="xs muted">发言未明显聚焦单一主播（以综合吃瓜/公共议题为主）</div>`;

    const hotList = u.hot || [];
    const hotGridHtml = hotList.length
      ? `<div class="bento-two-sub">${hotList.map(h => {
          const url = h.tid ? `https://tieba.baidu.com/p/${h.tid}` : '';
          const titleHtml = url
            ? `<a href="${url}" target="_blank" rel="noopener noreferrer" class="thread-link xs" style="font-weight:500;">${esc(h.t)} <span class="muted" style="font-size:11px;">↗</span></a>`
            : `<div class="xs" style="font-weight:500;">${esc(h.t)}</div>`;
          return `<div class="sub-box">${titleHtml}<div class="xs muted mono" style="margin-top:3px;">${h.d} · ${h.r} 回复 · ${h.v.toLocaleString()} 浏览</div></div>`;
        }).join('')}</div>`
      : `<div class="xs muted">近30天以回帖/楼中楼互动为主，无发起主帖</div>`;
    const medHtml = renderMedianCompareHtml(u);

    bodyEl.innerHTML = `
      <div class="bento-kpi-strip" style="text-align:center;">
        <div class="sub-box"><div class="xs muted">主题发帖</div><div class="mono" style="font-weight:700;font-size:15px;margin-top:2px;">${u.th}</div></div>
        <div class="sub-box"><div class="xs muted">回帖+楼中楼</div><div class="mono" style="font-weight:700;font-size:15px;margin-top:2px;">${(u.fl + u.lz).toLocaleString()}</div></div>
        <div class="sub-box"><div class="xs muted">跨帖广度</div><div class="mono" style="font-weight:700;font-size:15px;margin-top:2px;">${u.tids} 帖</div></div>
        <div class="sub-box"><div class="xs muted">累计获赞</div><div class="mono" style="font-weight:700;font-size:15px;margin-top:2px;">${u.agR.toLocaleString()}</div></div>
        <div class="sub-box"><div class="xs muted">活跃天数</div><div class="mono" style="font-weight:700;font-size:15px;margin-top:2px;">${u.days}/30天</div></div>
        <div class="sub-box"><div class="xs muted">近7日势头</div><div class="mono" style="font-weight:700;font-size:15px;margin-top:2px;">${u.tr7.toFixed(2)}×</div></div>
      </div>

      <div class="bento-grid">
        <!-- Left Column: Radar + Composition + Median Comparison -->
        <div class="stack-md">
          <div class="bento-card">
            <div class="between xs"><span style="font-weight:600;">五维活跃度雷达图（0–100）</span><span class="muted">悬浮节点看权重</span></div>
            ${uRadarHtml}
          </div>

          <div class="bento-card">
            <div class="between xs"><span style="font-weight:600;">发言形态构成（发帖 vs 主楼回复 vs 楼中楼）</span><span class="muted mono">总计 ${u.tot.toLocaleString()}</span></div>
            ${renderCompositionBarHtml([
              { label: '主题帖', val: u.th, color: 'var(--c1)' },
              { label: '主楼回复', val: u.fl, color: 'var(--c3)' },
              { label: '楼中楼', val: u.lz, color: 'var(--c2)' },
            ])}
            <div class="divider stack-sm" style="padding-top:10px;">
              <div class="between xs"><span style="font-weight:600;">与全吧活跃中位数对比</span><span class="muted">竖线 = 中位基准</span></div>
              <div class="sub-box stack-sm">${medHtml}</div>
            </div>
          </div>
        </div>

        <!-- Right Column: Donut + Top 5 Streamer Preferences -->
        <div class="bento-card">
          <div class="between xs"><span style="font-weight:600;">主播讨论偏好分布（Top ${prefs.length}）</span><span class="muted">点击主播直接查看详情</span></div>
          ${renderDonutPrefsSVG(prefs, u.topS, u.topP)}
          <div class="stack-sm">${prefsHtml}</div>
        </div>

        <!-- Full-Width Row: 30-Day Activity Sparkline + 7-Col Calendar Heatmap Side by Side -->
        <div class="bento-card bento-span-2">
          <div class="between xs"><span style="font-weight:600;">30 天活跃轨迹与出勤日历热力图</span><span class="muted mono">近7日势头 ${u.tr7.toFixed(2)}× · 活跃 ${u.days}/30 天</span></div>
          <div class="bento-grid" style="align-items:center;">
            <div class="sub-box">${renderSparklineSVG(u.daily, 'var(--c3)')}</div>
            <div>${renderCalendarHeatmapHtml(u.daily, '124, 58, 237')}</div>
          </div>
        </div>

        <!-- Full-Width Row: Representative Authored Posts in 2 Columns -->
        <div class="bento-card bento-span-2">
          <div class="between xs"><span style="font-weight:600;">近30天代表性发帖（共 ${hotList.length} 条）</span><span class="muted">点击直达贴吧原帖 ↗</span></div>
          ${hotGridHtml}
        </div>
      </div>
    `;

    // Bind Topbar & Body events
    const closeBtn = document.getElementById('dm-close-btn');
    if (closeBtn) closeBtn.addEventListener('click', closeDetailModal);
    const backEl = document.getElementById('dm-back-btn');
    if (backEl) backEl.addEventListener('click', goBackDetailModal);
    const prevEl = document.getElementById('dm-prev-btn');
    if (prevEl && hasPrev) prevEl.addEventListener('click', () => stepDetailModal(-1));
    const nextEl = document.getElementById('dm-next-btn');
    if (nextEl && hasNext) nextEl.addEventListener('click', () => stepDetailModal(1));
    const pkBtn = topbar.querySelector('.user-pk-btn');
    if (pkBtn) pkBtn.addEventListener('click', () => sendToBattleAsA('users', u));
    const pngBtn = topbar.querySelector('.user-png-btn');
    if (pngBtn) pngBtn.addEventListener('click', () => { if (window.VRPng) window.VRPng.exportUserCard(u); });

    bodyEl.querySelectorAll('.pref-jump').forEach(box => {
      box.addEventListener('click', () => jumpToStreamer(box.dataset.sid, true));
    });

    const backdrop = document.getElementById('detail-modal-backdrop');
    backdrop.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    bodyEl.scrollTop = prevScroll;
    if (!opts.skipHashSync) {
      syncRouteHash(`#users/${u.uid}`);
    }
  }

  // ==================== HOT POSTS TAB (爆帖榜) ====================
  function getFilteredHotPosts() {
    const raw = (state.DATA && state.DATA.hot_threads) || [];
    let list = raw.filter(h => {
      if (state.hStreamerFilter && !(h.sids || []).includes(state.hStreamerFilter)) return false;
      if (state.hSearchQuery) {
        const q = state.hSearchQuery.toLowerCase();
        if (!h.t.toLowerCase().includes(q) && !h.aname.toLowerCase().includes(q)) return false;
      }
      return true;
    });
    const k = state.hSort;
    list.sort((a, b) => (b[k] || 0) - (a[k] || 0));
    return list;
  }

  function renderHotPostsTab() {
    if (!state.DATA) return;
    const list = getFilteredHotPosts();
    const wrap = document.getElementById('hotposts-list');
    if (!list.length) {
      wrap.innerHTML = `<div class="muted xs" style="text-align:center;padding:28px;">未找到符合条件的爆帖</div>`;
      return;
    }
    const prevHp = captureFLIP(wrap, '.hotpost-row[data-tid]', 'data-tid');
    const k = state.hSort;
    const maxV = Math.max(...list.map(x => x[k] || 0), 1);
    const metricLabel = { sc: '爆帖分', r: '回复', v: '浏览', ag: '点赞' }[k] || '爆帖分';

    wrap.innerHTML = list.map((h, idx) => {
      const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
      const tags = (h.sids || []).map(sid => `<span class="badge badge-link hp-s-jump" data-sid="${esc(sid)}" style="padding:2px 8px 2px 3px;">${renderStreamerAvatarHtml(sid, 17)}<span>${esc(sid)}</span></span>`).join('');
      const pct = Math.max(4, (100 * (h[k] || 0)) / maxV);
      return `
        <div class="hotpost-row" data-tid="${h.tid}">
          <div class="between" style="align-items:flex-start;flex-wrap:nowrap;">
            <div style="display:flex;align-items:flex-start;gap:8px;min-width:0;flex:1;">
              <span class="mono" style="font-weight:700;min-width:28px;color:${idx < 3 ? 'var(--gold)' : 'var(--muted)'};">${medal}</span>
              <a href="https://tieba.baidu.com/p/${h.tid}" target="_blank" rel="noopener noreferrer" class="thread-link" style="font-weight:600;font-size:13.5px;line-height:1.4;word-break:break-word;">
                ${esc(h.t)} <span class="muted xs">↗</span>
              </a>
            </div>
            <div style="text-align:right;flex-shrink:0;">
              <span class="mono" style="font-weight:700;color:var(--c1);">${Number(h[k] || 0).toLocaleString()}</span>
              <span class="xs muted"> ${metricLabel}</span>
            </div>
          </div>
          <div class="bar-track-sm"><div class="bar-fill" style="width:${pct.toFixed(1)}%;background:${idx === 0 ? 'var(--gold)' : idx < 5 ? 'var(--c1)' : 'var(--c2)'}"></div></div>
          <div class="between xs">
            <div class="row" style="gap:6px;">
              <span class="badge badge-link hp-u-jump" data-uid="${h.aid}" style="padding:2px 8px 2px 3px;">
                ${renderAvatarHtml(h.aid, h.aname, 18)}
                <span>${esc(h.aname)}</span>
                ${h.alvl ? `<span class="muted mono">Lv.${h.alvl}</span>` : ''}
              </span>
              ${tags}
            </div>
            <div class="mono muted">${h.d} · ${h.r.toLocaleString()}回 · ${h.v.toLocaleString()}浏览 · ${h.ag.toLocaleString()}赞</div>
          </div>
        </div>
      `;
    }).join('');

    wrap.querySelectorAll('.hp-u-jump').forEach(el => {
      el.addEventListener('click', () => {
        const uid = Number(el.dataset.uid);
        if (uid) jumpToUser(uid);
      });
    });
    wrap.querySelectorAll('.hp-s-jump').forEach(el => {
      el.addEventListener('click', () => jumpToStreamer(el.dataset.sid));
    });
    playFLIP(wrap, '.hotpost-row[data-tid]', 'data-tid', prevHp);
  }

  // ==================== TRENDS & STRUCTURE ====================
  function renderTrendsTab() {
    if (!state.DATA) return;
    const chipsEl = document.getElementById('trend-chips');
    const top25 = state.DATA.rankings.slice(0, 25);
    chipsEl.innerHTML = top25.map(r => {
      const idx = state.trendSelected.indexOf(r.id);
      const active = idx >= 0;
      const col = active ? CHART_COLORS[idx % CHART_COLORS.length] : '';
      const style = active ? `border-color:${col};color:${col};font-weight:600;background:var(--primary-soft);padding:3px 10px 3px 4px;` : 'padding:3px 10px 3px 4px;';
      return `<button data-tid="${esc(r.id)}" class="btn btn-pill tchip" style="${style}">${renderStreamerAvatarHtml(r.id, 18, active ? col : '')}<span>${esc(r.id)}</span></button>`;
    }).join('');

    chipsEl.querySelectorAll('.tchip').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.tid;
        if (state.trendSelected.includes(id)) {
          if (state.trendSelected.length > 1) state.trendSelected = state.trendSelected.filter(x => x !== id);
        } else {
          if (state.trendSelected.length >= 6) state.trendSelected.shift();
          state.trendSelected.push(id);
        }
        renderTrendsTab();
      });
    });

    const series = state.trendSelected.map(id => state.DATA.rankings.find(x => x.id === id)).filter(Boolean);
    const compact = window.innerWidth <= 640;
    const W = compact ? 400 : 820, H = compact ? 220 : 300;
    const padL = compact ? 34 : 44, padR = compact ? 10 : 16, padT = 16, padB = compact ? 26 : 30;
    const maxY = Math.max(10, ...series.flatMap(s => s.daily));
    const ySteps = 4;
    const labels = state.DATA.window.date_labels;
    const tickIndices = compact ? [0, 6, 12, 18, 24, 29] : [0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 29];
    const fontStyle = compact ? 'style="font-size:10px;"' : '';

    let gridSvg = '';
    for (let g = 0; g <= ySteps; g++) {
      const v = (maxY * g) / ySteps;
      const y = H - padB - (g / ySteps) * (H - padT - padB);
      gridSvg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3,3" />`;
      gridSvg += `<text x="${padL - 5}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" ${fontStyle}>${Math.round(v)}</text>`;
    }
    for (const i of tickIndices) {
      const x = padL + (i / 29) * (W - padL - padR);
      const anc = i === 0 ? 'start' : i === 29 ? 'end' : 'middle';
      gridSvg += `<text x="${x.toFixed(1)}" y="${H - 7}" text-anchor="${anc}" ${fontStyle}>${labels[i]}</text>`;
    }

    const pathsSvg = series.map((s, si) => {
      const col = CHART_COLORS[si % CHART_COLORS.length];
      const pts = s.daily.map((v, i) => [padL + (i / 29) * (W - padL - padR), H - padB - (v / maxY) * (H - padT - padB), v, labels[i]]);
      const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
      const dotR = compact ? 2.3 : 3;
      const dots = pts.map(p => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${dotR}" fill="${col}" />`).join('');
      return `<path d="${d}" fill="none" stroke="${col}" stroke-width="${compact ? 1.9 : 2.2}" stroke-linejoin="round" />${dots}`;
    }).join('');

    const trendWrap = document.getElementById('trend-svg-wrap');
    trendWrap.innerHTML = `
      <svg id="trend-main-svg" viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;touch-action:pan-y;">
        ${gridSvg}
        <line id="trend-crosshair" x1="0" y1="${padT}" x2="0" y2="${H - padB}" stroke="var(--primary)" stroke-width="1.3" stroke-dasharray="4,3" opacity="0" />
        ${pathsSvg}
        <g id="trend-active-dots"></g>
        <rect id="trend-hit-area" x="${padL}" y="${padT}" width="${W - padL - padR}" height="${H - padT - padB}" fill="transparent" style="cursor:crosshair;" />
      </svg>
    `;

    // Interactive Crosshair + Daily Ranking Floating Tooltip
    const hitRect = document.getElementById('trend-hit-area');
    const svgEl = document.getElementById('trend-main-svg');
    const crosshair = document.getElementById('trend-crosshair');
    const activeDotsG = document.getElementById('trend-active-dots');
    const tip = document.getElementById('trend-tooltip');
    const fThreads = state.DATA.corpus.daily_forum_threads;
    const fReplies = state.DATA.corpus.daily_forum_replies;

    const showDayTooltip = (clientX, clientY) => {
      const rect = svgEl.getBoundingClientRect();
      if (!rect.width) return;
      const svgX = ((clientX - rect.left) / rect.width) * W;
      const ratio = Math.max(0, Math.min(1, (svgX - padL) / (W - padL - padR)));
      const dayIdx = Math.round(ratio * 29);
      const snapX = padL + (dayIdx / 29) * (W - padL - padR);

      crosshair.setAttribute('x1', snapX.toFixed(1));
      crosshair.setAttribute('x2', snapX.toFixed(1));
      crosshair.setAttribute('opacity', '0.9');

      activeDotsG.innerHTML = series.map((s, si) => {
        const col = CHART_COLORS[si % CHART_COLORS.length];
        const y = H - padB - (s.daily[dayIdx] / maxY) * (H - padT - padB);
        return `<circle cx="${snapX.toFixed(1)}" cy="${y.toFixed(1)}" r="5.2" fill="${col}" stroke="var(--card)" stroke-width="2" />`;
      }).join('');

      const comparedRanked = series
        .map((s, si) => ({ id: s.id, val: s.daily[dayIdx] || 0, col: CHART_COLORS[si % CHART_COLORS.length] }))
        .sort((a, b) => b.val - a.val);
      const forumTop5 = state.DATA.rankings
        .map(r => ({ id: r.id, val: r.daily[dayIdx] || 0 }))
        .sort((a, b) => b.val - a.val)
        .slice(0, 5);

      tip.innerHTML = `
        <div class="between" style="border-bottom:1px solid var(--border-soft);padding-bottom:5px;margin-bottom:6px;">
          <strong class="mono" style="font-size:13px;">📅 ${labels[dayIdx]}</strong>
          <span class="xs muted mono">${fThreads[dayIdx]}帖 / ${fReplies[dayIdx]}回</span>
        </div>
        <div class="xs muted" style="font-weight:600;margin-bottom:3px;">当前对比当日排名</div>
        <div class="stack-sm" style="gap:3px;">
          ${comparedRanked.map((c, idx) => `
            <div class="between xs">
              <span style="display:inline-flex;align-items:center;gap:5px;">
                <span class="mono muted" style="width:14px;">#${idx + 1}</span>
                <span style="width:8px;height:8px;border-radius:50%;background:${c.col};display:inline-block;"></span>
                ${renderStreamerAvatarHtml(c.id, 17)}
                <strong>${esc(c.id)}</strong>
              </span>
              <span class="mono" style="font-weight:700;">${c.val.toFixed(1)}</span>
            </div>
          `).join('')}
        </div>
        <div class="xs muted" style="font-weight:600;margin-top:7px;padding-top:6px;border-top:1px solid var(--border-soft);margin-bottom:3px;">全吧当日热度 TOP 5</div>
        <div class="stack-sm" style="gap:3px;">
          ${forumTop5.map((c, idx) => `
            <div class="between xs">
              <span style="display:inline-flex;align-items:center;gap:5px;"><span class="mono" style="color:${idx === 0 ? 'var(--gold)' : 'var(--muted)'};font-weight:700;">#${idx + 1}</span>${renderStreamerAvatarHtml(c.id, 16)}<span>${esc(c.id)}</span></span>
              <span class="mono muted">${c.val.toFixed(1)}</span>
            </div>
          `).join('')}
        </div>
      `;
      tip.classList.remove('hidden');
      const pad = 12;
      const tw = tip.offsetWidth || 260;
      const th = tip.offsetHeight || 220;
      let tx = clientX + 16;
      let ty = clientY - 24;
      if (tx + tw > window.innerWidth - pad) tx = Math.max(pad, clientX - tw - 16);
      if (ty + th > window.innerHeight - pad) ty = Math.max(pad, window.innerHeight - th - pad);
      if (ty < pad) ty = pad;
      tip.style.left = tx + 'px';
      tip.style.top = ty + 'px';
    };

    const hideDayTooltip = () => {
      crosshair.setAttribute('opacity', '0');
      activeDotsG.innerHTML = '';
      tip.classList.add('hidden');
    };

    hitRect.addEventListener('mousemove', ev => showDayTooltip(ev.clientX, ev.clientY));
    hitRect.addEventListener('mouseleave', hideDayTooltip);
    hitRect.addEventListener('touchstart', ev => { if (ev.touches[0]) showDayTooltip(ev.touches[0].clientX, ev.touches[0].clientY); }, { passive: true });
    hitRect.addEventListener('touchmove', ev => { if (ev.touches[0]) showDayTooltip(ev.touches[0].clientX, ev.touches[0].clientY); }, { passive: true });

    document.getElementById('trend-legend').innerHTML = series.map((s, si) => `
      <span style="display:inline-flex;align-items:center;gap:6px;">
        ${renderStreamerAvatarHtml(s.id, 22, CHART_COLORS[si % CHART_COLORS.length])}
        <strong>${esc(s.id)}</strong>
        <span class="muted mono">峰日 ${s.pkDay} · DHI ${s.dhi.toFixed(1)}</span>
      </span>
    `).join('');

    const fMax = Math.max(...fThreads, 1);
    const fw = compact ? 400 : 820, fh = compact ? 148 : 150;
    const fL = compact ? 34 : 44, fR = compact ? 10 : 16, fT = 14, fB = 26;
    const slotW = (fw - fL - fR) / 30;
    const bw = Math.max(4, slotW - (compact ? 2.0 : 3.0));
    let fBars = '';
    for (let i = 0; i < 30; i++) {
      const bh = (fThreads[i] / fMax) * (fh - fT - fB);
      const x = fL + i * slotW;
      const y = fh - fB - bh;
      fBars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="var(--c2)" opacity="0.82"><title>${labels[i]}: ${fThreads[i]} 主题帖 / ${state.DATA.corpus.daily_forum_replies[i]} 回复</title></rect>`;
    }
    for (const i of tickIndices) {
      const x = fL + i * slotW + bw / 2;
      const anc = i === 0 ? 'start' : i === 29 ? 'end' : 'middle';
      fBars += `<text x="${x.toFixed(1)}" y="${fh - 6}" text-anchor="${anc}" ${fontStyle}>${labels[i]}</text>`;
    }
    fBars += `<text x="${fL - 5}" y="${fT + 5}" text-anchor="end" ${fontStyle}>${fMax}</text>`;
    fBars += `<text x="${fL - 5}" y="${fh - fB}" text-anchor="end" ${fontStyle}>0</text>`;
    document.getElementById('forum-svg-wrap').innerHTML = `<svg viewBox="0 0 ${fw} ${fh}" style="width:100%;height:auto;display:block;">${fBars}</svg>`;
  }

  function renderStructureTab() {
    if (!state.DATA) return;
    const genEl = document.getElementById('gen-bars');
    genEl.innerHTML = Object.entries(state.DATA.generation_summary).map(([name, g], idx) => {
      const top3Html = g.top_members.slice(0, 3).map(m =>
        `<span class="badge badge-link gen-s-jump" data-sid="${esc(m[0])}" style="padding:1px 7px 1px 2px;font-size:11px;">${renderStreamerAvatarHtml(m[0], 16)}<span>${esc(m[0])}</span><span class="mono muted">${m[1].toFixed(1)}</span></span>`
      ).join('');
      return `
        <div class="stack-sm" style="gap:4px;">
          <div class="between xs">
            <span><strong>${esc(name)}</strong> <span class="muted">(${g.count}人)</span></span>
            <span class="mono muted">主帖 ${g.op_threads} (${g.op_share}%) · 回复 ${g.reply_mentions.toLocaleString()} (${g.reply_share}%)</span>
          </div>
          <div class="bar-track" style="height:8px;"><div class="bar-fill" style="width:${Math.min(100, g.op_share * 2.8)}%;background:${CHART_COLORS[idx % CHART_COLORS.length]}"></div></div>
          <div class="bar-track-sm"><div class="bar-fill" style="opacity:0.65;width:${Math.min(100, g.reply_share * 2.8)}%;background:${CHART_COLORS[(idx + 1) % CHART_COLORS.length]}"></div></div>
          <div class="row xs muted" style="gap:5px;margin-top:2px;"><span>代表：</span>${top3Html}</div>
        </div>
      `;
    }).join('');
    genEl.querySelectorAll('.gen-s-jump').forEach(el => {
      el.addEventListener('click', () => jumpToStreamer(el.dataset.sid));
    });

    const coEl = document.getElementById('co-list');
    const maxCo = Math.max(...state.DATA.co_mention_pairs.map(p => p.count), 1);
    coEl.innerHTML = state.DATA.co_mention_pairs.map((p, idx) => `
      <div style="display:flex;align-items:center;gap:8px;min-width:0;" class="xs">
        <span class="mono muted" style="width:18px;flex-shrink:0;">${idx + 1}</span>
        <span class="avatar-pair">${renderStreamerAvatarHtml(p.a, 20)}${renderStreamerAvatarHtml(p.b, 20)}</span>
        <span style="width:min(126px, 34vw);flex-shrink:0;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
          <span class="co-pair-jump" data-sid="${esc(p.a)}" style="cursor:pointer;">${esc(p.a)}</span> × <span class="co-pair-jump" data-sid="${esc(p.b)}" style="cursor:pointer;">${esc(p.b)}</span>
        </span>
        <div class="bar-track"><div class="bar-fill" style="width:${(100 * p.count / maxCo).toFixed(1)}%;background:var(--c1)"></div></div>
        <span class="mono" style="width:32px;flex-shrink:0;text-align:right;">${p.count}</span>
      </div>
    `).join('');
    coEl.querySelectorAll('.co-pair-jump').forEach(el => {
      el.addEventListener('click', () => jumpToStreamer(el.dataset.sid));
    });

    const extEl = document.getElementById('ext-grid');
    extEl.innerHTML = Object.entries(state.DATA.external_figures).map(([name, v]) => `
      <div class="sub-box">
        <div class="xs" style="font-weight:600;">${esc(name)}</div>
        <div class="xs muted mono" style="margin-top:4px;">主帖 ${v.threads} · 回复提及 ${v.replies} · UV ${v.unique_uids}</div>
      </div>
    `).join('');
  }

  // ==================== SLIDERS & EVENT BINDINGS ====================
  function syncSliders() {
    const sum = state.weights.reduce((a, b) => a + b, 0) || 1;
    document.querySelectorAll('.w-slider').forEach(sl => {
      const i = Number(sl.dataset.widx);
      sl.value = state.weights[i];
      document.getElementById('w-val-' + i).textContent = Math.round(100 * state.weights[i] / sum) + '%';
    });
  }

  function syncUserSliders() {
    const sum = state.uWeights.reduce((a, b) => a + b, 0) || 1;
    document.querySelectorAll('.uw-slider').forEach(sl => {
      const i = Number(sl.dataset.uwidx);
      sl.value = state.uWeights[i];
      document.getElementById('uw-val-' + i).textContent = Math.round(100 * state.uWeights[i] / sum) + '%';
    });
  }

  function initCoreEvents() {
    // Theme init
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const savedTheme = localStorage.getItem('vr-dhi-theme');
    document.documentElement.setAttribute('data-theme', savedTheme || (prefersDark ? 'dark' : 'light'));
    document.getElementById('theme-toggle').addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme');
      const next = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('vr-dhi-theme', next);
      if (state.currentTab === 'fans' && window.VRFans) window.VRFans.render();
    });

    document.querySelectorAll('.tab-btn').forEach(btn => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));

    const shareBtn = document.getElementById('share-link-btn');
    if (shareBtn) {
      shareBtn.addEventListener('click', () => copyShareUrl(shareBtn));
    }

    window.addEventListener('hashchange', () => {
      const curHash = (window.location && window.location.hash) || '';
      if (curHash && curHash === lastSyncedHash) return;
      applyRouteFromLocation();
    });

    // Persistent Battle Pill
    document.getElementById('battle-pill-go').addEventListener('click', () => switchTab('battle'));
    document.getElementById('battle-pill-clear').addEventListener('click', () => {
      state.fighterA = null;
      state.fighterB = null;
      updateBattlePill();
      if (state.currentTab === 'arena' && window.VRArena) window.VRArena.render();
      if (state.currentTab === 'battle' && window.VRBattle) window.VRBattle.render();
    });

    // Streamer sliders & filters
    document.querySelectorAll('.w-slider').forEach(sl => {
      sl.addEventListener('input', () => {
        state.weights[Number(sl.dataset.widx)] = Number(sl.value);
        syncSliders();
        renderLeaderboard();
      });
    });
    document.querySelectorAll('.preset-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.weights = [...state.PRESETS[btn.dataset.preset]];
        document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        syncSliders();
        renderLeaderboard();
      });
    });
    document.getElementById('toggle-sliders').addEventListener('click', () => document.getElementById('sliders-panel').classList.toggle('hidden'));
    document.querySelectorAll('.filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeFilter = btn.dataset.filter;
        document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        renderLeaderboard();
      });
    });
    document.querySelectorAll('.sview-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.sView = btn.dataset.sview;
        document.querySelectorAll('.sview-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        renderLeaderboard();
      });
    });
    document.getElementById('search-input').addEventListener('input', e => {
      state.searchQuery = e.target.value.trim();
      renderLeaderboard();
    });

    // User sliders, sub-rankings, thresholds & filters
    document.querySelectorAll('.uw-slider').forEach(sl => {
      sl.addEventListener('input', () => {
        state.uWeights[Number(sl.dataset.uwidx)] = Number(sl.value);
        state.cachedDynKey = '';
        syncUserSliders();
        renderUsersLeaderboard();
      });
    });
    document.querySelectorAll('.upreset-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.uWeights = [...state.UPRESETS[btn.dataset.upreset]];
        state.cachedDynKey = '';
        document.querySelectorAll('.upreset-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        syncUserSliders();
        renderUsersLeaderboard();
      });
    });
    document.getElementById('toggle-usliders').addEventListener('click', () => document.getElementById('usliders-panel').classList.toggle('hidden'));
    document.querySelectorAll('.usort-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.uSort = btn.dataset.usort;
        state.uDisplayLimit = 100;
        document.querySelectorAll('.usort-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        ensureAllUsersLoaded();
        renderUsersLeaderboard();
      });
    });
    document.querySelectorAll('.uthmin-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.uThMin = Number(btn.dataset.uthmin);
        state.uDisplayLimit = 100;
        document.querySelectorAll('.uthmin-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        ensureAllUsersLoaded();
        renderUsersLeaderboard();
      });
    });
    document.querySelectorAll('.ufilter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.uFilter = btn.dataset.ufilter;
        state.uDisplayLimit = 100;
        document.querySelectorAll('.ufilter-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        ensureAllUsersLoaded();
        renderUsersLeaderboard();
      });
    });
    document.querySelectorAll('.uview-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.uView = btn.dataset.uview;
        document.querySelectorAll('.uview-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        renderUsersLeaderboard();
      });
    });
    document.getElementById('user-streamer-filter').addEventListener('change', e => {
      state.uStreamerFilter = e.target.value;
      state.uDisplayLimit = 100;
      ensureAllUsersLoaded();
      renderUsersLeaderboard();
    });
    document.getElementById('user-search-input').addEventListener('input', e => {
      state.uSearchQuery = e.target.value.trim();
      state.uDisplayLimit = 100;
      ensureAllUsersLoaded();
      renderUsersLeaderboard();
    });
    document.getElementById('user-loadmore-btn').addEventListener('click', () => {
      state.uDisplayLimit += 100;
      renderUsersLeaderboard();
    });
    document.getElementById('user-reset-filters').addEventListener('click', () => {
      state.uFilter = 'all';
      state.uSort = 'uai';
      state.uThMin = 0;
      state.uStreamerFilter = '';
      state.uSearchQuery = '';
      state.uDisplayLimit = 100;
      document.getElementById('user-streamer-filter').value = '';
      document.getElementById('user-search-input').value = '';
      document.querySelectorAll('.ufilter-btn').forEach(b => b.classList.toggle('active', b.dataset.ufilter === 'all'));
      document.querySelectorAll('.usort-btn').forEach(b => b.classList.toggle('active', b.dataset.usort === 'uai'));
      document.querySelectorAll('.uthmin-btn').forEach(b => b.classList.toggle('active', b.dataset.uthmin === '0'));
      renderUsersLeaderboard();
    });

    // Hot Posts filters
    document.querySelectorAll('.hsort-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.hSort = btn.dataset.hsort;
        document.querySelectorAll('.hsort-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        renderHotPostsTab();
      });
    });
    document.getElementById('hotpost-streamer-filter').addEventListener('change', e => {
      state.hStreamerFilter = e.target.value;
      renderHotPostsTab();
    });
    document.getElementById('hotpost-search-input').addEventListener('input', e => {
      state.hSearchQuery = e.target.value.trim();
      renderHotPostsTab();
    });

    // Trends presets
    document.getElementById('trend-preset-top5').addEventListener('click', () => {
      if (!state.DATA) return;
      state.trendSelected = state.DATA.rankings.slice(0, 5).map(r => r.id);
      renderTrendsTab();
    });
    const p29 = document.getElementById('trend-preset-297');
    if (p29) p29.addEventListener('click', () => {
      state.trendSelected = ['池野原', '白石真', '凛凛奈', '灯久'];
      renderTrendsTab();
    });
    document.getElementById('trend-preset-287').addEventListener('click', () => {
      state.trendSelected = ['小松绿', '四时小路', '枝堇', '灯羽啾'];
      renderTrendsTab();
    });
    document.getElementById('trend-preset-277').addEventListener('click', () => {
      state.trendSelected = ['灰泽满', '十六萤', '克罗雅', '莉蔻'];
      renderTrendsTab();
    });
    document.getElementById('trend-preset-surge').addEventListener('click', () => {
      if (!state.DATA) return;
      state.trendSelected = [...state.DATA.rankings].filter(r => r.dhi >= 30).sort((a, b) => b.tr7 - a.tr7).slice(0, 5).map(r => r.id);
      renderTrendsTab();
    });

    // Export ranking buttons
    document.getElementById('export-streamer-rank-btn').addEventListener('click', () => {
      if (window.VRPng) window.VRPng.exportStreamerRank(computeDynamicRows().filter(matchesFilter).slice(0, 20));
    });
    document.getElementById('export-user-rank-btn').addEventListener('click', () => {
      if (window.VRPng) window.VRPng.exportUserRank(sortFilteredUsers(computeDynamicUsers().filter(matchesUserFilter)).slice(0, 20), state.uSort);
    });
    document.getElementById('export-hotposts-btn').addEventListener('click', () => {
      if (window.VRPng) window.VRPng.exportHotPosts(getFilteredHotPosts().slice(0, 15), state.hSort);
    });

    // Unified Detail Modal & PNG Modal close/keyboard bindings
    document.getElementById('detail-modal-backdrop').addEventListener('click', e => { if (e.target === e.currentTarget) closeDetailModal(); });
    document.getElementById('png-modal-close').addEventListener('click', () => document.getElementById('png-modal-backdrop').classList.add('hidden'));
    document.getElementById('png-modal-backdrop').addEventListener('click', e => { if (e.target === e.currentTarget) document.getElementById('png-modal-backdrop').classList.add('hidden'); });
    document.addEventListener('keydown', e => {
      const tag = (e.target && e.target.tagName) || '';
      if (e.key === 'Escape') {
        const pngModal = document.getElementById('png-modal-backdrop');
        const fansMatrixModal = document.getElementById('fans-matrix-backdrop');
        if (pngModal && !pngModal.classList.contains('hidden')) {
          pngModal.classList.add('hidden');
        } else if (fansMatrixModal && !fansMatrixModal.classList.contains('hidden')) {
          if (window.VRFans) window.VRFans.closeMatrix();
        } else {
          closeDetailModal();
        }
      } else if (state.detailModal && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        if (e.key === 'ArrowLeft') { e.preventDefault(); stepDetailModal(-1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); stepDetailModal(1); }
      }
    });

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (state.currentTab === 'trends' && state.DATA) renderTrendsTab();
        if (state.currentTab === 'arena' && window.VRArena) window.VRArena.render();
        if (state.currentTab === 'fans' && window.VRFans && window.VRFans.onResize) window.VRFans.onResize();
      }, 160);
    });
  }

  async function boot() {
    initCoreEvents();
    const banner = document.getElementById('status-banner');
    try {
      const resp = await fetch('./data.json?v=' + Date.now(), { cache: 'no-store' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      state.DATA = await resp.json();
      state.selectedId = state.DATA.rankings[0] ? state.DATA.rankings[0].id : '';
      state.selectedUid = (state.DATA.active_users && state.DATA.active_users[0]) ? state.DATA.active_users[0].uid : 0;
      state.trendSelected = state.DATA.rankings.slice(0, 5).map(r => r.id);
      if (window.innerWidth <= 640) {
        document.getElementById('sliders-panel').classList.add('hidden');
      }
      hydrateHeaderAndKpis();
      syncSliders();
      syncUserSliders();
      renderLeaderboard();
      banner.classList.add('hidden');
      document.getElementById('app-root').classList.remove('hidden');
      // Immediately fetch real-time Bilibili streamer avatars, and prefetch Tieba user avatars shortly after first paint
      ensureStreamerAvatarsLoaded();
      setTimeout(() => { ensureAvatarsLoaded(); }, 350);
      if (window.VRArena) window.VRArena.init();
      if (window.VRBattle) window.VRBattle.init();
      if (window.VRVisuals) window.VRVisuals.init();
      if (window.VRFans) window.VRFans.init();
      await applyRouteFromLocation({ isInitial: true });
    } catch (err) {
      banner.style.color = 'var(--error)';
      banner.textContent = '数据文件 data.json 加载失败：' + err.message + '（请通过线上网址或本地静态服务器访问）';
    }
  }

  document.addEventListener('DOMContentLoaded', boot);

  return {
    CHART_COLORS,
    HEX_COLORS,
    DIM_NAMES,
    UDIM_NAMES,
    state,
    esc,
    tierColor,
    hashColor,
    getAvatarDataUrl,
    renderAvatarHtml,
    getStreamerAvatarDataUrl,
    getStreamerAvatarImg,
    renderStreamerAvatarHtml,
    getUserTier,
    getUserPool,
    computeDynamicRows,
    computeDynamicUsers,
    ensureAllUsersLoaded,
    ensureAvatarsLoaded,
    ensureStreamerAvatarsLoaded,
    switchTab,
    syncRouteHash,
    copyShareUrl,
    applyRouteFromLocation,
    jumpToUser,
    jumpToStreamer,
    openDetailModal: jumpToStreamer,
    setBattleFighter,
    sendToBattleAsA,
    updateBattlePill,
    renderRadarSVG,
  };
})();
