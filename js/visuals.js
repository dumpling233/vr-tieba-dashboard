// Advanced Visual Atlas: 3D Rotating Spherical Co-Mention Network + Interactive Squarified Treemap + Fan Camp Stacked Chart
window.VRVisuals = (function () {
  const GEN_GROUPS = [
    { key: '27', label: '27期', color: '#2563eb', match: r => r.gen === '27期' },
    { key: '28', label: '28期', color: '#0891b2', match: r => r.gen === '28期' },
    { key: '20-23', label: '20–23期', color: '#7c3aed', match: r => { const n = parseInt(r.gen, 10); return n >= 20 && n <= 23; } },
    { key: '17-19', label: '17–19期', color: '#d97706', match: r => { const n = parseInt(r.gen, 10); return n >= 17 && n <= 19; } },
    { key: '24-26', label: '24–26期', color: '#059669', match: r => { const n = parseInt(r.gen, 10); return n >= 24 && n <= 26; } },
    { key: 'old', label: '1–16期元老', color: '#e11d48', match: r => { const n = parseInt(r.gen, 10); return !isNaN(n) && n >= 1 && n <= 16; } },
    { key: 'link', label: 'Link / Star', color: '#6366f1', match: r => r.br === 'Link' || r.br === 'Star' },
  ];

  function genColorOf(r) {
    const g = GEN_GROUPS.find(x => x.match(r));
    return g ? g.color : '#64748b';
  }

  // ==================== 1. 3D SPHERICAL CO-MENTION NETWORK GRAPH ====================
  let nodes3d = [];
  let edges3d = [];
  let maxEdgeCnt = 1;
  let rotX = 0.28;
  let rotY = 0.4;
  let velX = 0;
  let velY = 0;
  let sphereZoom = 1.0;
  let autoSpin = true;
  let dragging = false;
  let lastPtrX = 0, lastPtrY = 0;
  let ptrMoved = 0;
  let hoveredIdx = -1;
  let selectedIdx = -1;
  let projected = [];
  let animId = 0;
  let builtGraph = false;
  let eventsBound = false;

  function buildSphereGraph() {
    const A = window.VRApp;
    if (!A || !A.state.DATA) return;
    const topR = A.state.DATA.rankings.slice(0, 36);
    const idToIdx = new Map();
    const N = topR.length;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    nodes3d = topR.map((r, i) => {
      idToIdx.set(r.id, i);
      // Fibonacci sphere initial placement
      const y = 1 - (i / Math.max(1, N - 1)) * 2;
      const rad = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * i;
      return {
        id: r.id,
        gen: r.gen,
        dhi: r.dhi,
        rk: r.rk,
        op: r.op,
        uv: r.uv,
        pat: r.pat,
        color: genColorOf(r),
        x: Math.cos(theta) * rad,
        y,
        z: Math.sin(theta) * rad,
        neighbors: [],
      };
    });

    const rawEdges = A.state.DATA.co_network_edges || [];
    edges3d = [];
    for (const [a, b, cnt] of rawEdges) {
      const ia = idToIdx.get(a);
      const ib = idToIdx.get(b);
      if (ia != null && ib != null && ia !== ib) {
        edges3d.push({ a: ia, b: ib, cnt });
        nodes3d[ia].neighbors.push({ idx: ib, id: b, cnt });
        nodes3d[ib].neighbors.push({ idx: ia, id: a, cnt });
      }
    }
    nodes3d.forEach(nd => nd.neighbors.sort((x, y) => y.cnt - x.cnt));
    maxEdgeCnt = Math.max(...edges3d.map(e => e.cnt), 1);

    // Spherical spring relaxation (pulls strongly co-mentioned clusters together on the 3D sphere!)
    for (let iter = 0; iter < 50; iter++) {
      const fx = new Float64Array(N);
      const fy = new Float64Array(N);
      const fz = new Float64Array(N);
      // Pairwise repulsion on sphere
      for (let i = 0; i < N; i++) {
        for (let j = i + 1; j < N; j++) {
          const dx = nodes3d[i].x - nodes3d[j].x;
          const dy = nodes3d[i].y - nodes3d[j].y;
          const dz = nodes3d[i].z - nodes3d[j].z;
          const d2 = dx * dx + dy * dy + dz * dz + 0.04;
          const rep = 0.016 / d2;
          fx[i] += dx * rep; fy[i] += dy * rep; fz[i] += dz * rep;
          fx[j] -= dx * rep; fy[j] -= dy * rep; fz[j] -= dz * rep;
        }
      }
      // Co-mention edge attraction
      for (const e of edges3d) {
        const w = 0.045 * (e.cnt / maxEdgeCnt);
        const dx = nodes3d[e.b].x - nodes3d[e.a].x;
        const dy = nodes3d[e.b].y - nodes3d[e.a].y;
        const dz = nodes3d[e.b].z - nodes3d[e.a].z;
        fx[e.a] += dx * w; fy[e.a] += dy * w; fz[e.a] += dz * w;
        fx[e.b] -= dx * w; fy[e.b] -= dy * w; fz[e.b] -= dz * w;
      }
      for (let i = 0; i < N; i++) {
        let nx = nodes3d[i].x + fx[i] * 0.25;
        let ny = nodes3d[i].y + fy[i] * 0.25;
        let nz = nodes3d[i].z + fz[i] * 0.25;
        const len = Math.hypot(nx, ny, nz) || 1;
        nodes3d[i].x = nx / len;
        nodes3d[i].y = ny / len;
        nodes3d[i].z = nz / len;
      }
    }

    builtGraph = true;
    selectedIdx = 0; // Default spotlight #1 streamer
    renderSpotlight();
    renderSphereLegend();
  }

  function renderSphereLegend() {
    const leg = document.getElementById('sphere-legend');
    if (!leg) return;
    leg.innerHTML = GEN_GROUPS.map(g => `<span><b style="color:${g.color};">●</b> ${g.label}</span>`).join('');
  }

  function renderSpotlight() {
    const A = window.VRApp;
    const box = document.getElementById('sphere-spotlight');
    if (!box || !nodes3d.length) return;
    const idx = selectedIdx >= 0 ? selectedIdx : 0;
    const nd = nodes3d[idx];
    if (!nd) return;
    const maxN = nd.neighbors.length ? nd.neighbors[0].cnt : 1;

    box.innerHTML = `
      <div class="stack-sm">
        <div class="between" style="border-bottom:1px solid var(--border-soft);padding-bottom:8px;">
          <div>
            <div class="row" style="gap:6px;">
              <span style="width:10px;height:10px;border-radius:50%;background:${nd.color};display:inline-block;"></span>
              <strong style="font-size:16px;">${A.esc(nd.id)}</strong>
              <span class="badge">${A.esc(nd.gen)}</span>
            </div>
            <div class="xs muted" style="margin-top:2px;">VR-DHI <b class="mono" style="color:var(--fg);">${nd.dhi.toFixed(1)}</b> (#${nd.rk}) · ${A.esc(nd.pat)}</div>
          </div>
          <button id="sphere-clear-focus" class="link-btn xs">${selectedIdx >= 0 ? '全景' : ''}</button>
        </div>

        <div class="xs" style="font-weight:600;">球面强关联圈（共 ${nd.neighbors.length} 条共现边）</div>
        <div class="stack-sm" style="max-height:310px;overflow-y:auto;">
          ${nd.neighbors.slice(0, 10).map((nb, i) => `
            <div class="fan-row clickable sp-nb-jump" data-nidx="${nb.idx}" style="padding:6px 8px;">
              <div class="between xs">
                <span><b class="mono muted">${i + 1}.</b> <strong>${A.esc(nb.id)}</strong> <span class="muted">(${A.esc(nodes3d[nb.idx].gen)})</span></span>
                <span class="mono" style="font-weight:700;color:var(--c1);">${nb.cnt} 次共现</span>
              </div>
              <div class="bar-track-sm" style="margin-top:4px;">
                <div class="bar-fill" style="width:${(100 * nb.cnt / maxN).toFixed(1)}%;background:${nodes3d[nb.idx].color};"></div>
              </div>
            </div>
          `).join('') || '<div class="xs muted">暂未达到共现阈值</div>'}
        </div>
      </div>

      <button id="sphere-open-detail" class="btn btn-primary" style="width:100%;margin-top:10px;">查看 ${A.esc(nd.id)} 完整数据 →</button>
    `;

    const clr = document.getElementById('sphere-clear-focus');
    if (clr) clr.addEventListener('click', () => { selectedIdx = -1; renderSpotlight(); });
    const go = document.getElementById('sphere-open-detail');
    if (go) go.addEventListener('click', () => A.jumpToStreamer(nd.id));
    box.querySelectorAll('.sp-nb-jump').forEach(el => {
      el.addEventListener('click', () => {
        selectedIdx = Number(el.dataset.nidx);
        renderSpotlight();
      });
    });
  }

  function projectPoint(x, y, z, cx, cy, R) {
    const cosY = Math.cos(rotY), sinY = Math.sin(rotY);
    const x1 = x * cosY - z * sinY;
    const z1 = x * sinY + z * cosY;
    const cosX = Math.cos(rotX), sinX = Math.sin(rotX);
    const y2 = y * cosX - z1 * sinX;
    const z2 = y * sinX + z1 * cosX;
    const fov = 3.2;
    const scale = fov / (fov - z2);
    return {
      sx: cx + x1 * R * scale,
      sy: cy + y2 * R * scale,
      z: z2,
      scale,
    };
  }

  function drawSphereFrame() {
    const A = window.VRApp;
    const canvas = document.getElementById('sphere-canvas');
    const stage = document.getElementById('sphere-stage');
    if (!canvas || !stage || !builtGraph) return;

    // Pause animation loop cleanly when Tab 7 is hidden
    if (A.state.currentTab !== 'structure') {
      animId = 0;
      return;
    }

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = stage.clientWidth || 640;
    const H = stage.clientHeight || 460;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }

    if (!dragging) {
      if (autoSpin) rotY += 0.0036;
      rotY += velY;
      rotX = Math.max(-1.35, Math.min(1.35, rotX + velX));
      velX *= 0.92;
      velY *= 0.92;
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const cx = W / 2;
    const cy = H / 2;
    const R = Math.min(W, H) * 0.36 * sphereZoom;

    // Subtle 3D wireframe latitude/longitude sphere guides for instant depth cue
    ctx.save();
    ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.11)' : 'rgba(100,116,139,0.12)';
    ctx.lineWidth = 0.85;
    for (let lat = -1; lat <= 1; lat++) {
      const y = lat * 0.5;
      const rr = Math.sqrt(1 - y * y);
      ctx.beginPath();
      for (let s = 0; s <= 48; s++) {
        const ang = (s / 48) * Math.PI * 2;
        const p = projectPoint(Math.cos(ang) * rr, y, Math.sin(ang) * rr, cx, cy, R);
        if (s === 0) ctx.moveTo(p.sx, p.sy); else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
    }
    for (let lon = 0; lon < 3; lon++) {
      const phi = (lon / 3) * Math.PI;
      ctx.beginPath();
      for (let s = 0; s <= 48; s++) {
        const ang = (s / 48) * Math.PI * 2;
        const p = projectPoint(Math.cos(ang) * Math.cos(phi), Math.sin(ang), Math.cos(ang) * Math.sin(phi), cx, cy, R);
        if (s === 0) ctx.moveTo(p.sx, p.sy); else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
    }
    ctx.restore();

    // Project all nodes
    projected = nodes3d.map((nd, idx) => {
      const p = projectPoint(nd.x, nd.y, nd.z, cx, cy, R);
      const baseR = 5.5 + (nd.dhi / 100) * 11.5;
      return { idx, nd, sx: p.sx, sy: p.sy, z: p.z, scale: p.scale, r: baseR * (0.65 + 0.35 * p.scale) };
    });

    const focusIdx = hoveredIdx >= 0 ? hoveredIdx : selectedIdx;
    const focusNeighbors = new Set();
    if (focusIdx >= 0 && nodes3d[focusIdx]) {
      focusNeighbors.add(focusIdx);
      nodes3d[focusIdx].neighbors.forEach(nb => focusNeighbors.add(nb.idx));
    }

    // Draw co-mention edges (thickness & glow proportional to co-mention count!)
    for (const e of edges3d) {
      const pa = projected[e.a];
      const pb = projected[e.b];
      const avgZ = (pa.z + pb.z) / 2;
      const depthAlpha = Math.max(0.08, (avgZ + 1.2) / 2.2);
      const isFocusEdge = focusIdx >= 0 && (e.a === focusIdx || e.b === focusIdx);
      const strength = e.cnt / maxEdgeCnt;

      ctx.beginPath();
      ctx.moveTo(pa.sx, pa.sy);
      // Slight subtle curve toward sphere center for cleaner aesthetics
      const mx = (pa.sx + pb.sx) / 2 + (cx - (pa.sx + pb.sx) / 2) * 0.14;
      const my = (pa.sy + pb.sy) / 2 + (cy - (pa.sy + pb.sy) / 2) * 0.14;
      ctx.quadraticCurveTo(mx, my, pb.sx, pb.sy);

      if (focusIdx >= 0) {
        if (isFocusEdge) {
          ctx.strokeStyle = isDark ? `rgba(96, 165, 250, ${(0.45 + 0.55 * strength).toFixed(2)})` : `rgba(37, 99, 235, ${(0.42 + 0.55 * strength).toFixed(2)})`;
          ctx.lineWidth = 1.2 + strength * 4.2;
        } else {
          ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.05)' : 'rgba(100,116,139,0.06)';
          ctx.lineWidth = 0.6;
        }
      } else {
        ctx.strokeStyle = isDark
          ? `rgba(148, 163, 184, ${(depthAlpha * (0.14 + 0.42 * strength)).toFixed(2)})`
          : `rgba(71, 85, 105, ${(depthAlpha * (0.12 + 0.38 * strength)).toFixed(2)})`;
        ctx.lineWidth = 0.7 + strength * 3.6;
      }
      ctx.stroke();

      // Label edge co-mention count on top focused edges
      if (isFocusEdge && strength >= 0.25) {
        ctx.font = '700 10px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = isDark ? '#93c5fd' : '#1d4ed8';
        ctx.fillText(String(e.cnt), mx, my);
      }
    }

    // Painter's algorithm: draw back-to-front
    const sorted = [...projected].sort((a, b) => a.z - b.z);
    for (const p of sorted) {
      const isFocused = focusIdx < 0 || focusNeighbors.has(p.idx);
      const isMain = p.idx === focusIdx;
      const depthAlpha = Math.max(0.28, (p.z + 1.35) / 2.35);
      const alpha = isFocused ? Math.min(1, depthAlpha + (isMain ? 0.4 : 0.15)) : 0.14;

      ctx.save();
      ctx.globalAlpha = alpha;

      // Glowing outer halo for main / top nodes
      if (isMain || (p.nd.rk <= 5 && isFocused)) {
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, p.r + (isMain ? 7 : 4), 0, Math.PI * 2);
        ctx.fillStyle = p.nd.color + '33';
        ctx.fill();
      }

      // Sphere node body with 3D specular highlight gradient
      const grad = ctx.createRadialGradient(p.sx - p.r * 0.32, p.sy - p.r * 0.32, p.r * 0.12, p.sx, p.sy, p.r);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.28, p.nd.color);
      grad.addColorStop(1, p.nd.color);
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, p.r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = isMain ? '#fbbf24' : (isDark ? '#0f172a' : '#ffffff');
      ctx.lineWidth = isMain ? 2.4 : 1.4;
      ctx.stroke();

      // Label
      const showLbl = isMain || isFocused && (p.z > -0.25 || focusIdx >= 0);
      if (showLbl) {
        const fs = Math.round((isMain ? 13 : 11) * (0.8 + 0.25 * p.scale));
        ctx.font = `${isMain || p.nd.rk <= 6 ? '700' : '500'} ${fs}px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillStyle = isDark ? '#f1f5f9' : '#0f172a';
        ctx.fillText(p.nd.id, p.sx, p.sy + p.r + 3);
      }
      ctx.restore();
    }

    animId = requestAnimationFrame(drawSphereFrame);
  }

  function startSphereLoop() {
    if (!animId) animId = requestAnimationFrame(drawSphereFrame);
  }

  function hitTestSphere(clientX, clientY) {
    const canvas = document.getElementById('sphere-canvas');
    if (!canvas || !projected.length) return -1;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    // Check front-to-back
    const front = [...projected].sort((a, b) => b.z - a.z);
    for (const p of front) {
      if (Math.hypot(mx - p.sx, my - p.sy) <= p.r + 7) return p.idx;
    }
    return -1;
  }

  function bindSphereEvents() {
    if (eventsBound) return;
    eventsBound = true;
    const stage = document.getElementById('sphere-stage');
    if (!stage) return;

    stage.addEventListener('pointerdown', e => {
      dragging = true;
      ptrMoved = 0;
      lastPtrX = e.clientX;
      lastPtrY = e.clientY;
      velX = 0; velY = 0;
      stage.setPointerCapture(e.pointerId);
    });

    stage.addEventListener('pointermove', e => {
      if (dragging) {
        const dx = e.clientX - lastPtrX;
        const dy = e.clientY - lastPtrY;
        ptrMoved += Math.hypot(dx, dy);
        rotY += dx * 0.0085;
        rotX = Math.max(-1.35, Math.min(1.35, rotX + dy * 0.0085));
        velY = dx * 0.0055;
        velX = dy * 0.0055;
        lastPtrX = e.clientX;
        lastPtrY = e.clientY;
      } else {
        hoveredIdx = hitTestSphere(e.clientX, e.clientY);
        stage.style.cursor = hoveredIdx >= 0 ? 'pointer' : 'grab';
      }
    });

    const stopDrag = e => {
      if (!dragging) return;
      dragging = false;
      if (ptrMoved < 6) {
        const hit = hitTestSphere(e.clientX, e.clientY);
        selectedIdx = hit;
        renderSpotlight();
      }
      try { stage.releasePointerCapture(e.pointerId); } catch (_) {}
    };
    stage.addEventListener('pointerup', stopDrag);
    stage.addEventListener('pointercancel', stopDrag);
    stage.addEventListener('mouseleave', () => { hoveredIdx = -1; });
    stage.addEventListener('wheel', e => {
      e.preventDefault();
      sphereZoom = Math.max(0.65, Math.min(2.1, sphereZoom * (e.deltaY < 0 ? 1.09 : 0.92)));
    }, { passive: false });

    const spinBtn = document.getElementById('sphere-spin-btn');
    if (spinBtn) {
      spinBtn.addEventListener('click', () => {
        autoSpin = !autoSpin;
        spinBtn.textContent = autoSpin ? '⏸ 暂停自转' : '▶ 开启自转';
      });
    }
    const resetBtn = document.getElementById('sphere-reset-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        rotX = 0.28; rotY = 0.4; velX = 0; velY = 0; sphereZoom = 1.0; selectedIdx = -1;
        renderSpotlight();
      });
    }
    const expBtn = document.getElementById('sphere-export-btn');
    if (expBtn) {
      expBtn.addEventListener('click', () => {
        const canvas = document.getElementById('sphere-canvas');
        if (window.VRPng && canvas) window.VRPng.exportRawCanvas('3D 悬浮球面主播关系星图', 'vr_3d_relation_sphere.png', canvas);
      });
    }
  }

  // ==================== 2. INTERACTIVE SQUARIFIED TREEMAP ====================
  let tmMetric = 'dhi';
  let tmTileMap = new Map();

  // Recursive binary partition producing balanced near-square Treemap rectangles
  function layoutTreemap(items, x, y, w, h, out) {
    if (!items.length || w <= 0 || h <= 0) return;
    if (items.length === 1) {
      out.push({ item: items[0], x, y, w, h });
      return;
    }
    const total = items.reduce((s, it) => s + it.val, 0) || 1;
    let acc = 0, split = 1;
    for (let i = 0; i < items.length - 1; i++) {
      acc += items[i].val;
      split = i + 1;
      if (acc >= total * 0.48) break;
    }
    const left = items.slice(0, split);
    const right = items.slice(split);
    const frac = left.reduce((s, it) => s + it.val, 0) / total;
    if (w >= h) {
      const lw = w * frac;
      layoutTreemap(left, x, y, lw, h, out);
      layoutTreemap(right, x + lw, y, w - lw, h, out);
    } else {
      const lh = h * frac;
      layoutTreemap(left, x, y, w, lh, out);
      layoutTreemap(right, x, y + lh, w, h - lh, out);
    }
  }

  function renderTreemap() {
    const A = window.VRApp;
    const box = document.getElementById('treemap-box');
    if (!A || !A.state.DATA || !box) return;

    const W = box.clientWidth || 800;
    const H = box.clientHeight || 360;
    const valFn = r => ({ dhi: r.dhi, op: r.op, rm: r.rm, uv: r.uv }[tmMetric] || r.dhi);
    const unitLbl = { dhi: 'DHI', op: '帖', rm: '提及', uv: 'UV' }[tmMetric] || '';

    const items = A.state.DATA.rankings
      .slice(0, 32)
      .map(r => ({ ...r, val: Math.max(0.1, Number(valFn(r)) || 0), color: genColorOf(r) }))
      .sort((a, b) => b.val - a.val);

    const total = items.reduce((s, it) => s + it.val, 0) || 1;
    const rects = [];
    layoutTreemap(items, 0, 0, W, H, rects);

    const activeIds = new Set();
    for (const rc of rects) {
      const r = rc.item;
      activeIds.add(r.id);
      const pct = (100 * r.val / total).toFixed(1);
      const showSub = rc.w >= 72 && rc.h >= 46;
      const showGen = rc.w >= 96 && rc.h >= 66;
      const valTxt = tmMetric === 'dhi' ? r.val.toFixed(1) : Math.round(r.val).toLocaleString();

      let tile = tmTileMap.get(r.id);
      if (!tile) {
        tile = document.createElement('div');
        tile.className = 'tm-tile';
        tile.addEventListener('click', () => A.jumpToStreamer(r.id));
        box.appendChild(tile);
        tmTileMap.set(r.id, tile);
      }
      tile.style.left = rc.x.toFixed(1) + 'px';
      tile.style.top = rc.y.toFixed(1) + 'px';
      tile.style.width = rc.w.toFixed(1) + 'px';
      tile.style.height = rc.h.toFixed(1) + 'px';
      tile.style.background = r.color;
      tile.title = `${r.id} (${r.gen}) · ${valTxt} ${unitLbl} (${pct}%) · 点击查看详情`;
      tile.innerHTML = `
        <div style="font-weight:700;font-size:${rc.w > 110 && rc.h > 70 ? 14 : 11.5}px;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${A.esc(r.id)}</div>
        ${showSub ? `<div class="mono" style="font-size:11px;opacity:0.92;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${valTxt} <span style="opacity:0.78;">(${pct}%)</span></div>` : ''}
        ${showGen ? `<div style="font-size:10px;opacity:0.78;">${A.esc(r.gen)}</div>` : ''}
      `;
    }
    for (const [id, el] of tmTileMap.entries()) {
      if (!activeIds.has(id)) { el.remove(); tmTileMap.delete(id); }
    }
  }

  // ==================== 3. FAN CAMP STACKED BAR CHART ====================
  function renderFanCamps() {
    const A = window.VRApp;
    const el = document.getElementById('fancamp-bars');
    if (!A || !A.state.DATA || !el) return;
    const camps = (A.state.DATA.fan_camps || []).slice(0, 18);
    if (!camps.length) {
      el.innerHTML = `<div class="xs muted">暂无阵营数据</div>`;
      return;
    }
    const maxTot = Math.max(...camps.map(c => c.tot), 1);
    el.innerHTML = camps.map((c, idx) => {
      const wTotal = (100 * c.tot) / maxTot;
      const pS = (100 * c.single) / Math.max(c.tot, 1);
      const pC = (100 * c.core) / Math.max(c.tot, 1);
      const pM = Math.max(0, 100 - pS - pC);
      return `
        <div class="fan-row clickable fc-jump" data-sid="${A.esc(c.id)}" style="padding:7px 10px;">
          <div class="between xs" style="margin-bottom:5px;">
            <span><b class="mono muted">${idx + 1}.</b> <strong>${A.esc(c.id)}</strong> <span class="muted">· 共 <b class="mono" style="color:var(--fg);">${c.tot}</b> 位主推拥趸</span></span>
            <span class="mono muted">单推 <b style="color:var(--c1);">${c.single}</b> · 核心 <b style="color:var(--c3);">${c.core}</b> · 泛 <b style="color:var(--c2);">${c.multi}</b></span>
          </div>
          <div style="width:${Math.max(8, wTotal).toFixed(1)}%;" class="stack-bar-track">
            <div class="stack-bar-seg" style="width:${pS.toFixed(1)}%;background:var(--c1);" title="铁血单推 ${c.single} 人 (${pS.toFixed(0)}%)"></div>
            <div class="stack-bar-seg" style="width:${pC.toFixed(1)}%;background:var(--c3);" title="核心主推 ${c.core} 人 (${pC.toFixed(0)}%)"></div>
            <div class="stack-bar-seg" style="width:${pM.toFixed(1)}%;background:var(--c2);" title="多推泛关注 ${c.multi} 人 (${pM.toFixed(0)}%)"></div>
          </div>
        </div>
      `;
    }).join('');
    el.querySelectorAll('.fc-jump').forEach(row => {
      row.addEventListener('click', () => A.jumpToStreamer(row.dataset.sid));
    });
  }

  function render() {
    if (!builtGraph) buildSphereGraph();
    bindSphereEvents();
    startSphereLoop();
    renderTreemap();
    renderFanCamps();
  }

  function init() {
    document.querySelectorAll('.tm-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        tmMetric = btn.dataset.tm;
        document.querySelectorAll('.tm-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        renderTreemap();
      });
    });
    let rTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(rTimer);
      rTimer = setTimeout(() => {
        if (window.VRApp && window.VRApp.state.currentTab === 'structure') renderTreemap();
      }, 150);
    });
  }

  return { init, render };
})();
