// Dual-mode Log-Log 4-Quadrant Arena Scatter Plot (Users & Streamers)
window.VRArena = (function () {
  let mode = 'users'; // 'users' | 'streamers'
  let yMetric = 'uai';
  let topN = 100;
  let lastSnapshot = null;

  const USER_Y_OPTS = [
    { key: 'uai', label: 'VR-UAI 综合分', log: false, get: u => u.dyn != null ? u.dyn : u.uai, fmt: v => v.toFixed(1) },
    { key: 'agR', label: '累计获赞(对数)', log: true, get: u => u.agR, fmt: v => Math.round(v).toLocaleString() },
    { key: 'tids', label: '跨帖广度(对数)', log: true, get: u => u.tids, fmt: v => Math.round(v) + '帖' },
    { key: 'repR', label: '主帖吸回复(对数)', log: true, get: u => u.repR, fmt: v => Math.round(v).toLocaleString() },
    { key: 'topP', label: '主推专注度(%)', log: false, get: u => u.topP, fmt: v => v.toFixed(1) + '%' },
  ];

  const STREAMER_Y_OPTS = [
    { key: 'dhi', label: 'VR-DHI 热度', log: false, get: r => r.dyn != null ? r.dyn : r.dhi, fmt: v => v.toFixed(1) },
    { key: 'uv', label: '人群广度 UV(对数)', log: true, get: r => r.uv, fmt: v => Math.round(v).toLocaleString() },
    { key: 'rm', label: '回复提及(对数)', log: true, get: r => r.rm, fmt: v => Math.round(v).toLocaleString() },
    { key: 'tr7', label: '近7日势头倍率', log: false, get: r => r.tr7, fmt: v => v.toFixed(2) + '×' },
  ];

  function getYOpts() {
    return mode === 'users' ? USER_Y_OPTS : STREAMER_Y_OPTS;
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
    const tw = tip.offsetWidth || 260;
    const th = tip.offsetHeight || 160;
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

  function render() {
    const A = window.VRApp;
    if (!A || !A.state.DATA) return;
    renderYControls();

    const stage = document.getElementById('arena-stage');
    const W = stage.clientWidth || 760;
    const H = stage.clientHeight || 480;
    const compact = W <= 520;
    const padL = compact ? 40 : 56;
    const padR = compact ? 18 : 26;
    const padT = 26;
    const padB = 34;
    const plotW = Math.max(120, W - padL - padR);
    const plotH = Math.max(120, H - padT - padB);

    const ySpec = getYOpts().find(o => o.key === yMetric) || getYOpts()[0];
    let items = mode === 'users'
      ? A.computeDynamicUsers().slice(0, topN)
      : A.computeDynamicRows().slice(0, Math.min(topN, 60));

    const xLabel = mode === 'users' ? '总发言量（对数 →）' : '主题帖数（对数 →）';
    const xRaw = item => (mode === 'users' ? Math.max(1, item.tot) : Math.max(1, item.op));
    const yRaw = item => Math.max(0, Number(ySpec.get(item)) || 0);

    const xVals = items.map(it => Math.log10(xRaw(it)));
    const yVals = items.map(it => (ySpec.log ? Math.log10(1 + yRaw(it)) : yRaw(it)));

    const xMin = Math.min(...xVals, 0);
    const xMax = Math.max(...xVals, xMin + 0.5);
    const yMin = Math.min(...yVals, 0);
    const yMax = Math.max(...yVals, yMin + 0.5);

    const xMid = (xMin + xMax) / 2;
    const yMid = (yMin + yMax) / 2;

    const toPxX = xv => padL + ((xv - xMin) / (xMax - xMin || 1)) * plotW;
    const toPxY = yv => padT + (1 - (yv - yMin) / (yMax - yMin || 1)) * plotH;

    const quads = mode === 'users'
      ? ['精品狙击手 ✨', '全吧大水神 👑', '潜水吃瓜人 💤', '纯水刷楼怪 🐛']
      : ['跨帖高频参照 ✨', '现象级顶流 👑', '长尾路边 💤', '铁粉高频自嗨 🐂'];

    // Build SVG coordinate background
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

    const qFs = compact ? '11.5px' : '13px';
    const qLabels = `
      <text x="${padL + 10}" y="${padT + 18}" style="font-size:${qFs};font-weight:700;fill:var(--c2);opacity:0.75;">${quads[0]}</text>
      <text x="${W - padR - 10}" y="${padT + 18}" text-anchor="end" style="font-size:${qFs};font-weight:700;fill:var(--gold);opacity:0.85;">${quads[1]}</text>
      <text x="${padL + 10}" y="${H - padB - 10}" style="font-size:${qFs};font-weight:600;fill:var(--muted);opacity:0.65;">${quads[2]}</text>
      <text x="${W - padR - 10}" y="${H - padB - 10}" text-anchor="end" style="font-size:${qFs};font-weight:700;fill:var(--c3);opacity:0.75;">${quads[3]}</text>
      <text x="${W - padR}" y="${H - 2}" text-anchor="end" style="font-size:10.5px;fill:var(--muted);">${xLabel}</text>
      <text x="${padL}" y="14" style="font-size:10.5px;fill:var(--muted);">↑ ${ySpec.label}</text>
    `;

    const svgBg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;inset:0;pointer-events:none;">${grid}${qLabels}</svg>`;

    const fA = A.state.battleMode === mode ? A.state.fighterA : null;
    const fB = A.state.battleMode === mode ? A.state.fighterB : null;
    const keyOf = x => (mode === 'streamers' ? x.id : x.uid);
    const kA = fA ? keyOf(fA) : null;
    const kB = fB ? keyOf(fB) : null;

    // Deterministic slight jitter so identical coordinates don't hide behind each other
    const nodesData = [];
    const nodesHtml = items.map((it, idx) => {
      const xv = Math.log10(xRaw(it));
      const yv = ySpec.log ? Math.log10(1 + yRaw(it)) : yRaw(it);
      const jx = (((idx * 37) % 11) - 5) * 1.1;
      const jy = (((idx * 53) % 11) - 5) * 1.1;
      const px = Math.max(padL + 12, Math.min(W - padR - 12, toPxX(xv) + jx));
      const py = Math.max(padT + 14, Math.min(H - padB - 14, toPxY(yv) + jy));
      const rk = it.dynRk || it.rk || (idx + 1);
      const sz = rk <= 3 ? (compact ? 32 : 38) : rk <= 15 ? (compact ? 26 : 30) : (compact ? 21 : 24);
      const k = keyOf(it);
      const clsPick = k === kA ? ' picked-a' : k === kB ? ' picked-b' : '';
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

      nodesData.push({ px, py, sz, rk, label, avUrl, ringCol, uid: it.uid || 0, color: A.hashColor(it.uid || it.id) });

      if (mode === 'users') {
        const inner = avUrl
          ? `<img src="${avUrl}" alt="${A.esc(label)}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;pointer-events:none;" />`
          : `<span style="width:100%;height:100%;border-radius:50%;background:${A.hashColor(it.uid)};color:#fff;font-size:${Math.max(9, Math.round(sz * 0.42))}px;font-weight:700;display:flex;align-items:center;justify-content:center;pointer-events:none;">${A.esc(label[0] || '?')}</span>`;
        const badge = rk <= 3 ? `<span style="position:absolute;top:-7px;right:-6px;font-size:11px;pointer-events:none;">${rk === 1 ? '🥇' : rk === 2 ? '🥈' : '🥉'}</span>` : '';
        return `<button class="arena-node${clsPick}" data-idx="${idx}" style="left:${px.toFixed(1)}px;top:${py.toFixed(1)}px;width:${sz}px;height:${sz}px;border-color:${ringCol};z-index:${zIdx};">${inner}${badge}</button>`;
      } else {
        const shortName = label.slice(0, 3);
        const bw = compact ? 44 : 52;
        const bh = compact ? 22 : 25;
        return `<button class="arena-node${clsPick}" data-idx="${idx}" style="left:${px.toFixed(1)}px;top:${py.toFixed(1)}px;width:${bw}px;height:${bh}px;border-radius:999px;border-color:${ringCol};background:var(--card);color:var(--fg);font-size:${compact ? 10 : 11}px;font-weight:600;padding:0 4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;z-index:${zIdx};">${A.esc(shortName)}</button>`;
      }
    }).reverse().join(''); // Render top ranks on top

    stage.innerHTML = svgBg + nodesHtml;

    stage.querySelectorAll('.arena-node').forEach(btn => {
      const idx = Number(btn.dataset.idx);
      const item = items[idx];
      btn.addEventListener('mouseenter', ev => showTooltip(ev, item));
      btn.addEventListener('mousemove', moveTooltip);
      btn.addEventListener('mouseleave', hideTooltip);
      btn.addEventListener('click', () => {
        hideTooltip();
        A.setBattleFighter(mode, item, true);
        render();
      });
    });

    const leg = document.getElementById('arena-legend');
    leg.innerHTML = mode === 'users'
      ? `<span><b style="color:#d97706;">●</b> 传奇 / Top 3</span><span><b style="color:#7c3aed;">●</b> 核心大水神</span><span><b style="color:#2563eb;">●</b> 高频常客</span><span><b style="color:#059669;">●</b> 吃瓜路人</span>`
      : `<span><b style="color:#d97706;">●</b> T0/Top 3</span><span><b style="color:#2563eb;">●</b> Top 10 核心</span><span><b style="color:#0891b2;">●</b> 其余榜单主播</span>`;

    lastSnapshot = { mode, W, H, padL, padR, padT, padB, xLabel, yLabel: ySpec.label, quads, nodes: nodesData, xMin, xMax, yMin, yMax, yLog: ySpec.log };
  }

  function init() {
    document.querySelectorAll('.amode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mode = btn.dataset.amode;
        document.querySelectorAll('.amode-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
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
    document.getElementById('arena-export-btn').addEventListener('click', () => {
      if (!lastSnapshot) render();
      if (window.VRPng && lastSnapshot) window.VRPng.exportArena(lastSnapshot);
    });
  }

  return { init, render, getSnapshot: () => lastSnapshot };
})();
