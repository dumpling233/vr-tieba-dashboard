// Dual-mode Log-Log 4-Quadrant Arena with Persistent-Node Smooth Glide + Intuitive Box/Wheel/Pinch Zoom & Pan
window.VRArena = (function () {
  let mode = 'users'; // 'users' | 'streamers'
  let yMetric = 'uai';
  let topN = 100;
  let panMode = false;
  // Normalized view window inside [0..1] x [0..1] (y=0 bottom, y=1 top)
  let vx0 = 0, vx1 = 1, vy0 = 0, vy1 = 1;
  let lastSnapshot = null;
  let nodeMap = new Map(); // key -> DOM button (persistent for smooth left/top gliding!)
  let currentModeKey = '';
  let wheelTimer = null;

  const USER_Y_OPTS = [
    { key: 'uai', label: 'VR-UAI 综合分', log: false, get: u => (u.dyn != null ? u.dyn : u.uai), fmt: v => v.toFixed(1) },
    { key: 'agR', label: '累计获赞(对数)', log: true, get: u => u.agR, fmt: v => Math.round(v).toLocaleString() },
    { key: 'tids', label: '跨帖广度(对数)', log: true, get: u => u.tids, fmt: v => Math.round(v) + '帖' },
    { key: 'repR', label: '主帖吸回复(对数)', log: true, get: u => u.repR, fmt: v => Math.round(v).toLocaleString() },
    { key: 'topP', label: '主推专注度(%)', log: false, get: u => u.topP, fmt: v => v.toFixed(1) + '%' },
  ];

  const STREAMER_Y_OPTS = [
    { key: 'dhi', label: 'VR-DHI 热度', log: false, get: r => (r.dyn != null ? r.dyn : r.dhi), fmt: v => v.toFixed(1) },
    { key: 'uv', label: '人群广度 UV(对数)', log: true, get: r => r.uv, fmt: v => Math.round(v).toLocaleString() },
    { key: 'rm', label: '回复提及(对数)', log: true, get: r => r.rm, fmt: v => Math.round(v).toLocaleString() },
    { key: 'tr7', label: '近7日势头倍率', log: false, get: r => r.tr7, fmt: v => v.toFixed(2) + '×' },
  ];

  function getYOpts() {
    return mode === 'users' ? USER_Y_OPTS : STREAMER_Y_OPTS;
  }

  function clampViewport() {
    const minSpan = 1 / 12;
    let sw = Math.max(minSpan, Math.min(1, vx1 - vx0));
    let sh = Math.max(minSpan, Math.min(1, vy1 - vy0));
    if (vx0 < 0) { vx0 = 0; vx1 = sw; }
    if (vx1 > 1) { vx1 = 1; vx0 = 1 - sw; }
    if (vy0 < 0) { vy0 = 0; vy1 = sh; }
    if (vy1 > 1) { vy1 = 1; vy0 = 1 - sh; }
  }

  function resetZoom(reRender = true) {
    vx0 = 0; vx1 = 1; vy0 = 0; vy1 = 1;
    if (reRender) render();
  }

  function zoomAround(normX, normY, factor) {
    const curW = vx1 - vx0;
    const curH = vy1 - vy0;
    const nextW = Math.max(1 / 12, Math.min(1, curW * factor));
    const nextH = Math.max(1 / 12, Math.min(1, curH * factor));
    const anchorX = vx0 + normX * curW;
    const anchorY = vy0 + normY * curH;
    vx0 = anchorX - normX * nextW;
    vx1 = vx0 + nextW;
    vy0 = anchorY - normY * nextH;
    vy1 = vy0 + nextH;
    clampViewport();
    render();
  }

  function focusDenseCluster() {
    if (!lastSnapshot || !lastSnapshot.rawNorms || !lastSnapshot.rawNorms.length) return;
    // Focus onto dense IQR core (20th to 85th percentile of plotted nodes)
    const xs = lastSnapshot.rawNorms.map(p => p.nx).sort((a, b) => a - b);
    const ys = lastSnapshot.rawNorms.map(p => p.ny).sort((a, b) => a - b);
    const q = (arr, p) => arr[Math.min(arr.length - 1, Math.max(0, Math.floor(arr.length * p)))];
    const xLo = q(xs, 0.18), xHi = q(xs, 0.82);
    const yLo = q(ys, 0.18), yHi = q(ys, 0.82);
    const padX = Math.max(0.06, (xHi - xLo) * 0.18);
    const padY = Math.max(0.06, (yHi - yLo) * 0.18);
    vx0 = Math.max(0, xLo - padX);
    vx1 = Math.min(1, xHi + padX);
    vy0 = Math.max(0, yLo - padY);
    vy1 = Math.min(1, yHi + padY);
    clampViewport();
    render();
  }

  function renderYControls() {
    const opts = getYOpts();
    if (!opts.some(o => o.key === yMetric)) yMetric = opts[0].key;
    const el = document.getElementById('arena-y-controls');
    el.innerHTML = `<span class="xs muted" style="white-space:nowrap;">纵轴指标:</span>` +
      opts.map(o => `<button data-ay="${o.key}" class="btn btn-sm ay-btn${o.key === yMetric ? ' active' : ''}">${o.label}</button>`).join('');
    el.querySelectorAll('.ay-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        yMetric = btn.dataset.ay;
        resetZoom(false);
        render();
      });
    });
  }

  function showTooltip(ev, item) {
    const tip = document.getElementById('arena-tooltip');
    const A = window.VRApp;
    if (mode === 'users') {
      const tier = A.getUserTier(item);
      const topPost = item.hot && item.hot[0] ? `<div class="xs muted" style="margin-top:6px;border-top:1px solid var(--border-soft);padding-top:5px;">最热主帖：${A.esc(item.hot[0].t)} (${item.hot[0].r}回)</div>` : '';
      tip.innerHTML = `
        <div class="row" style="gap:8px;flex-wrap:nowrap;">
          ${A.renderAvatarHtml(item.uid, item.name, 34)}
          <div style="min-width:0;">
            <div style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${A.esc(item.name)} <span class="muted mono xs">Lv.${item.lvl || 0}</span></div>
            <div class="xs"><span style="color:${tier.color};font-weight:600;">${tier.icon} ${tier.label}</span> · <span class="mono">#${item.dynRk || item.rk}</span></div>
          </div>
        </div>
        <div class="xs mono" style="margin-top:7px;display:grid;grid-template-columns:1fr 1fr;gap:3px 8px;">
          <span>UAI：<b>${(item.dyn || item.uai).toFixed(1)}</b></span>
          <span>发帖/回：<b>${item.th}/${item.fl + item.lz}</b></span>
          <span>跨帖：<b>${item.tids}</b></span>
          <span>获赞：<b>${item.agR.toLocaleString()}</b></span>
        </div>
        <div class="xs" style="margin-top:5px;">主推：<b>${A.esc(item.topS)}</b> (${item.topP}%) · ${A.esc(item.pType)}</div>
        ${topPost}
        <div class="xs" style="margin-top:6px;color:var(--primary);font-weight:600;">点击选为斗虫甲虫 / 乙虫 ⚔️</div>
      `;
    } else {
      const topFan = item.fans && item.fans[0] ? `${item.fans[0].name} (${item.fans[0].sc}分)` : '暂无';
      tip.innerHTML = `
        <div class="between">
          <strong style="font-size:14px;">${A.esc(item.id)}</strong>
          <span class="mono" style="font-weight:700;color:${A.tierColor(item.dyn)};">DHI ${item.dyn.toFixed(1)} (#${item.dynRk})</span>
        </div>
        <div class="xs muted">${A.esc(item.gen)} · ${A.esc(item.st)} · ${A.esc(item.pat)}</div>
        <div class="xs mono" style="margin-top:7px;display:grid;grid-template-columns:1fr 1fr;gap:3px 8px;">
          <span>主帖：<b>${item.op}</b></span>
          <span>回复提及：<b>${item.rm.toLocaleString()}</b></span>
          <span>独立UV：<b>${item.uv.toLocaleString()}</b></span>
          <span>7日势头：<b>${item.tr7.toFixed(2)}×</b></span>
        </div>
        <div class="xs" style="margin-top:5px;">头号铁粉：<b>${A.esc(topFan)}</b></div>
        <div class="xs" style="margin-top:6px;color:var(--primary);font-weight:600;">点击选为主播斗虫选手 ⚔️</div>
      `;
    }
    tip.classList.remove('hidden');
    moveTooltip(ev);
  }

  function moveTooltip(ev) {
    const tip = document.getElementById('arena-tooltip');
    if (tip.classList.contains('hidden')) return;
    const pad = 14;
    const tw = tip.offsetWidth || 268;
    const th = tip.offsetHeight || 165;
    let x = ev.clientX + 14;
    let y = ev.clientY + 14;
    if (x + tw > window.innerWidth - pad) x = Math.max(pad, ev.clientX - tw - 14);
    if (y + th > window.innerHeight - pad) y = Math.max(pad, ev.clientY - th - 14);
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }

  function hideTooltip() {
    document.getElementById('arena-tooltip').classList.add('hidden');
  }

  function clearNodeLayer() {
    const layer = document.getElementById('arena-nodes-layer');
    if (layer) layer.innerHTML = '';
    nodeMap.clear();
  }

  function render() {
    const A = window.VRApp;
    if (!A || !A.state.DATA) return;
    renderYControls();

    const stage = document.getElementById('arena-stage');
    const svg = document.getElementById('arena-svg');
    const layer = document.getElementById('arena-nodes-layer');
    if (!stage || !svg || !layer) return;

    const W = stage.clientWidth || 760;
    const H = stage.clientHeight || 500;
    const compact = W <= 520;
    const padL = compact ? 40 : 56;
    const padR = compact ? 18 : 26;
    const padT = 36;
    const padB = 34;
    const plotW = Math.max(120, W - padL - padR);
    const plotH = Math.max(120, H - padT - padB);

    if (currentModeKey !== mode) {
      clearNodeLayer();
      currentModeKey = mode;
    }

    const zoomFactor = 1 / Math.max(vx1 - vx0, vy1 - vy0);
    const zLbl = document.getElementById('arena-zoom-label');
    if (zLbl) zLbl.textContent = zoomFactor.toFixed(1) + '×';

    const ySpec = getYOpts().find(o => o.key === yMetric) || getYOpts()[0];
    const items = mode === 'users'
      ? A.computeDynamicUsers().slice(0, topN)
      : A.computeDynamicRows().slice(0, Math.min(topN, 60));

    const xLabel = mode === 'users' ? '总发言量（对数 →）' : '主题帖数（对数 →）';
    const xRaw = item => (mode === 'users' ? Math.max(1, item.tot) : Math.max(1, item.op));
    const yRaw = item => Math.max(0, Number(ySpec.get(item)) || 0);

    const xVals = items.map(it => Math.log10(xRaw(it)));
    const yVals = items.map(it => (ySpec.log ? Math.log10(1 + yRaw(it)) : yRaw(it)));

    const fullXMin = Math.min(...xVals, 0);
    const fullXMax = Math.max(...xVals, fullXMin + 0.5);
    const fullYMin = Math.min(...yVals, 0);
    const fullYMax = Math.max(...yVals, fullYMin + 0.5);

    // Visible zoomed data bounds
    const xMin = fullXMin + vx0 * (fullXMax - fullXMin);
    const xMax = fullXMin + vx1 * (fullXMax - fullXMin);
    const yMin = fullYMin + vy0 * (fullYMax - fullYMin);
    const yMax = fullYMin + vy1 * (fullYMax - fullYMin);

    const toPxX = xv => padL + ((xv - xMin) / (xMax - xMin || 1)) * plotW;
    const toPxY = yv => padT + (1 - (yv - yMin) / (yMax - yMin || 1)) * plotH;

    const quads = mode === 'users'
      ? ['精品狙击手 ✨', '全吧大水神 👑', '潜水吃瓜人 💤', '纯水刷楼怪 🐛']
      : ['跨帖高频参照 ✨', '现象级顶流 👑', '长尾路边 💤', '铁粉高频自嗨 🐂'];

    // Update SVG grid & axes dynamically for current zoom window
    let grid = '';
    for (let i = 0; i <= 4; i++) {
      const gx = padL + (i / 4) * plotW;
      const gy = padT + (i / 4) * plotH;
      grid += `<line x1="${gx.toFixed(1)}" y1="${padT}" x2="${gx.toFixed(1)}" y2="${H - padB}" stroke="var(--border)" stroke-dasharray="${i === 2 ? '5,4' : '2,3'}" stroke-width="${i === 2 ? 1.3 : 0.8}" opacity="${i === 2 ? 0.9 : 0.6}" />`;
      grid += `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${W - padR}" y2="${gy.toFixed(1)}" stroke="var(--border)" stroke-dasharray="${i === 2 ? '5,4' : '2,3'}" stroke-width="${i === 2 ? 1.3 : 0.8}" opacity="${i === 2 ? 0.9 : 0.6}" />`;
      const xTickVal = Math.round(Math.pow(10, xMin + (i / 4) * (xMax - xMin)));
      const yValLin = yMin + (1 - i / 4) * (yMax - yMin);
      const yTickTxt = ySpec.log ? Math.round(Math.pow(10, yValLin) - 1) : (yValLin >= 10 ? Math.round(yValLin) : yValLin.toFixed(1));
      grid += `<text x="${gx.toFixed(1)}" y="${H - 12}" text-anchor="middle" style="font-size:10.5px;">${xTickVal}</text>`;
      grid += `<text x="${padL - 6}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" style="font-size:10.5px;">${yTickTxt}</text>`;
    }

    const qFs = compact ? '11px' : '13px';
    const qLabels = `
      <text x="${padL + 10}" y="${padT + 18}" style="font-size:${qFs};font-weight:700;fill:var(--c2);opacity:0.75;">${quads[0]}</text>
      <text x="${W - padR - 10}" y="${padT + 18}" text-anchor="end" style="font-size:${qFs};font-weight:700;fill:var(--gold);opacity:0.85;">${quads[1]}</text>
      <text x="${padL + 10}" y="${H - padB - 10}" style="font-size:${qFs};font-weight:600;fill:var(--muted);opacity:0.65;">${quads[2]}</text>
      <text x="${W - padR - 10}" y="${H - padB - 10}" text-anchor="end" style="font-size:${qFs};font-weight:700;fill:var(--c3);opacity:0.75;">${quads[3]}</text>
      <text x="${W - padR}" y="${H - 2}" text-anchor="end" style="font-size:10.5px;fill:var(--muted);">${xLabel}</text>
      <text x="${padL}" y="20" style="font-size:10.5px;fill:var(--muted);">↑ ${ySpec.label}${zoomFactor > 1.05 ? ` · 缩放 ${zoomFactor.toFixed(1)}×` : ''}</text>
    `;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = grid + qLabels;

    const fA = A.state.battleMode === mode ? A.state.fighterA : null;
    const fB = A.state.battleMode === mode ? A.state.fighterB : null;
    const keyOf = x => (mode === 'streamers' ? x.id : String(x.uid));
    const kA = fA ? keyOf(fA) : null;
    const kB = fB ? keyOf(fB) : null;

    const activeKeys = new Set();
    const nodesData = [];
    const rawNorms = [];

    // Reconcile persistent DOM nodes so metric switches & zoom smoothly glide every single avatar!
    items.forEach((it, idx) => {
      const key = keyOf(it);
      activeKeys.add(key);

      const xv = Math.log10(xRaw(it));
      const yv = ySpec.log ? Math.log10(1 + yRaw(it)) : yRaw(it);
      const nx = (xv - fullXMin) / (fullXMax - fullXMin || 1);
      const ny = (yv - fullYMin) / (fullYMax - fullYMin || 1);
      rawNorms.push({ nx, ny });

      // Smaller jitter as user zooms in so real positions clarify!
      const jScale = Math.max(0.15, 1 / Math.sqrt(zoomFactor));
      const jx = (((idx * 37) % 11) - 5) * 1.0 * jScale;
      const jy = (((idx * 53) % 11) - 5) * 1.0 * jScale;
      const rawPx = toPxX(xv) + jx;
      const rawPy = toPxY(yv) + jy;
      const inView = rawPx >= padL - 14 && rawPx <= W - padR + 14 && rawPy >= padT - 14 && rawPy <= H - padB + 14;
      const px = Math.max(padL, Math.min(W - padR, rawPx));
      const py = Math.max(padT, Math.min(H - padB, rawPy));

      const rk = it.dynRk || it.rk || (idx + 1);
      const zoomBoost = Math.min(1.28, 1 + (zoomFactor - 1) * 0.08);
      const sz = Math.round((rk <= 3 ? (compact ? 32 : 38) : rk <= 15 ? (compact ? 26 : 30) : (compact ? 21 : 25)) * zoomBoost);

      let ringCol = 'var(--border)';
      if (mode === 'users') {
        const tier = A.getUserTier(it);
        ringCol = rk === 1 ? '#d97706' : tier.color;
      } else {
        ringCol = rk <= 3 ? '#d97706' : rk <= 10 ? '#2563eb' : '#0891b2';
      }
      const zIdx = Math.max(1, 50 - Math.floor(idx / 6));
      const avUrl = mode === 'users' ? A.getAvatarDataUrl(it.uid) : '';
      const label = mode === 'users' ? (it.name || '?') : it.id;

      if (inView) {
        nodesData.push({ px: rawPx, py: rawPy, sz, rk, label, avUrl, ringCol, uid: it.uid || 0, color: A.hashColor(it.uid || it.id) });
      }

      let btn = nodeMap.get(key);
      if (!btn) {
        btn = document.createElement('button');
        btn.className = 'arena-node';
        btn.style.pointerEvents = 'auto';
        btn.style.left = px.toFixed(1) + 'px';
        btn.style.top = py.toFixed(1) + 'px';
        btn.style.opacity = '0';
        btn.addEventListener('mouseenter', ev => showTooltip(ev, btn._item));
        btn.addEventListener('mousemove', moveTooltip);
        btn.addEventListener('mouseleave', hideTooltip);
        btn.addEventListener('click', ev => {
          ev.stopPropagation();
          hideTooltip();
          A.setBattleFighter(mode, btn._item, true);
          render();
        });
        layer.appendChild(btn);
        nodeMap.set(key, btn);
        // Trigger smooth fade-in on next frame
        requestAnimationFrame(() => { if (!btn.classList.contains('out-of-view')) btn.style.opacity = '1'; });
      }

      btn._item = it;
      btn.classList.toggle('picked-a', key === kA);
      btn.classList.toggle('picked-b', key === kB);
      btn.classList.toggle('out-of-view', !inView);
      btn.style.left = rawPx.toFixed(1) + 'px';
      btn.style.top = rawPy.toFixed(1) + 'px';
      btn.style.borderColor = ringCol;
      btn.style.zIndex = String(zIdx);
      if (inView) btn.style.opacity = '1';

      if (mode === 'users') {
        btn.style.width = sz + 'px';
        btn.style.height = sz + 'px';
        const avatarKey = avUrl ? 'img:' + it.uid : 'mono:' + label[0];
        if (btn.dataset.avKey !== avatarKey) {
          btn.dataset.avKey = avatarKey;
          const inner = avUrl
            ? `<img src="${avUrl}" alt="${A.esc(label)}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;pointer-events:none;" />`
            : `<span style="width:100%;height:100%;border-radius:50%;background:${A.hashColor(it.uid)};color:#fff;font-size:${Math.max(9, Math.round(sz * 0.42))}px;font-weight:700;display:flex;align-items:center;justify-content:center;pointer-events:none;">${A.esc(label[0] || '?')}</span>`;
          const badge = rk <= 3 ? `<span style="position:absolute;top:-7px;right:-6px;font-size:11px;pointer-events:none;">${rk === 1 ? '🥇' : rk === 2 ? '🥈' : '🥉'}</span>` : '';
          btn.innerHTML = inner + badge;
        }
      } else {
        const bw = compact ? 44 : 54;
        const bh = compact ? 22 : 26;
        btn.style.width = bw + 'px';
        btn.style.height = bh + 'px';
        btn.style.borderRadius = '999px';
        btn.style.background = 'var(--card)';
        btn.style.color = 'var(--fg)';
        btn.style.fontSize = (compact ? 10 : 11) + 'px';
        btn.style.fontWeight = '600';
        btn.style.padding = '0 4px';
        btn.style.whiteSpace = 'nowrap';
        btn.style.overflow = 'hidden';
        btn.style.textOverflow = 'ellipsis';
        if (btn.textContent !== label.slice(0, 3)) btn.textContent = label.slice(0, 3);
      }
    });

    // Remove nodes no longer in current TopN slice
    for (const [k, btn] of nodeMap.entries()) {
      if (!activeKeys.has(k)) {
        btn.remove();
        nodeMap.delete(k);
      }
    }

    const leg = document.getElementById('arena-legend');
    leg.innerHTML = mode === 'users'
      ? `<span><b style="color:#d97706;">●</b> 传奇 / Top 3</span><span><b style="color:#7c3aed;">●</b> 核心大水神</span><span><b style="color:#2563eb;">●</b> 高频常客</span><span><b style="color:#059669;">●</b> 吃瓜路人</span>`
      : `<span><b style="color:#d97706;">●</b> T0/Top 3</span><span><b style="color:#2563eb;">●</b> Top 10 核心</span><span><b style="color:#0891b2;">●</b> 其余榜单主播</span>`;

    lastSnapshot = { mode, W, H, padL, padR, padT, padB, xLabel, yLabel: ySpec.label, quads, nodes: nodesData, rawNorms, xMin, xMax, yMin, yMax, yLog: ySpec.log };
  }

  function setupZoomAndPan() {
    const stage = document.getElementById('arena-stage');
    const zoomBox = document.getElementById('arena-zoom-box');
    if (!stage || !zoomBox) return;

    let dragging = false;
    let dragKind = ''; // 'box' | 'pan'
    let startX = 0, startY = 0;
    let startVx0 = 0, startVx1 = 1, startVy0 = 0, startVy1 = 1;

    const getPlotRect = () => {
      const s = lastSnapshot || { W: stage.clientWidth, H: stage.clientHeight, padL: 50, padR: 20, padT: 36, padB: 34 };
      return {
        rect: stage.getBoundingClientRect(),
        padL: s.padL, padR: s.padR, padT: s.padT, padB: s.padB,
        plotW: Math.max(100, s.W - s.padL - s.padR),
        plotH: Math.max(100, s.H - s.padT - s.padB),
      };
    };

    stage.addEventListener('contextmenu', e => e.preventDefault());

    stage.addEventListener('pointerdown', e => {
      if (e.target.closest('.arena-hud') || e.target.closest('.arena-node')) return;
      hideTooltip();
      const { rect } = getPlotRect();
      startX = e.clientX - rect.left;
      startY = e.clientY - rect.top;
      dragging = true;
      dragKind = (panMode || e.button === 2 || e.shiftKey) ? 'pan' : 'box';
      startVx0 = vx0; startVx1 = vx1; startVy0 = vy0; startVy1 = vy1;
      if (dragKind === 'pan') {
        stage.classList.add('is-panning');
      } else {
        zoomBox.classList.remove('hidden');
        zoomBox.style.left = startX + 'px';
        zoomBox.style.top = startY + 'px';
        zoomBox.style.width = '0px';
        zoomBox.style.height = '0px';
      }
      stage.setPointerCapture(e.pointerId);
    });

    stage.addEventListener('pointermove', e => {
      if (!dragging) return;
      const { rect, plotW, plotH } = getPlotRect();
      const curX = e.clientX - rect.left;
      const curY = e.clientY - rect.top;
      if (dragKind === 'pan') {
        const dxNorm = ((curX - startX) / plotW) * (startVx1 - startVx0);
        const dyNorm = ((curY - startY) / plotH) * (startVy1 - startVy0);
        vx0 = startVx0 - dxNorm;
        vx1 = startVx1 - dxNorm;
        vy0 = startVy0 + dyNorm;
        vy1 = startVy1 + dyNorm;
        clampViewport();
        render();
      } else {
        const x = Math.min(startX, curX);
        const y = Math.min(startY, curY);
        const w = Math.abs(curX - startX);
        const h = Math.abs(curY - startY);
        zoomBox.style.left = x + 'px';
        zoomBox.style.top = y + 'px';
        zoomBox.style.width = w + 'px';
        zoomBox.style.height = h + 'px';
      }
    });

    const endDrag = e => {
      if (!dragging) return;
      dragging = false;
      stage.classList.remove('is-panning');
      if (dragKind === 'box') {
        zoomBox.classList.add('hidden');
        const { rect, padL, padT, plotW, plotH } = getPlotRect();
        const curX = e.clientX - rect.left;
        const curY = e.clientY - rect.top;
        const bw = Math.abs(curX - startX);
        const bh = Math.abs(curY - startY);
        if (bw >= 18 && bh >= 18) {
          const x1 = Math.max(0, Math.min(1, (Math.min(startX, curX) - padL) / plotW));
          const x2 = Math.max(0, Math.min(1, (Math.max(startX, curX) - padL) / plotW));
          const yTop = Math.max(0, Math.min(1, 1 - (Math.min(startY, curY) - padT) / plotH));
          const yBot = Math.max(0, Math.min(1, 1 - (Math.max(startY, curY) - padT) / plotH));
          const curW = vx1 - vx0;
          const curH = vy1 - vy0;
          vx0 = vx0 + x1 * curW;
          vx1 = vx0 + Math.max(0.05, x2 - x1) * curW;
          vy0 = vy0 + yBot * curH;
          vy1 = vy0 + Math.max(0.05, yTop - yBot) * curH;
          clampViewport();
          render();
        }
      }
      try { stage.releasePointerCapture(e.pointerId); } catch (_) {}
    };

    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);

    // Cursor-centered mouse wheel zoom
    stage.addEventListener('wheel', e => {
      e.preventDefault();
      hideTooltip();
      const { rect, padL, padT, plotW, plotH } = getPlotRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left - padL) / plotW));
      const ny = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top - padT) / plotH));
      stage.classList.add('is-wheel-zoom');
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => stage.classList.remove('is-wheel-zoom'), 150);
      zoomAround(nx, ny, e.deltaY < 0 ? 0.80 : 1.25);
    }, { passive: false });

    // Mobile two-finger pinch zoom
    let pinchDist = 0;
    stage.addEventListener('touchstart', e => {
      if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchDist = Math.hypot(dx, dy);
      }
    }, { passive: true });
    stage.addEventListener('touchmove', e => {
      if (e.touches.length === 2 && pinchDist > 0) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const curDist = Math.hypot(dx, dy);
        if (Math.abs(curDist - pinchDist) > 6) {
          const factor = pinchDist / curDist;
          pinchDist = curDist;
          stage.classList.add('is-wheel-zoom');
          clearTimeout(wheelTimer);
          wheelTimer = setTimeout(() => stage.classList.remove('is-wheel-zoom'), 150);
          zoomAround(0.5, 0.5, Math.max(0.75, Math.min(1.3, factor)));
        }
      }
    }, { passive: false });
  }

  function init() {
    setupZoomAndPan();
    document.querySelectorAll('.amode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mode = btn.dataset.amode;
        document.querySelectorAll('.amode-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        resetZoom(false);
        render();
      });
    });
    document.querySelectorAll('.atop-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        topN = Number(btn.dataset.atop);
        document.querySelectorAll('.atop-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        render();
      });
    });
    document.getElementById('arena-zoom-in').addEventListener('click', () => zoomAround(0.5, 0.5, 0.65));
    document.getElementById('arena-zoom-out').addEventListener('click', () => zoomAround(0.5, 0.5, 1.45));
    document.getElementById('arena-focus-dense').addEventListener('click', focusDenseCluster);
    document.getElementById('arena-zoom-reset').addEventListener('click', () => resetZoom(true));
    document.getElementById('arena-pan-toggle').addEventListener('click', e => {
      panMode = !panMode;
      e.currentTarget.classList.toggle('active', panMode);
      document.getElementById('arena-stage').classList.toggle('pan-mode', panMode);
    });
    document.getElementById('arena-export-btn').addEventListener('click', () => {
      if (!lastSnapshot) render();
      if (window.VRPng && lastSnapshot) window.VRPng.exportArena(lastSnapshot);
    });
  }

  return { init, render, getSnapshot: () => lastSnapshot };
})();
