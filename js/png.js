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

  // 1. User Profile Card PNG
  async function exportUserCard(u) {
    const A = window.VRApp;
    const pal = getPal();
    const W = 680, H = 740;
    const { c, ctx } = createCanvas(W, H);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);

    // Header Card
    fillRoundRect(ctx, 20, 20, W - 40, 128, 14, pal.card, pal.border);
    const tier = A.getUserTier(u);
    await drawCircleAvatar(ctx, 74, 84, 34, A.getAvatarDataUrl(u.uid), u.name, A.hashColor(u.uid), tier.color);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `700 22px ${FONT}`;
    ctx.fillStyle = pal.fg;
    ctx.fillText(truncText(ctx, u.name, 340), 124, 60);

    ctx.font = `600 13px ${FONT}`;
    ctx.fillStyle = tier.color;
    ctx.fillText(`${tier.icon} ${tier.label} · 超过 ${tier.pctBeat.toFixed(1)}% 活跃吧友`, 124, 88);

    ctx.font = `500 12px ${FONT}`;
    ctx.fillStyle = pal.muted;
    ctx.fillText(`Lv.${u.lvl || 0} · ${u.role} · ${u.pType} · UID:${u.uid}`, 124, 114);

    ctx.textAlign = 'right';
    ctx.font = `800 34px ${MONO}`;
    ctx.fillStyle = pal.c3;
    ctx.fillText((u.dyn != null ? u.dyn : u.uai).toFixed(2), W - 40, 74);
    ctx.font = `600 12px ${MONO}`;
    ctx.fillStyle = pal.muted;
    ctx.fillText(`VR-UAI #${u.dynRk || u.rk} (发言#${u.rn})`, W - 40, 108);

    // 4 KPI Tiles
    const kpis = [
      ['发帖数', String(u.th)],
      ['回帖+楼中楼', (u.fl + u.lz).toLocaleString()],
      ['跨帖广度', u.tids + ' 帖'],
      ['累计获赞', u.agR.toLocaleString()],
    ];
    const kw = (W - 40 - 30) / 4;
    kpis.forEach(([lbl, val], i) => {
      const kx = 20 + i * (kw + 10);
      fillRoundRect(ctx, kx, 162, kw, 68, 10, pal.card, pal.border);
      ctx.textAlign = 'center';
      ctx.font = `500 11.5px ${FONT}`;
      ctx.fillStyle = pal.muted;
      ctx.fillText(lbl, kx + kw / 2, 184);
      ctx.font = `700 19px ${MONO}`;
      ctx.fillStyle = pal.fg;
      ctx.fillText(val, kx + kw / 2, 210);
    });

    // Left: Radar Card | Right: Streamer Preferences Card
    fillRoundRect(ctx, 20, 244, 326, 286, 12, pal.card, pal.border);
    ctx.textAlign = 'left';
    ctx.font = `700 13.5px ${FONT}`;
    ctx.fillStyle = pal.fg;
    ctx.fillText('五维活跃度雷达图（0–100）', 36, 268);
    drawRadar(ctx, 183, 398, 72, u.s, A.UDIM_NAMES, pal.c3, pal);

    fillRoundRect(ctx, 358, 244, 302, 286, 12, pal.card, pal.border);
    ctx.textAlign = 'left';
    ctx.font = `700 13.5px ${FONT}`;
    ctx.fillStyle = pal.fg;
    ctx.fillText('主播讨论偏好 Top 5', 374, 268);
    const prefs = (u.prefs || []).slice(0, 5);
    if (!prefs.length) {
      ctx.font = `500 12px ${FONT}`;
      ctx.fillStyle = pal.muted;
      ctx.fillText('发言未明显聚焦单一主播', 374, 315);
    } else {
      prefs.forEach((p, i) => {
        const py = 296 + i * 44;
        ctx.textAlign = 'left';
        ctx.font = `600 13px ${FONT}`;
        ctx.fillStyle = pal.fg;
        ctx.fillText(`${i + 1}. ${p.id}`, 374, py);
        ctx.textAlign = 'right';
        ctx.font = `700 12.5px ${MONO}`;
        ctx.fillStyle = DIM_HEX[i % DIM_HEX.length];
        ctx.fillText(`${p.pct}% (${p.sc}分)`, 644, py);
        fillRoundRect(ctx, 374, py + 11, 270, 8, 4, pal.subtle);
        fillRoundRect(ctx, 374, py + 11, Math.max(8, 270 * Math.min(1, p.pct / 100)), 8, 4, DIM_HEX[i % DIM_HEX.length]);
      });
    }

    // Bottom: Hot Posts & Activity
    fillRoundRect(ctx, 20, 544, W - 40, 152, 12, pal.card, pal.border);
    ctx.textAlign = 'left';
    ctx.font = `700 13.5px ${FONT}`;
    ctx.fillStyle = pal.fg;
    ctx.fillText(`近30天代表性主帖（活跃 ${u.days}/30 天 · 近7日势头 ${u.tr7.toFixed(2)}×）`, 36, 568);
    const hots = (u.hot || []).slice(0, 3);
    if (!hots.length) {
      ctx.font = `500 12px ${FONT}`;
      ctx.fillStyle = pal.muted;
      ctx.fillText('近30天以回帖/楼中楼互动为主，无发起主题帖', 36, 610);
    } else {
      hots.forEach((h, i) => {
        const hy = 598 + i * 32;
        ctx.textAlign = 'left';
        ctx.font = `500 12.5px ${FONT}`;
        ctx.fillStyle = pal.fg;
        ctx.fillText(`• ${truncText(ctx, h.t, 450)}`, 36, hy);
        ctx.textAlign = 'right';
        ctx.font = `500 11.5px ${MONO}`;
        ctx.fillStyle = pal.muted;
        ctx.fillText(`${h.d} · ${h.r}回 · ${h.v.toLocaleString()}浏览`, W - 36, hy);
      });
    }

    drawFooter(ctx, W, H, pal);
    openModal(`${u.name} · 吧友战报卡`, `vr_uai_${u.name}.png`, c);
  }

  // 2. Streamer Profile Card PNG
  async function exportStreamerCard(r) {
    const A = window.VRApp;
    const pal = getPal();
    const W = 680, H = 740;
    const { c, ctx } = createCanvas(W, H);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);

    fillRoundRect(ctx, 20, 20, W - 40, 118, 14, pal.card, pal.border);
    await drawCircleAvatar(ctx, 72, 79, 32, '', r.id.slice(0, 2), A.hashColor(r.id), pal.c1);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `700 24px ${FONT}`;
    ctx.fillStyle = pal.fg;
    ctx.fillText(`${r.id}  `, 118, 60);
    ctx.font = `500 13px ${FONT}`;
    ctx.fillStyle = pal.muted;
    ctx.fillText(`${r.en} · ${r.gen} · ${r.st} · ${r.pat}`, 118, 92);

    ctx.textAlign = 'right';
    ctx.font = `800 34px ${MONO}`;
    ctx.fillStyle = pal.c1;
    ctx.fillText(r.dyn.toFixed(2), W - 40, 68);
    ctx.font = `600 12px ${MONO}`;
    ctx.fillStyle = pal.muted;
    ctx.fillText(`VR-DHI #${r.dynRk} · ${r.tier}`, W - 40, 102);

    const kpis = [
      ['主帖数', String(r.op)],
      ['回复提及', r.rm.toLocaleString()],
      ['独立参与 UV', r.uv.toLocaleString()],
      ['近7日势头', r.tr7.toFixed(2) + '×'],
    ];
    const kw = (W - 40 - 30) / 4;
    kpis.forEach(([lbl, val], i) => {
      const kx = 20 + i * (kw + 10);
      fillRoundRect(ctx, kx, 152, kw, 66, 10, pal.card, pal.border);
      ctx.textAlign = 'center';
      ctx.font = `500 11.5px ${FONT}`;
      ctx.fillStyle = pal.muted;
      ctx.fillText(lbl, kx + kw / 2, 174);
      ctx.font = `700 19px ${MONO}`;
      ctx.fillStyle = pal.fg;
      ctx.fillText(val, kx + kw / 2, 199);
    });

    fillRoundRect(ctx, 20, 232, 326, 294, 12, pal.card, pal.border);
    ctx.textAlign = 'left';
    ctx.font = `700 13.5px ${FONT}`;
    ctx.fillStyle = pal.fg;
    ctx.fillText('五维讨论热度雷达图（0–100）', 36, 256);
    drawRadar(ctx, 183, 390, 72, r.s, A.DIM_NAMES, pal.c1, pal);

    fillRoundRect(ctx, 358, 232, 302, 294, 12, pal.card, pal.border);
    ctx.textAlign = 'left';
    ctx.font = `700 13.5px ${FONT}`;
    ctx.fillStyle = pal.fg;
    ctx.fillText('最热衷发言吧友 TOP 5', 374, 256);
    const fans = (r.fans || []).slice(0, 5);
    const maxSc = fans.length ? Math.max(...fans.map(f => f.sc), 1) : 1;
    for (let i = 0; i < fans.length; i++) {
      const f = fans[i];
      const fy = 290 + i * 47;
      await drawCircleAvatar(ctx, 388, fy + 4, 13, A.getAvatarDataUrl(f.uid), f.name, A.hashColor(f.uid));
      ctx.textAlign = 'left';
      ctx.font = `600 12.5px ${FONT}`;
      ctx.fillStyle = pal.fg;
      ctx.fillText(truncText(ctx, `${i + 1}. ${f.name}`, 148), 408, fy - 2);
      ctx.textAlign = 'right';
      ctx.font = `700 12px ${MONO}`;
      ctx.fillStyle = pal.c1;
      ctx.fillText(`${f.sc.toFixed(1)}分 (${f.focus}%)`, 644, fy - 2);
      fillRoundRect(ctx, 408, fy + 10, 236, 7, 3.5, pal.subtle);
      fillRoundRect(ctx, 408, fy + 10, Math.max(6, 236 * (f.sc / maxSc)), 7, 3.5, i === 0 ? pal.c1 : pal.c2);
    }

    // Bottom: 30-day sparkline
    fillRoundRect(ctx, 20, 540, W - 40, 156, 12, pal.card, pal.border);
    ctx.textAlign = 'left';
    ctx.font = `700 13.5px ${FONT}`;
    ctx.fillStyle = pal.fg;
    ctx.fillText(`30 天每日讨论走势（峰值单日 ${r.pkDay} · 活跃 ${r.days}/30 天）`, 36, 564);
    const daily = r.daily || [];
    const dMax = Math.max(...daily, 1);
    const sx = 42, sy = 586, sw = W - 84, sh = 82;
    ctx.beginPath();
    daily.forEach((v, i) => {
      const px = sx + (i / 29) * sw;
      const py = sy + sh - (v / dMax) * sh;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = pal.c1;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.lineTo(sx + sw, sy + sh);
    ctx.lineTo(sx, sy + sh);
    ctx.closePath();
    ctx.fillStyle = pal.c1 + '22';
    ctx.fill();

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

    await drawCircleAvatar(ctx, 179, 104, 28, isS ? '' : A.getAvatarDataUrl(fA.uid), nA, A.hashColor(isS ? fA.id : fA.uid), pal.c1);
    await drawCircleAvatar(ctx, W - 179, 104, 28, isS ? '' : A.getAvatarDataUrl(fB.uid), nB, A.hashColor(isS ? fB.id : fB.uid), pal.c6);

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
      if (snap.mode === 'users') {
        const r = Math.max(11, nd.sz * 0.54);
        await drawCircleAvatar(ctx, cx, cy, r, nd.avUrl, nd.label, nd.color, nd.ringCol);
      } else {
        const tw = 56, th = 22;
        fillRoundRect(ctx, cx - tw / 2, cy - th / 2, tw, th, 11, pal.card, nd.ringCol, 1.8);
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = `600 11px ${FONT}`; ctx.fillStyle = pal.fg;
        ctx.fillText(nd.label.slice(0, 4), cx, cy + 0.5);
      }
    }

    drawFooter(ctx, W, H, pal);
    openModal(`四象限竞技场长图`, `vr_arena_${snap.mode}.png`, c);
  }

  // 5. Ranking Long-Image Poster (Streamers & Users)
  async function exportStreamerRank(list) {
    const pal = getPal();
    const rows = list.slice(0, 20);
    const W = 760, H = 112 + rows.length * 40 + 44;
    const { c, ctx } = createCanvas(W, H);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);

    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = `800 20px ${FONT}`; ctx.fillStyle = pal.fg;
    ctx.fillText('vr信吧 VirtuaReal 主播讨论热度榜 TOP 20（VR-DHI）', 24, 38);
    ctx.font = `500 12px ${FONT}`; ctx.fillStyle = pal.muted;
    ctx.fillText('综合主题声量 / 自然提及 / 人群广度 UV / 互动共鸣 / 时间持续五维评分', 24, 66);

    fillRoundRect(ctx, 20, 88, W - 40, rows.length * 40 + 16, 12, pal.card, pal.border);
    rows.forEach((r, i) => {
      const y = 114 + i * 40;
      const col = r.dyn >= 85 ? pal.c1 : r.dyn >= 55 ? pal.c2 : r.dyn >= 35 ? pal.c3 : pal.c4;
      ctx.textAlign = 'right'; ctx.font = `700 13px ${MONO}`; ctx.fillStyle = i < 3 ? pal.gold : pal.muted;
      ctx.fillText(`#${r.dynRk}`, 58, y);
      ctx.textAlign = 'left'; ctx.font = `700 14px ${FONT}`; ctx.fillStyle = pal.fg;
      ctx.fillText(r.id, 72, y);
      ctx.font = `500 11.5px ${FONT}`; ctx.fillStyle = pal.muted;
      ctx.fillText(r.gen, 166, y);
      fillRoundRect(ctx, 222, y - 6, 300, 12, 6, pal.subtle);
      fillRoundRect(ctx, 222, y - 6, Math.max(8, 300 * (r.dyn / 100)), 12, 6, col);
      ctx.textAlign = 'right'; ctx.font = `700 14px ${MONO}`; ctx.fillStyle = col;
      ctx.fillText(r.dyn.toFixed(1), 576, y);
      ctx.font = `500 11px ${MONO}`; ctx.fillStyle = pal.muted;
      ctx.fillText(`${r.op}帖 · ${r.uv}UV`, W - 36, y);
    });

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
      ctx.fillText(sortKey === 'uai' ? val.toFixed(1) : val.toLocaleString(), 562, y);
      ctx.font = `500 11.5px ${FONT}`; ctx.fillStyle = pal.muted;
      ctx.fillText(truncText(ctx, `推 ${u.topS}(${u.topP}%)`, 170), W - 34, y);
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

  return { exportUserCard, exportStreamerCard, exportBattle, exportArena, exportStreamerRank, exportUserRank, exportHotPosts, exportRawCanvas };
})();
