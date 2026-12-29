// Visual Atlas: Obsidian-Style 2D Force-Directed Graph View + Squarified Treemap + Fan Camp Stacked Chart
window.VRVisuals = (function () {
  const GEN_GROUPS = [
    { key: '29', label: '29期', color: '#db2777', match: r => r.gen === '29期' },
    { key: '28', label: '28期', color: '#0891b2', match: r => r.gen === '28期' },
    { key: '27', label: '27期', color: '#2563eb', match: r => r.gen === '27期' },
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

  // ==================== 1. OBSIDIAN-STYLE 2D FORCE-DIRECTED GRAPH VIEW ====================
  let nodes = [];
  let edges = [];
  let maxEdgeCnt = 1;
  let camX = 0, camY = 0, camZoom = 1.0;
  let simAlpha = 1.0; // simulation temperature (decays smoothly, reheats on node drag!)
  let hoveredIdx = -1;
  let selectedIdx = -1;
  let draggedNodeIdx = -1;
  let panning = false;
  let ptrStartX = 0, ptrStartY = 0;
  let camStartX = 0, camStartY = 0;
  let ptrMoved = 0;
  let animId = 0;
  let builtGraph = false;
  let eventsBound = false;

  function buildGraph() {
    const A = window.VRApp;
    if (!A || !A.state.DATA) return;
    const topR = A.state.DATA.rankings.slice(0, 36);
    const idToIdx = new Map();
    const N = topR.length;

    nodes = topR.map((r, i) => {
      idToIdx.set(r.id, i);
      const ang = (i / N) * Math.PI * 2 + (i % 3) * 0.2;
      const rad = 55 + (i / N) * 145;
      return {
        id: r.id,
        gen: r.gen,
        dhi: r.dhi,
        rk: r.rk,
        op: r.op,
        uv: r.uv,
        pat: r.pat,
        color: genColorOf(r),
        r: 9.5 + (r.dhi / 100) * 14.5,
        x: Math.cos(ang) * rad,
        y: Math.sin(ang) * rad,
        vx: 0,
        vy: 0,
        alphaVis: 1.0, // smoothly interpolated opacity for Obsidian hover/focus fade!
        neighbors: [],
      };
    });

    const rawEdges = A.state.DATA.co_network_edges || [];
    edges = [];
    for (const [a, b, cnt] of rawEdges) {
      const ia = idToIdx.get(a);
      const ib = idToIdx.get(b);
      if (ia != null && ib != null && ia !== ib) {
        edges.push({ a: ia, b: ib, cnt, alphaVis: 1.0 });
        nodes[ia].neighbors.push({ idx: ib, id: b, cnt });
        nodes[ib].neighbors.push({ idx: ia, id: a, cnt });
      }
    }
    nodes.forEach(nd => nd.neighbors.sort((x, y) => y.cnt - x.cnt));
    maxEdgeCnt = Math.max(...edges.map(e => e.cnt), 1);

    // Pre-settle 90 physics ticks so initial layout opens in an organic Obsidian constellation
    simAlpha = 1.0;
    for (let k = 0; k < 90; k++) stepPhysics();
    simAlpha = 0.25;

    builtGraph = true;
    selectedIdx = -1; // Open in clean full Obsidian constellation view (hover/click spotlights!)
    renderSpotlight();
    renderGraphLegend();
  }

  function stepPhysics() {
    const N = nodes.length;
    if (!N) return;
    if (simAlpha < 0.008 && draggedNodeIdx < 0) return;

    const repK = 6800;
    const centerK = 0.016;
    const linkBaseDist = 142;

    // 1. Pairwise node repulsion + collision padding
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        const dx = nodes[i].x - nodes[j].x;
        const dy = nodes[i].y - nodes[j].y;
        const dist2 = dx * dx + dy * dy + 20;
        const dist = Math.sqrt(dist2);
        const minDist = nodes[i].r + nodes[j].r + 24;
        let f = (repK / dist2) * simAlpha;
        if (dist < minDist) f += (minDist - dist) * 0.22;
        const fx = (dx / dist) * f;
        const fy = (dy / dist) * f;
        if (i !== draggedNodeIdx) { nodes[i].vx += fx; nodes[i].vy += fy; }
        if (j !== draggedNodeIdx) { nodes[j].vx -= fx; nodes[j].vy -= fy; }
      }
    }

    // 2. Elastic spring attraction along co-mention edges (stronger co-mention = tighter rubber band!)
    for (const e of edges) {
      const na = nodes[e.a], nb = nodes[e.b];
      const dx = nb.x - na.x;
      const dy = nb.y - na.y;
      const dist = Math.hypot(dx, dy) || 1;
      const strength = e.cnt / maxEdgeCnt;
      const ideal = linkBaseDist - strength * 58;
      const springK = (0.012 + strength * 0.048) * Math.max(simAlpha, draggedNodeIdx >= 0 ? 0.45 : 0);
      const disp = dist - ideal;
      const fx = (dx / dist) * disp * springK;
      const fy = (dy / dist) * disp * springK;
      if (e.a !== draggedNodeIdx) { na.vx += fx; na.vy += fy; }
      if (e.b !== draggedNodeIdx) { nb.vx -= fx; nb.vy -= fy; }
    }

    // 3. Gentle center gravity + velocity damping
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
      simAlpha = Math.max(simAlpha, 0.38);
    } else {
      simAlpha *= 0.985;
    }
  }

  function renderGraphLegend() {
    const leg = document.getElementById('sphere-legend');
    if (!leg) return;
    leg.innerHTML = GEN_GROUPS.map(g => `<span><b style="color:${g.color};">●</b> ${g.label}</span>`).join('');
  }

  function renderSpotlight() {
    const A = window.VRApp;
    const box = document.getElementById('sphere-spotlight');
    if (!box || !nodes.length) return;
    const idx = selectedIdx >= 0 ? selectedIdx : 0;
    const nd = nodes[idx];
    if (!nd) return;
    const maxN = nd.neighbors.length ? nd.neighbors[0].cnt : 1;

    box.innerHTML = `
      <div class="stack-sm">
        <div class="between" style="border-bottom:1px solid var(--border-soft);padding-bottom:8px;flex-wrap:nowrap;">
          <div class="row" style="gap:9px;flex-wrap:nowrap;min-width:0;">
            ${A.renderStreamerAvatarHtml(nd.id, 40, nd.color)}
            <div style="min-width:0;">
              <div class="row" style="gap:6px;">
                <strong style="font-size:16px;">${A.esc(nd.id)}</strong>
                <span class="badge">${A.esc(nd.gen)}</span>
              </div>
              <div class="xs muted" style="margin-top:2px;">VR-DHI <b class="mono" style="color:var(--fg);">${nd.dhi.toFixed(1)}</b> (#${nd.rk}) · ${A.esc(nd.pat)}</div>
            </div>
          </div>
          ${selectedIdx >= 0 ? `<button id="sphere-clear-focus" class="link-btn xs">取消聚焦</button>` : `<span class="xs muted" style="flex-shrink:0;">点节点锁定</span>`}
        </div>

        <div class="xs" style="font-weight:600;">一度关联星群（共 ${nd.neighbors.length} 条连线）</div>
        <div class="stack-sm" style="max-height:310px;overflow-y:auto;">
          ${nd.neighbors.slice(0, 10).map((nb, i) => `
            <div class="fan-row clickable sp-nb-jump" data-nidx="${nb.idx}" style="padding:6px 8px;">
              <div class="between xs">
                <span style="display:inline-flex;align-items:center;gap:6px;min-width:0;">
                  <b class="mono muted">${i + 1}.</b>
                  ${A.renderStreamerAvatarHtml(nb.id, 22, nodes[nb.idx].color)}
                  <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${A.esc(nb.id)}</strong>
                  <span class="muted">(${A.esc(nodes[nb.idx].gen)})</span>
                </span>
                <span class="mono" style="font-weight:700;color:var(--c1);flex-shrink:0;">${nb.cnt} 次</span>
              </div>
              <div class="bar-track-sm" style="margin-top:4px;">
                <div class="bar-fill" style="width:${(100 * nb.cnt / maxN).toFixed(1)}%;background:${nodes[nb.idx].color};"></div>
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

  function worldToScreen(wx, wy, W, H) {
    return [W / 2 + (wx - camX) * camZoom, H / 2 + (wy - camY) * camZoom];
  }

  function screenToWorld(sx, sy, W, H) {
    return [(sx - W / 2) / camZoom + camX, (sy - H / 2) / camZoom + camY];
  }

  function drawGraphFrame() {
    const A = window.VRApp;
    const canvas = document.getElementById('sphere-canvas');
    const stage = document.getElementById('sphere-stage');
    if (!canvas || !stage || !builtGraph) return;

    if (A.state.currentTab !== 'structure') {
      animId = 0;
      return;
    }

    stepPhysics();

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = stage.clientWidth || 640;
    const H = stage.clientHeight || 480;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

    // Obsidian-style subtle dot-grid backdrop
    ctx.fillStyle = isDark ? '#0e1422' : '#f8fafc';
    ctx.fillRect(0, 0, W, H);
    const gridStep = 34 * camZoom;
    if (gridStep >= 14) {
      const offX = ((W / 2 - camX * camZoom) % gridStep + gridStep) % gridStep;
      const offY = ((H / 2 - camY * camZoom) % gridStep + gridStep) % gridStep;
      ctx.fillStyle = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.14)';
      for (let gx = offX; gx < W; gx += gridStep) {
        for (let gy = offY; gy < H; gy += gridStep) {
          ctx.fillRect(gx - 0.75, gy - 0.75, 1.5, 1.5);
        }
      }
    }

    const focusIdx = draggedNodeIdx >= 0 ? draggedNodeIdx : (hoveredIdx >= 0 ? hoveredIdx : selectedIdx);
    const focusSet = new Set();
    if (focusIdx >= 0 && nodes[focusIdx]) {
      focusSet.add(focusIdx);
      nodes[focusIdx].neighbors.forEach(nb => focusSet.add(nb.idx));
    }

    // Smoothly lerp Obsidian hover/focus fade alphas
    for (let i = 0; i < nodes.length; i++) {
      const targetA = focusIdx < 0 ? 1.0 : (focusSet.has(i) ? 1.0 : 0.12);
      nodes[i].alphaVis += (targetA - nodes[i].alphaVis) * 0.22;
    }

    // Draw Obsidian hairline/weighted edges
    for (const e of edges) {
      const isFocusEdge = focusIdx >= 0 && (e.a === focusIdx || e.b === focusIdx);
      const targetEA = focusIdx < 0 ? 1.0 : (isFocusEdge ? 1.0 : 0.06);
      e.alphaVis += (targetEA - e.alphaVis) * 0.22;

      const na = nodes[e.a], nb = nodes[e.b];
      const [ax, ay] = worldToScreen(na.x, na.y, W, H);
      const [bx, by] = worldToScreen(nb.x, nb.y, W, H);
      const strength = e.cnt / maxEdgeCnt;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      if (isFocusEdge) {
        ctx.strokeStyle = isDark ? `rgba(129, 140, 248, ${(0.45 + 0.55 * strength).toFixed(2)})` : `rgba(37, 99, 235, ${(0.42 + 0.55 * strength).toFixed(2)})`;
        ctx.lineWidth = (1.1 + strength * 3.8) * Math.min(1.5, Math.sqrt(camZoom));
      } else {
        const baseA = (0.14 + 0.42 * strength) * e.alphaVis;
        ctx.strokeStyle = isDark ? `rgba(148, 163, 184, ${baseA.toFixed(3)})` : `rgba(71, 85, 105, ${baseA.toFixed(3)})`;
        ctx.lineWidth = (0.65 + strength * 2.8) * Math.min(1.4, Math.sqrt(camZoom));
      }
      ctx.stroke();

      // Show co-mention count cleanly on highlighted lines
      if (isFocusEdge && strength >= 0.18) {
        const mx = (ax + bx) / 2;
        const my = (ay + by) / 2;
        ctx.font = '700 10px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const txt = String(e.cnt);
        const tw = ctx.measureText(txt).width + 8;
        ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.90)';
        ctx.fillRect(mx - tw / 2, my - 7, tw, 14);
        ctx.fillStyle = isDark ? '#93c5fd' : '#1d4ed8';
        ctx.fillText(txt, mx, my + 0.5);
      }
      ctx.restore();
    }

    // Draw nodes (Obsidian 2D circular Bilibili avatar nodes framed by generation-colored rings + adaptive labels)
    for (let i = 0; i < nodes.length; i++) {
      const nd = nodes[i];
      const [sx, sy] = worldToScreen(nd.x, nd.y, W, H);
      const r = nd.r * Math.max(0.72, Math.min(1.6, Math.sqrt(camZoom)));
      const isMain = i === focusIdx;
      const isRel = focusSet.has(i);
      const avImg = A.getStreamerAvatarImg ? A.getStreamerAvatarImg(nd.id) : null;

      ctx.save();
      ctx.globalAlpha = nd.alphaVis;

      // Subtle Obsidian ambient halo around focused or top nodes
      if (isMain || (focusIdx < 0 && nd.rk <= 6)) {
        ctx.beginPath();
        ctx.arc(sx, sy, r + (isMain ? 7 : 4.5), 0, Math.PI * 2);
        ctx.fillStyle = (isMain ? '#fbbf24' : nd.color) + (isMain ? '44' : '26');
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
        ctx.lineWidth = isMain ? 2.4 : 1.5;
        ctx.stroke();
      }

      // Adaptive Obsidian labels (crisp translucent pill backing for instant legibility over links)
      const showLabel = isMain || (focusIdx >= 0 && isRel) || camZoom >= 1.12 || nd.rk <= 18;
      if (showLabel) {
        const fs = isMain ? 12.5 : (camZoom >= 1.2 || nd.rk <= 8 ? 11.5 : 10.5);
        ctx.font = `${isMain || nd.rk <= 6 ? '700' : '600'} ${fs}px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        const ly = sy + r + 4;
        const tw = ctx.measureText(nd.id).width;
        ctx.fillStyle = isDark ? 'rgba(14, 20, 34, 0.78)' : 'rgba(248, 250, 252, 0.84)';
        ctx.fillRect(sx - tw / 2 - 4, ly - 1, tw + 8, fs + 3);
        ctx.fillStyle = isMain ? (isDark ? '#ffffff' : '#0f172a') : (isDark ? '#e2e8f0' : '#1e293b');
        ctx.fillText(nd.id, sx, ly);
      }
      ctx.restore();
    }

    animId = requestAnimationFrame(drawGraphFrame);
  }

  function startLoop() {
    if (!animId) animId = requestAnimationFrame(drawGraphFrame);
  }

  function hitTestNode(clientX, clientY) {
    const canvas = document.getElementById('sphere-canvas');
    const stage = document.getElementById('sphere-stage');
    if (!canvas || !stage) return -1;
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const W = stage.clientWidth || 640;
    const H = stage.clientHeight || 480;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const [nx, ny] = worldToScreen(nodes[i].x, nodes[i].y, W, H);
      const r = nodes[i].r * Math.max(0.7, Math.min(1.55, Math.sqrt(camZoom))) + 7;
      if (Math.hypot(sx - nx, sy - ny) <= r) return i;
    }
    return -1;
  }

  function bindGraphEvents() {
    if (eventsBound) return;
    eventsBound = true;
    const stage = document.getElementById('sphere-stage');
    if (!stage) return;

    stage.addEventListener('pointerdown', e => {
      ptrMoved = 0;
      ptrStartX = e.clientX;
      ptrStartY = e.clientY;
      const hit = hitTestNode(e.clientX, e.clientY);
      if (hit >= 0) {
        draggedNodeIdx = hit;
        simAlpha = Math.max(simAlpha, 0.45);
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
      const W = stage.clientWidth || 640;
      const H = stage.clientHeight || 480;
      if (draggedNodeIdx >= 0) {
        ptrMoved += Math.hypot(e.clientX - ptrStartX, e.clientY - ptrStartY);
        const [wx, wy] = screenToWorld(e.clientX - rect.left, e.clientY - rect.top, W, H);
        nodes[draggedNodeIdx].x = wx;
        nodes[draggedNodeIdx].y = wy;
        simAlpha = Math.max(simAlpha, 0.45);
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
          selectedIdx = selectedIdx === clicked ? -1 : clicked;
          renderSpotlight();
        }
      } else if (panning) {
        panning = false;
        if (ptrMoved < 5) {
          selectedIdx = -1;
          renderSpotlight();
        }
      }
      stage.style.cursor = hoveredIdx >= 0 ? 'pointer' : 'grab';
      try { stage.releasePointerCapture(e.pointerId); } catch (_) {}
    };
    stage.addEventListener('pointerup', endPtr);
    stage.addEventListener('pointercancel', endPtr);
    stage.addEventListener('mouseleave', () => { hoveredIdx = -1; });

    // Cursor-centered zoom (just like Obsidian!)
    stage.addEventListener('wheel', e => {
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      const W = stage.clientWidth || 640;
      const H = stage.clientHeight || 480;
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const [wxBefore, wyBefore] = screenToWorld(sx, sy, W, H);
      camZoom = Math.max(0.45, Math.min(3.4, camZoom * (e.deltaY < 0 ? 1.14 : 0.88)));
      const [wxAfter, wyAfter] = screenToWorld(sx, sy, W, H);
      camX += wxBefore - wxAfter;
      camY += wyBefore - wyAfter;
    }, { passive: false });

    const zIn = document.getElementById('graph-zoom-in');
    const zOut = document.getElementById('graph-zoom-out');
    const reheat = document.getElementById('graph-reheat-btn');
    const resetBtn = document.getElementById('graph-reset-btn');
    const expBtn = document.getElementById('graph-export-btn');
    if (zIn) zIn.addEventListener('click', () => { camZoom = Math.min(3.4, camZoom * 1.28); });
    if (zOut) zOut.addEventListener('click', () => { camZoom = Math.max(0.45, camZoom * 0.78); });
    if (reheat) reheat.addEventListener('click', () => {
      nodes.forEach(nd => { nd.vx += (Math.random() - 0.5) * 14; nd.vy += (Math.random() - 0.5) * 14; });
      simAlpha = 0.85;
    });
    if (resetBtn) resetBtn.addEventListener('click', () => {
      camX = 0; camY = 0; camZoom = 1.0; selectedIdx = -1;
      renderSpotlight();
    });
    if (expBtn) expBtn.addEventListener('click', () => {
      const canvas = document.getElementById('sphere-canvas');
      if (window.VRPng && canvas) window.VRPng.exportRawCanvas('主播共现关系星图（2D力导向）', 'vr_2d_relation_graph.png', canvas);
    });
  }

  // ==================== 2. INTERACTIVE SQUARIFIED TREEMAP ====================
  let tmMetric = 'dhi';
  let tmTileMap = new Map();

  function layoutTreemap(items, x, y, w, h, out) {
    if (!items.length || w <= 0 || h <= 0) return;
    if (items.length === 1) { out.push({ item: items[0], x, y, w, h }); return; }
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
      const showAv = rc.w >= 92 && rc.h >= 62;
      const avHtml = showAv ? A.renderStreamerAvatarHtml(r.id, rc.w > 130 && rc.h > 84 ? 26 : 20, 'rgba(255,255,255,0.85)') : '';
      tile.innerHTML = `
        <div style="display:flex;align-items:center;gap:6px;min-width:0;">
          ${avHtml}
          <div style="font-weight:700;font-size:${rc.w > 110 && rc.h > 70 ? 14 : 11.5}px;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${A.esc(r.id)}</div>
        </div>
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
    if (!camps.length) { el.innerHTML = `<div class="xs muted">暂无阵营数据</div>`; return; }
    const maxTot = Math.max(...camps.map(c => c.tot), 1);
    el.innerHTML = camps.map((c, idx) => {
      const wTotal = (100 * c.tot) / maxTot;
      const pS = (100 * c.single) / Math.max(c.tot, 1);
      const pC = (100 * c.core) / Math.max(c.tot, 1);
      const pM = Math.max(0, 100 - pS - pC);
      return `
        <div class="fan-row clickable fc-jump" data-sid="${A.esc(c.id)}" style="padding:7px 10px;">
          <div class="between xs" style="margin-bottom:5px;">
            <span style="display:inline-flex;align-items:center;gap:6px;"><b class="mono muted">${idx + 1}.</b>${A.renderStreamerAvatarHtml(c.id, 22)}<strong>${A.esc(c.id)}</strong> <span class="muted">· 共 <b class="mono" style="color:var(--fg);">${c.tot}</b> 位主推拥趸</span></span>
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
    if (!builtGraph) buildGraph();
    else renderSpotlight();
    bindGraphEvents();
    startLoop();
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
