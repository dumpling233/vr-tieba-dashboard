// Fans Constellation & 5x5 Medal Overlap Matrix (Obsidian 2D Force-Directed Graph + Editorial 5x5 Matrix Board + Trends)
window.VRFans = (function () {
  const WIN_LABELS = { '7d': '近7天', '30d': '近30天', '90d': '近90天', 'all': '全量累计' };
  const WIN_HERO_DESC = { '7d': '滚动7天观察', '30d': '滚动30天观察', '90d': '滚动90天观察', 'all': '全量累计观察' };
  const TIER_LABELS = { all: '全量亮牌', casual: '1–10级轻度', mid: '11–20级中坚', core: '21+核心粉', guard: '大航海' };
  const BIN_LABELS = ['1–10 级', '11–20 级', '21–30 级', '31–40 级', '41+ 级'];
  const MATRIX_BIN_LABELS = ['1-10 级', '11-20 级', '21-30 级', '31-40 级', '41+ 级'];
  const MATRIX_BIN_DOTS = ['#7aa2c8', '#e56b82', '#38a3d1', '#4c6ef5', '#8b5cf6'];
  const METRIC_TITLES = {
    lift: '贝叶斯平滑倍率（去偏置浓度）',
    delta_pp: '高出基准的百分点',
    overlap: '实际重合人数',
  };
  const DEFAULT_MATRIX_RUID = 1298779265; // 灰泽满
  const BIN_SHORT = ['1-10', '11-20', '21-30', '31-40', '41+'];
  const BIN_COLORS = ['#64748b', '#0891b2', '#2563eb', '#7c3aed', '#d97706'];
  const DEFAULT_GROUP_COLORS = {
    '29': '#db2777',
    '28': '#0891b2',
    '27': '#2563eb',
    '24-26': '#059669',
    '20-23': '#7c3aed',
    '17-19': '#d97706',
    old: '#e11d48',
    link: '#6366f1',
  };

  // ==================== DATA & VIEW STATE ====================
  let initialized = false;
  let manifest = null;
  let manifestStatus = 'idle'; // idle | loading | ready | error
  let manifestPromise = null;
  let trendsData = null;
  let trendsPromise = null;
  const graphCache = new Map(); // `${win}_${tier}` -> graph JSON
  const matrixCache = new Map(); // `${win}/${ruid}` -> matrix JSON
  const streamerByRuid = new Map();
  const groupById = new Map();

  let subView = 'graph'; // graph | matrix | trends | method
  let curWin = '30d';
  let curTier = 'all';
  let curGraph = null;
  let densityVal = 35; // 0..34 tighter backbone, 35 exact backbone, 36..100 backbone + extra gated edges
  let anchorSort = 'lift'; // lift | excess
  let anchorExpanded = false;

  // Trends & Leaderboard state
  let trendMetric = 'lit'; // lit | guard | core
  let trendSelectedRuids = [];
  let lbSort = 'lit'; // lit | guard | core | cross
  let lbGroup = '';
  let lbSearch = '';

  // Dedicated 5x5 Editorial Matrix Board & Modal state
  let matrixReqSeq = 0;
  const matrixState = {
    open: false, // modal fallback flag
    ruid: null,
    win: '30d',
    sortMode: 'lift', // lift | delta_pp | overlap
    selectedCell: null, // "r_c"
    history: [], // [{ ruid, win, name }]
    returnSubView: null, // 'graph' | 'trends' | null
    data: null,
    graphData: null, // `graphs/${win}_all.json` for hero stats & streamer ordering
    loading: false,
    error: '',
  };

  // Obsidian 2D Force-Directed Graph state
  let nodes = [];
  let allEdges = [];
  let visibleEdges = [];
  let maxWeight = 1.0;
  let camX = 0, camY = 0, camZoom = 1.0;
  let camTargetX = 0, camTargetY = 0, camTargetZoom = 1.0;
  let camAnimating = false;
  let simAlpha = 1.0;
  let hoveredIdx = -1;
  let selectedIdx = -1;
  let draggedNodeIdx = -1;
  let panning = false;
  let ptrStartX = 0, ptrStartY = 0;
  let camStartX = 0, camStartY = 0;
  let ptrMoved = 0;
  let lastClickTime = 0;
  let lastClickIdx = -1;
  let animId = 0;
  let graphEventsBound = false;

  // ==================== HELPERS ====================
  function esc(s) {
    return window.VRApp ? window.VRApp.esc(s) : String(s == null ? '' : s);
  }

  function groupColor(gid) {
    const g = groupById.get(gid);
    return (g && g.color) || DEFAULT_GROUP_COLORS[gid] || '#64748b';
  }

  function groupLabel(gid) {
    const g = groupById.get(gid);
    return (g && g.label) || gid || '其他';
  }

  function cacheVer() {
    return encodeURIComponent((manifest && manifest.updated_at) || Date.now());
  }

  function hasTiebaProfile(name) {
    const A = window.VRApp;
    if (!A || !A.state.DATA || !A.state.DATA.rankings) return false;
    return A.state.DATA.rankings.some(r => r.id === name);
  }

  function renderLevelDistBar(dist, compact) {
    const arr = Array.isArray(dist) && dist.length === 5 ? dist.map(v => Number(v) || 0) : [0, 0, 0, 0, 0];
    const tot = arr.reduce((a, b) => a + b, 0) || 1;
    const segs = arr.map((v, i) => {
      const pct = (100 * v) / tot;
      if (pct <= 0.2) return '';
      return `<div class="stack-bar-seg" style="width:${pct.toFixed(1)}%;background:${BIN_COLORS[i]};" title="${BIN_LABELS[i]}: ${v.toLocaleString()} 人 (${pct.toFixed(1)}%)"></div>`;
    }).join('');
    if (compact) {
      return `<div class="stack-bar-track" style="height:8px;" title="${arr.map((v, i) => `${BIN_SHORT[i]}级: ${v.toLocaleString()}`).join(' | ')}">${segs}</div>`;
    }
    const leg = arr.map((v, i) => {
      const pct = tot > 0 ? Math.round((100 * v) / tot) : 0;
      return `<span><b style="color:${BIN_COLORS[i]};">●</b> ${BIN_SHORT[i]} <span class="mono" style="color:var(--fg);">${v.toLocaleString()}</span><span class="muted">(${pct}%)</span></span>`;
    }).join('');
    return `
      <div class="stack-sm" style="gap:5px;">
        <div class="stack-bar-track" style="height:9px;">${segs}</div>
        <div class="fans-tier-legend">${leg}</div>
      </div>
    `;
  }

  // ==================== DATA LOADERS ====================
  async function loadManifest(force) {
    if (manifest && !force) return manifest;
    if (manifestPromise && !force) return manifestPromise;
    manifestStatus = 'loading';
    renderStatusBanner();
    manifestPromise = fetch('./fans_data/manifest.json?v=' + Date.now(), { cache: 'no-store' })
      .then(r => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(data => {
        manifest = data;
        manifestStatus = 'ready';
        streamerByRuid.clear();
        groupById.clear();
        (manifest.groups || []).forEach(g => groupById.set(g.id, g));
        (manifest.streamers || []).forEach(s => streamerByRuid.set(Number(s.ruid), s));
        // Ensure selected window/tier is supported by manifest
        if (Array.isArray(manifest.windows) && manifest.windows.length && !manifest.windows.includes(curWin)) {
          curWin = manifest.windows.includes('30d') ? '30d' : manifest.windows[0];
        }
        if (Array.isArray(manifest.tiers) && manifest.tiers.length && !manifest.tiers.includes(curTier)) {
          curTier = manifest.tiers[0];
        }
        document.querySelectorAll('.fans-win-btn').forEach(b => b.classList.toggle('active', b.dataset.fwin === curWin));
        document.querySelectorAll('.fans-tier-btn').forEach(b => b.classList.toggle('active', b.dataset.ftier === curTier));
        populateGroupSelect();
        renderStatusBanner();
        return manifest;
      })
      .catch(err => {
        manifestStatus = 'error';
        manifestPromise = null;
        renderStatusBanner(err && err.message);
        return null;
      });
    return manifestPromise;
  }

  async function loadGraph(win, tier) {
    const key = `${win}_${tier}`;
    if (graphCache.has(key)) return graphCache.get(key);
    try {
      const resp = await fetch(`./fans_data/graphs/${encodeURIComponent(win)}_${encodeURIComponent(tier)}.json?v=${cacheVer()}`, { cache: 'no-store' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const data = await resp.json();
      graphCache.set(key, data);
      return data;
    } catch (_) {
      return null;
    }
  }

  async function loadTrends() {
    if (trendsData) return trendsData;
    if (trendsPromise) return trendsPromise;
    trendsPromise = fetch(`./fans_data/trends.json?v=${cacheVer()}`, { cache: 'no-store' })
      .then(r => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(data => {
        trendsData = data;
        initDefaultTrendSelection();
        return trendsData;
      })
      .catch(() => {
        trendsPromise = null;
        return null;
      });
    return trendsPromise;
  }

  async function loadMatrix(win, ruid) {
    const key = `${win}/${ruid}`;
    if (matrixCache.has(key)) return matrixCache.get(key);
    const resp = await fetch(`./fans_data/matrices/${encodeURIComponent(win)}/${encodeURIComponent(ruid)}.json?v=${cacheVer()}`, { cache: 'no-store' });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const data = await resp.json();
    matrixCache.set(key, data);
    return data;
  }

  // ==================== STATUS BANNER & KPI STRIP ====================
  function renderStatusBanner(errMsg) {
    const banner = document.getElementById('fans-status-banner');
    const content = document.getElementById('fans-content');
    if (!banner || !content) return;
    if (manifestStatus === 'ready') {
      banner.classList.add('hidden');
      content.classList.remove('hidden');
      return;
    }
    banner.classList.remove('hidden');
    content.classList.add('hidden');
    if (manifestStatus === 'error') {
      banner.innerHTML = `
        <div style="font-size:26px;">🌌</div>
        <div class="sm" style="font-weight:700;">粉丝团星图数据尚未就绪</div>
        <div class="xs muted" style="max-width:460px;">
          未能读取 <code>fans_data/manifest.json</code>（${esc(errMsg || '暂无数据')}）。
          首次定时采集任务跑完并推送聚合 JSON 后，此模块将自动展示全员粉丝团关系星图、趋势榜与 5×5 勋章重合矩阵。
        </div>
        <button class="btn btn-sm btn-primary" data-fans-retry="1">🔄 重新加载</button>
      `;
      const retryBtn = banner.querySelector('[data-fans-retry]');
      if (retryBtn) {
        retryBtn.addEventListener('click', () => {
          manifest = null;
          manifestPromise = null;
          render();
        });
      }
    } else {
      banner.innerHTML = `
        <div class="sm" style="font-weight:600;">正在加载粉丝团星图数据…</div>
        <div class="xs muted">按需拉取 B 站直播粉丝团亮牌重合度聚合数据（零明文观众 UID）</div>
      `;
    }
  }

  function hydrateKpis() {
    if (!manifest) return;
    const meta = (curGraph && curGraph.meta) || {};
    const rawNodes = (curGraph && curGraph.nodes) || [];
    const activeNodes = rawNodes.filter(n => (Number(n.lit_users) || 0) > 0);
    const totalStreamers = meta.streamer_count || rawNodes.length || (manifest.streamers || []).length;
    const uniqueUsers = Number(meta.unique_users) || 0;
    const crossUsers = Number(meta.cross_room_users) || 0;
    const crossRatio = Number(meta.cross_room_ratio) || 0;
    const actualDays = manifest.actual_days || meta.actual_days || 1;
    const latestDate = manifest.latest_date || (meta.date_range && meta.date_range[1]) || '-';

    document.getElementById('fans-kpi-streamers').textContent = `${totalStreamers} 位`;
    document.getElementById('fans-kpi-streamers-sub').textContent = `当前层级有亮牌 ${activeNodes.length} 位`;

    document.getElementById('fans-kpi-users').textContent = uniqueUsers.toLocaleString();
    document.getElementById('fans-kpi-users-sub').textContent = `${WIN_LABELS[curWin] || curWin} · ${TIER_LABELS[curTier] || curTier}`;

    document.getElementById('fans-kpi-cross').textContent = `${(crossRatio * 100).toFixed(1)}%`;
    document.getElementById('fans-kpi-cross-sub').textContent = `跨 ≥2 间直播间 ${crossUsers.toLocaleString()} 人`;

    document.getElementById('fans-kpi-days').textContent = `${actualDays} 天`;
    const dr = meta.date_range && meta.date_range.length === 2 ? `${meta.date_range[0]} ~ ${meta.date_range[1]}` : latestDate;
    document.getElementById('fans-kpi-days-sub').textContent = dr;

    document.getElementById('fans-kpi-date').textContent = latestDate;
    document.getElementById('fans-kpi-date-sub').textContent = manifest.updated_at ? `更新于 ${manifest.updated_at}` : '每日定时自动同步';

    const winMeta = document.getElementById('fans-window-meta');
    if (winMeta) {
      winMeta.textContent = `窗口 ${WIN_LABELS[curWin] || curWin} · 实际 ${meta.actual_days || actualDays} 天 · ${TIER_LABELS[curTier] || curTier}`;
    }
  }

  function populateGroupSelect() {
    const sel = document.getElementById('fans-lb-group');
    if (!sel || !manifest) return;
    const groups = manifest.groups || [];
    sel.innerHTML = '<option value="">全部分组</option>' +
      groups.map(g => `<option value="${esc(g.id)}">${esc(g.label)}</option>`).join('');
  }

  // ==================== GRAPH MODEL & DENSITY FILTERING ====================
  function buildGraphModel(graphData) {
    curGraph = graphData;
    const rawNodes = (graphData && graphData.nodes) || [];
    const activeRaw = rawNodes.filter(n => (Number(n.lit_users) || 0) > 0);
    const list = activeRaw.length ? activeRaw : rawNodes;

    // Sort by lit_users descending so top streamers have stable indices (0..N-1)
    const sorted = [...list].sort((a, b) => (Number(b.lit_users) || 0) - (Number(a.lit_users) || 0));
    const maxSqrt = Math.max(...sorted.map(n => Math.sqrt(Number(n.lit_users) || 1)), 1);
    const ruidToIdx = new Map();
    const prevSelectedRuid = (selectedIdx >= 0 && nodes[selectedIdx]) ? nodes[selectedIdx].ruid : null;

    // Keep previous node positions if switching density/window smoothly
    const prevPos = new Map(nodes.map(n => [n.ruid, { x: n.x, y: n.y }]));
    const N = sorted.length;

    nodes = sorted.map((n, i) => {
      const ruid = Number(n.ruid);
      ruidToIdx.set(ruid, i);
      const old = prevPos.get(ruid);
      const ang = (i / Math.max(N, 1)) * Math.PI * 2 + (i % 5) * 0.27;
      const rad = 60 + Math.sqrt((i + 1) / Math.max(N, 1)) * 220;
      const lit = Number(n.lit_users) || 0;
      const sMeta = streamerByRuid.get(ruid) || {};
      return {
        ruid,
        name: n.name || sMeta.name || String(ruid),
        en: sMeta.en || '',
        gen: n.gen || sMeta.gen || '',
        group: n.group || sMeta.group || '',
        medal_name: n.medal_name || sMeta.medal_name || '',
        lit_users: lit,
        guard_users: Number(n.guard_users) || 0,
        cross_users: Number(n.cross_users) || 0,
        cross_ratio: Number(n.cross_ratio) || 0,
        level_dist: Array.isArray(n.level_dist) ? n.level_dist : [0, 0, 0, 0, 0],
        degree_default: Number(n.degree_default) || 0,
        rank: i + 1,
        color: groupColor(n.group || sMeta.group || ''),
        r: 8.5 + (Math.sqrt(lit) / maxSqrt) * 18.5,
        x: old ? old.x : Math.cos(ang) * rad,
        y: old ? old.y : Math.sin(ang) * rad,
        vx: 0,
        vy: 0,
        alphaVis: 1.0,
        allNeighbors: [],
        visNeighbors: [],
      };
    });

    allEdges = [];
    for (const e of ((graphData && graphData.edges) || [])) {
      const ia = ruidToIdx.get(Number(e.source));
      const ib = ruidToIdx.get(Number(e.target));
      if (ia == null || ib == null || ia === ib) continue;
      const edgeObj = {
        a: ia,
        b: ib,
        source: Number(e.source),
        target: Number(e.target),
        overlap: Number(e.overlap) || 0,
        weight: Math.max(0.01, Number(e.weight) || 0.01),
        lift_smooth: Number(e.lift_smooth) || 1.0,
        lift_ab: Number(e.lift_ab) || Number(e.lift_smooth) || 1.0,
        lift_ba: Number(e.lift_ba) || Number(e.lift_smooth) || 1.0,
        lift_lower: Number(e.lift_lower) || 1.0,
        g_score: Number(e.g_score) || 0,
        delta_pp_ab: Number(e.delta_pp_ab) || 0,
        delta_pp_ba: Number(e.delta_pp_ba) || 0,
        excess_cnt_ab: Number(e.excess_cnt_ab) || 0,
        excess_cnt_ba: Number(e.excess_cnt_ba) || 0,
        is_default_backbone: Boolean(e.is_default_backbone),
        alphaVis: 1.0,
      };
      allEdges.push(edgeObj);
      nodes[ia].allNeighbors.push({
        idx: ib,
        ruid: nodes[ib].ruid,
        name: nodes[ib].name,
        gen: nodes[ib].gen,
        color: nodes[ib].color,
        overlap: edgeObj.overlap,
        weight: edgeObj.weight,
        lift_smooth: edgeObj.lift_smooth,
        lift_dir: edgeObj.lift_ab,
        lift_lower: edgeObj.lift_lower,
        g_score: edgeObj.g_score,
        delta_pp: edgeObj.delta_pp_ab,
        excess_cnt: edgeObj.excess_cnt_ab,
        is_default_backbone: edgeObj.is_default_backbone,
      });
      nodes[ib].allNeighbors.push({
        idx: ia,
        ruid: nodes[ia].ruid,
        name: nodes[ia].name,
        gen: nodes[ia].gen,
        color: nodes[ia].color,
        overlap: edgeObj.overlap,
        weight: edgeObj.weight,
        lift_smooth: edgeObj.lift_smooth,
        lift_dir: edgeObj.lift_ba,
        lift_lower: edgeObj.lift_lower,
        g_score: edgeObj.g_score,
        delta_pp: edgeObj.delta_pp_ba,
        excess_cnt: edgeObj.excess_cnt_ba,
        is_default_backbone: edgeObj.is_default_backbone,
      });
    }

    maxWeight = Math.max(...allEdges.map(e => e.weight), 0.5);
    applyEdgeDensity(false);

    // Pre-settle physics so graph opens cleanly
    simAlpha = 1.0;
    const ticks = prevPos.size > 0 ? 45 : 115;
    for (let k = 0; k < ticks; k++) stepPhysics();
    simAlpha = 0.20;

    if (prevSelectedRuid != null && ruidToIdx.has(prevSelectedRuid)) {
      selectedIdx = ruidToIdx.get(prevSelectedRuid);
    } else {
      selectedIdx = -1;
    }
    if (prevPos.size === 0) fitCamera(false);

    renderGraphLegend();
    renderAnchorPanel();
    hydrateKpis();
  }

  function applyEdgeDensity(reheat) {
    const backbone = allEdges.filter(e => e.is_default_backbone).sort((x, y) => y.weight - x.weight);
    const extras = allEdges.filter(e => !e.is_default_backbone).sort((x, y) => y.weight - x.weight);
    let labelTxt = '默认骨干';

    if (densityVal < 35) {
      const frac = 0.20 + (densityVal / 35) * 0.80;
      const keep = Math.max(backbone.length > 0 ? 1 : 0, Math.round(backbone.length * frac));
      visibleEdges = backbone.slice(0, keep);
      labelTxt = `精简骨干 (${Math.round(frac * 100)}%)`;
    } else if (densityVal === 35) {
      visibleEdges = backbone.length ? backbone : extras.slice(0, Math.min(extras.length, nodes.length * 4));
      labelTxt = '默认骨干 (Top 8/人)';
    } else {
      const frac = (densityVal - 35) / 65;
      const extraKeep = Math.round(extras.length * frac);
      visibleEdges = backbone.concat(extras.slice(0, extraKeep));
      labelTxt = densityVal >= 100 ? '全部显著边' : `骨干 +${extraKeep} 条`;
    }

    nodes.forEach(nd => { nd.visNeighbors = []; });
    for (const e of visibleEdges) {
      nodes[e.a].visNeighbors.push(e.b);
      nodes[e.b].visNeighbors.push(e.a);
    }

    const lblEl = document.getElementById('fans-density-label');
    if (lblEl) lblEl.textContent = labelTxt;
    const cntEl = document.getElementById('fans-edge-count');
    if (cntEl) cntEl.textContent = `显示 ${visibleEdges.length} / ${allEdges.length} 条显著边`;

    if (reheat) {
      simAlpha = Math.max(simAlpha, 0.30);
    }
  }

  function fitCamera(animate) {
    const stage = document.getElementById('fans-graph-stage');
    if (!nodes.length || !stage) {
      camX = 0; camY = 0; camZoom = 1.0; camAnimating = false;
      return;
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const nd of nodes) {
      minX = Math.min(minX, nd.x - nd.r - 14);
      maxX = Math.max(maxX, nd.x + nd.r + 14);
      minY = Math.min(minY, nd.y - nd.r - 22);
      maxY = Math.max(maxY, nd.y + nd.r + 22);
    }
    const W = stage.clientWidth || 720;
    const H = stage.clientHeight || 540;
    const spanX = Math.max(120, maxX - minX);
    const spanY = Math.max(120, maxY - minY);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const z = Math.max(0.42, Math.min(1.65, Math.min((W - 60) / spanX, (H - 60) / spanY)));

    if (animate) {
      camTargetX = cx;
      camTargetY = cy;
      camTargetZoom = z;
      camAnimating = true;
    } else {
      camX = cx; camY = cy; camZoom = z;
      camTargetX = cx; camTargetY = cy; camTargetZoom = z;
      camAnimating = false;
    }
  }

  function focusNodeSmooth(idx) {
    if (idx < 0 || !nodes[idx]) return;
    selectedIdx = idx;
    anchorExpanded = false;
    camTargetX = nodes[idx].x;
    camTargetY = nodes[idx].y;
    camTargetZoom = Math.max(camZoom, 1.35);
    camAnimating = true;
    renderAnchorPanel();
    syncFansRouteHash();
  }

  // ==================== FORCE PHYSICS & CANVAS 2D RENDERER ====================
  function stepPhysics() {
    const N = nodes.length;
    if (!N) return;
    if (simAlpha < 0.007 && draggedNodeIdx < 0) return;

    const repK = N > 60 ? 5400 : 7200;
    const centerK = 0.015;
    const linkBaseDist = N > 60 ? 156 : 138;

    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        const dx = nodes[i].x - nodes[j].x;
        const dy = nodes[i].y - nodes[j].y;
        const dist2 = dx * dx + dy * dy + 24;
        const dist = Math.sqrt(dist2);
        const minDist = nodes[i].r + nodes[j].r + 22;
        let f = (repK / dist2) * simAlpha;
        if (dist < minDist) f += (minDist - dist) * 0.24;
        const fx = (dx / dist) * f;
        const fy = (dy / dist) * f;
        if (i !== draggedNodeIdx) { nodes[i].vx += fx; nodes[i].vy += fy; }
        if (j !== draggedNodeIdx) { nodes[j].vx -= fx; nodes[j].vy -= fy; }
      }
    }

    for (const e of visibleEdges) {
      const na = nodes[e.a], nb = nodes[e.b];
      const dx = nb.x - na.x;
      const dy = nb.y - na.y;
      const dist = Math.hypot(dx, dy) || 1;
      const normW = Math.min(1, e.weight / maxWeight);
      const ideal = linkBaseDist - normW * 64;
      const springK = (0.010 + normW * 0.045) * Math.max(simAlpha, draggedNodeIdx >= 0 ? 0.42 : 0);
      const disp = dist - ideal;
      const fx = (dx / dist) * disp * springK;
      const fy = (dy / dist) * disp * springK;
      if (e.a !== draggedNodeIdx) { na.vx += fx; na.vy += fy; }
      if (e.b !== draggedNodeIdx) { nb.vx -= fx; nb.vy -= fy; }
    }

    for (let i = 0; i < N; i++) {
      if (i === draggedNodeIdx) {
        nodes[i].vx = 0;
        nodes[i].vy = 0;
        continue;
      }
      nodes[i].vx -= nodes[i].x * centerK * simAlpha;
      nodes[i].vy -= nodes[i].y * centerK * simAlpha;
      nodes[i].vx *= 0.82;
      nodes[i].vy *= 0.82;
      nodes[i].x += Math.max(-18, Math.min(18, nodes[i].vx));
      nodes[i].y += Math.max(-18, Math.min(18, nodes[i].vy));
    }

    if (draggedNodeIdx >= 0) {
      simAlpha = Math.max(simAlpha, 0.36);
    } else {
      simAlpha *= 0.985;
    }
  }

  function worldToScreen(wx, wy, W, H) {
    return [W / 2 + (wx - camX) * camZoom, H / 2 + (wy - camY) * camZoom];
  }

  function screenToWorld(sx, sy, W, H) {
    return [(sx - W / 2) / camZoom + camX, (sy - H / 2) / camZoom + camY];
  }

  function drawGraphFrame() {
    const A = window.VRApp;
    const canvas = document.getElementById('fans-graph-canvas');
    const stage = document.getElementById('fans-graph-stage');
    if (!canvas || !stage || !A) {
      animId = 0;
      return;
    }
    if (A.state.currentTab !== 'fans' || subView !== 'graph') {
      animId = 0;
      return;
    }

    stepPhysics();

    // Smooth camera animation when locating a streamer
    if (camAnimating) {
      camX += (camTargetX - camX) * 0.16;
      camY += (camTargetY - camY) * 0.16;
      camZoom += (camTargetZoom - camZoom) * 0.16;
      if (Math.abs(camTargetX - camX) < 0.4 && Math.abs(camTargetY - camY) < 0.4 && Math.abs(camTargetZoom - camZoom) < 0.004) {
        camX = camTargetX;
        camY = camTargetY;
        camZoom = camTargetZoom;
        camAnimating = false;
      }
    }

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = stage.clientWidth || 680;
    const H = stage.clientHeight || 540;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

    // Obsidian dot-grid backdrop
    ctx.fillStyle = isDark ? '#0e1422' : '#f8fafc';
    ctx.fillRect(0, 0, W, H);
    const gridStep = 34 * camZoom;
    if (gridStep >= 12) {
      const offX = ((W / 2 - camX * camZoom) % gridStep + gridStep) % gridStep;
      const offY = ((H / 2 - camY * camZoom) % gridStep + gridStep) % gridStep;
      ctx.fillStyle = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.14)';
      for (let gx = offX; gx < W; gx += gridStep) {
        for (let gy = offY; gy < H; gy += gridStep) {
          ctx.fillRect(gx - 0.75, gy - 0.75, 1.5, 1.5);
        }
      }
    }

    if (!nodes.length) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '600 13px -apple-system, "PingFang SC", sans-serif';
      ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
      ctx.fillText('当前层级暂无符合条件的粉丝团节点', W / 2, H / 2);
      animId = requestAnimationFrame(drawGraphFrame);
      return;
    }

    const focusIdx = draggedNodeIdx >= 0 ? draggedNodeIdx : (hoveredIdx >= 0 ? hoveredIdx : selectedIdx);
    const focusSet = new Set();
    if (focusIdx >= 0 && nodes[focusIdx]) {
      focusSet.add(focusIdx);
      nodes[focusIdx].visNeighbors.forEach(ni => focusSet.add(ni));
    }

    for (let i = 0; i < nodes.length; i++) {
      const targetA = focusIdx < 0 ? 1.0 : (focusSet.has(i) ? 1.0 : 0.11);
      nodes[i].alphaVis += (targetA - nodes[i].alphaVis) * 0.22;
    }

    // Draw weighted edges
    const labelEdges = [];
    for (const e of visibleEdges) {
      const isFocusEdge = focusIdx >= 0 && (e.a === focusIdx || e.b === focusIdx);
      const targetEA = focusIdx < 0 ? 1.0 : (isFocusEdge ? 1.0 : 0.045);
      e.alphaVis += (targetEA - e.alphaVis) * 0.22;

      const na = nodes[e.a], nb = nodes[e.b];
      const [ax, ay] = worldToScreen(na.x, na.y, W, H);
      const [bx, by] = worldToScreen(nb.x, nb.y, W, H);
      const normW = Math.min(1, e.weight / maxWeight);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      if (isFocusEdge) {
        ctx.strokeStyle = isDark
          ? `rgba(96, 165, 250, ${(0.48 + 0.50 * normW).toFixed(2)})`
          : `rgba(37, 99, 235, ${(0.44 + 0.52 * normW).toFixed(2)})`;
        ctx.lineWidth = (1.2 + normW * 3.8) * Math.min(1.45, Math.sqrt(camZoom));
        labelEdges.push({ e, ax, ay, bx, by, normW });
      } else {
        const baseA = (0.10 + 0.38 * normW) * e.alphaVis;
        ctx.strokeStyle = isDark
          ? `rgba(148, 163, 184, ${baseA.toFixed(3)})`
          : `rgba(71, 85, 105, ${baseA.toFixed(3)})`;
        ctx.lineWidth = (0.6 + normW * 2.6) * Math.min(1.35, Math.sqrt(camZoom));
      }
      ctx.stroke();
      ctx.restore();
    }

    // Draw focus edge labels (top 12 strongest connected edges so labels stay crisp)
    if (labelEdges.length) {
      labelEdges.sort((x, y) => y.e.weight - x.e.weight);
      const shown = labelEdges.slice(0, 12);
      ctx.save();
      ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const item of shown) {
        const mx = (item.ax + item.bx) / 2;
        const my = (item.ay + item.by) / 2;
        const txt = `${item.e.lift_smooth.toFixed(1)}× · ${item.e.overlap}人`;
        const tw = ctx.measureText(txt).width + 10;
        ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.92)';
        ctx.fillRect(mx - tw / 2, my - 7.5, tw, 15);
        ctx.strokeStyle = isDark ? 'rgba(96, 165, 250, 0.55)' : 'rgba(37, 99, 235, 0.45)';
        ctx.lineWidth = 0.8;
        ctx.strokeRect(mx - tw / 2, my - 7.5, tw, 15);
        ctx.fillStyle = isDark ? '#93c5fd' : '#1d4ed8';
        ctx.fillText(txt, mx, my + 0.5);
      }
      ctx.restore();
    }

    // Draw nodes (clipped circular Bilibili avatars + group color rings + adaptive labels)
    for (let i = nodes.length - 1; i >= 0; i--) {
      const nd = nodes[i];
      const [sx, sy] = worldToScreen(nd.x, nd.y, W, H);
      if (sx < -60 || sx > W + 60 || sy < -60 || sy > H + 60) continue;
      const r = nd.r * Math.max(0.68, Math.min(1.55, Math.sqrt(camZoom)));
      const isMain = i === focusIdx;
      const isRel = focusSet.has(i);
      const avImg = A.getStreamerAvatarImg ? A.getStreamerAvatarImg(nd.name) : null;

      ctx.save();
      ctx.globalAlpha = nd.alphaVis;

      if (isMain || (focusIdx < 0 && nd.rank <= 6)) {
        ctx.beginPath();
        ctx.arc(sx, sy, r + (isMain ? 7 : 4.5), 0, Math.PI * 2);
        ctx.fillStyle = (isMain ? '#fbbf24' : nd.color) + (isMain ? '44' : '24');
        ctx.fill();
      }

      if (avImg) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(avImg, sx - r, sy - r, r * 2, r * 2);
        ctx.restore();
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.strokeStyle = isMain ? '#fbbf24' : nd.color;
        ctx.lineWidth = isMain ? 3.0 : 2.1;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = nd.color;
        ctx.fill();
        ctx.strokeStyle = isMain ? '#fbbf24' : (isDark ? '#0e1422' : '#ffffff');
        ctx.lineWidth = isMain ? 2.6 : 1.5;
        ctx.stroke();
        if (r >= 9) {
          ctx.fillStyle = '#ffffff';
          ctx.font = `700 ${Math.max(9, Math.round(r * 0.85))}px -apple-system, "PingFang SC", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText((nd.name[0] || '?').toUpperCase(), sx, sy + 0.5);
        }
      }

      const showLabel = isMain || (focusIdx >= 0 && isRel) || camZoom >= 1.15 || nd.rank <= 20 || nodes.length <= 36;
      if (showLabel) {
        const fs = isMain ? 12.5 : (camZoom >= 1.2 || nd.rank <= 8 ? 11.5 : 10.5);
        ctx.font = `${isMain || nd.rank <= 6 ? '700' : '600'} ${fs}px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        const ly = sy + r + 4;
        const tw = ctx.measureText(nd.name).width;
        ctx.fillStyle = isDark ? 'rgba(14, 20, 34, 0.80)' : 'rgba(248, 250, 252, 0.86)';
        ctx.fillRect(sx - tw / 2 - 4, ly - 1, tw + 8, fs + 3);
        ctx.fillStyle = isMain ? (isDark ? '#ffffff' : '#0f172a') : (isDark ? '#e2e8f0' : '#1e293b');
        ctx.fillText(nd.name, sx, ly);
      }
      ctx.restore();
    }

    animId = requestAnimationFrame(drawGraphFrame);
  }

  function startLoop() {
    if (!animId) animId = requestAnimationFrame(drawGraphFrame);
  }

  function hitTestNode(clientX, clientY) {
    const canvas = document.getElementById('fans-graph-canvas');
    const stage = document.getElementById('fans-graph-stage');
    if (!canvas || !stage) return -1;
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const W = stage.clientWidth || 680;
    const H = stage.clientHeight || 540;
    for (let i = 0; i < nodes.length; i++) {
      const [nx, ny] = worldToScreen(nodes[i].x, nodes[i].y, W, H);
      const r = nodes[i].r * Math.max(0.68, Math.min(1.55, Math.sqrt(camZoom))) + 7;
      if (Math.hypot(sx - nx, sy - ny) <= r) return i;
    }
    return -1;
  }

  function renderGraphLegend() {
    const leg = document.getElementById('fans-graph-legend');
    if (!leg || !manifest) return;
    const groups = manifest.groups || [];
    leg.innerHTML = groups.map(g => `<span><b style="color:${esc(g.color)};">●</b> ${esc(g.label)}</span>`).join('');
  }

  // ==================== RIGHT-HAND ANCHOR PANEL ====================
  function renderAnchorPanel() {
    const A = window.VRApp;
    const panel = document.getElementById('fans-anchor-panel');
    if (!panel || !A) return;
    if (!nodes.length) {
      panel.innerHTML = `<div class="xs muted">当前窗口/层级暂无主播数据</div>`;
      return;
    }
    const idx = selectedIdx >= 0 ? selectedIdx : 0;
    const nd = nodes[idx];
    if (!nd) return;

    const nbs = [...nd.allNeighbors];
    if (anchorSort === 'excess') {
      nbs.sort((x, y) => y.excess_cnt - x.excess_cnt || y.overlap - x.overlap);
    } else {
      nbs.sort((x, y) => y.lift_smooth - x.lift_smooth || y.weight - x.weight);
    }
    const showList = anchorExpanded ? nbs : nbs.slice(0, 8);
    const maxVal = nbs.length
      ? Math.max(...nbs.map(nb => (anchorSort === 'excess' ? Math.max(1, nb.excess_cnt) : nb.lift_smooth)), 1)
      : 1;
    const inTieba = hasTiebaProfile(nd.name);

    panel.innerHTML = `
      <div class="stack-sm">
        <div class="between" style="border-bottom:1px solid var(--border-soft);padding-bottom:8px;flex-wrap:nowrap;">
          <div class="row" style="gap:9px;flex-wrap:nowrap;min-width:0;">
            ${A.renderStreamerAvatarHtml(nd.name, 42, nd.color)}
            <div style="min-width:0;">
              <div class="row" style="gap:5px;">
                <strong style="font-size:15.5px;">${esc(nd.name)}</strong>
                ${nd.gen ? `<span class="badge">${esc(nd.gen)}</span>` : ''}
                ${nd.medal_name ? `<span class="fans-medal-tag">🏷️ ${esc(nd.medal_name)}</span>` : ''}
              </div>
              <div class="xs muted mono" style="margin-top:2px;">排名 #${nd.rank} · 关联 ${nbs.length} 位主播</div>
            </div>
          </div>
          ${selectedIdx >= 0
            ? `<button class="link-btn xs" data-act="clear-focus">取消聚焦</button>`
            : `<span class="xs muted" style="flex-shrink:0;">点节点锁定</span>`}
        </div>

        <div class="mini-grid" style="text-align:center;">
          <div class="sub-box" style="background:var(--card);">
            <div class="xs muted">亮牌人数</div>
            <div class="mono" style="font-weight:700;font-size:14px;color:var(--c1);">${nd.lit_users.toLocaleString()}</div>
          </div>
          <div class="sub-box" style="background:var(--card);">
            <div class="xs muted">大航海</div>
            <div class="mono" style="font-weight:700;font-size:14px;color:var(--gold);">${nd.guard_users.toLocaleString()}</div>
          </div>
          <div class="sub-box" style="background:var(--card);">
            <div class="xs muted">跨房率</div>
            <div class="mono" style="font-weight:700;font-size:14px;color:var(--c3);">${(nd.cross_ratio * 100).toFixed(1)}%</div>
          </div>
        </div>

        <div>
          <div class="xs muted" style="font-weight:600;margin-bottom:4px;">5 档勋章等级分布</div>
          ${renderLevelDistBar(nd.level_dist, false)}
        </div>

        <div class="divider stack-sm" style="padding-top:8px;">
          <div class="between">
            <span class="xs" style="font-weight:700;">一度关联星群（${nbs.length}）</span>
          </div>
          <div class="row" style="gap:4px;">
            <button class="btn btn-sm${anchorSort === 'lift' ? ' active' : ''}" data-act="sort-lift" style="flex:1;padding:3px 6px;font-size:11px;">按关联浓度(倍率)</button>
            <button class="btn btn-sm${anchorSort === 'excess' ? ' active' : ''}" data-act="sort-excess" style="flex:1;padding:3px 6px;font-size:11px;">按重合规模(超额)</button>
          </div>

          <div class="stack-sm" style="gap:6px;">
            ${showList.map((nb, i) => {
              const barVal = anchorSort === 'excess' ? Math.max(0, nb.excess_cnt) : nb.lift_smooth;
              const pct = Math.max(5, Math.min(100, (100 * barVal) / maxVal));
              const dpTxt = `${nb.delta_pp >= 0 ? '+' : ''}${nb.delta_pp.toFixed(1)}%`;
              const exTxt = `${nb.excess_cnt >= 0 ? '+' : ''}${Math.round(nb.excess_cnt).toLocaleString()}人`;
              return `
                <div class="fan-row clickable" data-nb-idx="${nb.idx}" style="padding:6px 8px;background:var(--card);">
                  <div class="between xs" style="flex-wrap:nowrap;">
                    <span style="display:inline-flex;align-items:center;gap:5px;min-width:0;">
                      <b class="mono muted">${i + 1}.</b>
                      ${A.renderStreamerAvatarHtml(nb.name, 22, nb.color)}
                      <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(nb.name)}</strong>
                    </span>
                    <span class="mono" style="font-weight:700;color:${anchorSort === 'excess' ? 'var(--c5)' : 'var(--c1)'};flex-shrink:0;">
                      ${anchorSort === 'excess' ? exTxt : `${nb.lift_smooth.toFixed(2)}×`}
                    </span>
                  </div>
                  <div class="bar-track-sm" style="margin:4px 0 3px;">
                    <div class="bar-fill" style="width:${pct.toFixed(1)}%;background:${nb.color};"></div>
                  </div>
                  <div class="between xs muted mono" style="font-size:10.5px;">
                    <span>重合 ${nb.overlap.toLocaleString()}人</span>
                    <span>${anchorSort === 'excess' ? `${nb.lift_smooth.toFixed(2)}×` : `超额 ${exTxt}`} · ${dpTxt}</span>
                  </div>
                </div>
              `;
            }).join('') || '<div class="xs muted">当前层级未达到显著关联门控</div>'}
          </div>

          ${nbs.length > 8 ? `
            <button class="link-btn xs" data-act="toggle-expand" style="text-align:center;width:100%;">
              ${anchorExpanded ? '收起列表 ▴' : `展开全部 ${nbs.length} 位关联主播 ▾`}
            </button>
          ` : ''}
        </div>
      </div>

      <div class="stack-sm" style="padding-top:6px;">
        <button class="btn btn-primary" data-act="open-matrix" style="width:100%;">📊 查看完整 5×5 勋章重合矩阵</button>
        <div class="row" style="gap:6px;">
          <a href="https://space.bilibili.com/${nd.ruid}" target="_blank" rel="noopener noreferrer" class="btn btn-sm" style="flex:1;">📺 B站主页</a>
          <button class="btn btn-sm" data-act="open-tieba" style="flex:1;${inTieba ? '' : 'opacity:0.48;cursor:not-allowed;'}" ${inTieba ? '' : 'disabled title="近30天贴吧讨论未进入 Top 60"'}>📋 查贴吧热度</button>
        </div>
      </div>
    `;

    const clrBtn = panel.querySelector('[data-act="clear-focus"]');
    if (clrBtn) clrBtn.addEventListener('click', () => { selectedIdx = -1; anchorExpanded = false; renderAnchorPanel(); syncFansRouteHash(); });
    const sLift = panel.querySelector('[data-act="sort-lift"]');
    if (sLift) sLift.addEventListener('click', () => { anchorSort = 'lift'; renderAnchorPanel(); });
    const sEx = panel.querySelector('[data-act="sort-excess"]');
    if (sEx) sEx.addEventListener('click', () => { anchorSort = 'excess'; renderAnchorPanel(); });
    const expBtn = panel.querySelector('[data-act="toggle-expand"]');
    if (expBtn) expBtn.addEventListener('click', () => { anchorExpanded = !anchorExpanded; renderAnchorPanel(); });
    const matBtn = panel.querySelector('[data-act="open-matrix"]');
    if (matBtn) matBtn.addEventListener('click', () => openMatrix(nd.ruid));
    const tbBtn = panel.querySelector('[data-act="open-tieba"]');
    if (tbBtn && inTieba) tbBtn.addEventListener('click', () => A.jumpToStreamer(nd.name));

    panel.querySelectorAll('[data-nb-idx]').forEach(row => {
      row.addEventListener('click', () => {
        focusNodeSmooth(Number(row.dataset.nbIdx));
      });
    });
  }

  // ==================== GRAPH POINTER / WHEEL / SEARCH EVENTS ====================
  function bindGraphStageEvents() {
    if (graphEventsBound) return;
    graphEventsBound = true;
    const stage = document.getElementById('fans-graph-stage');
    if (!stage) return;

    stage.addEventListener('pointerdown', e => {
      camAnimating = false;
      ptrMoved = 0;
      ptrStartX = e.clientX;
      ptrStartY = e.clientY;
      const hit = hitTestNode(e.clientX, e.clientY);
      if (hit >= 0) {
        draggedNodeIdx = hit;
        simAlpha = Math.max(simAlpha, 0.42);
        stage.style.cursor = 'grabbing';
      } else {
        panning = true;
        camStartX = camX;
        camStartY = camY;
        stage.style.cursor = 'grabbing';
      }
      stage.setPointerCapture(e.pointerId);
    });

    stage.addEventListener('pointermove', e => {
      const rect = stage.getBoundingClientRect();
      const W = stage.clientWidth || 680;
      const H = stage.clientHeight || 540;
      if (draggedNodeIdx >= 0) {
        ptrMoved += Math.hypot(e.clientX - ptrStartX, e.clientY - ptrStartY);
        const [wx, wy] = screenToWorld(e.clientX - rect.left, e.clientY - rect.top, W, H);
        nodes[draggedNodeIdx].x = wx;
        nodes[draggedNodeIdx].y = wy;
        simAlpha = Math.max(simAlpha, 0.42);
      } else if (panning) {
        const dx = e.clientX - ptrStartX;
        const dy = e.clientY - ptrStartY;
        ptrMoved = Math.hypot(dx, dy);
        camX = camStartX - dx / camZoom;
        camY = camStartY - dy / camZoom;
      } else {
        hoveredIdx = hitTestNode(e.clientX, e.clientY);
        stage.style.cursor = hoveredIdx >= 0 ? 'pointer' : 'grab';
      }
    });

    const endPtr = e => {
      if (draggedNodeIdx >= 0) {
        const clicked = draggedNodeIdx;
        draggedNodeIdx = -1;
        if (ptrMoved < 6) {
          const now = Date.now();
          if (clicked === lastClickIdx && now - lastClickTime < 340) {
            lastClickTime = 0;
            lastClickIdx = -1;
            selectedIdx = clicked;
            renderAnchorPanel();
            if (nodes[clicked]) openMatrix(nodes[clicked].ruid);
          } else {
            lastClickTime = now;
            lastClickIdx = clicked;
            selectedIdx = selectedIdx === clicked ? -1 : clicked;
            anchorExpanded = false;
            renderAnchorPanel();
            syncFansRouteHash();
          }
        }
      } else if (panning) {
        panning = false;
        if (ptrMoved < 5) {
          selectedIdx = -1;
          anchorExpanded = false;
          renderAnchorPanel();
          syncFansRouteHash();
        }
      }
      stage.style.cursor = hoveredIdx >= 0 ? 'pointer' : 'grab';
      try { stage.releasePointerCapture(e.pointerId); } catch (_) {}
    };
    stage.addEventListener('pointerup', endPtr);
    stage.addEventListener('pointercancel', endPtr);
    stage.addEventListener('mouseleave', () => { hoveredIdx = -1; });

    stage.addEventListener('wheel', e => {
      e.preventDefault();
      camAnimating = false;
      const rect = stage.getBoundingClientRect();
      const W = stage.clientWidth || 680;
      const H = stage.clientHeight || 540;
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const [wxBefore, wyBefore] = screenToWorld(sx, sy, W, H);
      camZoom = Math.max(0.35, Math.min(3.6, camZoom * (e.deltaY < 0 ? 1.14 : 0.88)));
      const [wxAfter, wyAfter] = screenToWorld(sx, sy, W, H);
      camX += wxBefore - wxAfter;
      camY += wyBefore - wyAfter;
    }, { passive: false });
  }

  function renderGraphSearchList(query) {
    const A = window.VRApp;
    const listEl = document.getElementById('fans-graph-search-list');
    if (!listEl || !A) return;
    const q = (query || '').trim().toLowerCase();
    if (!q) {
      listEl.classList.add('hidden');
      return;
    }
    const hits = nodes
      .map((nd, idx) => ({ nd, idx }))
      .filter(({ nd }) =>
        nd.name.toLowerCase().includes(q) ||
        nd.en.toLowerCase().includes(q) ||
        nd.medal_name.toLowerCase().includes(q) ||
        nd.gen.toLowerCase().includes(q) ||
        String(nd.ruid).includes(q)
      )
      .slice(0, 12);

    if (!hits.length) {
      listEl.innerHTML = `<div class="combo-item muted">未找到匹配的主播</div>`;
      listEl.classList.remove('hidden');
      return;
    }
    listEl.innerHTML = hits.map(({ nd, idx }) => `
      <div class="combo-item" data-hit-idx="${idx}">
        <span style="display:inline-flex;align-items:center;gap:6px;min-width:0;">
          ${A.renderStreamerAvatarHtml(nd.name, 22, nd.color)}
          <strong>${esc(nd.name)}</strong>
          ${nd.medal_name ? `<span class="xs muted">「${esc(nd.medal_name)}」</span>` : ''}
        </span>
        <span class="mono xs muted">${nd.lit_users.toLocaleString()}人</span>
      </div>
    `).join('');
    listEl.classList.remove('hidden');

    listEl.querySelectorAll('[data-hit-idx]').forEach(el => {
      el.addEventListener('click', () => {
        const idx = Number(el.dataset.hitIdx);
        listEl.classList.add('hidden');
        const inp = document.getElementById('fans-graph-search');
        if (inp && nodes[idx]) inp.value = nodes[idx].name;
        focusNodeSmooth(idx);
      });
    });
  }

  // ==================== SUB-VIEW 2: TRENDS & LEADERBOARD ====================
  function initDefaultTrendSelection() {
    if (!trendsData || !trendsData.series) return;
    const entries = Object.entries(trendsData.series).map(([ruid, s]) => {
      const arr = s.lit || [];
      return { ruid: Number(ruid), val: arr.length ? arr[arr.length - 1] : 0 };
    });
    entries.sort((a, b) => b.val - a.val);
    trendSelectedRuids = entries.slice(0, 6).map(x => x.ruid);
  }

  function renderTrendsChart() {
    const A = window.VRApp;
    const chipsEl = document.getElementById('fans-trend-chips');
    const noticeEl = document.getElementById('fans-trend-day1-notice');
    const svgWrap = document.getElementById('fans-trend-svg-wrap');
    const legendEl = document.getElementById('fans-trend-legend');
    if (!chipsEl || !svgWrap || !A) return;

    if (!trendsData || !trendsData.series || !Object.keys(trendsData.series).length) {
      svgWrap.innerHTML = `<div class="xs muted" style="text-align:center;padding:24px;">暂无趋势数据</div>`;
      if (noticeEl) noticeEl.classList.add('hidden');
      if (legendEl) legendEl.innerHTML = '';
      return;
    }

    const dates = trendsData.dates || [];
    const seriesMap = trendsData.series;
    const allEntries = Object.entries(seriesMap).map(([ruid, s]) => {
      const litArr = s.lit || [];
      const guardArr = s.guard || [];
      const coreArr = s.core || [];
      return {
        ruid: Number(ruid),
        name: s.name || String(ruid),
        gen: s.gen || '',
        group: s.group || '',
        medal_name: s.medal_name || '',
        lit: litArr,
        guard: guardArr,
        core: coreArr,
        latestLit: litArr.length ? litArr[litArr.length - 1] : 0,
        latestGuard: guardArr.length ? guardArr[guardArr.length - 1] : 0,
        latestCore: coreArr.length ? coreArr[coreArr.length - 1] : 0,
      };
    });
    allEntries.sort((a, b) => b.latestLit - a.latestLit);

    if (!trendSelectedRuids.length) {
      trendSelectedRuids = allEntries.slice(0, 6).map(x => x.ruid);
    }

    const topChips = allEntries.slice(0, 30);
    chipsEl.innerHTML = topChips.map(s => {
      const idx = trendSelectedRuids.indexOf(s.ruid);
      const active = idx >= 0;
      const col = active ? A.CHART_COLORS[idx % A.CHART_COLORS.length] : '';
      const style = active
        ? `border-color:${col};color:${col};font-weight:600;background:var(--primary-soft);padding:3px 10px 3px 4px;`
        : 'padding:3px 10px 3px 4px;';
      return `<button data-ft-ruid="${s.ruid}" class="btn btn-pill" style="${style}">${A.renderStreamerAvatarHtml(s.name, 18, active ? col : '')}<span>${esc(s.name)}</span></button>`;
    }).join('');

    chipsEl.querySelectorAll('[data-ft-ruid]').forEach(btn => {
      btn.addEventListener('click', () => {
        const ruid = Number(btn.dataset.ftRuid);
        if (trendSelectedRuids.includes(ruid)) {
          if (trendSelectedRuids.length > 1) trendSelectedRuids = trendSelectedRuids.filter(x => x !== ruid);
        } else {
          if (trendSelectedRuids.length >= 6) trendSelectedRuids.shift();
          trendSelectedRuids.push(ruid);
        }
        renderTrendsChart();
      });
    });

    const entryByRuid = new Map(allEntries.map(e => [e.ruid, e]));
    const picked = trendSelectedRuids.map(r => entryByRuid.get(r)).filter(Boolean);
    const metricLabel = { lit: '亮牌总人数', guard: '大航海人数', core: '21+核心粉' }[trendMetric] || '亮牌总人数';
    const compact = window.innerWidth <= 640;

    // Graceful Day-1 bar chart + notice when dates.length < 2
    if (dates.length < 2) {
      const dayStr = dates[0] || trendsData.latest_date || (manifest && manifest.latest_date) || '首日';
      if (noticeEl) {
        noticeEl.innerHTML = `📌 <strong>冷启动首日快照模式（已采集 1 天：${esc(dayStr)}）</strong>：已自动切换为首日多主播横向/纵向柱状对比图；当每日定时任务累计至 <strong>≥ 2 天</strong> 后，此处将自动升级为多日折线趋势图与十字准星浮窗。`;
        noticeEl.classList.remove('hidden');
      }
      const W = compact ? 420 : 820, H = compact ? 235 : 270;
      const padL = compact ? 44 : 56, padR = 18, padT = 26, padB = 38;
      const vals = picked.map(s => {
        const arr = s[trendMetric] || [];
        return arr.length ? Number(arr[arr.length - 1]) || 0 : 0;
      });
      const maxY = Math.max(10, ...vals) * 1.15;
      const plotW = W - padL - padR;
      const plotH = H - padT - padB;
      let gridSvg = '';
      for (let g = 0; g <= 4; g++) {
        const v = (maxY * g) / 4;
        const y = H - padB - (g / 4) * plotH;
        gridSvg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3,3" />`;
        gridSvg += `<text x="${padL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" style="font-size:${compact ? 10 : 11}px;">${Math.round(v).toLocaleString()}</text>`;
      }
      const slotW = plotW / Math.max(picked.length, 1);
      const barW = Math.min(compact ? 42 : 68, slotW * 0.56);
      const barsSvg = picked.map((s, i) => {
        const v = vals[i];
        const bh = Math.max(3, (v / maxY) * plotH);
        const cx = padL + i * slotW + slotW / 2;
        const bx = cx - barW / 2;
        const by = H - padB - bh;
        const col = A.CHART_COLORS[i % A.CHART_COLORS.length];
        return `
          <g>
            <title>${esc(s.name)}（${esc(dayStr)}）${metricLabel}: ${v.toLocaleString()} 人</title>
            <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="6" fill="${col}" opacity="0.88" />
            <text x="${cx.toFixed(1)}" y="${(by - 6).toFixed(1)}" text-anchor="middle" style="font-size:${compact ? 10.5 : 12}px;font-weight:700;fill:var(--fg);font-family:ui-monospace,monospace;">${v.toLocaleString()}</text>
            <text x="${cx.toFixed(1)}" y="${H - 14}" text-anchor="middle" style="font-size:${compact ? 10.5 : 12}px;font-weight:600;fill:var(--fg);">${esc(s.name.slice(0, 6))}</text>
          </g>
        `;
      }).join('');
      svgWrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;">${gridSvg}${barsSvg}</svg>`;
    } else {
      // Multi-day interactive line chart with crosshair + floating tooltip
      if (noticeEl) noticeEl.classList.add('hidden');
      const nDays = dates.length;
      const W = compact ? 400 : 820, H = compact ? 225 : 300;
      const padL = compact ? 42 : 52, padR = compact ? 12 : 18, padT = 18, padB = compact ? 28 : 32;
      const allVals = picked.flatMap(s => (s[trendMetric] || []).map(v => Number(v) || 0));
      const maxY = Math.max(10, ...allVals) * 1.08;
      const plotW = W - padL - padR;
      const plotH = H - padT - padB;
      const xOf = idx => padL + (idx / Math.max(nDays - 1, 1)) * plotW;
      const yOf = val => H - padB - ((Number(val) || 0) / maxY) * plotH;
      const fontStyle = compact ? 'style="font-size:10px;"' : '';

      let gridSvg = '';
      for (let g = 0; g <= 4; g++) {
        const v = (maxY * g) / 4;
        const y = H - padB - (g / 4) * plotH;
        gridSvg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3,3" />`;
        gridSvg += `<text x="${padL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" ${fontStyle}>${Math.round(v).toLocaleString()}</text>`;
      }
      const maxTicks = compact ? 5 : 9;
      const step = Math.max(1, Math.ceil((nDays - 1) / Math.max(1, maxTicks - 1)));
      const tickSet = new Set([0, nDays - 1]);
      for (let i = 0; i < nDays; i += step) tickSet.add(i);
      for (const i of Array.from(tickSet).sort((a, b) => a - b)) {
        const x = xOf(i);
        const anc = i === 0 ? 'start' : i === nDays - 1 ? 'end' : 'middle';
        const lbl = String(dates[i] || '').slice(5);
        gridSvg += `<text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="${anc}" ${fontStyle}>${esc(lbl)}</text>`;
      }

      const pathsSvg = picked.map((s, si) => {
        const col = A.CHART_COLORS[si % A.CHART_COLORS.length];
        const arr = s[trendMetric] || [];
        const pts = dates.map((_, i) => [xOf(i), yOf(arr[i] || 0)]);
        const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
        const dotR = compact ? 2.5 : 3.2;
        const dots = pts.map(p => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${dotR}" fill="${col}" />`).join('');
        return `<path d="${d}" fill="none" stroke="${col}" stroke-width="${compact ? 2.0 : 2.3}" stroke-linejoin="round" />${dots}`;
      }).join('');

      svgWrap.innerHTML = `
        <svg data-role="ftrend-svg" viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;touch-action:pan-y;">
          ${gridSvg}
          <line data-role="ftrend-cross" x1="0" y1="${padT}" x2="0" y2="${H - padB}" stroke="var(--primary)" stroke-width="1.3" stroke-dasharray="4,3" opacity="0" />
          ${pathsSvg}
          <g data-role="ftrend-dots"></g>
          <rect data-role="ftrend-hit" x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="transparent" style="cursor:crosshair;" />
        </svg>
      `;

      const svgEl = svgWrap.querySelector('[data-role="ftrend-svg"]');
      const crossEl = svgWrap.querySelector('[data-role="ftrend-cross"]');
      const dotsG = svgWrap.querySelector('[data-role="ftrend-dots"]');
      const hitRect = svgWrap.querySelector('[data-role="ftrend-hit"]');
      const tip = document.getElementById('fans-trend-tooltip');

      const showTip = (clientX, clientY) => {
        if (!svgEl || !tip) return;
        const rect = svgEl.getBoundingClientRect();
        if (!rect.width) return;
        const svgX = ((clientX - rect.left) / rect.width) * W;
        const ratio = Math.max(0, Math.min(1, (svgX - padL) / plotW));
        const dayIdx = Math.round(ratio * (nDays - 1));
        const snapX = xOf(dayIdx);

        crossEl.setAttribute('x1', snapX.toFixed(1));
        crossEl.setAttribute('x2', snapX.toFixed(1));
        crossEl.setAttribute('opacity', '0.9');
        dotsG.innerHTML = picked.map((s, si) => {
          const col = A.CHART_COLORS[si % A.CHART_COLORS.length];
          const val = (s[trendMetric] && s[trendMetric][dayIdx]) || 0;
          return `<circle cx="${snapX.toFixed(1)}" cy="${yOf(val).toFixed(1)}" r="5" fill="${col}" stroke="var(--card)" stroke-width="2" />`;
        }).join('');

        const ranked = picked
          .map((s, si) => ({ name: s.name, val: (s[trendMetric] && s[trendMetric][dayIdx]) || 0, col: A.CHART_COLORS[si % A.CHART_COLORS.length] }))
          .sort((a, b) => b.val - a.val);

        tip.innerHTML = `
          <div class="between" style="border-bottom:1px solid var(--border-soft);padding-bottom:5px;margin-bottom:6px;">
            <strong class="mono" style="font-size:12.5px;">📅 ${esc(dates[dayIdx])}</strong>
            <span class="xs muted">${metricLabel}</span>
          </div>
          <div class="stack-sm" style="gap:4px;">
            ${ranked.map((c, idx) => `
              <div class="between xs">
                <span style="display:inline-flex;align-items:center;gap:5px;">
                  <span class="mono muted" style="width:14px;">#${idx + 1}</span>
                  <span style="width:8px;height:8px;border-radius:50%;background:${c.col};display:inline-block;"></span>
                  ${A.renderStreamerAvatarHtml(c.name, 17)}
                  <strong>${esc(c.name)}</strong>
                </span>
                <span class="mono" style="font-weight:700;">${c.val.toLocaleString()}</span>
              </div>
            `).join('')}
          </div>
        `;
        tip.classList.remove('hidden');
        const pad = 12;
        const tw = tip.offsetWidth || 240;
        const th = tip.offsetHeight || 160;
        let tx = clientX + 16;
        let ty = clientY - 24;
        if (tx + tw > window.innerWidth - pad) tx = Math.max(pad, clientX - tw - 16);
        if (ty + th > window.innerHeight - pad) ty = Math.max(pad, window.innerHeight - th - pad);
        if (ty < pad) ty = pad;
        tip.style.left = tx + 'px';
        tip.style.top = ty + 'px';
      };

      const hideTip = () => {
        if (crossEl) crossEl.setAttribute('opacity', '0');
        if (dotsG) dotsG.innerHTML = '';
        if (tip) tip.classList.add('hidden');
      };

      hitRect.addEventListener('mousemove', ev => showTip(ev.clientX, ev.clientY));
      hitRect.addEventListener('mouseleave', hideTip);
      hitRect.addEventListener('touchstart', ev => { if (ev.touches[0]) showTip(ev.touches[0].clientX, ev.touches[0].clientY); }, { passive: true });
      hitRect.addEventListener('touchmove', ev => { if (ev.touches[0]) showTip(ev.touches[0].clientX, ev.touches[0].clientY); }, { passive: true });
    }

    if (legendEl) {
      legendEl.innerHTML = picked.map((s, si) => {
        const arr = s[trendMetric] || [];
        const lastV = arr.length ? arr[arr.length - 1] : 0;
        return `
          <span class="badge badge-link" data-ft-open="${s.ruid}" style="padding:3px 9px 3px 4px;">
            ${A.renderStreamerAvatarHtml(s.name, 20, A.CHART_COLORS[si % A.CHART_COLORS.length])}
            <strong>${esc(s.name)}</strong>
            <span class="mono muted">${Number(lastV).toLocaleString()}</span>
          </span>
        `;
      }).join('');
      legendEl.querySelectorAll('[data-ft-open]').forEach(el => {
        el.addEventListener('click', () => openMatrix(Number(el.dataset.ftOpen)));
      });
    }
  }

  async function renderFansLeaderboard() {
    const A = window.VRApp;
    const tbody = document.getElementById('fans-lb-tbody');
    const mobile = document.getElementById('fans-lb-mobile');
    const status = document.getElementById('fans-lb-status');
    if (!tbody || !mobile || !A || !manifest) return;

    // Prefer the `all` tier graph for the active window so all 5-tier & cross_ratio metrics are exact
    const baseGraph = (curTier === 'all' && curGraph) ? curGraph : (await loadGraph(curWin, 'all')) || curGraph;
    if (!curGraph && baseGraph) {
      curGraph = baseGraph;
      hydrateKpis();
    }
    const rawNodes = (baseGraph && baseGraph.nodes) || [];

    let rows = rawNodes.map(n => {
      const ruid = Number(n.ruid);
      const sMeta = streamerByRuid.get(ruid) || {};
      const dist = Array.isArray(n.level_dist) && n.level_dist.length === 5 ? n.level_dist.map(v => Number(v) || 0) : [0, 0, 0, 0, 0];
      const core = dist[2] + dist[3] + dist[4];
      const lit = Number(n.lit_users) || 0;
      return {
        ruid,
        name: n.name || sMeta.name || String(ruid),
        en: sMeta.en || '',
        gen: n.gen || sMeta.gen || '',
        group: n.group || sMeta.group || '',
        medal_name: n.medal_name || sMeta.medal_name || '',
        lit,
        guard: Number(n.guard_users) || 0,
        core,
        coreRatio: lit > 0 ? core / lit : 0,
        crossRatio: Number(n.cross_ratio) || 0,
        dist,
        color: groupColor(n.group || sMeta.group || ''),
      };
    });

    if (lbGroup) rows = rows.filter(r => r.group === lbGroup);
    if (lbSearch) {
      const q = lbSearch.toLowerCase();
      rows = rows.filter(r =>
        r.name.toLowerCase().includes(q) ||
        r.en.toLowerCase().includes(q) ||
        r.medal_name.toLowerCase().includes(q) ||
        r.gen.toLowerCase().includes(q) ||
        String(r.ruid).includes(q)
      );
    }

    const sortFns = {
      lit: (a, b) => b.lit - a.lit || b.guard - a.guard,
      guard: (a, b) => b.guard - a.guard || b.lit - a.lit,
      core: (a, b) => b.core - a.core || b.lit - a.lit,
      cross: (a, b) => b.crossRatio - a.crossRatio || b.lit - a.lit,
    };
    rows.sort(sortFns[lbSort] || sortFns.lit);

    if (status) {
      status.textContent = `当前窗口 ${WIN_LABELS[curWin] || curWin} · 命中 ${rows.length} 位主播 · 点击任意行打开完整 5×5 勋章重合矩阵`;
    }

    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="9" class="muted" style="text-align:center;padding:24px;">未找到匹配的主播</td></tr>`;
      mobile.innerHTML = `<div class="muted xs" style="text-align:center;padding:24px;">未找到匹配的主播</div>`;
      return;
    }

    const maxLit = Math.max(...rows.map(r => r.lit), 1);
    tbody.innerHTML = rows.map((r, idx) => `
      <tr data-lb-ruid="${r.ruid}">
        <td class="mono" style="font-weight:700;color:${idx < 3 ? 'var(--gold)' : 'var(--muted)'};">#${idx + 1}</td>
        <td>
          <div style="display:flex;align-items:center;gap:8px;">
            ${A.renderStreamerAvatarHtml(r.name, 28, idx < 3 ? 'var(--gold)' : r.color)}
            <div>
              <strong>${esc(r.name)}</strong>
              ${r.medal_name ? ` <span class="fans-medal-tag">${esc(r.medal_name)}</span>` : ''}
            </div>
          </div>
        </td>
        <td><span class="badge"><b style="color:${r.color};">●</b> ${esc(r.gen || groupLabel(r.group))}</span></td>
        <td>
          <div style="display:flex;align-items:center;gap:8px;">
            <div class="bar-track fans-lb-bar"><div class="bar-fill" style="width:${Math.max(3, (100 * r.lit) / maxLit).toFixed(1)}%;background:${r.color};"></div></div>
            <span class="mono" style="font-weight:700;min-width:52px;text-align:right;">${r.lit.toLocaleString()}</span>
          </div>
        </td>
        <td class="num mono" style="font-weight:600;color:var(--gold);">${r.guard.toLocaleString()}</td>
        <td class="num mono">${r.core.toLocaleString()} <span class="xs muted">(${(r.coreRatio * 100).toFixed(0)}%)</span></td>
        <td class="num mono" style="color:var(--c3);font-weight:600;">${(r.crossRatio * 100).toFixed(1)}%</td>
        <td>${renderLevelDistBar(r.dist, true)}</td>
        <td><span class="link-btn xs">5×5 矩阵 ›</span></td>
      </tr>
    `).join('');

    mobile.innerHTML = rows.map((r, idx) => `
      <div class="m-row" data-lb-ruid="${r.ruid}">
        <div class="m-row-top">
          <div class="m-row-title">
            <span class="m-rk mono" style="color:${idx < 3 ? 'var(--gold)' : 'var(--fg)'};">${idx + 1}</span>
            ${A.renderStreamerAvatarHtml(r.name, 28, r.color)}
            <strong class="m-name">${esc(r.name)}</strong>
            ${r.medal_name ? `<span class="fans-medal-tag">${esc(r.medal_name)}</span>` : ''}
          </div>
          <div class="m-row-score"><span class="mono m-score-num" style="color:var(--c1);">${r.lit.toLocaleString()}</span><span class="m-chev">›</span></div>
        </div>
        <div style="margin:6px 0 7px;">${renderLevelDistBar(r.dist, true)}</div>
        <div class="m-metrics">
          <span>大航海 <b class="mono">${r.guard.toLocaleString()}</b></span>
          <span>核心21+ <b class="mono">${r.core.toLocaleString()}</b></span>
          <span>跨房 <b class="mono">${(r.crossRatio * 100).toFixed(1)}%</b></span>
          <span>${esc(r.gen || groupLabel(r.group))}</span>
        </div>
      </div>
    `).join('');

    tbody.querySelectorAll('[data-lb-ruid]').forEach(tr => {
      tr.addEventListener('click', () => openMatrix(Number(tr.dataset.lbRuid)));
    });
    mobile.querySelectorAll('[data-lb-ruid]').forEach(card => {
      card.addEventListener('click', () => openMatrix(Number(card.dataset.lbRuid)));
    });
  }

  // ==================== 5x5 EDITORIAL MEDAL OVERLAP MATRIX BOARD ====================
  function getCellList(cell, mode) {
    if (!cell) return [];
    if (mode === 'delta_pp') return cell.top_by_delta_pp || [];
    if (mode === 'overlap') return cell.top_by_overlap || [];
    return cell.top_by_lift || [];
  }

  function pickDefaultCell(data, mode) {
    const cells = (data && data.cells) || {};
    let bestKey = null;
    let bestScore = -Infinity;
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        const key = `${r}_${c}`;
        const list = getCellList(cells[key], mode);
        if (!list.length) continue;
        const item = list[0];
        const sc = mode === 'delta_pp' ? (item.delta_pp || 0) : mode === 'overlap' ? (item.overlap || 0) : (item.lift_smooth || 0);
        if (sc > bestScore) {
          bestScore = sc;
          bestKey = key;
        }
      }
    }
    return bestKey;
  }

  function formatDotDate(s) {
    return String(s || '').replace(/-/g, '.');
  }

  function getOrderedMatrixStreamers() {
    const g = matrixState.graphData || graphCache.get(`${matrixState.win}_all`) || curGraph;
    const nodeMap = new Map();
    if (g && Array.isArray(g.nodes)) {
      g.nodes.forEach(n => nodeMap.set(Number(n.ruid), n));
    }
    const baseList = (manifest && Array.isArray(manifest.streamers) && manifest.streamers.length)
      ? manifest.streamers.map(s => {
          const ruid = Number(s.ruid);
          const nd = nodeMap.get(ruid) || {};
          return {
            ruid,
            name: s.name || nd.name || String(ruid),
            en: s.en || '',
            gen: s.gen || nd.gen || '',
            group: s.group || nd.group || '',
            medal_name: s.medal_name || nd.medal_name || '',
            lit_users: Number(nd.lit_users) || 0,
            cross_users: Number(nd.cross_users) || 0,
            cross_ratio: Number(nd.cross_ratio) || 0,
            color: groupColor(s.group || nd.group || ''),
          };
        })
      : Array.from(nodeMap.values()).map(nd => ({
          ruid: Number(nd.ruid),
          name: nd.name || String(nd.ruid),
          en: '',
          gen: nd.gen || '',
          group: nd.group || '',
          medal_name: nd.medal_name || '',
          lit_users: Number(nd.lit_users) || 0,
          cross_users: Number(nd.cross_users) || 0,
          cross_ratio: Number(nd.cross_ratio) || 0,
          color: groupColor(nd.group || ''),
        }));
    baseList.sort((a, b) => b.lit_users - a.lit_users || a.name.localeCompare(b.name, 'zh-CN'));
    return baseList;
  }

  function pickDefaultMatrixRuid() {
    if (selectedIdx >= 0 && nodes[selectedIdx]) return nodes[selectedIdx].ruid;
    if (streamerByRuid.has(DEFAULT_MATRIX_RUID)) return DEFAULT_MATRIX_RUID;
    const ordered = getOrderedMatrixStreamers();
    if (ordered.length) return ordered[0].ruid;
    return DEFAULT_MATRIX_RUID;
  }

  function getMatrixHeroContext() {
    const sMeta = streamerByRuid.get(matrixState.ruid) || {};
    const data = matrixState.data;
    const g = matrixState.graphData || graphCache.get(`${matrixState.win}_all`) || curGraph;
    const gNodes = (g && g.nodes) || [];
    const gNode = gNodes.find(n => Number(n.ruid) === Number(matrixState.ruid)) || null;
    const gMeta = (g && g.meta) || {};
    const name = sMeta.name || (data && data.name) || (gNode && gNode.name) || String(matrixState.ruid || '');
    const gen = sMeta.gen || (gNode && gNode.gen) || '';
    const medalName = sMeta.medal_name || (gNode && gNode.medal_name) || '';
    const rowTotals = (data && data.row_totals) || (gNode && gNode.level_dist) || [0, 0, 0, 0, 0];
    const rowSum = rowTotals.reduce((a, b) => a + (Number(b) || 0), 0);
    const litUsers = rowSum > 0 ? rowSum : (Number(gNode && gNode.lit_users) || 0);
    const crossUsers = gNode ? (Number(gNode.cross_users) || 0) : null;
    const crossRatio = gNode ? (Number(gNode.cross_ratio) || 0) : null;
    const actualDays = (data && data.actual_days) || gMeta.actual_days || (manifest && manifest.actual_days) || 1;
    const streamerCount = gMeta.streamer_count || (manifest && manifest.streamers && manifest.streamers.length) || 112;
    const latest = (manifest && manifest.latest_date) || '';
    const dateRange = (Array.isArray(gMeta.date_range) && gMeta.date_range.length === 2)
      ? gMeta.date_range
      : [latest, latest];
    return {
      sMeta,
      name,
      gen,
      medalName,
      grpCol: groupColor(sMeta.group || (gNode && gNode.group)),
      rowTotals,
      litUsers,
      crossUsers,
      crossRatio,
      actualDays,
      streamerCount,
      dateRange,
    };
  }

  function computeMintCellTint(top, mode, maxOv, isDark) {
    let intensity = 0;
    let isSubtle = false;
    if (mode === 'delta_pp') {
      const dp = Number(top.delta_pp) || 0;
      intensity = Math.min(1, Math.pow(Math.max(0, dp) / 18, 0.65));
      isSubtle = dp < 1.0;
    } else if (mode === 'overlap') {
      const ov = Number(top.overlap) || 0;
      intensity = Math.min(1, Math.sqrt(Math.max(0, ov) / Math.max(maxOv, 1)));
      isSubtle = ov < 10;
    } else {
      const lf = Number(top.lift_smooth) || 1;
      intensity = Math.min(1, Math.max(0, Math.log(Math.max(1, lf)) / Math.log(5.5)));
      isSubtle = lf < 1.35;
    }
    if (isDark) {
      const bgA = (0.06 + 0.34 * intensity).toFixed(2);
      const bdA = (0.12 + 0.28 * intensity).toFixed(2);
      return {
        bg: `rgba(20, 184, 166, ${bgA})`,
        border: `rgba(45, 212, 191, ${bdA})`,
        isSubtle,
      };
    }
    const bgA = (0.04 + 0.36 * intensity).toFixed(2);
    const bdA = (0.08 + 0.24 * intensity).toFixed(2);
    return {
      bg: `rgba(13, 148, 136, ${bgA})`,
      border: `rgba(13, 148, 136, ${bdA})`,
      isSubtle,
    };
  }

  function renderMatrixSearchCombo(query) {
    const A = window.VRApp;
    const combo = document.getElementById('fans-matrix-combo');
    if (!combo || !A) return;
    const ordered = getOrderedMatrixStreamers();
    const q = (query || '').trim().toLowerCase();
    const curMeta = streamerByRuid.get(matrixState.ruid);
    const matches = (!q || (curMeta && q === curMeta.name.toLowerCase()))
      ? ordered.slice(0, 18)
      : ordered.filter(s =>
          s.name.toLowerCase().includes(q) ||
          s.en.toLowerCase().includes(q) ||
          s.medal_name.toLowerCase().includes(q) ||
          s.gen.toLowerCase().includes(q) ||
          String(s.ruid).includes(q)
        ).slice(0, 20);

    if (!matches.length) {
      combo.innerHTML = `<div class="combo-item muted">未找到匹配的 VR 主播</div>`;
      combo.classList.remove('hidden');
      return;
    }

    combo.innerHTML = matches.map(s => {
      const isCur = Number(s.ruid) === Number(matrixState.ruid);
      return `
        <div class="combo-item" data-mcombo-ruid="${s.ruid}" style="${isCur ? 'background:var(--primary-soft);' : ''}">
          <span style="display:inline-flex;align-items:center;gap:7px;min-width:0;">
            ${A.renderStreamerAvatarHtml(s.name, 22, s.color)}
            <strong>${esc(s.name)}</strong>
            ${s.gen ? `<span class="xs muted">${esc(s.gen)}</span>` : ''}
            ${s.medal_name ? `<span class="xs muted">「${esc(s.medal_name)}」</span>` : ''}
          </span>
          <span class="mono xs muted">${s.lit_users > 0 ? `${s.lit_users.toLocaleString()} 人` : '—'}</span>
        </div>
      `;
    }).join('');
    combo.classList.remove('hidden');

    combo.querySelectorAll('[data-mcombo-ruid]').forEach(el => {
      el.addEventListener('click', () => {
        const nextRuid = Number(el.dataset.mcomboRuid);
        combo.classList.add('hidden');
        if (nextRuid && nextRuid !== matrixState.ruid) {
          openMatrix(nextRuid, { win: matrixState.win, pushHistory: true });
        }
      });
    });
  }

  function renderMatrixControls() {
    const A = window.VRApp;
    if (!A || !manifest) return;

    const navLeft = document.getElementById('fans-matrix-nav-left');
    const searchInp = document.getElementById('fans-matrix-search');
    const prevBtn = document.getElementById('fans-matrix-prev-btn');
    const nextBtn = document.getElementById('fans-matrix-next-btn');
    const hotWrap = document.getElementById('fans-matrix-hot-chips');
    const expBtn = document.getElementById('fans-matrix-export-btn');

    const ordered = getOrderedMatrixStreamers();
    const curIdx = ordered.findIndex(s => Number(s.ruid) === Number(matrixState.ruid));
    const hasPrev = curIdx > 0;
    const hasNext = curIdx >= 0 && curIdx + 1 < ordered.length;

    if (navLeft) {
      const backLabel = matrixState.returnSubView === 'trends' ? '← 返回活跃榜' : '← 返回星图';
      const prevHist = matrixState.history.length ? matrixState.history[matrixState.history.length - 1] : null;
      navLeft.innerHTML = `
        <button class="btn btn-sm" data-mnav="back-sub">${backLabel}</button>
        ${prevHist ? `<button class="btn btn-sm" data-mnav="back-hist" title="返回上一位查看的主播">← 返回 ${esc(prevHist.name || '上一位')}</button>` : ''}
      `;
      const bSub = navLeft.querySelector('[data-mnav="back-sub"]');
      if (bSub) bSub.addEventListener('click', () => switchSubView(matrixState.returnSubView || 'graph'));
      const bHist = navLeft.querySelector('[data-mnav="back-hist"]');
      if (bHist) bHist.addEventListener('click', () => {
        const prev = matrixState.history.pop();
        if (prev) openMatrix(prev.ruid, { win: prev.win, keepHistory: true });
      });
    }

    if (searchInp && document.activeElement !== searchInp) {
      const curMeta = streamerByRuid.get(matrixState.ruid);
      searchInp.value = curMeta ? curMeta.name : '';
    }

    if (prevBtn) {
      prevBtn.disabled = !hasPrev;
      prevBtn.style.opacity = hasPrev ? '' : '0.45';
      prevBtn.style.cursor = hasPrev ? '' : 'not-allowed';
      prevBtn.title = hasPrev ? `上一位：${ordered[curIdx - 1].name}` : '已是第一位主播';
    }
    if (nextBtn) {
      nextBtn.disabled = !hasNext;
      nextBtn.style.opacity = hasNext ? '' : '0.45';
      nextBtn.style.cursor = hasNext ? '' : 'not-allowed';
      nextBtn.title = hasNext ? `下一位：${ordered[curIdx + 1].name}` : '已是最后一位主播';
    }

    if (hotWrap) {
      const top8 = ordered.slice(0, 8);
      hotWrap.innerHTML = `<span class="xs muted" style="white-space:nowrap;margin-right:2px;">热门直达:</span>` +
        top8.map(s => {
          const active = Number(s.ruid) === Number(matrixState.ruid);
          return `<button type="button" class="btn btn-sm matrix-hot-chip${active ? ' active' : ''}" data-mhot-ruid="${s.ruid}">${A.renderStreamerAvatarHtml(s.name, 18, active ? '#ffffff' : s.color)}<span>${esc(s.name)}</span></button>`;
        }).join('');
      hotWrap.querySelectorAll('[data-mhot-ruid]').forEach(btn => {
        btn.addEventListener('click', () => {
          const nextRuid = Number(btn.dataset.mhotRuid);
          if (nextRuid && nextRuid !== matrixState.ruid) {
            openMatrix(nextRuid, { win: matrixState.win, pushHistory: true });
          }
        });
      });
    }

    document.querySelectorAll('.fm-win-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.fmwin === matrixState.win);
    });
    document.querySelectorAll('.fm-sort-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.fmsort === matrixState.sortMode);
    });

    if (expBtn) {
      const ready = Boolean(matrixState.data && !matrixState.loading);
      expBtn.disabled = !ready;
      expBtn.style.opacity = ready ? '' : '0.5';
    }
  }

  function renderHeroAvatarHtml(name, grpCol) {
    const A = window.VRApp;
    const url = A && A.getStreamerAvatarDataUrl ? A.getStreamerAvatarDataUrl(name) : '';
    if (url) {
      return `<img src="${url}" alt="${esc(name)}" class="matrix-hero-avatar" />`;
    }
    const ch = (String(name || '?').trim()[0] || '?').toUpperCase();
    const bg = grpCol || (A && A.hashColor ? A.hashColor(name) : '#0d9488');
    return `<span class="matrix-hero-avatar-mono" style="background:${bg};">${esc(ch)}</span>`;
  }

  function renderMatrixBoardInto(container, opts = {}) {
    const A = window.VRApp;
    if (!container || !A) return;
    const ctx = getMatrixHeroContext();
    const {
      name, gen, medalName, grpCol, rowTotals,
      litUsers, crossUsers, crossRatio, actualDays, streamerCount, dateRange,
    } = ctx;
    const inTieba = hasTiebaProfile(name);
    const winDesc = WIN_HERO_DESC[matrixState.win] || WIN_LABELS[matrixState.win] || matrixState.win;
    const d0 = formatDotDate(dateRange[0] || (manifest && manifest.latest_date) || '');
    const d1 = formatDotDate(dateRange[1] || d0);
    const dateRangeTxt = d0 && d1 ? `${d0} — ${d1}` : (d0 || '—');
    const crossHtml = (crossUsers != null && crossRatio != null)
      ? ` &nbsp;&nbsp; 跨直播间 <span class="mono">${crossUsers.toLocaleString()}</span> 人（<span class="mono">${(crossRatio * 100).toFixed(1)}%</span>）`
      : '';

    const heroHtml = opts.hideHero ? '' : `
      <div class="matrix-hero">
        <div class="matrix-hero-left">
          ${renderHeroAvatarHtml(name, grpCol)}
          <div style="min-width:0;">
            <div class="matrix-hero-eyebrow">VirtuaReal ${streamerCount} 位主播 &nbsp;/&nbsp; ${esc(winDesc)} · 已累计 ${actualDays} 天</div>
            <div class="matrix-hero-title">${esc(name)} · 勋章等级与粉丝重合</div>
            <div class="matrix-hero-pills">
              ${gen ? `<span class="matrix-hero-pill static">${esc(gen)}</span>` : ''}
              ${medalName ? `<span class="matrix-hero-pill static">🏷️ ${esc(medalName)}</span>` : ''}
              <a href="https://space.bilibili.com/${matrixState.ruid}" target="_blank" rel="noopener noreferrer" class="matrix-hero-pill">📺 B站主页</a>
              <button type="button" class="matrix-hero-pill" data-mboard-act="open-tieba" ${inTieba ? '' : 'disabled title="近30天贴吧讨论未进入 Top 60"'}>📋 贴吧热度</button>
            </div>
          </div>
        </div>
        <div class="matrix-hero-right">
          <div class="matrix-hero-dates mono">${esc(dateRangeTxt)}</div>
          <div class="matrix-hero-stats">本直播间 <span class="mono">${litUsers.toLocaleString()}</span> 人${crossHtml}</div>
        </div>
      </div>
    `;

    if (matrixState.loading) {
      container.innerHTML = `${heroHtml}<div class="status-banner" style="padding:48px 18px;">正在加载 ${esc(name)} 的 5×5 勋章等级重合矩阵…</div>`;
      bindMatrixHeroButtons(container, name, inTieba, opts.isModal);
      return;
    }

    const data = matrixState.data;
    if (matrixState.error || !data) {
      container.innerHTML = `
        ${heroHtml}
        <div class="fans-empty-state">
          <div class="sm" style="font-weight:700;">未能加载 ${esc(name)} 的 5×5 勋章重合矩阵</div>
          <div class="xs muted">${esc(matrixState.error || '该主播在当前观测窗口内暂无亮牌重合数据')}</div>
        </div>
      `;
      bindMatrixHeroButtons(container, name, inTieba, opts.isModal);
      return;
    }

    const mode = matrixState.sortMode;
    const cells = data.cells || {};
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

    let maxOv = 1;
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        const list = getCellList(cells[`${r}_${c}`], mode);
        if (list[0] && list[0].overlap > maxOv) maxOv = list[0].overlap;
      }
    }

    let rowsHtml = '';
    for (let r = 0; r < 5; r++) {
      const rTot = Number(rowTotals[r]) || 0;
      let tds = `
        <td class="matrix-row-hdr">
          <div class="matrix-row-lvl"><span class="matrix-lvl-dot" style="background:${MATRIX_BIN_DOTS[r]};"></span>${MATRIX_BIN_LABELS[r]}</div>
          <div class="matrix-row-cnt mono">${rTot.toLocaleString()} 人</div>
        </td>
      `;

      for (let c = 0; c < 5; c++) {
        const key = `${r}_${c}`;
        const list = getCellList(cells[key], mode);
        const top = list[0];
        if (!top) {
          tds += `<td><div class="matrix-cell matrix-cell-empty"><span class="mono muted">—</span></div></td>`;
          continue;
        }

        const tMeta = streamerByRuid.get(Number(top.ruid)) || {};
        const tName = top.name || tMeta.name || String(top.ruid);
        const tint = computeMintCellTint(top, mode, maxOv, isDark);
        const isActive = matrixState.selectedCell === key;

        const ovNum = Number(top.overlap) || 0;
        const lfNum = Number(top.lift_smooth) || 0;
        const loNum = Number(top.lift_lower) || 0;
        const dpNum = Number(top.delta_pp) || 0;
        const gNum = Number(top.g_score) || 0;
        const dpFmt = `${dpNum >= 0 ? '+' : ''}${dpNum.toFixed(2)}`;
        const valCls = `matrix-cell-val${tint.isSubtle ? ' subtle' : ''}`;

        let line2Html = '';
        if (mode === 'delta_pp') {
          line2Html = `<span class="matrix-cell-muted">${ovNum.toLocaleString()} 人</span><span class="${valCls}">${dpFmt}</span>`;
        } else if (mode === 'overlap') {
          line2Html = `<span class="${valCls}">${ovNum.toLocaleString()} 人</span><span class="matrix-cell-muted">(${lfNum.toFixed(2)}×)</span>`;
        } else {
          line2Html = `<span class="matrix-cell-muted">${ovNum.toLocaleString()} 人</span><span class="${valCls}">${lfNum.toFixed(2)}×</span>`;
        }

        const tipTxt = `${MATRIX_BIN_LABELS[r]} × 对方 ${MATRIX_BIN_LABELS[c]} · ${tName}｜平滑倍率 ${lfNum.toFixed(2)}×｜95%置信下界 ${loNum.toFixed(2)}×｜高出基准 ${dpFmt}pp｜G=${gNum.toFixed(1)}｜重合 ${ovNum.toLocaleString()} 人`;

        tds += `
          <td>
            <button type="button" class="matrix-cell${isActive ? ' active' : ''}" data-mcell="${key}" style="background:${tint.bg};border-color:${isActive ? '' : tint.border};" title="${esc(tipTxt)}">
              <div class="matrix-cell-line1">
                ${A.renderStreamerAvatarHtml(tName, 28)}
                <span class="matrix-cell-name">${esc(tName)}</span>
              </div>
              <div class="matrix-cell-line2 mono">${line2Html}</div>
            </button>
          </td>
        `;
      }
      rowsHtml += `<tr>${tds}</tr>`;
    }

    // Inline Top-5 breakdown for clicked cell
    const selKey = matrixState.selectedCell;
    let top5Html = `<div class="xs muted">点击上方任意有数据的单元格，展开该等级组合的 Top 5 关联主播完整统计明细。</div>`;
    if (selKey && cells[selKey]) {
      const [sr, sc] = selKey.split('_').map(Number);
      const list = getCellList(cells[selKey], mode).slice(0, 5);
      const sortTitle = METRIC_TITLES[mode] || METRIC_TITLES.lift;
      if (list.length) {
        top5Html = `
          <div class="between">
            <div class="row" style="gap:7px;">
              <strong class="sm">Top ${list.length} 关联主播明细</strong>
              <span class="badge"><span class="matrix-lvl-dot" style="background:${MATRIX_BIN_DOTS[sr]};margin-right:4px;"></span>本房 ${MATRIX_BIN_LABELS[sr]} × <span class="matrix-lvl-dot" style="background:${MATRIX_BIN_DOTS[sc]};margin:0 4px 0 3px;"></span>对方 ${MATRIX_BIN_LABELS[sc]}</span>
              <span class="xs muted">${esc(sortTitle)}</span>
            </div>
            <span class="xs muted">点击任意主播切换至 TA 的 5×5 矩阵 →</span>
          </div>
          <div class="matrix-top5-grid">
            ${list.map((it, idx) => {
              const tMeta = streamerByRuid.get(Number(it.ruid)) || {};
              const tName = it.name || tMeta.name || String(it.ruid);
              const tCol = groupColor(tMeta.group);
              const dp = Number(it.delta_pp) || 0;
              const ex = Number(it.excess_cnt) || 0;
              const ov = Number(it.overlap) || 0;
              const lf = Number(it.lift_smooth) || 0;
              const lo = Number(it.lift_lower) || 0;
              const gs = Number(it.g_score) || 0;
              const primVal = mode === 'delta_pp'
                ? `${dp >= 0 ? '+' : ''}${dp.toFixed(2)}`
                : mode === 'overlap'
                  ? `${ov.toLocaleString()} 人`
                  : `${lf.toFixed(2)}×`;
              return `
                <div class="matrix-top5-item" data-jump-ruid="${Number(it.ruid)}">
                  <div class="between" style="flex-wrap:nowrap;">
                    <div class="row" style="gap:7px;flex-wrap:nowrap;min-width:0;">
                      <span class="mono" style="font-weight:800;color:${idx === 0 ? 'var(--gold)' : 'var(--muted)'};">#${idx + 1}</span>
                      ${A.renderStreamerAvatarHtml(tName, 26, tCol)}
                      <div style="min-width:0;">
                        <div style="font-weight:700;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(tName)}</div>
                        <div class="xs muted">${esc(tMeta.gen || groupLabel(tMeta.group))}</div>
                      </div>
                    </div>
                    <span class="mono" style="font-weight:800;font-size:14px;color:${isDark ? '#5eead4' : '#0c5860'};flex-shrink:0;">${primVal}</span>
                  </div>
                  <div class="muted mono" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px 6px;font-size:11px;line-height:1.35;">
                    <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">倍率 <b style="color:var(--fg);">${lf.toFixed(2)}×</b></span>
                    <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">95%下界 <b style="color:var(--fg);">${lo.toFixed(2)}×</b></span>
                    <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Δ基准 <b style="color:${isDark ? '#5eead4' : '#0f766e'};">${dp >= 0 ? '+' : ''}${dp.toFixed(2)}pp</b></span>
                    <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">超额 <b style="color:var(--c5);">${ex >= 0 ? '+' : ''}${ex.toFixed(1)}</b></span>
                    <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">G-test <b style="color:var(--fg);">${gs.toFixed(1)}</b></span>
                    <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">重合 <b style="color:var(--fg);">${ov.toLocaleString()}人</b></span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `;
      }
    }

    const formulaHtml = `
      <div class="matrix-formula-footer">
        <div class="matrix-formula-intro">
          将 ${streamerCount} 个直播间的亮牌账号去重，按账号在本直播间以外出现的直播间数 <i style="font-family:Georgia,serif;">k</i> 自适应分箱（0, 1, 2, 3, 4-5, 6-9, 10-15, 16+，稀少高箱向左合并），并用 Leave-one-out 剔除本直播间自身计算无污染基准率：
        </div>
        <div class="matrix-formula-eq">
          <span style="font-weight:700;">基准率 <i style="font-family:Georgia,serif;">E</i> =</span>
          <span class="m-sigma-wrap"><span class="m-sigma">&Sigma;</span><span class="m-sigma-sub">b</span></span>
          <span class="m-frac">
            <span class="m-frac-num">本行属于第 <i style="font-family:Georgia,serif;">b</i> 箱人数</span>
            <span class="m-frac-den">本直播间该行总人数</span>
          </span>
          <span style="font-weight:600;">&times;</span>
          <span class="m-frac">
            <span class="m-frac-num">第 <i style="font-family:Georgia,serif;">b</i> 箱中剔除本房后属对方该档人数</span>
            <span class="m-frac-den">第 <i style="font-family:Georgia,serif;">b</i> 箱剔除本房总人数</span>
          </span>
          <span style="margin-left:4px;">，期望重合 <span class="mono" style="font-weight:600;">&mu; = n &times; E</span></span>
        </div>
        <div class="matrix-formula-subeq">
          <span style="display:inline-flex;align-items:center;gap:4px;">
            <span>平滑倍率 <b class="mono">L</b> =</span>
            <span class="m-frac">
              <span class="m-frac-num mono">X + 5</span>
              <span class="m-frac-den mono">&mu; + 5</span>
            </span>
          </span>
          <span class="muted">&middot;</span>
          <span>95% 置信下界 <span class="mono"><b>L</b><sub>lower</sub> = Gamma<sup>&minus;1</sup>(0.05; X+2, &mu;+2)</span></span>
          <span class="muted">&middot;</span>
          <span>高出基准百分点 <span class="mono"><b>&Delta;pp</b> = (X/n &minus; E) &times; 100</span></span>
        </div>
        <div class="matrix-formula-note">
          贝叶斯平滑先验（m = 5）与 Gamma-Poisson 95% 置信下界（m<sub>0</sub> = 2）可同时消除纯差值（O &minus; E）对大直播间人气的天然倾斜，以及裸倍率（O / E）下 1 人偶然重合带来的极小样本噪声。
        </div>
      </div>
    `;

    const secSortControls = opts.isModal ? `
      <div class="scroll-row" style="margin-bottom:12px;">
        <span class="xs muted" style="white-space:nowrap;">口径:</span>
        <button class="btn btn-sm fm-sort-btn${mode === 'lift' ? ' active' : ''}" data-msort="lift">贝叶斯平滑倍率 (推荐)</button>
        <button class="btn btn-sm fm-sort-btn${mode === 'delta_pp' ? ' active' : ''}" data-msort="delta_pp">高出基准百分点</button>
        <button class="btn btn-sm fm-sort-btn${mode === 'overlap' ? ' active' : ''}" data-msort="overlap">绝对重合人数</button>
      </div>
    ` : '';

    container.innerHTML = `
      ${heroHtml}
      <div class="matrix-board-body">
        ${secSortControls}
        <div class="matrix-sec-hdr">
          <div class="matrix-sec-title-wrap">
            <span class="matrix-sec-bar"></span>
            <span class="matrix-sec-title">${esc(METRIC_TITLES[mode] || METRIC_TITLES.lift)}</span>
          </div>
          <span class="xs muted">点击任意单元格展开该等级组合 Top 5 关联主播</span>
        </div>

        <div class="matrix-scroll">
          <table class="matrix-table">
            <thead>
              <tr>
                <th>本直播间 ↓ &nbsp;对方 →</th>
                ${MATRIX_BIN_LABELS.map((lbl, idx) => `<th><span class="matrix-lvl-dot" style="background:${MATRIX_BIN_DOTS[idx]};"></span>${lbl}</th>`).join('')}
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>

        <div class="matrix-top5-panel">${top5Html}</div>
        ${formulaHtml}
      </div>
    `;

    bindMatrixHeroButtons(container, name, inTieba, opts.isModal);

    container.querySelectorAll('[data-msort]').forEach(btn => {
      btn.addEventListener('click', () => {
        matrixState.sortMode = btn.dataset.msort;
        if (!matrixState.selectedCell || !getCellList(cells[matrixState.selectedCell], matrixState.sortMode).length) {
          matrixState.selectedCell = pickDefaultCell(data, matrixState.sortMode);
        }
        renderActiveMatrixView();
      });
    });

    container.querySelectorAll('[data-mcell]').forEach(btn => {
      btn.addEventListener('click', () => {
        matrixState.selectedCell = btn.dataset.mcell;
        renderActiveMatrixView();
      });
    });

    container.querySelectorAll('[data-jump-ruid]').forEach(card => {
      card.addEventListener('click', () => {
        const nextRuid = Number(card.dataset.jumpRuid);
        if (nextRuid) {
          openMatrix(nextRuid, { win: matrixState.win, pushHistory: true, modal: Boolean(opts.isModal) });
        }
      });
    });
  }

  function bindMatrixHeroButtons(container, name, inTieba, isModal) {
    const A = window.VRApp;
    const tbBtn = container.querySelector('[data-mboard-act="open-tieba"]');
    if (tbBtn && inTieba && A) {
      tbBtn.addEventListener('click', () => {
        if (isModal) closeMatrix();
        A.jumpToStreamer(name);
      });
    }
  }

  function exportCurrentMatrixPng() {
    if (!matrixState.data || !window.VRPng || !window.VRPng.exportFansMatrix) return;
    const ctx = getMatrixHeroContext();
    window.VRPng.exportFansMatrix(ctx.sMeta, matrixState.data, matrixState.sortMode, manifest, {
      lit_users: ctx.litUsers,
      cross_users: ctx.crossUsers,
      cross_ratio: ctx.crossRatio,
      date_range: ctx.dateRange,
      streamer_count: ctx.streamerCount,
    });
  }

  function getCurrentHash() {
    if (subView === 'matrix') {
      const ruid = matrixState.ruid || pickDefaultMatrixRuid();
      const params = new URLSearchParams();
      if (matrixState.win) params.set('win', matrixState.win);
      if (matrixState.sortMode) params.set('sort', matrixState.sortMode);
      const qs = params.toString();
      return ruid ? `#fans/matrix/${ruid}${qs ? '?' + qs : ''}` : `#fans/matrix${qs ? '?' + qs : ''}`;
    }
    if (subView === 'trends') return '#fans/trends';
    if (subView === 'method') return '#fans/method';
    // Graph view
    const params = new URLSearchParams();
    if (curWin && curWin !== '30d') params.set('win', curWin);
    if (curTier && curTier !== 'all') params.set('tier', curTier);
    if (selectedIdx >= 0 && nodes[selectedIdx]) params.set('focus', String(nodes[selectedIdx].ruid));
    const qs = params.toString();
    return qs ? `#fans/graph?${qs}` : '#fans';
  }

  function syncFansRouteHash(force) {
    const A = window.VRApp;
    if (!A || !A.state || A.state.currentTab !== 'fans') return;
    if (typeof A.syncRouteHash === 'function') {
      A.syncRouteHash(getCurrentHash(), { force: Boolean(force) });
    }
  }

  function resolveStreamerRuid(token) {
    if (token == null || token === '') return null;
    const raw = String(token).trim();
    if (!raw) return null;
    const num = Number(raw);
    if (!isNaN(num) && num > 0 && streamerByRuid.has(num)) return num;
    const lower = raw.toLowerCase();
    for (const s of streamerByRuid.values()) {
      if (s.name === raw) return Number(s.ruid);
    }
    for (const s of streamerByRuid.values()) {
      if (
        (s.name && s.name.toLowerCase() === lower) ||
        (s.en && s.en.toLowerCase() === lower) ||
        (s.medal_name && s.medal_name.toLowerCase() === lower) ||
        (s.uname && s.uname.toLowerCase() === lower)
      ) {
        return Number(s.ruid);
      }
    }
    if (!isNaN(num) && num > 0) return num;
    return null;
  }

  async function applyRoute(sub, arg, params) {
    if (!manifest) {
      await loadManifest();
      if (!manifest) return;
    }
    const p = params instanceof URLSearchParams ? params : new URLSearchParams(params || '');
    const validWins = new Set((manifest.windows && manifest.windows.length) ? manifest.windows : ['7d', '30d', '90d', 'all']);
    const validTiers = new Set((manifest.tiers && manifest.tiers.length) ? manifest.tiers : ['all', 'casual', 'mid', 'core', 'guard']);
    const validSorts = new Set(['lift', 'delta_pp', 'overlap']);

    const subNorm = String(sub || '').trim().toLowerCase();
    if (subNorm === 'matrix') {
      const qWin = (p.get('win') || '').trim();
      const qSort = (p.get('sort') || '').trim();
      if (qWin && validWins.has(qWin)) matrixState.win = qWin;
      if (qSort && validSorts.has(qSort)) matrixState.sortMode = qSort;
      const targetRuid = resolveStreamerRuid(arg) || pickDefaultMatrixRuid();
      await openMatrix(targetRuid, { win: matrixState.win, noScroll: true, fromRoute: true });
      return;
    }
    if (subNorm === 'trends') {
      await switchSubView('trends', { fromRoute: true });
      return;
    }
    if (subNorm === 'method') {
      await switchSubView('method', { fromRoute: true });
      return;
    }

    // Default: graph view (`#fans` or `#fans/graph?...`)
    const qWin = (p.get('win') || '').trim();
    const qTier = (p.get('tier') || '').trim();
    const qFocus = (p.get('focus') || arg || '').trim();
    if (qWin && validWins.has(qWin)) {
      curWin = qWin;
      document.querySelectorAll('.fans-win-btn').forEach(b => b.classList.toggle('active', b.dataset.fwin === curWin));
    }
    if (qTier && validTiers.has(qTier)) {
      curTier = qTier;
      document.querySelectorAll('.fans-tier-btn').forEach(b => b.classList.toggle('active', b.dataset.ftier === curTier));
    }
    await switchSubView('graph', { fromRoute: true });
    if (qFocus) {
      const focusRuid = resolveStreamerRuid(qFocus);
      const idx = nodes.findIndex(nd => (focusRuid != null && nd.ruid === focusRuid) || nd.name === qFocus);
      if (idx >= 0) {
        focusNodeSmooth(idx);
      }
    }
  }

  function renderMatrixBoard() {
    renderMatrixControls();
    const board = document.getElementById('fans-matrix-board');
    if (board) renderMatrixBoardInto(board, { isModal: false });
  }

  function renderActiveMatrixView() {
    if (matrixState.open) {
      renderMatrixModal();
    }
    if (subView === 'matrix') {
      renderMatrixBoard();
      syncFansRouteHash();
    }
  }

  async function fetchAndRenderMatrix(ruid, win, opts = {}) {
    const reqId = ++matrixReqSeq;
    matrixState.ruid = Number(ruid);
    matrixState.win = win;
    matrixState.loading = true;
    matrixState.error = '';
    matrixState.data = null;
    matrixState.selectedCell = null;

    renderActiveMatrixView();

    try {
      const [gData, mData] = await Promise.all([
        loadGraph(win, 'all'),
        loadMatrix(win, ruid),
      ]);
      if (reqId !== matrixReqSeq) return;
      if (gData) {
        matrixState.graphData = gData;
        if (!curGraph) curGraph = gData;
      }
      matrixState.data = mData;
      matrixState.loading = false;
      matrixState.selectedCell = pickDefaultCell(mData, matrixState.sortMode);
      hydrateKpis();
      renderActiveMatrixView();
    } catch (err) {
      if (reqId !== matrixReqSeq) return;
      matrixState.loading = false;
      matrixState.error = err && err.message ? err.message : '加载失败';
      renderActiveMatrixView();
    }
  }

  async function openMatrix(ruid, opts = {}) {
    if (!manifest) {
      await loadManifest();
      if (!manifest) return;
    }

    const numRuid = Number(ruid) || pickDefaultMatrixRuid();
    if (!numRuid) return;

    const prevMeta = matrixState.ruid ? streamerByRuid.get(matrixState.ruid) : null;
    if (opts.pushHistory && matrixState.ruid && matrixState.ruid !== numRuid) {
      matrixState.history.push({
        ruid: matrixState.ruid,
        win: matrixState.win,
        name: (prevMeta && prevMeta.name) || (matrixState.data && matrixState.data.name) || String(matrixState.ruid),
      });
    } else if (!opts.pushHistory && !opts.keepHistory) {
      matrixState.history = [];
    }

    const targetWin = opts.win || ((opts.pushHistory || opts.keepHistory) ? matrixState.win : curWin) || '30d';

    // Optional legacy modal mode if explicitly requested
    if (opts.modal) {
      matrixState.open = true;
      const backdrop = document.getElementById('fans-matrix-backdrop');
      if (backdrop) {
        backdrop.classList.remove('hidden');
        document.body.style.overflow = 'hidden';
      }
      await fetchAndRenderMatrix(numRuid, targetWin, opts);
      return;
    }

    // Default: route directly into spacious full-width inline `🧩 分等级关联矩阵` sub-view!
    if (subView !== 'matrix' && !opts.pushHistory && !opts.keepHistory) {
      matrixState.returnSubView = subView === 'trends' ? 'trends' : 'graph';
    }
    if (!opts.fromRoute && window.VRApp && window.VRApp.state && window.VRApp.state.currentTab !== 'fans' && window.VRApp.switchTab) {
      window.VRApp.switchTab('fans', { fromRoute: true, skipFansRender: true });
    }
    subView = 'matrix';
    const tip = document.getElementById('fans-trend-tooltip');
    if (tip) tip.classList.add('hidden');
    document.querySelectorAll('.fans-sub-btn').forEach(b => b.classList.toggle('active', b.dataset.fview === 'matrix'));
    ['graph', 'matrix', 'trends', 'method'].forEach(v => {
      const el = document.getElementById('fans-view-' + v);
      if (el) el.classList.toggle('hidden', v !== 'matrix');
    });

    await fetchAndRenderMatrix(numRuid, targetWin, opts);
    if (!opts.fromRoute) syncFansRouteHash();
    const viewEl = document.getElementById('fans-view-matrix');
    if (viewEl && typeof viewEl.scrollIntoView === 'function' && !opts.noScroll) {
      viewEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function closeMatrix() {
    matrixState.open = false;
    const backdrop = document.getElementById('fans-matrix-backdrop');
    if (backdrop) backdrop.classList.add('hidden');
    const detailBackdrop = document.getElementById('detail-modal-backdrop');
    if (!detailBackdrop || detailBackdrop.classList.contains('hidden')) {
      document.body.style.overflow = '';
    }
  }

  function renderMatrixModal() {
    const A = window.VRApp;
    const topbar = document.getElementById('fans-matrix-topbar');
    const bodyEl = document.getElementById('fans-matrix-body');
    if (!topbar || !bodyEl || !A || !matrixState.open) return;

    const ctx = getMatrixHeroContext();
    const { name, gen, medalName, grpCol, litUsers, actualDays } = ctx;
    const inTieba = hasTiebaProfile(name);
    const windows = (manifest && manifest.windows) || ['7d', '30d', '90d', 'all'];
    const prevHist = matrixState.history.length ? matrixState.history[matrixState.history.length - 1] : null;
    const backBtn = prevHist
      ? `<button class="btn btn-sm" data-mact="back" title="返回上一位主播矩阵">← 返回 ${esc(prevHist.name || '')}</button>`
      : '';

    topbar.innerHTML = `
      <div class="row" style="gap:10px;flex-wrap:nowrap;min-width:0;flex:1;">
        ${backBtn}
        ${A.renderStreamerAvatarHtml(name, 46, grpCol)}
        <div style="min-width:0;">
          <div class="row" style="gap:6px;">
            <strong style="font-size:17.5px;">${esc(name)}</strong>
            ${gen ? `<span class="badge">${esc(gen)}</span>` : ''}
            ${medalName ? `<span class="fans-medal-tag">🏷️ ${esc(medalName)}</span>` : ''}
          </div>
          <div class="xs muted" style="margin-top:2px;">
            5×5 勋章等级重合矩阵 · ${WIN_LABELS[matrixState.win] || matrixState.win}（实际 ${actualDays} 天）${matrixState.data ? ` · 亮牌 <b class="mono" style="color:var(--fg);">${litUsers.toLocaleString()}</b> 人` : ''}
          </div>
        </div>
      </div>
      <div class="row" style="gap:6px;">
        <select data-mact="win-select" title="切换矩阵观测窗口" style="padding:4px 8px;">
          ${windows.map(w => `<option value="${esc(w)}"${w === matrixState.win ? ' selected' : ''}>${esc(WIN_LABELS[w] || w)}</option>`).join('')}
        </select>
        <a href="https://space.bilibili.com/${matrixState.ruid}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">📺 B站主页</a>
        <button class="btn btn-sm" data-mact="open-tieba" ${inTieba ? '' : 'disabled style="opacity:0.45;cursor:not-allowed;" title="近30天贴吧讨论未进入 Top 60"'}>📋 查贴吧热度</button>
        <button class="btn btn-sm matrix-btn-teal" data-mact="export-png" ${matrixState.data ? '' : 'disabled style="opacity:0.5;"'}>📤 导出长图 PNG</button>
        <button class="btn btn-sm" data-mact="close" title="关闭 (ESC)">✕</button>
      </div>
    `;

    const bClose = topbar.querySelector('[data-mact="close"]');
    if (bClose) bClose.addEventListener('click', closeMatrix);
    const bBack = topbar.querySelector('[data-mact="back"]');
    if (bBack) bBack.addEventListener('click', () => {
      const prev = matrixState.history.pop();
      if (prev) openMatrix(prev.ruid, { win: prev.win, keepHistory: true, modal: true });
    });
    const wSel = topbar.querySelector('[data-mact="win-select"]');
    if (wSel) wSel.addEventListener('change', e => {
      openMatrix(matrixState.ruid, { win: e.target.value, keepHistory: true, modal: true });
    });
    const bTieba = topbar.querySelector('[data-mact="open-tieba"]');
    if (bTieba && inTieba) bTieba.addEventListener('click', () => {
      closeMatrix();
      A.jumpToStreamer(name);
    });
    const bPng = topbar.querySelector('[data-mact="export-png"]');
    if (bPng && matrixState.data) bPng.addEventListener('click', exportCurrentMatrixPng);

    renderMatrixBoardInto(bodyEl, { isModal: true, hideHero: true });
  }

  // ==================== VIEW SWITCHING & MAIN RENDER ====================
  async function loadAndRenderActiveGraph() {
    const g = await loadGraph(curWin, curTier);
    if (g) {
      buildGraphModel(g);
    } else {
      curGraph = null;
      nodes = [];
      allEdges = [];
      visibleEdges = [];
      renderAnchorPanel();
      hydrateKpis();
    }
    bindGraphStageEvents();
    startLoop();
  }

  async function switchSubView(next, opts = {}) {
    subView = next;
    if (next !== 'trends') {
      const tip = document.getElementById('fans-trend-tooltip');
      if (tip) tip.classList.add('hidden');
    }
    document.querySelectorAll('.fans-sub-btn').forEach(b => b.classList.toggle('active', b.dataset.fview === next));
    ['graph', 'matrix', 'trends', 'method'].forEach(v => {
      const el = document.getElementById('fans-view-' + v);
      if (el) el.classList.toggle('hidden', v !== next);
    });
    if (next === 'graph') {
      await loadAndRenderActiveGraph();
    } else if (next === 'matrix') {
      if (!manifest) await loadManifest();
      if (!manifest) return;
      const targetRuid = matrixState.ruid || pickDefaultMatrixRuid();
      const targetWin = matrixState.win || curWin || '30d';
      if (!matrixState.data || matrixState.ruid !== targetRuid || matrixState.win !== targetWin) {
        await fetchAndRenderMatrix(targetRuid, targetWin);
      } else {
        renderMatrixBoard();
      }
      hydrateKpis();
    } else if (next === 'trends') {
      await loadTrends();
      renderTrendsChart();
      await renderFansLeaderboard();
    } else if (next === 'method') {
      if (!curGraph) {
        const g = await loadGraph(curWin, 'all');
        if (g) curGraph = g;
      }
      hydrateKpis();
    }
    if (!opts.fromRoute) syncFansRouteHash();
  }

  async function render() {
    if (!manifest) {
      await loadManifest();
    }
    if (!manifest) return;
    if (subView === 'graph') {
      if (!curGraph || (curGraph.meta && (curGraph.meta.window !== curWin || curGraph.meta.tier !== curTier))) {
        await loadAndRenderActiveGraph();
      } else {
        hydrateKpis();
        renderAnchorPanel();
        bindGraphStageEvents();
        startLoop();
      }
    } else if (subView === 'matrix') {
      const targetRuid = matrixState.ruid || pickDefaultMatrixRuid();
      const targetWin = matrixState.win || curWin || '30d';
      if ((!matrixState.data && !matrixState.loading) || matrixState.ruid !== targetRuid || matrixState.win !== targetWin) {
        await fetchAndRenderMatrix(targetRuid, targetWin);
      } else {
        renderMatrixBoard();
      }
      hydrateKpis();
    } else if (subView === 'trends') {
      await loadTrends();
      renderTrendsChart();
      await renderFansLeaderboard();
    } else {
      hydrateKpis();
    }
    if (matrixState.open) {
      renderMatrixModal();
    }
  }

  function onResize() {
    if (!manifest) return;
    if (subView === 'trends' && trendsData) {
      renderTrendsChart();
    }
  }

  // ==================== INIT STATIC EVENT BINDINGS ====================
  function init() {
    if (initialized) return;
    initialized = true;

    // Sub-view switcher
    document.querySelectorAll('.fans-sub-btn').forEach(btn => {
      btn.addEventListener('click', () => switchSubView(btn.dataset.fview));
    });

    // Window pills (Graph view)
    document.querySelectorAll('.fans-win-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        curWin = btn.dataset.fwin;
        document.querySelectorAll('.fans-win-btn').forEach(b => b.classList.toggle('active', b.dataset.fwin === curWin));
        await loadAndRenderActiveGraph();
        syncFansRouteHash();
      });
    });

    // Tier pills (Graph view)
    document.querySelectorAll('.fans-tier-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        curTier = btn.dataset.ftier;
        document.querySelectorAll('.fans-tier-btn').forEach(b => b.classList.toggle('active', b.dataset.ftier === curTier));
        await loadAndRenderActiveGraph();
        syncFansRouteHash();
      });
    });

    // Inline 5x5 Matrix Board Controls
    const mSearch = document.getElementById('fans-matrix-search');
    const mCombo = document.getElementById('fans-matrix-combo');
    if (mSearch) {
      mSearch.addEventListener('input', e => renderMatrixSearchCombo(e.target.value));
      mSearch.addEventListener('focus', e => {
        renderMatrixSearchCombo(e.target.value);
      });
      mSearch.addEventListener('keydown', e => {
        if (e.key === 'Enter' && mCombo) {
          const first = mCombo.querySelector('[data-mcombo-ruid]');
          if (first) first.click();
        } else if (e.key === 'Escape' && mCombo) {
          mCombo.classList.add('hidden');
          mSearch.blur();
        }
      });
      document.addEventListener('click', e => {
        if (mCombo && !mCombo.contains(e.target) && e.target !== mSearch) {
          mCombo.classList.add('hidden');
        }
      });
    }

    const mPrev = document.getElementById('fans-matrix-prev-btn');
    const mNext = document.getElementById('fans-matrix-next-btn');
    if (mPrev) {
      mPrev.addEventListener('click', () => {
        const ordered = getOrderedMatrixStreamers();
        const idx = ordered.findIndex(s => Number(s.ruid) === Number(matrixState.ruid));
        if (idx > 0) openMatrix(ordered[idx - 1].ruid, { win: matrixState.win, pushHistory: true, noScroll: true });
      });
    }
    if (mNext) {
      mNext.addEventListener('click', () => {
        const ordered = getOrderedMatrixStreamers();
        const idx = ordered.findIndex(s => Number(s.ruid) === Number(matrixState.ruid));
        if (idx >= 0 && idx + 1 < ordered.length) {
          openMatrix(ordered[idx + 1].ruid, { win: matrixState.win, pushHistory: true, noScroll: true });
        }
      });
    }

    document.querySelectorAll('.fm-win-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextWin = btn.dataset.fmwin;
        if (!nextWin || nextWin === matrixState.win) return;
        const targetRuid = matrixState.ruid || pickDefaultMatrixRuid();
        fetchAndRenderMatrix(targetRuid, nextWin);
      });
    });

    document.querySelectorAll('.fm-sort-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextSort = btn.dataset.fmsort;
        if (!nextSort || nextSort === matrixState.sortMode) return;
        matrixState.sortMode = nextSort;
        if (matrixState.data) {
          const cells = matrixState.data.cells || {};
          if (!matrixState.selectedCell || !getCellList(cells[matrixState.selectedCell], matrixState.sortMode).length) {
            matrixState.selectedCell = pickDefaultCell(matrixState.data, matrixState.sortMode);
          }
        }
        renderActiveMatrixView();
      });
    });

    const mShare = document.getElementById('fans-matrix-share-btn');
    if (mShare) {
      mShare.addEventListener('click', () => {
        syncFansRouteHash(true);
        if (window.VRApp && typeof window.VRApp.copyShareUrl === 'function') {
          window.VRApp.copyShareUrl(mShare);
        }
      });
    }

    const mExport = document.getElementById('fans-matrix-export-btn');
    if (mExport) mExport.addEventListener('click', exportCurrentMatrixPng);

    // Density slider
    const dSlider = document.getElementById('fans-density-slider');
    if (dSlider) {
      dSlider.addEventListener('input', e => {
        densityVal = Number(e.target.value);
        applyEdgeDensity(true);
      });
    }

    // Streamer search / locate
    const gSearch = document.getElementById('fans-graph-search');
    const gSearchList = document.getElementById('fans-graph-search-list');
    if (gSearch) {
      gSearch.addEventListener('input', e => renderGraphSearchList(e.target.value));
      gSearch.addEventListener('focus', e => { if (e.target.value.trim()) renderGraphSearchList(e.target.value); });
      gSearch.addEventListener('keydown', e => {
        if (e.key === 'Enter' && gSearchList) {
          const first = gSearchList.querySelector('[data-hit-idx]');
          if (first) first.click();
        }
      });
      document.addEventListener('click', e => {
        if (gSearchList && !gSearchList.contains(e.target) && e.target !== gSearch) {
          gSearchList.classList.add('hidden');
        }
      });
    }

    // Graph toolbar buttons
    const zIn = document.getElementById('fans-zoom-in');
    const zOut = document.getElementById('fans-zoom-out');
    const reheat = document.getElementById('fans-reheat-btn');
    const reset = document.getElementById('fans-reset-btn');
    const expBtn = document.getElementById('fans-export-graph-btn');
    if (zIn) zIn.addEventListener('click', () => { camAnimating = false; camZoom = Math.min(3.6, camZoom * 1.28); });
    if (zOut) zOut.addEventListener('click', () => { camAnimating = false; camZoom = Math.max(0.35, camZoom * 0.78); });
    if (reheat) reheat.addEventListener('click', () => {
      nodes.forEach(nd => { nd.vx += (Math.random() - 0.5) * 16; nd.vy += (Math.random() - 0.5) * 16; });
      simAlpha = 0.88;
    });
    if (reset) reset.addEventListener('click', () => {
      selectedIdx = -1;
      anchorExpanded = false;
      fitCamera(true);
      renderAnchorPanel();
      syncFansRouteHash();
    });
    if (expBtn) expBtn.addEventListener('click', () => {
      const canvas = document.getElementById('fans-graph-canvas');
      if (window.VRPng && canvas) {
        const title = `粉丝团关联星图（${WIN_LABELS[curWin] || curWin} · ${TIER_LABELS[curTier] || curTier}）`;
        window.VRPng.exportRawCanvas(title, `vr_fans_constellation_${curWin}_${curTier}.png`, canvas);
      }
    });

    // Trends metric & presets
    document.querySelectorAll('.ftrend-metric-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        trendMetric = btn.dataset.ftmetric;
        document.querySelectorAll('.ftrend-metric-btn').forEach(b => b.classList.toggle('active', b.dataset.ftmetric === trendMetric));
        renderTrendsChart();
      });
    });

    const pickByPreset = fn => {
      if (!trendsData || !trendsData.series) return;
      const entries = Object.entries(trendsData.series).map(([ruid, s]) => ({
        ruid: Number(ruid),
        ...s,
        lastLit: (s.lit && s.lit.length) ? s.lit[s.lit.length - 1] : 0,
        lastGuard: (s.guard && s.guard.length) ? s.guard[s.guard.length - 1] : 0,
      }));
      const picked = fn(entries).slice(0, 6).map(x => x.ruid);
      if (picked.length) {
        trendSelectedRuids = picked;
        renderTrendsChart();
      }
    };
    const pTop6 = document.getElementById('fans-trend-preset-top6');
    const p29 = document.getElementById('fans-trend-preset-29');
    const p27 = document.getElementById('fans-trend-preset-27');
    const p28 = document.getElementById('fans-trend-preset-28');
    const pGuard = document.getElementById('fans-trend-preset-guard');
    if (pTop6) pTop6.addEventListener('click', () => pickByPreset(arr => [...arr].sort((a, b) => b.lastLit - a.lastLit)));
    if (p29) p29.addEventListener('click', () => pickByPreset(arr => arr.filter(x => x.group === '29' || x.gen === '29期').sort((a, b) => b.lastLit - a.lastLit)));
    if (p27) p27.addEventListener('click', () => pickByPreset(arr => arr.filter(x => x.group === '27' || x.gen === '27期').sort((a, b) => b.lastLit - a.lastLit)));
    if (p28) p28.addEventListener('click', () => pickByPreset(arr => arr.filter(x => x.group === '28' || x.gen === '28期').sort((a, b) => b.lastLit - a.lastLit)));
    if (pGuard) pGuard.addEventListener('click', () => pickByPreset(arr => [...arr].sort((a, b) => b.lastGuard - a.lastGuard)));

    // Leaderboard sort & filters
    document.querySelectorAll('.flb-sort-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        lbSort = btn.dataset.flbsort;
        document.querySelectorAll('.flb-sort-btn').forEach(b => b.classList.toggle('active', b.dataset.flbsort === lbSort));
        renderFansLeaderboard();
      });
    });
    const lbGrp = document.getElementById('fans-lb-group');
    if (lbGrp) lbGrp.addEventListener('change', e => { lbGroup = e.target.value; renderFansLeaderboard(); });
    const lbSrch = document.getElementById('fans-lb-search');
    if (lbSrch) lbSrch.addEventListener('input', e => { lbSearch = e.target.value.trim(); renderFansLeaderboard(); });

    // 5x5 Matrix modal backdrop click to close
    const matBackdrop = document.getElementById('fans-matrix-backdrop');
    if (matBackdrop) {
      matBackdrop.addEventListener('click', e => {
        if (e.target === e.currentTarget) closeMatrix();
      });
    }
  }

  return { init, render, switchSubView, openMatrix, closeMatrix, onResize, applyRoute, getCurrentHash };
})();
