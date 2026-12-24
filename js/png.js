// Pure Client-Side 2x Retina HTML5 Canvas PNG Poster Generator (zero CORS taint via Base64 avatars)
window.VRPng = (function () {
  const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  const MONO = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const PAL_LIGHT = {
    bg: '#f6f7fb', card: '#ffffff', subtle: '#eef2f6', border: '#dbe3ee',
    fg: '#0f172a', muted: '#64748b', c1: '#2563eb', c2: '#0891b2', c3: '#7c3aed', c4: '#d97706', c5: '#059669', c6: '#e11d48', gold: '#d97706',
  };
  const PAL_DARK = {
    bg: '#0b1120', card: '#111827', subtle: '#1e293b', border: '#273449',
    fg: '#f1f5f9', muted: '#94a3b8', c1: '#60a5fa', c2: '#22d3ee', c3: '#a78bfa', c4: '#fbbf24', c5: '#34d399', c6: '#fb7185', gold: '#fbbf24',
  };
  const DIM_HEX = ['#2563eb', '#0891b2', '#7c3aed', '#d97706', '#059669'];

  function getPal() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? PAL_DARK : PAL_LIGHT;
  }

  function createCanvas(w, h) {
    const scale = 2;
    const c = document.createElement('canvas');
    c.width = Math.round(w * scale);
    c.height = Math.round(h * scale);
    const ctx = c.getContext('2d');
    ctx.scale(scale, scale);
    return { c, ctx };
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function fillRoundRect(ctx, x, y, w, h, r, fill, stroke, lw = 1) {
    roundRect(ctx, x, y, w, h, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  }

  function truncText(ctx, text, maxW) {
    const s = String(text || '');
    if (ctx.measureText(s).width <= maxW) return s;
    let out = s;
    while (out.length > 1 && ctx.measureText(out + '…').width > maxW) {
      out = out.slice(0, -1);
    }
    return out + '…';
  }

  function loadImg(dataUrl) {
    return new Promise(resolve => {
      if (!dataUrl) return resolve(null);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }

  async function drawCircleAvatar(ctx, cx, cy, r, dataUrl, fallbackText, fallbackColor, ringColor) {
    const img = await loadImg(dataUrl);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    if (img) {
      ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
    } else {
      ctx.fillStyle = fallbackColor || '#2563eb';
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.max(10, Math.round(r * 0.9))}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((String(fallbackText || '?')[0] || '?').toUpperCase(), cx, cy + 1);
    }
    ctx.restore();
    if (ringColor) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = ringColor;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
  }

  function drawRadar(ctx, cx, cy, R, values, labels, accentHex, pal) {
    const n = 5;
    const pt = (i, ratio) => {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      return [cx + Math.cos(ang) * R * ratio, cy + Math.sin(ang) * R * ratio];
    };
    [1.0, 0.75, 0.5, 0.25].forEach((lv, idx) => {
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const [x, y] = pt(i, lv);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      if (idx === 0) { ctx.fillStyle = pal.card; ctx.fill(); }
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = idx === 0 ? 1.2 : 0.9;
      ctx.setLineDash(idx === 0 ? [] : [3, 3]);
      ctx.stroke();
    });
    ctx.setLineDash([]);
    for (let i = 0; i < n; i++) {
      const [x, y] = pt(i, 1.0);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(x, y);
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }
    const dataPts = values.map((v, i) => pt(i, Math.max(0, Math.min(100, Number(v) || 0)) / 100));
    ctx.beginPath();
    dataPts.forEach(([x, y], i) => { if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
    ctx.closePath();
    ctx.fillStyle = accentHex + '33';
    ctx.fill();
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    dataPts.forEach(([x, y], i) => {
      ctx.beginPath();
      ctx.arc(x, y, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = DIM_HEX[i % DIM_HEX.length];
      ctx.fill();
      ctx.strokeStyle = pal.card;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    });

    const lPos = [
      { x: cx, y: cy - R - 24, align: 'center' },
      { x: cx + R + 12, y: cy - 18, align: 'left' },
      { x: cx + R * 0.62 + 8, y: cy + R * 0.85 + 14, align: 'left' },
      { x: cx - R * 0.62 - 8, y: cy + R * 0.85 + 14, align: 'right' },
      { x: cx - R - 12, y: cy - 18, align: 'right' },
    ];
    labels.forEach((name, i) => {
      const lp = lPos[i];
      ctx.textAlign = lp.align;
      ctx.textBaseline = 'middle';
      ctx.font = `500 11.5px ${FONT}`;
      ctx.fillStyle = pal.fg;
      ctx.fillText(name, lp.x, lp.y);
      ctx.font = `700 12px ${MONO}`;
      ctx.fillStyle = DIM_HEX[i % DIM_HEX.length];
      ctx.fillText(Number(values[i] || 0).toFixed(1), lp.x, lp.y + 15);
    });
  }

  function drawFooter(ctx, W, H, pal) {
    const win = window.VRApp && window.VRApp.state.DATA ? window.VRApp.state.DATA.window : { start: '', end: '' };
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `500 11px ${FONT}`;
    ctx.fillStyle = pal.muted;
    ctx.fillText(`vr信吧 滚动30天看板 (${win.start} ~ ${win.end})`, 24, H - 20);
    ctx.textAlign = 'right';
    ctx.font = `600 11px ${MONO}`;
    ctx.fillStyle = pal.c1;
    ctx.fillText('dumpling233.github.io/vr-tieba-dashboard', W - 24, H - 20);
  }

  function openModal(title, filename, canvas) {
    const url = canvas.toDataURL('image/png');
    document.getElementById('png-modal-title').textContent = title;
    document.getElementById('png-preview-img').src = url;
    const dl = document.getElementById('png-download-link');
    dl.href = url;
    dl.download = filename;
    document.getElementById('png-modal-backdrop').classList.remove('hidden');
  }

  function drawDonut(ctx, cx, cy, R, lw, prefs, topS, topP, pal) {
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.strokeStyle = pal.subtle;
    ctx.lineWidth = lw;
    ctx.stroke();

    let startAng = -Math.PI / 2;
    let acc = 0;
    (prefs || []).slice(0, 5).forEach((p, i) => {
      const frac = Math.max(0, Math.min(100, Number(p.pct) || 0)) / 100;
      if (frac <= 0) return;
      const sweep = frac * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, R, startAng, startAng + sweep);
      ctx.strokeStyle = DIM_HEX[i % DIM_HEX.length];
      ctx.lineWidth = lw;
      ctx.stroke();
      startAng += sweep;
      acc += frac;
    });

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 18px ${MONO}`;
    ctx.fillStyle = pal.fg;
    ctx.fillText(`${Number(topP || 0).toFixed(1)}%`, cx, cy - 7);
    ctx.font = `600 11px ${FONT}`;
    ctx.fillStyle = pal.muted;
    ctx.fillText(truncText(ctx, topS || '综合', R * 1.5), cx, cy + 12);
  }

  function drawCalendarHeatmap(ctx, x, y, w, daily, rgbTriplet, pal) {
    const win = (window.VRApp && window.VRApp.state.DATA && window.VRApp.state.DATA.window) || {};
    const n = (daily || []).length;
    if (!n) return;
    const maxV = Math.max(...daily, 1);
    const endMatch = String(win.end || '').match(/(\d{4})-(\d{2})-(\d{2})/);
    const endDate = endMatch
      ? new Date(Number(endMatch[1]), Number(endMatch[2]) - 1, Number(endMatch[3]))
      : new Date();
    const entries = daily.map((v, i) => {
      const dt = new Date(endDate.getTime());
      dt.setDate(endDate.getDate() - (n - 1 - i));
      const dow = dt.getDay();
      return { y: dt.getFullYear(), m: dt.getMonth() + 1, d: dt.getDate(), monCol: (dow + 6) % 7, v };
    });
    const first = entries[0], last = entries[entries.length - 1];
    const rangeTxt = first.y === last.y
      ? (first.m === last.m ? `${first.y}年${first.m}月` : `${first.y}年${first.m}月 – ${last.m}月`)
      : `${first.y}年${first.m}月 – ${last.y}年${last.m}月`;

    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = `700 11.5px ${FONT}`; ctx.fillStyle = pal.fg;
    ctx.fillText(`📅 ${rangeTxt}`, x, y + 6);

    // Mini legend on right
    const lvls = [pal.subtle, `rgba(${rgbTriplet},0.28)`, `rgba(${rgbTriplet},0.58)`, `rgba(${rgbTriplet},0.90)`];
    ctx.textAlign = 'right'; ctx.font = `500 10px ${FONT}`; ctx.fillStyle = pal.muted;
    ctx.fillText('高', x + w, y + 6);
    lvls.forEach((col, i) => {
      fillRoundRect(ctx, x + w - 16 - (3 - i) * 12, y + 1, 9, 9, 2, col);
    });
    ctx.fillText('低', x + w - 66, y + 6);

    // Weekday headers
    const gap = 4;
    const cellW = (w - gap * 6) / 7;
    const wLabels = ['一', '二', '三', '四', '五', '六', '日'];
    wLabels.forEach((wl, col) => {
      ctx.textAlign = 'center'; ctx.font = `600 10.5px ${FONT}`;
      ctx.fillStyle = col >= 5 ? pal.c6 : pal.muted;
      ctx.fillText(wl, x + col * (cellW + gap) + cellW / 2, y + 26);
    });

    // Cells
    const padBefore = first.monCol;
    const totalSlots = padBefore + n;
    const numRows = Math.ceil(totalSlots / 7);
    const cellH = numRows >= 6 ? 27 : 31;
    entries.forEach((e, idx) => {
      const slot = padBefore + idx;
      const row = Math.floor(slot / 7);
      const col = slot % 7;
      const cx = x + col * (cellW + gap);
      const cy = y + 38 + row * (cellH + gap);
      const ratio = e.v > 0 ? Math.min(1, Math.sqrt(e.v / maxV)) : 0;
      const bg = e.v > 0 ? `rgba(${rgbTriplet}, ${(0.16 + 0.78 * ratio).toFixed(2)})` : pal.subtle;
      const isMStart = idx === 0 || e.d === 1;
      fillRoundRect(ctx, cx, cy, cellW, cellH, 5, bg, isMStart ? pal.c1 : pal.border, isMStart ? 1.4 : 0.7);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = ratio > 0.50 ? '#ffffff' : pal.fg;
      if (isMStart) {
        ctx.font = `700 8.5px ${FONT}`;
        ctx.fillText(`${e.m}月`, cx + cellW / 2, cy + cellH * 0.30);
        ctx.font = `700 10.5px ${MONO}`;
        ctx.fillText(String(e.d), cx + cellW / 2, cy + cellH * 0.70);
      } else {
        ctx.font = `600 10.5px ${MONO}`;
        ctx.fillText(String(e.d), cx + cellW / 2, cy + cellH / 2 + 0.5);
      }
    });
  }

  // 1. Complete Full-Detail User Profile Card PNG (mirrors 100% of User Detail panel!)
  async function exportUserCard(u) {
    const A = window.VRApp;
    const pal = getPal();
    const hots = (u.hot || []).slice(0, 6);
    const hotBoxH = 54 + Math.max(1, hots.length) * 30;
    const W = 740;
    const H = 1166 + hotBoxH + 44;
    const { c, ctx } = createCanvas(W, H);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);

    // 1) Header Card
    fillRoundRect(ctx, 20, 20, W - 40, 130, 14, pal.card, pal.border);
    const tier = A.getUserTier(u);
    await drawCircleAvatar(ctx, 76, 85, 36, A.getAvatarDataUrl(u.uid), u.name, A.hashColor(u.uid), tier.color);

    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = `700 22px ${FONT}`; ctx.fillStyle = pal.fg;
    ctx.fillText(truncText(ctx, u.name, 360), 128, 56);

    ctx.font = `700 13px ${FONT}`; ctx.fillStyle = tier.color;
    ctx.fillText(`${tier.icon} ${tier.label}  ·  超过 ${tier.pctBeat.toFixed(1)}% 活跃吧友`, 128, 86);

    ctx.font = `500 12px ${FONT}`; ctx.fillStyle = pal.muted;
    ctx.fillText(`Lv.${u.lvl || 0} · ${u.role} · ${u.pType} · UID:${u.uid}`, 128, 114);

    ctx.textAlign = 'right';
    ctx.font = `800 34px ${MONO}`; ctx.fillStyle = pal.c3;
    ctx.fillText((u.dyn != null ? u.dyn : u.uai).toFixed(2), W - 40, 72);
    ctx.font = `600 12px ${MONO}`; ctx.fillStyle = pal.muted;
    ctx.fillText(`VR-UAI #${u.dynRk || u.rk}（发言 #${u.rn}）`, W - 40, 108);

    // 2) 4 KPI Tiles
    const kpis = [
      ['发帖 / 回帖', `${u.th} / ${(u.fl + u.lz).toLocaleString()}`],
      ['跨帖广度', `${u.tids} 帖`],
      ['累计获赞', u.agR.toLocaleString()],
      ['活跃天 / 7日势头', `${u.days}天 · ${u.tr7.toFixed(2)}×`],
    ];
    const kw = (W - 40 - 30) / 4;
    kpis.forEach(([lbl, val], i) => {
      const kx = 20 + i * (kw + 10);
      fillRoundRect(ctx, kx, 162, kw, 68, 10, pal.card, pal.border);
      ctx.textAlign = 'center';
      ctx.font = `500 11.5px ${FONT}`; ctx.fillStyle = pal.muted;
      ctx.fillText(lbl, kx + kw / 2, 184);
      ctx.font = `700 17.5px ${MONO}`; ctx.fillStyle = pal.fg;
      ctx.fillText(val, kx + kw / 2, 210);
    });

    // 3) Full Streamer Preference Card (Donut Chart + Top 5 Granular Breakdown)
    fillRoundRect(ctx, 20, 242, W - 40, 296, 12, pal.card, pal.border);
    ctx.textAlign = 'left';
    ctx.font = `700 14px ${FONT}`; ctx.fillStyle = pal.fg;
    const prefs = (u.prefs || []).slice(0, 5);
    ctx.fillText(`主播讨论偏好分布（Top ${prefs.length}）`, 36, 266);

    drawDonut(ctx, 114, 396, 52, 18, prefs, u.topS, u.topP, pal);

    if (!prefs.length) {
      ctx.textAlign = 'left'; ctx.font = `500 12.5px ${FONT}`; ctx.fillStyle = pal.muted;
      ctx.fillText('发言未明显聚焦单一主播（以综合吃瓜/公共议题为主）', 206, 396);
    } else {
      for (let i = 0; i < prefs.length; i++) {
        const p = prefs[i];
        const py = 296 + i * 48;
        const pCol = DIM_HEX[i % DIM_HEX.length];
        await drawCircleAvatar(ctx, 218, py + 8, 13, A.getStreamerAvatarDataUrl(p.id), p.id, A.hashColor(p.id), pCol);
        ctx.textAlign = 'left'; ctx.font = `700 13px ${FONT}`; ctx.fillStyle = pal.fg;
        ctx.fillText(`${i + 1}. ${p.id}`, 240, py - 1);
        ctx.textAlign = 'right'; ctx.font = `700 12.5px ${MONO}`; ctx.fillStyle = pCol;
        ctx.fillText(`${p.pct}% (${p.sc}分)`, W - 36, py - 1);
        fillRoundRect(ctx, 240, py + 10, W - 276, 7, 3.5, pal.subtle);
        fillRoundRect(ctx, 240, py + 10, Math.max(8, (W - 276) * Math.min(1, p.pct / 100)), 7, 3.5, pCol);
        ctx.textAlign = 'left'; ctx.font = `500 10.5px ${MONO}`; ctx.fillStyle = pal.muted;
        ctx.fillText(`专帖 ${p.op} · 显提及 ${p.exp} · 隐参与 ${p.imp} · 活跃 ${p.days}天`, 240, py + 27);
      }
    }

    // 4) Middle 2-Col Row: Left = 5-Dim Radar | Right = Speech Composition + Median Comparison
    fillRoundRect(ctx, 20, 550, 344, 304, 12, pal.card, pal.border);
    ctx.textAlign = 'left'; ctx.font = `700 13.5px ${FONT}`; ctx.fillStyle = pal.fg;
    ctx.fillText('五维活跃度雷达图（0–100）', 36, 574);
    drawRadar(ctx, 192, 718, 72, u.s, A.UDIM_NAMES, pal.c3, pal);

    // Right Top: Speech Composition Stacked Bar
    fillRoundRect(ctx, 376, 550, 344, 96, 12, pal.card, pal.border);
    ctx.textAlign = 'left'; ctx.font = `700 13px ${FONT}`; ctx.fillStyle = pal.fg;
    ctx.fillText('发言形态构成', 392, 572);
    ctx.textAlign = 'right'; ctx.font = `600 11.5px ${MONO}`; ctx.fillStyle = pal.muted;
    ctx.fillText(`总计 ${u.tot.toLocaleString()} 条`, W - 36, 572);
    const compSegs = [
      { label: '主题帖', val: u.th, col: pal.c1 },
      { label: '主楼回复', val: u.fl, col: pal.c3 },
      { label: '楼中楼', val: u.lz, col: pal.c2 },
    ];
    const cTot = compSegs.reduce((s, x) => s + x.val, 0) || 1;
    let cxBar = 392;
    const barTotW = 312;
    fillRoundRect(ctx, cxBar, 590, barTotW, 12, 6, pal.subtle);
    compSegs.forEach(seg => {
      const sw = (seg.val / cTot) * barTotW;
      if (sw > 1.5) {
        fillRoundRect(ctx, cxBar, 590, sw, 12, 4, seg.col);
        cxBar += sw;
      }
    });
    compSegs.forEach((seg, i) => {
      const lx = 392 + i * 105;
      ctx.textAlign = 'left'; ctx.font = `600 11px ${FONT}`; ctx.fillStyle = seg.col;
      ctx.fillText(`● ${seg.label} ${Math.round((100 * seg.val) / cTot)}%`, lx, 622);
    });

    // Right Bottom: Site Median Comparison
    fillRoundRect(ctx, 376, 656, 344, 198, 12, pal.card, pal.border);
    ctx.textAlign = 'left'; ctx.font = `700 13px ${FONT}`; ctx.fillStyle = pal.fg;
    ctx.fillText('与全吧活跃中位数对比', 392, 678);
    ctx.textAlign = 'right'; ctx.font = `500 10.5px ${FONT}`; ctx.fillStyle = pal.muted;
    ctx.fillText('竖线 = 中位基准', W - 36, 678);

    const med = (A.state.DATA && A.state.DATA.user_medians && A.state.DATA.user_medians.active) || { rep: 7, tids: 6, agR: 10, uai: 7.7 };
    const medItems = [
      { label: '回帖+楼中楼', val: u.fl + u.lz, base: Math.max(med.rep || 7, 1) },
      { label: '跨帖广度', val: u.tids, base: Math.max(med.tids || 6, 1) },
      { label: '累计获赞', val: u.agR, base: Math.max(med.agR || 10, 1) },
      { label: 'VR-UAI 指数', val: Number((u.dyn != null ? u.dyn : u.uai).toFixed(1)), base: Math.max(med.uai || 7.7, 1) },
    ];
    medItems.forEach((it, i) => {
      const my = 706 + i * 36;
      const ratio = it.val / it.base;
      const col = ratio >= 2 ? pal.c5 : ratio >= 1 ? pal.c1 : pal.muted;
      const ratioTxt = ratio >= 1 ? `${ratio.toFixed(1)}×` : `${Math.round(ratio * 100)}%`;
      const denom = Math.log1p(Math.max(it.val, it.base * 12)) || 1;
      const pctB = Math.min(1, Math.log1p(it.val) / denom);
      const baseX = 392 + 312 * Math.min(0.92, Math.log1p(it.base) / denom);
      ctx.textAlign = 'left'; ctx.font = `500 11.5px ${FONT}`; ctx.fillStyle = pal.muted;
      ctx.fillText(it.label, 392, my);
      ctx.textAlign = 'right'; ctx.font = `700 11.5px ${MONO}`; ctx.fillStyle = col;
      ctx.fillText(`${it.val.toLocaleString()} vs ${it.base} (${ratioTxt})`, W - 36, my);
      fillRoundRect(ctx, 392, my + 10, 312, 8, 4, pal.subtle);
      fillRoundRect(ctx, 392, my + 10, Math.max(6, 312 * pctB), 8, 4, col);
      ctx.fillStyle = pal.fg;
      ctx.fillRect(baseX - 1, my + 8, 2, 12);
    });

    // 5) 30-Day Activity Sparkline + Full 7-Column Calendar Heatmap
    fillRoundRect(ctx, 20, 866, W - 40, 288, 12, pal.card, pal.border);
    ctx.textAlign = 'left'; ctx.font = `700 13.5px ${FONT}`; ctx.fillStyle = pal.fg;
    ctx.fillText(`30 天活跃轨迹与出勤日历热力图（活跃 ${u.days}/30 天）`, 36, 890);

    // Left: 30-day sparkline
    const daily = u.daily || [];
    const dMax = Math.max(...daily, 1);
    const sx = 36, sy = 924, sw = 304, sh = 180;
    fillRoundRect(ctx, sx, sy - 8, sw, sh + 34, 8, pal.bg, pal.border, 0.8);
    ctx.beginPath();
    daily.forEach((v, i) => {
      const px = sx + 10 + (i / 29) * (sw - 20);
      const py = sy + sh - 10 - (v / dMax) * (sh - 24);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = pal.c3; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.lineTo(sx + sw - 10, sy + sh - 10);
    ctx.lineTo(sx + 10, sy + sh - 10);
    ctx.closePath();
    ctx.fillStyle = pal.c3 + '28'; ctx.fill();
    const dLabels = (A.state.DATA && A.state.DATA.window && A.state.DATA.window.date_labels) || [];
    [0, 7, 14, 21, 29].forEach(idx => {
      const lx = sx + 10 + (idx / 29) * (sw - 20);
      ctx.textAlign = idx === 0 ? 'left' : idx === 29 ? 'right' : 'center';
      ctx.font = `500 10px ${MONO}`; ctx.fillStyle = pal.muted;
      ctx.fillText(dLabels[idx] || '', lx, sy + sh + 12);
    });

    // Right: Full 7-col Calendar Heatmap
    drawCalendarHeatmap(ctx, 362, 916, 342, daily, '124, 58, 237', pal);

    // 6) Representative Authored Threads (up to 6)
    fillRoundRect(ctx, 20, 1166, W - 40, hotBoxH, 12, pal.card, pal.border);
    ctx.textAlign = 'left'; ctx.font = `700 13.5px ${FONT}`; ctx.fillStyle = pal.fg;
    ctx.fillText(`近30天代表性发帖（按回复数 Top ${hots.length}）`, 36, 1190);
    if (!hots.length) {
      ctx.font = `500 12px ${FONT}`; ctx.fillStyle = pal.muted;
      ctx.fillText('近30天以回帖/楼中楼互动为主，无发起主题帖', 36, 1226);
    } else {
      hots.forEach((h, i) => {
        const hy = 1222 + i * 30;
        ctx.textAlign = 'left'; ctx.font = `500 12.5px ${FONT}`; ctx.fillStyle = pal.fg;
        ctx.fillText(`${i + 1}. ${truncText(ctx, h.t, 495)}`, 36, hy);
        ctx.textAlign = 'right'; ctx.font = `500 11.5px ${MONO}`; ctx.fillStyle = pal.muted;
        ctx.fillText(`${h.d} · ${h.r}回 · ${h.v.toLocaleString()}浏览`, W - 36, hy);
      });
    }

    drawFooter(ctx, W, H, pal);
    openModal(`${u.name} · 吧友完整战报图`, `vr_uai_full_${u.name}.png`, c);
  }

  // 2. Streamer Profile Card PNG (with real Bilibili avatar + Radar + Top 5 Fans + 30d Sparkline + 7-Col Calendar)
  async function exportStreamerCard(r) {
    const A = window.VRApp;
    const pal = getPal();
    const W = 740, H = 876;
    const { c, ctx } = createCanvas(W, H);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);

    fillRoundRect(ctx, 20, 20, W - 40, 122, 14, pal.card, pal.border);
    await drawCircleAvatar(ctx, 76, 81, 35, A.getStreamerAvatarDataUrl(r.id), r.id.slice(0, 2), A.hashColor(r.id), pal.c1);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `700 24px ${FONT}`;
    ctx.fillStyle = pal.fg;
    ctx.fillText(`${r.id}  `, 126, 61);
    ctx.font = `500 13px ${FONT}`;
    ctx.fillStyle = pal.muted;
    ctx.fillText(`${r.en} · ${r.gen} · ${r.st} · ${r.pat}`, 126, 94);

    ctx.textAlign = 'right';
    ctx.font = `800 34px ${MONO}`;
    ctx.fillStyle = pal.c1;
    ctx.fillText(r.dyn.toFixed(2), W - 40, 69);
    ctx.font = `600 12px ${MONO}`;
    ctx.fillStyle = pal.muted;
    ctx.fillText(`VR-DHI #${r.dynRk} · ${r.tier}`, W - 40, 103);

    const kpis = [
      ['主帖数', String(r.op)],
      ['回复提及', r.rm.toLocaleString()],
      ['独立参与 UV', r.uv.toLocaleString()],
      ['近7日势头', r.tr7.toFixed(2) + '×'],
    ];
    const kw = (W - 40 - 30) / 4;
    kpis.forEach(([lbl, val], i) => {
      const kx = 20 + i * (kw + 10);
      fillRoundRect(ctx, kx, 154, kw, 66, 10, pal.card, pal.border);
      ctx.textAlign = 'center';
      ctx.font = `500 11.5px ${FONT}`;
      ctx.fillStyle = pal.muted;
      ctx.fillText(lbl, kx + kw / 2, 176);
      ctx.font = `700 19px ${MONO}`;
      ctx.fillStyle = pal.fg;
      ctx.fillText(val, kx + kw / 2, 201);
    });

    fillRoundRect(ctx, 20, 232, 344, 294, 12, pal.card, pal.border);
    ctx.textAlign = 'left';
    ctx.font = `700 13.5px ${FONT}`;
    ctx.fillStyle = pal.fg;
    ctx.fillText('五维讨论热度雷达图（0–100）', 36, 256);
    drawRadar(ctx, 192, 392, 72, r.s, A.DIM_NAMES, pal.c1, pal);

    fillRoundRect(ctx, 376, 232, 344, 294, 12, pal.card, pal.border);
    ctx.textAlign = 'left';
    ctx.font = `700 13.5px ${FONT}`;
    ctx.fillStyle = pal.fg;
    ctx.fillText('最热衷发言吧友 TOP 5', 392, 256);
    const fans = (r.fans || []).slice(0, 5);
    const maxSc = fans.length ? Math.max(...fans.map(f => f.sc), 1) : 1;
    for (let i = 0; i < fans.length; i++) {
      const f = fans[i];
      const fy = 290 + i * 47;
      await drawCircleAvatar(ctx, 406, fy + 4, 13, A.getAvatarDataUrl(f.uid), f.name, A.hashColor(f.uid));
      ctx.textAlign = 'left';
      ctx.font = `600 12.5px ${FONT}`;
      ctx.fillStyle = pal.fg;
      ctx.fillText(truncText(ctx, `${i + 1}. ${f.name}`, 168), 426, fy - 2);
      ctx.textAlign = 'right';
      ctx.font = `700 12px ${MONO}`;
      ctx.fillStyle = pal.c1;
      ctx.fillText(`${f.sc.toFixed(1)}分 (${f.focus}%)`, W - 36, fy - 2);
      fillRoundRect(ctx, 426, fy + 10, 278, 7, 3.5, pal.subtle);
      fillRoundRect(ctx, 426, fy + 10, Math.max(6, 278 * (f.sc / maxSc)), 7, 3.5, i === 0 ? pal.c1 : pal.c2);
    }

    // Bottom: 30-day sparkline + full 7-column Calendar Heatmap
    fillRoundRect(ctx, 20, 540, W - 40, 290, 12, pal.card, pal.border);
    ctx.textAlign = 'left';
    ctx.font = `700 13.5px ${FONT}`;
    ctx.fillStyle = pal.fg;
    ctx.fillText(`30 天每日讨论走势与热度日历（峰值单日 ${r.pkDay} · 活跃 ${r.days}/30 天）`, 36, 564);
    const daily = r.daily || [];
    const dMax = Math.max(...daily, 1);
    const sx = 36, sy = 598, sw = 304, sh = 180;
    fillRoundRect(ctx, sx, sy - 8, sw, sh + 34, 8, pal.bg, pal.border, 0.8);
    ctx.beginPath();
    daily.forEach((v, i) => {
      const px = sx + 10 + (i / 29) * (sw - 20);
      const py = sy + sh - 10 - (v / dMax) * (sh - 24);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = pal.c1;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.lineTo(sx + sw - 10, sy + sh - 10);
    ctx.lineTo(sx + 10, sy + sh - 10);
    ctx.closePath();
    ctx.fillStyle = pal.c1 + '22';
    ctx.fill();
    const dLabels = (A.state.DATA && A.state.DATA.window && A.state.DATA.window.date_labels) || [];
    [0, 7, 14, 21, 29].forEach(idx => {
      const lx = sx + 10 + (idx / 29) * (sw - 20);
      ctx.textAlign = idx === 0 ? 'left' : idx === 29 ? 'right' : 'center';
      ctx.font = `500 10px ${MONO}`; ctx.fillStyle = pal.muted;
      ctx.fillText(dLabels[idx] || '', lx, sy + sh + 12);
    });

    drawCalendarHeatmap(ctx, 362, 590, 342, daily, '37, 99, 235', pal);

    drawFooter(ctx, W, H, pal);
    openModal(`${r.id} · 主播热度战报卡`, `vr_dhi_${r.id}.png`, c);
  }

  // 3. Battle 1v1 Poster PNG
  async function exportBattle(duel) {
    const A = window.VRApp;
    const pal = getPal();
    const { mode, fA, fB, rounds, totA, totB, winner, clashNote, gauntletStreak } = duel;
    const isS = mode === 'streamers';
    const W = 740, H = 740;
    const { c, ctx } = createCanvas(W, H);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 20px ${FONT}`;
    ctx.fillStyle = pal.fg;
    const gTxt = gauntletStreak > 0 ? ` · 擂台 ${gauntletStreak} 连胜` : '';
    ctx.fillText(`⚔️ vr信吧 斗虫台 · ${isS ? '主播' : '吧友'} 1v1 战报${gTxt}`, W / 2, 36);

    const nA = isS ? fA.id : fA.name;
    const nB = isS ? fB.id : fB.name;
    // Fighter A & B boxes
    fillRoundRect(ctx, 24, 62, 310, 148, 12, pal.card, winner === 'A' ? pal.gold : pal.border, winner === 'A' ? 2.5 : 1);
    fillRoundRect(ctx, W - 334, 62, 310, 148, 12, pal.card, winner === 'B' ? pal.gold : pal.border, winner === 'B' ? 2.5 : 1);

    await drawCircleAvatar(ctx, 179, 104, 30, isS ? A.getStreamerAvatarDataUrl(fA.id) : A.getAvatarDataUrl(fA.uid), nA, A.hashColor(isS ? fA.id : fA.uid), pal.c1);
    await drawCircleAvatar(ctx, W - 179, 104, 30, isS ? A.getStreamerAvatarDataUrl(fB.id) : A.getAvatarDataUrl(fB.uid), nB, A.hashColor(isS ? fB.id : fB.uid), pal.c6);

    ctx.font = `700 16px ${FONT}`;
    ctx.fillStyle = pal.fg;
    ctx.fillText((winner === 'A' ? '🏆 ' : '') + truncText(ctx, nA, 250), 179, 148);
    ctx.fillText((winner === 'B' ? '🏆 ' : '') + truncText(ctx, nB, 250), W - 179, 148);

    ctx.font = `800 28px ${MONO}`;
    ctx.fillStyle = pal.c1;
    ctx.fillText(totA.toFixed(2), 179, 184);
    ctx.fillStyle = pal.c6;
    ctx.fillText(totB.toFixed(2), W - 179, 184);

    ctx.font = `800 22px ${FONT}`;
    ctx.fillStyle = pal.c6;
    ctx.fillText('VS', W / 2, 136);

    // Clash note
    fillRoundRect(ctx, 24, 224, W - 48, 36, 8, pal.card, pal.border);
    ctx.font = `600 12.5px ${FONT}`;
    ctx.fillStyle = pal.fg;
    ctx.fillText(truncText(ctx, clashNote, W - 76), W / 2, 242);

    // 5 Rounds
    rounds.forEach((r, idx) => {
      const ry = 274 + idx * 74;
      fillRoundRect(ctx, 24, ry, W - 48, 64, 10, pal.card, pal.border);
      ctx.textAlign = 'left';
      ctx.font = `700 12.5px ${FONT}`;
      ctx.fillStyle = pal.fg;
      ctx.fillText(`第 ${r.idx} 关 · ${r.label} (${r.weightPct}%)`, 40, ry + 20);
      ctx.textAlign = 'right';
      ctx.fillStyle = r.win === 'A' ? pal.c1 : r.win === 'B' ? pal.c6 : pal.muted;
      ctx.fillText(r.win === 'A' ? '◀ 甲胜' : r.win === 'B' ? '乙胜 ▶' : '平局', W - 40, ry + 20);

      // Left bar
      const barW = 270;
      ctx.textAlign = 'left';
      ctx.font = `500 11px ${MONO}`;
      ctx.fillStyle = pal.muted;
      ctx.fillText(r.rawA, 40, ry + 42);
      ctx.textAlign = 'right';
      ctx.fillStyle = pal.c1;
      ctx.font = `700 11.5px ${MONO}`;
      ctx.fillText('+' + r.wA.toFixed(1), 326, ry + 42);
      fillRoundRect(ctx, 40, ry + 50, barW, 6, 3, pal.subtle);
      const wL = Math.max(4, barW * (r.sA / 100));
      fillRoundRect(ctx, 40 + barW - wL, ry + 50, wL, 6, 3, pal.c1);

      // Center score
      ctx.textAlign = 'center';
      ctx.fillStyle = pal.muted;
      ctx.font = `600 11px ${MONO}`;
      ctx.fillText(`${r.sA.toFixed(0)}:${r.sB.toFixed(0)}`, W / 2, ry + 46);

      // Right bar
      ctx.textAlign = 'left';
      ctx.fillStyle = pal.c6;
      ctx.font = `700 11.5px ${MONO}`;
      ctx.fillText('+' + r.wB.toFixed(1), W - 326, ry + 42);
      ctx.textAlign = 'right';
      ctx.font = `500 11px ${MONO}`;
      ctx.fillStyle = pal.muted;
      ctx.fillText(r.rawB, W - 40, ry + 42);
      fillRoundRect(ctx, W - 40 - barW, ry + 50, barW, 6, 3, pal.subtle);
      const wR = Math.max(4, barW * (r.sB / 100));
      fillRoundRect(ctx, W - 40 - barW, ry + 50, wR, 6, 3, pal.c6);
    });

    // Winner banner
    fillRoundRect(ctx, 24, 650, W - 48, 44, 10, pal.gold + '24', pal.gold, 1.5);
    ctx.textAlign = 'center';
    ctx.font = `700 14.5px ${FONT}`;
    ctx.fillStyle = pal.fg;
    const wTxt = winner === 'A' ? `🏆 胜者：${nA}（${totA.toFixed(2)} vs ${totB.toFixed(2)}）` : winner === 'B' ? `🏆 胜者：${nB}（${totB.toFixed(2)} vs ${totA.toFixed(2)}）` : `🤝 双方打成平手（${totA.toFixed(2)}）`;
    ctx.fillText(wTxt, W / 2, 672);

    drawFooter(ctx, W, H, pal);
    openModal(`斗虫战报：${nA} vs ${nB}`, `vr_battle_${nA}_vs_${nB}.png`, c);
  }

  // 4. Arena Scatter Poster PNG
  async function exportArena(snap) {
    const pal = getPal();
    const W = 900, H = 640;
    const { c, ctx } = createCanvas(W, H);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `800 20px ${FONT}`;
    ctx.fillStyle = pal.fg;
    ctx.fillText(`vr信吧 · ${snap.mode === 'users' ? '吧友' : '主播'}四象限竞技场（${snap.yLabel}）`, 24, 34);

    const bx = 24, by = 58, bw = W - 48, bh = H - 102;
    fillRoundRect(ctx, bx, by, bw, bh, 12, pal.card, pal.border);

    const pL = bx + 54, pR = bx + bw - 24, pT = by + 28, pB = by + bh - 36;
    const pw = pR - pL, ph = pB - pT;

    for (let i = 0; i <= 4; i++) {
      const gx = pL + (i / 4) * pw;
      const gy = pT + (i / 4) * ph;
      ctx.beginPath(); ctx.moveTo(gx, pT); ctx.lineTo(gx, pB);
      ctx.strokeStyle = pal.border; ctx.lineWidth = i === 2 ? 1.4 : 0.8; ctx.setLineDash(i === 2 ? [5, 4] : [2, 3]); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(pL, gy); ctx.lineTo(pR, gy); ctx.stroke();
      ctx.setLineDash([]);
      const xTick = Math.round(Math.pow(10, snap.xMin + (i / 4) * (snap.xMax - snap.xMin)));
      const yLin = snap.yMin + (1 - i / 4) * (snap.yMax - snap.yMin);
      const yTick = snap.yLog ? Math.round(Math.pow(10, yLin) - 1) : (yLin >= 10 ? Math.round(yLin) : yLin.toFixed(1));
      ctx.font = `500 11px ${MONO}`; ctx.fillStyle = pal.muted;
      ctx.textAlign = 'center'; ctx.fillText(String(xTick), gx, pB + 16);
      ctx.textAlign = 'right'; ctx.fillText(String(yTick), pL - 8, gy);
    }

    ctx.font = `700 14px ${FONT}`;
    ctx.textAlign = 'left'; ctx.fillStyle = pal.c2; ctx.fillText(snap.quads[0], pL + 10, pT + 16);
    ctx.textAlign = 'right'; ctx.fillStyle = pal.gold; ctx.fillText(snap.quads[1], pR - 10, pT + 16);
    ctx.textAlign = 'left'; ctx.fillStyle = pal.muted; ctx.fillText(snap.quads[2], pL + 10, pB - 14);
    ctx.textAlign = 'right'; ctx.fillStyle = pal.c3; ctx.fillText(snap.quads[3], pR - 10, pB - 14);

    // Rescale node positions into canvas plot box
    const srcPlotW = Math.max(1, snap.W - snap.padL - snap.padR);
    const srcPlotH = Math.max(1, snap.H - snap.padT - snap.padB);
    const ordered = [...snap.nodes].reverse();
    for (const nd of ordered) {
      const rx = (nd.px - snap.padL) / srcPlotW;
      const ry = (nd.py - snap.padT) / srcPlotH;
      const cx = pL + rx * pw;
      const cy = pT + ry * ph;
      const r = Math.max(11, nd.sz * 0.54);
      await drawCircleAvatar(ctx, cx, cy, r, nd.avUrl, nd.label, nd.color, nd.ringCol);
      if (snap.mode === 'streamers' && nd.rk <= 16) {
        ctx.font = `600 10px ${FONT}`;
        const lbl = nd.label.slice(0, 4);
        const lw = ctx.measureText(lbl).width + 8;
        fillRoundRect(ctx, cx - lw / 2, cy + r + 2, lw, 14, 4, pal.card + 'dd');
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = pal.fg;
        ctx.fillText(lbl, cx, cy + r + 9.5);
      }
    }

    drawFooter(ctx, W, H, pal);
    openModal(`四象限竞技场长图`, `vr_arena_${snap.mode}.png`, c);
  }

  // 5. Ranking Long-Image Poster (Streamers & Users)
  async function exportStreamerRank(list) {
    const A = window.VRApp;
    const pal = getPal();
    const rows = list.slice(0, 20);
    const W = 780, H = 112 + rows.length * 42 + 44;
    const { c, ctx } = createCanvas(W, H);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);

    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = `800 20px ${FONT}`; ctx.fillStyle = pal.fg;
    ctx.fillText('vr信吧 VirtuaReal 主播讨论热度榜 TOP 20（VR-DHI）', 24, 38);
    ctx.font = `500 12px ${FONT}`; ctx.fillStyle = pal.muted;
    ctx.fillText('综合主题声量 / 自然提及 / 人群广度 UV / 互动共鸣 / 时间持续五维评分', 24, 66);

    fillRoundRect(ctx, 20, 88, W - 40, rows.length * 42 + 16, 12, pal.card, pal.border);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const y = 116 + i * 42;
      const col = r.dyn >= 85 ? pal.c1 : r.dyn >= 55 ? pal.c2 : r.dyn >= 35 ? pal.c3 : pal.c4;
      ctx.textAlign = 'right'; ctx.font = `700 13px ${MONO}`; ctx.fillStyle = i < 3 ? pal.gold : pal.muted;
      ctx.fillText(`#${r.dynRk}`, 56, y);
      await drawCircleAvatar(ctx, 78, y, 13.5, A.getStreamerAvatarDataUrl(r.id), r.id, A.hashColor(r.id), i < 3 ? pal.gold : col);
      ctx.textAlign = 'left'; ctx.font = `700 14px ${FONT}`; ctx.fillStyle = pal.fg;
      ctx.fillText(truncText(ctx, r.id, 92), 100, y);
      ctx.font = `500 11.5px ${FONT}`; ctx.fillStyle = pal.muted;
      ctx.fillText(r.gen, 198, y);
      fillRoundRect(ctx, 252, y - 6, 286, 12, 6, pal.subtle);
      fillRoundRect(ctx, 252, y - 6, Math.max(8, 286 * (r.dyn / 100)), 12, 6, col);
      ctx.textAlign = 'right'; ctx.font = `700 14px ${MONO}`; ctx.fillStyle = col;
      ctx.fillText(r.dyn.toFixed(1), 592, y);
      ctx.font = `500 11px ${MONO}`; ctx.fillStyle = pal.muted;
      ctx.fillText(`${r.op}帖 · ${r.uv}UV`, W - 36, y);
    }

    drawFooter(ctx, W, H, pal);
    openModal('主播热度榜 TOP 20 长图', 'vr_dhi_top20.png', c);
  }

  async function exportUserRank(list, sortKey) {
    const A = window.VRApp;
    const pal = getPal();
    const rows = list.slice(0, 20);
    const sortTitle = { uai: 'VR-UAI 综合榜', th: '发帖王榜', rep: '回帖王榜', tids: '跨帖广度榜', agR: '获赞王榜', repR: '主帖吸回复榜' }[sortKey] || 'VR-UAI 综合榜';
    const W = 780, H = 112 + rows.length * 42 + 44;
    const { c, ctx } = createCanvas(W, H);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);

    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = `800 20px ${FONT}`; ctx.fillStyle = pal.fg;
    ctx.fillText(`vr信吧 活跃吧友 TOP 20（${sortTitle}）`, 24, 38);
    ctx.font = `500 12px ${FONT}`; ctx.fillStyle = pal.muted;
    ctx.fillText('覆盖全吧近 30 天发帖、楼层回复与楼中楼全量互动及主播偏好画像', 24, 66);

    fillRoundRect(ctx, 20, 88, W - 40, rows.length * 42 + 16, 12, pal.card, pal.border);
    const valFn = u => ({ uai: u.dyn, th: u.th, rep: u.fl + u.lz, tids: u.tids, agR: u.agR, repR: u.repR }[sortKey] || u.dyn);
    const maxV = Math.max(...rows.map(valFn), 1);

    for (let i = 0; i < rows.length; i++) {
      const u = rows[i];
      const y = 116 + i * 42;
      const tier = A.getUserTier(u);
      const val = valFn(u);
      ctx.textAlign = 'right'; ctx.font = `700 13px ${MONO}`; ctx.fillStyle = i < 3 ? pal.gold : pal.muted;
      ctx.fillText(`#${i + 1}`, 54, y);
      await drawCircleAvatar(ctx, 76, y, 13, A.getAvatarDataUrl(u.uid), u.name, A.hashColor(u.uid), tier.color);
      ctx.textAlign = 'left'; ctx.font = `700 13.5px ${FONT}`; ctx.fillStyle = pal.fg;
      ctx.fillText(truncText(ctx, u.name, 140), 98, y);
      fillRoundRect(ctx, 248, y - 6, 250, 12, 6, pal.subtle);
      fillRoundRect(ctx, 248, y - 6, Math.max(8, 250 * (val / maxV)), 12, 6, i < 3 ? pal.gold : pal.c3);
      ctx.textAlign = 'right'; ctx.font = `700 13.5px ${MONO}`; ctx.fillStyle = pal.c3;
      ctx.fillText(sortKey === 'uai' ? val.toFixed(1) : val.toLocaleString(), 552, y);
      if (u.topP > 0) {
        await drawCircleAvatar(ctx, 578, y, 10, A.getStreamerAvatarDataUrl(u.topS), u.topS, A.hashColor(u.topS));
        ctx.textAlign = 'left'; ctx.font = `500 11.5px ${FONT}`; ctx.fillStyle = pal.muted;
        ctx.fillText(truncText(ctx, `${u.topS} (${u.topP}%)`, 152), 594, y);
      } else {
        ctx.textAlign = 'right'; ctx.font = `500 11.5px ${FONT}`; ctx.fillStyle = pal.muted;
        ctx.fillText(truncText(ctx, u.topS, 158), W - 34, y);
      }
    }

    drawFooter(ctx, W, H, pal);
    openModal(`活跃吧友 TOP 20 长图（${sortTitle}）`, `vr_uai_top20_${sortKey}.png`, c);
  }

  // 6. Hot Posts Poster PNG
  async function exportHotPosts(list, sortKey) {
    const pal = getPal();
    const rows = list.slice(0, 15);
    const sortTitle = { sc: '综合爆帖分', r: '回复最多', v: '浏览最高', ag: '点赞最多' }[sortKey] || '综合爆帖分';
    const W = 800, H = 112 + rows.length * 46 + 44;
    const { c, ctx } = createCanvas(W, H);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);

    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = `800 20px ${FONT}`; ctx.fillStyle = pal.fg;
    ctx.fillText(`🔥 vr信吧 近30天爆帖榜 TOP 15（按${sortTitle}）`, 24, 38);
    ctx.font = `500 12px ${FONT}`; ctx.fillStyle = pal.muted;
    ctx.fillText('自动统计全吧最高讨论度、浏览量与共鸣主帖', 24, 66);

    fillRoundRect(ctx, 20, 88, W - 40, rows.length * 46 + 16, 12, pal.card, pal.border);
    const maxV = Math.max(...rows.map(x => x[sortKey] || 0), 1);
    rows.forEach((h, i) => {
      const y = 116 + i * 46;
      ctx.textAlign = 'right'; ctx.font = `700 13px ${MONO}`; ctx.fillStyle = i < 3 ? pal.gold : pal.muted;
      ctx.fillText(`#${i + 1}`, 54, y - 5);
      ctx.textAlign = 'left'; ctx.font = `600 13px ${FONT}`; ctx.fillStyle = pal.fg;
      ctx.fillText(truncText(ctx, h.t, 490), 66, y - 6);
      ctx.textAlign = 'right'; ctx.font = `700 13px ${MONO}`; ctx.fillStyle = pal.c1;
      ctx.fillText(Number(h[sortKey] || 0).toLocaleString(), W - 36, y - 6);

      ctx.textAlign = 'left'; ctx.font = `500 11px ${FONT}`; ctx.fillStyle = pal.muted;
      const tags = (h.sids || []).join('/');
      ctx.fillText(`${h.aname} · ${h.d}${tags ? ' · [' + tags + ']' : ''} · ${h.r}回 / ${h.v.toLocaleString()}浏览 / ${h.ag}赞`, 66, y + 12);
      fillRoundRect(ctx, W - 186, y + 9, 150, 6, 3, pal.subtle);
      fillRoundRect(ctx, W - 186, y + 9, Math.max(6, 150 * ((h[sortKey] || 0) / maxV)), 6, 3, i === 0 ? pal.gold : pal.c2);
    });

    drawFooter(ctx, W, H, pal);
    openModal(`爆帖榜 TOP 15 长图（${sortTitle}）`, `vr_hotposts_${sortKey}.png`, c);
  }

  function exportRawCanvas(title, filename, srcCanvas) {
    const pal = getPal();
    const W = 860, H = 600;
    const { c, ctx } = createCanvas(W, H);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = `800 19px ${FONT}`; ctx.fillStyle = pal.fg;
    ctx.fillText(`🌐 vr信吧 · ${title}`, 24, 34);
    fillRoundRect(ctx, 20, 58, W - 40, H - 102, 12, pal.card, pal.border);
    if (srcCanvas && srcCanvas.width && srcCanvas.height) {
      const boxW = W - 52, boxH = H - 114;
      const ratio = Math.min(boxW / srcCanvas.width, boxH / srcCanvas.height);
      const dw = srcCanvas.width * ratio, dh = srcCanvas.height * ratio;
      ctx.drawImage(srcCanvas, 26 + (boxW - dw) / 2, 64 + (boxH - dh) / 2, dw, dh);
    }
    drawFooter(ctx, W, H, pal);
    openModal(title, filename, c);
  }

  // 7. Editorial 5x5 Medal Level Overlap Matrix 2x Retina Poster PNG
  async function exportFansMatrix(streamerMeta, matrixData, sortMode, manifest, extraMeta) {
    const A = window.VRApp || {};
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const BIN_LABELS = ['1-10 级', '11-20 级', '21-30 级', '31-40 级', '41+ 级'];
    const BIN_DOTS = ['#7aa2c8', '#e56b82', '#38a3d1', '#4c6ef5', '#8b5cf6'];
    const WIN_LABELS = { '7d': '近7天', '30d': '近30天', '90d': '近90天', 'all': '全量累计' };
    const WIN_HERO_DESC = { '7d': '滚动7天观察', '30d': '滚动30天观察', '90d': '滚动90天观察', 'all': '全量累计观察' };
    const MODE_META = {
      lift: { key: 'top_by_lift', title: '贝叶斯平滑倍率（去偏置浓度）' },
      delta_pp: { key: 'top_by_delta_pp', title: '高出基准的百分点' },
      overlap: { key: 'top_by_overlap', title: '实际重合人数' },
    };
    const mm = MODE_META[sortMode] || MODE_META.lift;

    const streamersMap = new Map(((manifest && manifest.streamers) || []).map(s => [Number(s.ruid), s]));
    const name = (streamerMeta && streamerMeta.name) || (matrixData && matrixData.name) || String((matrixData && matrixData.ruid) || '');
    const gen = (streamerMeta && streamerMeta.gen) || '';
    const medalName = (streamerMeta && streamerMeta.medal_name) || '';
    const win = (matrixData && matrixData.window) || '30d';
    const winLbl = WIN_LABELS[win] || win;
    const winDesc = WIN_HERO_DESC[win] || winLbl;
    const actualDays = (matrixData && matrixData.actual_days) || (manifest && manifest.actual_days) || 1;
    const latestDate = (manifest && manifest.latest_date) || '';
    const rowTotals = (matrixData && matrixData.row_totals) || [0, 0, 0, 0, 0];
    const rowSum = rowTotals.reduce((acc, v) => acc + (Number(v) || 0), 0);
    const totalLit = (extraMeta && Number(extraMeta.lit_users)) || rowSum;
    const crossUsers = extraMeta && extraMeta.cross_users != null ? Number(extraMeta.cross_users)
      : (streamerMeta && streamerMeta.cross_users != null ? Number(streamerMeta.cross_users) : null);
    const crossRatio = extraMeta && extraMeta.cross_ratio != null ? Number(extraMeta.cross_ratio)
      : (streamerMeta && streamerMeta.cross_ratio != null ? Number(streamerMeta.cross_ratio) : null);
    const streamerCount = (extraMeta && Number(extraMeta.streamer_count))
      || (manifest && manifest.streamers && manifest.streamers.length)
      || 108;
    const rawRange = (extraMeta && Array.isArray(extraMeta.date_range) && extraMeta.date_range.length === 2)
      ? extraMeta.date_range
      : [latestDate, latestDate];
    const fmtDot = s => String(s || '').replace(/-/g, '.');
    const d0 = fmtDot(rawRange[0]);
    const d1 = fmtDot(rawRange[1] || rawRange[0]);
    const dateRangeTxt = d0 && d1 ? `${d0} — ${d1}` : (d0 || winLbl);
    const cells = (matrixData && matrixData.cells) || {};

    let maxOv = 1;
    for (let r = 0; r < 5; r++) {
      for (let col = 0; col < 5; col++) {
        const cell = cells[`${r}_${col}`];
        const arr = (cell && cell[mm.key]) || [];
        if (arr[0] && arr[0].overlap > maxOv) maxOv = arr[0].overlap;
      }
    }

    const theme = isDark ? {
      bg: '#0f172a',
      hdrTile: '#1e293b',
      emptyTile: '#162033',
      border: '#253349',
      fg: '#f1f5f9',
      muted: '#94a3b8',
      cellMuted: '#94a3b8',
      cellVal: '#5eead4',
      cellValSubtle: '#7dd3c8',
      accentBar: '#14b8a6',
      subEqBg: '#162033',
      noteFg: '#cbd5e1',
      linkFg: '#2dd4bf',
    } : {
      bg: '#ffffff',
      hdrTile: '#f1f5f9',
      emptyTile: '#f8fafc',
      border: '#e2e8f0',
      fg: '#0f172a',
      muted: '#64748b',
      cellMuted: '#4b646c',
      cellVal: '#0c5860',
      cellValSubtle: '#526b73',
      accentBar: '#0d9488',
      subEqBg: '#f8fafc',
      noteFg: '#334155',
      linkFg: '#0d9488',
    };

    const W = 1040, H = 884;
    const { c, ctx } = createCanvas(W, H);
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, W, H);

    // 1) Editorial Dark Slate-Teal Hero Banner (#102630 -> #193b47 -> #1e4854)
    const heroH = 118;
    const heroGrad = ctx.createLinearGradient(0, 0, W, heroH);
    heroGrad.addColorStop(0, '#102630');
    heroGrad.addColorStop(0.58, '#193b47');
    heroGrad.addColorStop(1, '#1e4854');
    ctx.fillStyle = heroGrad;
    ctx.fillRect(0, 0, W, heroH);

    // 68px circular Bilibili avatar with crisp white border
    const avDataUrl = A.getStreamerAvatarDataUrl ? A.getStreamerAvatarDataUrl(name) : '';
    const fallbackCol = A.hashColor ? A.hashColor(name) : '#0d9488';
    await drawCircleAvatar(ctx, 68, 59, 34, avDataUrl, name, fallbackCol, 'rgba(255, 255, 255, 0.88)');

    // Hero left text
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `500 12.5px ${FONT}`;
    ctx.fillStyle = '#84cdd2';
    const eyebrowExtras = [gen, medalName ? `牌子「${medalName}」` : ''].filter(Boolean).join(' · ');
    const eyebrowTxt = `VirtuaReal ${streamerCount} 位主播  /  ${winDesc} · 已累计 ${actualDays} 天` + (eyebrowExtras ? `  ·  ${eyebrowExtras}` : '');
    ctx.fillText(truncText(ctx, eyebrowTxt, 560), 118, 37);

    ctx.font = `800 24px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(truncText(ctx, `${name} · 勋章等级与粉丝重合`, 560), 118, 72);

    // Hero right date range & stats
    ctx.textAlign = 'right';
    ctx.font = `700 17.5px ${MONO}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(dateRangeTxt, W - 34, 42);

    ctx.font = `500 13.5px ${FONT}`;
    ctx.fillStyle = 'rgba(206, 233, 238, 0.92)';
    const statsTxt = (crossUsers != null && crossRatio != null)
      ? `本直播间 ${totalLit.toLocaleString()} 人   跨直播间 ${crossUsers.toLocaleString()} 人（${(crossRatio * 100).toFixed(1)}%）`
      : `本直播间 ${totalLit.toLocaleString()} 人   窗口 ${winLbl}`;
    ctx.fillText(statsTxt, W - 34, 74);

    // 2) Teal Accent Bar Section Header
    fillRoundRect(ctx, 30, 136, 4.5, 20, 2, theme.accentBar);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `800 17px ${FONT}`;
    ctx.fillStyle = theme.fg;
    ctx.fillText(mm.title, 44, 146.5);

    ctx.textAlign = 'right';
    ctx.font = `500 11.5px ${FONT}`;
    ctx.fillStyle = theme.muted;
    ctx.fillText('单元格展示 Top 1 关联主播 · 自适应 k 分箱 + Leave-one-out 去偏置', W - 30, 146.5);

    // 3) Spacious 5x5 Rounded-Tile Mint-Teal Heatmap Grid
    const gridX = 30, gridY = 172, gridW = W - 60;
    const gap = 9;
    const rowHdrW = 148;
    const colHdrH = 42;
    const cellW = (gridW - rowHdrW - gap * 5) / 5;
    const cellH = 86;

    // Corner axis header
    fillRoundRect(ctx, gridX, gridY, rowHdrW, colHdrH, 8, theme.hdrTile);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 12.5px ${FONT}`;
    ctx.fillStyle = theme.fg;
    ctx.fillText('本直播间 ↓  对方 →', gridX + rowHdrW / 2, gridY + colHdrH / 2 + 0.5);

    // Column headers with colored level dots
    for (let col = 0; col < 5; col++) {
      const cx = gridX + rowHdrW + gap + col * (cellW + gap);
      fillRoundRect(ctx, cx, gridY, cellW, colHdrH, 8, theme.hdrTile);
      ctx.font = `700 13px ${FONT}`;
      const lbl = BIN_LABELS[col];
      const tw = ctx.measureText(lbl).width;
      const dotR = 4.5;
      const totalW = dotR * 2 + 6 + tw;
      const sx = cx + (cellW - totalW) / 2;
      ctx.beginPath();
      ctx.arc(sx + dotR, gridY + colHdrH / 2, dotR, 0, Math.PI * 2);
      ctx.fillStyle = BIN_DOTS[col];
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = theme.fg;
      ctx.fillText(lbl, sx + dotR * 2 + 6, gridY + colHdrH / 2 + 0.5);
    }

    // 5 Rows x 5 Cols
    for (let r = 0; r < 5; r++) {
      const ry = gridY + colHdrH + gap + r * (cellH + gap);
      const rTot = Number(rowTotals[r]) || 0;

      // Row header tile
      fillRoundRect(ctx, gridX, ry, rowHdrW, cellH, 8, theme.hdrTile);
      ctx.font = `700 13.5px ${FONT}`;
      const rLbl = BIN_LABELS[r];
      const rTw = ctx.measureText(rLbl).width;
      const rDotR = 4.5;
      const rTotW = rDotR * 2 + 6 + rTw;
      const rSx = gridX + (rowHdrW - rTotW) / 2;
      ctx.beginPath();
      ctx.arc(rSx + rDotR, ry + 32, rDotR, 0, Math.PI * 2);
      ctx.fillStyle = BIN_DOTS[r];
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = theme.fg;
      ctx.fillText(rLbl, rSx + rDotR * 2 + 6, ry + 32.5);

      ctx.textAlign = 'center';
      ctx.font = `500 12px ${MONO}`;
      ctx.fillStyle = theme.muted;
      ctx.fillText(`${rTot.toLocaleString()} 人`, gridX + rowHdrW / 2, ry + 57);

      for (let col = 0; col < 5; col++) {
        const cx = gridX + rowHdrW + gap + col * (cellW + gap);
        const cell = cells[`${r}_${col}`];
        const list = (cell && cell[mm.key]) || [];
        const top = list[0];

        if (!top) {
          fillRoundRect(ctx, cx, ry, cellW, cellH, 10, theme.emptyTile, theme.border, 0.8);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `500 14px ${MONO}`;
          ctx.fillStyle = theme.muted;
          ctx.fillText('—', cx + cellW / 2, ry + cellH / 2);
          continue;
        }

        const tMeta = streamersMap.get(Number(top.ruid));
        const tName = top.name || (tMeta && tMeta.name) || String(top.ruid);
        const ovNum = Number(top.overlap) || 0;
        const lfNum = Number(top.lift_smooth) || 0;
        const dpNum = Number(top.delta_pp) || 0;

        let intensity = 0;
        let isSubtle = false;
        if (sortMode === 'delta_pp') {
          intensity = Math.min(1, Math.pow(Math.max(0, dpNum) / 18, 0.65));
          isSubtle = dpNum < 1.0;
        } else if (sortMode === 'overlap') {
          intensity = Math.min(1, Math.sqrt(Math.max(0, ovNum) / Math.max(maxOv, 1)));
          isSubtle = ovNum < 10;
        } else {
          intensity = Math.min(1, Math.max(0, Math.log(Math.max(1, lfNum)) / Math.log(5.5)));
          isSubtle = lfNum < 1.35;
        }

        const tileFill = isDark
          ? `rgba(20, 184, 166, ${(0.06 + 0.34 * intensity).toFixed(2)})`
          : `rgba(13, 148, 136, ${(0.04 + 0.36 * intensity).toFixed(2)})`;
        const tileStroke = isDark
          ? `rgba(45, 212, 191, ${(0.12 + 0.28 * intensity).toFixed(2)})`
          : `rgba(13, 148, 136, ${(0.08 + 0.22 * intensity).toFixed(2)})`;
        fillRoundRect(ctx, cx, ry, cellW, cellH, 10, tileFill, tileStroke, 1);

        // Line 1: Centered 28px Bilibili avatar + bold short name
        ctx.font = `700 13.5px ${FONT}`;
        const dispName = truncText(ctx, tName, cellW - 46);
        const nameW = ctx.measureText(dispName).width;
        const avR = 14;
        const line1W = avR * 2 + 7 + nameW;
        const l1X = cx + (cellW - line1W) / 2;
        const tAvUrl = A.getStreamerAvatarDataUrl ? A.getStreamerAvatarDataUrl(tName) : '';
        const tFbCol = A.hashColor ? A.hashColor(tName) : '#0d9488';
        await drawCircleAvatar(ctx, l1X + avR, ry + 30, avR, tAvUrl, tName, tFbCol, null);

        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = `700 13.5px ${FONT}`;
        ctx.fillStyle = theme.fg;
        ctx.fillText(dispName, l1X + avR * 2 + 7, ry + 30.5);

        // Line 2: Centered muted count + bold primary value
        let leftTxt = '', rightTxt = '', leftBold = false;
        const dpFmt = `${dpNum >= 0 ? '+' : ''}${dpNum.toFixed(2)}`;
        if (sortMode === 'delta_pp') {
          leftTxt = `${ovNum.toLocaleString()} 人`;
          rightTxt = dpFmt;
        } else if (sortMode === 'overlap') {
          leftTxt = `${ovNum.toLocaleString()} 人`;
          rightTxt = `(${lfNum.toFixed(2)}×)`;
          leftBold = true;
        } else {
          leftTxt = `${ovNum.toLocaleString()} 人`;
          rightTxt = `${lfNum.toFixed(2)}×`;
        }

        const valCol = isSubtle ? theme.cellValSubtle : theme.cellVal;
        const leftFont = leftBold ? `800 12.5px ${MONO}` : `500 12px ${MONO}`;
        const rightFont = leftBold ? `500 11.5px ${MONO}` : `800 13px ${MONO}`;
        ctx.font = leftFont;
        const lw = ctx.measureText(leftTxt).width;
        ctx.font = rightFont;
        const rw = ctx.measureText(rightTxt).width;
        const l2X = cx + (cellW - (lw + 6 + rw)) / 2;

        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = leftFont;
        ctx.fillStyle = leftBold ? valCol : theme.cellMuted;
        ctx.fillText(leftTxt, l2X, ry + 61);

        ctx.font = rightFont;
        ctx.fillStyle = leftBold ? theme.cellMuted : valCol;
        ctx.fillText(rightTxt, l2X + lw + 6, ry + 61);
      }
    }

    // 4) Editorial Visual Fraction Formula Footer
    ctx.beginPath();
    ctx.moveTo(30, 706);
    ctx.lineTo(W - 30, 706);
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `500 10.5px ${FONT}`;
    ctx.fillStyle = theme.muted;
    ctx.fillText(
      `将 ${streamerCount} 个直播间亮牌账号去重，按账号在本直播间外出现的房间数 k 自适应分箱（0, 1, 2, 3, 4-5, 6-9, 10-15, 16+，稀少高箱向左合并），并以 Leave-one-out 剔除本房计算无污染基准率：`,
      30, 725, W - 60
    );

    // Visual Fraction Equation 1 (measured and horizontally centered)
    const eqY = 768;
    const f1Num = '本行属于第 b 箱人数';
    const f1Den = '本直播间该行总人数';
    const f2Num = '第 b 箱中剔除本房后属对方该档人数';
    const f2Den = '第 b 箱剔除本房总人数';
    const preTxt = '基准率 E =';
    const postTxt = '，期望重合 μ = n × E';

    ctx.font = `700 13.5px ${FONT}`;
    const preW = ctx.measureText(preTxt).width;
    const postW = ctx.measureText(postTxt).width;
    ctx.font = `500 11.5px ${FONT}`;
    const f1W = Math.max(ctx.measureText(f1Num).width, ctx.measureText(f1Den).width) + 14;
    const f2W = Math.max(ctx.measureText(f2Num).width, ctx.measureText(f2Den).width) + 14;
    const sigW = 22;
    const mulW = 16;
    const eqTotalW = preW + 10 + sigW + 8 + f1W + 10 + mulW + 10 + f2W + 10 + postW;
    let curX = (W - eqTotalW) / 2;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `700 13.5px ${FONT}`;
    ctx.fillStyle = theme.fg;
    ctx.fillText(preTxt, curX, eqY);
    curX += preW + 10;

    // Sigma with subscript b
    ctx.textAlign = 'center';
    ctx.font = `400 25px Georgia, "Times New Roman", serif`;
    ctx.fillStyle = theme.fg;
    ctx.fillText('Σ', curX + sigW / 2, eqY - 2);
    ctx.font = `italic 10.5px Georgia, "Times New Roman", serif`;
    ctx.fillStyle = theme.muted;
    ctx.fillText('b', curX + sigW / 2, eqY + 15);
    curX += sigW + 8;

    const drawFrac = (x, width, num, den) => {
      const cxF = x + width / 2;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `500 11.5px ${FONT}`;
      ctx.fillStyle = theme.fg;
      ctx.fillText(num, cxF, eqY - 10);
      ctx.beginPath();
      ctx.moveTo(x, eqY);
      ctx.lineTo(x + width, eqY);
      ctx.strokeStyle = theme.fg;
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.fillText(den, cxF, eqY + 11);
    };

    drawFrac(curX, f1W, f1Num, f1Den);
    curX += f1W + 10;

    ctx.textAlign = 'center';
    ctx.font = `600 14px ${FONT}`;
    ctx.fillStyle = theme.fg;
    ctx.fillText('×', curX + mulW / 2, eqY);
    curX += mulW + 10;

    drawFrac(curX, f2W, f2Num, f2Den);
    curX += f2W + 10;

    ctx.textAlign = 'left';
    ctx.font = `600 13px ${FONT}`;
    ctx.fillStyle = theme.fg;
    ctx.fillText(postTxt, curX, eqY);

    // Secondary Equation Pill (Smooth Lift, Gamma-Poisson 95% Lower Bound, Delta pp)
    fillRoundRect(ctx, 30, 800, W - 60, 28, 7, theme.subEqBg, theme.border, 0.8);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 11px ${MONO}`;
    ctx.fillStyle = theme.fg;
    ctx.fillText(
      '平滑倍率 L = (X + 5) / (μ + 5)   ·   95% 置信下界 L_lower = Gamma⁻¹(0.05; X+2, μ+2)   ·   高出基准百分点 Δpp = (X/n − E) × 100',
      W / 2, 814.5, W - 76
    );

    // Footnote & Watermark
    ctx.textAlign = 'left';
    ctx.font = `600 11px ${FONT}`;
    ctx.fillStyle = theme.noteFg;
    ctx.fillText(
      '引入贝叶斯平滑先验（m = 5）与 Gamma-Poisson 95% 置信下界（m₀ = 2），既消除纯差值对大直播间人气的倾斜，也抑制 1 人偶然重合噪声。',
      30, 845, W - 60
    );

    ctx.font = `500 11px ${FONT}`;
    ctx.fillStyle = theme.muted;
    ctx.fillText(`VirtuaReal 粉丝团星图 · 5×5 勋章等级重合矩阵 (${latestDate || winLbl})`, 30, 868);
    ctx.textAlign = 'right';
    ctx.font = `600 11px ${MONO}`;
    ctx.fillStyle = theme.linkFg;
    ctx.fillText('dumpling233.github.io/vr-tieba-dashboard', W - 30, 868);

    openModal(`${name} · 5×5 勋章等级与粉丝重合矩阵`, `vr_fans_matrix_${name}_${win}_${sortMode}.png`, c);
  }

  return { exportUserCard, exportStreamerCard, exportBattle, exportArena, exportStreamerRank, exportUserRank, exportHotPosts, exportRawCanvas, exportFansMatrix };
})();
