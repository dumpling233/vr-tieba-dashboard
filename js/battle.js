// High-Energy Dual-Mode Battle Arena (6-Dim Dual-Overlay Hexagon Radar + Tug-of-War Bar + Crits + Screen Shake + Confetti + Synth SFX)
window.VRBattle = (function () {
  let animTimers = [];
  let rafIds = [];
  let isAnimating = false;
  let gauntletActive = false;
  let gauntletStreak = 0;
  let gauntletHistory = [];
  let lastResult = null;
  let sfxEnabled = true;
  let audioCtx = null;

  // Lightweight zero-asset Web Audio API synthesized combat sound effects
  function playSfx(kind) {
    if (!sfxEnabled) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const now = audioCtx.currentTime;
      const playTone = (freq, endFreq, dur, type, gainVal, delay = 0) => {
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + delay);
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + delay + dur);
        g.gain.setValueAtTime(gainVal, now + delay);
        g.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
        osc.connect(g);
        g.connect(audioCtx.destination);
        osc.start(now + delay);
        osc.stop(now + delay + dur + 0.02);
      };
      if (kind === 'hit') {
        playTone(220, 75, 0.14, 'triangle', 0.12);
      } else if (kind === 'crit') {
        playTone(520, 140, 0.22, 'sawtooth', 0.11);
        playTone(880, 440, 0.16, 'square', 0.06, 0.04);
      } else if (kind === 'win') {
        playTone(523.25, 523.25, 0.14, 'triangle', 0.12, 0);
        playTone(659.25, 659.25, 0.14, 'triangle', 0.12, 0.11);
        playTone(783.99, 783.99, 0.18, 'triangle', 0.13, 0.22);
        playTone(1046.5, 1046.5, 0.32, 'triangle', 0.14, 0.34);
      }
    } catch (_) {}
  }

  function clearTimers() {
    animTimers.forEach(t => clearTimeout(t));
    animTimers = [];
    rafIds.forEach(id => cancelAnimationFrame(id));
    rafIds = [];
    isAnimating = false;
    const skipBtn = document.getElementById('battle-skip-btn');
    if (skipBtn) skipBtn.classList.add('hidden');
  }

  function getPool(mode) {
    const A = window.VRApp;
    return mode === 'streamers' ? A.computeDynamicRows() : A.computeDynamicUsers();
  }

  function itemName(mode, x) {
    return !x ? '' : (mode === 'streamers' ? x.id : x.name);
  }

  function itemKey(mode, x) {
    return !x ? null : (mode === 'streamers' ? x.id : x.uid);
  }

  function ensureDefaultFighters() {
    const A = window.VRApp;
    const pool = getPool(A.state.battleMode);
    if (!pool.length) return;
    if (!A.state.fighterA) A.state.fighterA = pool[0];
    if (!A.state.fighterB || itemKey(A.state.battleMode, A.state.fighterB) === itemKey(A.state.battleMode, A.state.fighterA)) {
      A.state.fighterB = pool[1] || pool[0];
    }
    A.updateBattlePill();
  }

  function syncModeButtons() {
    const mode = window.VRApp.state.battleMode;
    document.querySelectorAll('.bmode-btn').forEach(b => b.classList.toggle('active', b.dataset.bmode === mode));
    const inA = document.getElementById('battle-search-a');
    const inB = document.getElementById('battle-search-b');
    const ph = mode === 'streamers' ? '搜索主播名（如 灰泽满 / 小松绿）...' : '搜索吧友昵称或 UID（4,700+ 人）...';
    if (inA) inA.placeholder = '甲虫：' + ph;
    if (inB) inB.placeholder = '乙虫：' + ph;
  }

  // Dual-Overlay 6-Dimension Hexagon Radar SVG (5 core scoring dims + 6th dim: 爆发势头)
  function renderHexRadarSVG(mode, fA, fB) {
    const A = window.VRApp;
    const baseLabels = mode === 'streamers' ? A.DIM_NAMES : A.UDIM_NAMES;
    const labels6 = [...baseLabels, '爆发势头'];
    const surgeScore = item => Math.min(100, Math.round(Math.max(0, Number(item.tr7 || 1)) * 45));
    const valsA = [...fA.s, surgeScore(fA)];
    const valsB = [...fB.s, surgeScore(fB)];

    const W = 290, H = 236, cx = 145, cy = 118, R = 74, n = 6;
    const pt = (i, ratio) => {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      return [cx + Math.cos(ang) * R * ratio, cy + Math.sin(ang) * R * ratio];
    };
    const rings = [1.0, 0.75, 0.5, 0.25].map((lv, idx) => {
      const pts = Array.from({ length: n }, (_, i) => pt(i, lv).map(v => v.toFixed(1)).join(',')).join(' ');
      return `<polygon points="${pts}" fill="${idx === 0 ? 'var(--card)' : 'none'}" stroke="var(--border)" stroke-width="${idx === 0 ? 1.1 : 0.85}"${idx === 0 ? '' : ' stroke-dasharray="2.5,2.5"'} />`;
    }).join('');
    const spokes = Array.from({ length: n }, (_, i) => {
      const [x, y] = pt(i, 1.0);
      return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-width="0.85" opacity="0.8" />`;
    }).join('');

    const polyA = valsA.map((v, i) => pt(i, Math.max(4, Math.min(100, v)) / 100).map(z => z.toFixed(1)).join(',')).join(' ');
    const polyB = valsB.map((v, i) => pt(i, Math.max(4, Math.min(100, v)) / 100).map(z => z.toFixed(1)).join(',')).join(' ');

    const dotsA = valsA.map((v, i) => {
      const [x, y] = pt(i, Math.max(4, Math.min(100, v)) / 100);
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2" fill="var(--c1)" stroke="var(--card)" stroke-width="1.2" />`;
    }).join('');
    const dotsB = valsB.map((v, i) => {
      const [x, y] = pt(i, Math.max(4, Math.min(100, v)) / 100);
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2" fill="var(--c6)" stroke="var(--card)" stroke-width="1.2" />`;
    }).join('');

    const lPos = [
      { x: cx, y: 18, a: 'middle' },
      { x: 226, y: 74, a: 'start' },
      { x: 226, y: 164, a: 'start' },
      { x: cx, y: 218, a: 'middle' },
      { x: 64, y: 164, a: 'end' },
      { x: 64, y: 74, a: 'end' },
    ];
    const lblSvg = labels6.map((nm, i) => {
      const lp = lPos[i];
      const shortNm = nm.replace(' UV', '');
      return `
        <g>
          <text x="${lp.x}" y="${lp.y}" text-anchor="${lp.a}" style="font-size:10.5px;fill:var(--fg);font-weight:600;">${A.esc(shortNm)}</text>
          <text x="${lp.x}" y="${lp.y + 12}" text-anchor="${lp.a}" style="font-size:9.5px;font-family:ui-monospace,monospace;">
            <tspan fill="var(--c1)" font-weight="700">${Math.round(valsA[i])}</tspan><tspan fill="var(--muted)">/</tspan><tspan fill="var(--c6)" font-weight="700">${Math.round(valsB[i])}</tspan>
          </text>
        </g>
      `;
    }).join('');

    return `
      <div class="sub-box battle-radar-slot" style="padding:8px 4px 4px;text-align:center;">
        <div class="xs muted" style="font-weight:600;margin-bottom:2px;">
          六维战力叠合图（<span style="color:var(--c1);">■ 甲虫</span> vs <span style="color:var(--c6);">■ 乙虫</span>）
        </div>
        <svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:290px;height:auto;display:block;margin:0 auto;">
          ${rings}${spokes}
          <polygon points="${polyA}" fill="var(--c1)" fill-opacity="0.24" stroke="var(--c1)" stroke-width="2.2" stroke-linejoin="round" />
          <polygon points="${polyB}" fill="var(--c6)" fill-opacity="0.22" stroke="var(--c6)" stroke-width="2.2" stroke-linejoin="round" />
          ${dotsA}${dotsB}${lblSvg}
        </svg>
      </div>
    `;
  }

  function animateNumber(el, from, to, dur = 320) {
    if (!el) return;
    const t0 = performance.now();
    function step(now) {
      const p = Math.min(1, (now - t0) / dur);
      const ease = 1 - Math.pow(1 - p, 3);
      el.textContent = (from + (to - from) * ease).toFixed(2);
      if (p < 1) rafIds.push(requestAnimationFrame(step));
    }
    rafIds.push(requestAnimationFrame(step));
  }

  function spawnFloatPts(side, text, colorVar) {
    const card = document.getElementById('fighter-card-' + side);
    if (!card) return;
    const el = document.createElement('div');
    el.className = 'float-pts mono';
    el.style.color = colorVar;
    el.textContent = text;
    card.appendChild(el);
    setTimeout(() => el.remove(), 880);
  }

  function launchConfetti(winnerSide) {
    const canvas = document.getElementById('battle-confetti');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    canvas.width = rect.width * 2;
    canvas.height = rect.height * 2;
    const ctx = canvas.getContext('2d');
    ctx.scale(2, 2);

    const originX = winnerSide === 'A' ? rect.width * 0.2 : winnerSide === 'B' ? rect.width * 0.8 : rect.width * 0.5;
    const originY = rect.height * 0.45;
    const colors = ['#f59e0b', '#2563eb', '#e11d48', '#10b981', '#a855f7', '#38bdf8'];
    const parts = Array.from({ length: 58 }, () => {
      const ang = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
      const spd = 3.2 + Math.random() * 5.8;
      return {
        x: originX, y: originY,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 1.2,
        w: 4 + Math.random() * 5,
        h: 3 + Math.random() * 4,
        rot: Math.random() * 6.28,
        vr: (Math.random() - 0.5) * 0.25,
        col: colors[Math.floor(Math.random() * colors.length)],
        life: 1.0,
      };
    });

    function tick() {
      ctx.clearRect(0, 0, rect.width, rect.height);
      let alive = 0;
      for (const p of parts) {
        if (p.life <= 0) continue;
        alive++;
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.16;
        p.vx *= 0.985;
        p.rot += p.vr;
        p.life -= 0.017;
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.col;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (alive > 0) rafIds.push(requestAnimationFrame(tick));
      else ctx.clearRect(0, 0, rect.width, rect.height);
    }
    rafIds.push(requestAnimationFrame(tick));
  }

  function computeDuel(mode, fA, fB) {
    const A = window.VRApp;
    const isS = mode === 'streamers';
    const rawW = isS ? A.state.weights : A.state.uWeights;
    const wSum = rawW.reduce((a, b) => a + b, 0) || 1;
    const wn = rawW.map(w => w / wSum);
    const names = isS ? A.DIM_NAMES : A.UDIM_NAMES;

    const rawMetricText = (item, i) => {
      if (isS) {
        if (i === 0) return `${item.op} 专帖`;
        if (i === 1) return `${item.rm.toLocaleString()} 提及`;
        if (i === 2) return `${item.uv.toLocaleString()} UV`;
        if (i === 3) return `${(item.views / 10000).toFixed(1)}万浏览`;
        return `${item.days}天 · ${item.tr7.toFixed(2)}×`;
      } else {
        if (i === 0) return `${item.th} 帖`;
        if (i === 1) return `${(item.fl + item.lz).toLocaleString()} 回`;
        if (i === 2) return `${item.tids} 帖`;
        if (i === 3) return `${item.agR.toLocaleString()} 赞`;
        return `${item.days}天 · ${item.tr7.toFixed(2)}×`;
      }
    };

    const rounds = names.map((label, i) => {
      const sA = Number(fA.s[i] || 0);
      const sB = Number(fB.s[i] || 0);
      const wA = Math.round(sA * wn[i] * 100) / 100;
      const wB = Math.round(sB * wn[i] * 100) / 100;
      const diff = Math.abs(sA - sB);
      const crit = diff >= 35 ? 'CRUSH' : diff >= 18 ? 'CRIT' : '';
      return {
        idx: i + 1,
        label,
        weightPct: Math.round(wn[i] * 100),
        sA,
        sB,
        wA,
        wB,
        rawA: rawMetricText(fA, i),
        rawB: rawMetricText(fB, i),
        win: wA > wB ? 'A' : wB > wA ? 'B' : 'DRAW',
        crit,
      };
    });

    const totA = Math.round(rounds.reduce((acc, r) => acc + r.wA, 0) * 100) / 100;
    const totB = Math.round(rounds.reduce((acc, r) => acc + r.wB, 0) * 100) / 100;
    const winner = totA > totB ? 'A' : totB > totA ? 'B' : 'DRAW';
    const margin = Math.abs(totA - totB);
    const verdictTag = margin >= 25 ? '🔥 降维碾压' : margin >= 10 ? '⚔️ 完胜压制' : margin >= 3 ? '⚡ 激战险胜' : '💥 毫厘绝杀';

    let clashNote = '';
    if (!isS) {
      const pA = new Set((fA.prefs || []).map(p => p.id));
      const shared = (fB.prefs || []).filter(p => pA.has(p.id)).map(p => p.id);
      if (fA.topS && fA.topS === fB.topS && fA.topP > 0 && fB.topP > 0) {
        clashNote = `🤝 同担友军内战！共同主推【${fA.topS}】（专注度 ${fA.topP}% vs ${fB.topP}%）`;
      } else if (shared.length > 0) {
        clashNote = `✨ 跨推交集：${fA.topS}(${fA.topP}%) vs ${fB.topS}(${fB.topP}%)，共同关注【${shared.slice(0, 2).join('、')}】`;
      } else if (fA.topP > 0 && fB.topP > 0) {
        clashNote = `⚡ 跨阵营交锋：【${fA.topS}】阵营（${fA.topP}%）对阵【${fB.topS}】阵营（${fB.topP}%）`;
      } else {
        clashNote = `🍉 吃瓜路线对决：${fA.pType} vs ${fB.pType}`;
      }
    } else {
      const coHit = (fA.co || []).find(([n]) => n === fB.id);
      clashNote = coHit
        ? `🔗 高频共现对手：近 30 天两人同帖/同楼共现 ${coHit[1]} 次（${fA.gen} vs ${fB.gen}）`
        : `⚡ 跨期热点对决：${fA.gen}（${fA.pat}） vs ${fB.gen}（${fB.pat}）`;
    }

    return { mode, fA, fB, rounds, totA, totB, winner, verdictTag, clashNote, gauntletStreak: gauntletActive ? gauntletStreak : 0 };
  }

  function renderFighterCard(mode, item, side, runningScore, isWinner) {
    const A = window.VRApp;
    const name = itemName(mode, item);
    const av = mode === 'users'
      ? A.renderAvatarHtml(item.uid, name, 62)
      : A.renderStreamerAvatarHtml(item.id, 62, side === 'A' ? 'var(--c1)' : 'var(--c6)');
    let subBadge = '';
    if (mode === 'users') {
      const tier = A.getUserTier(item);
      subBadge = `<span class="badge" style="color:${tier.color};background:${tier.bg};font-weight:600;">${tier.icon} ${tier.label}</span>`;
    } else {
      subBadge = `<span class="badge">${A.esc(item.gen)} · ${A.esc(item.tier.split(' ')[0])}</span>`;
    }
    const crown = isWinner ? `<div style="position:absolute;top:6px;right:8px;font-size:20px;">🏆</div>` : '';
    const sideLabel = side === 'A'
      ? '<span class="badge" style="background:var(--primary-soft);color:var(--primary);font-weight:700;">甲虫 · 蓝方</span>'
      : '<span class="badge" style="background:rgba(225,29,72,0.12);color:var(--c6);font-weight:700;">乙虫 · 红方</span>';
    const extraLine = mode === 'users'
      ? `<span style="display:inline-flex;align-items:center;justify-content:center;gap:4px;"><span>主推</span>${item.topP > 0 ? A.renderStreamerAvatarHtml(item.topS, 16) : ''}<span>${A.esc(item.topS)} (${item.topP}%)</span></span>`
      : `UV ${item.uv.toLocaleString()} · 7日 ${item.tr7.toFixed(2)}×`;

    return `
      <div id="fighter-card-${side}" class="fighter-card${isWinner ? ' winner' : ''}">
        ${crown}
        <div style="display:flex;justify-content:center;margin-bottom:6px;">${sideLabel}</div>
        <div style="display:flex;justify-content:center;margin-bottom:6px;">${av}</div>
        <div style="font-weight:700;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${A.esc(name)}</div>
        <div style="margin:4px 0;">${subBadge}</div>
        <div class="xs muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${extraLine}</div>
        <div id="fighter-score-${side}" class="mono" style="font-size:28px;font-weight:800;margin-top:6px;color:${side === 'A' ? 'var(--c1)' : 'var(--c6)'};">${runningScore.toFixed(2)}</div>
        <div class="xs muted mono">全吧 #${item.dynRk || item.rk}</div>
      </div>
    `;
  }

  function renderBattleStage(duel, instant = false) {
    const A = window.VRApp;
    clearTimers();
    const wrap = document.getElementById('battle-arena-body');
    const { mode, fA, fB, rounds, totA, totB, winner, verdictTag, clashNote } = duel;

    const initPctA = instant ? (totA + totB > 0 ? (100 * totA) / (totA + totB) : 50) : 50;

    const roundsHtml = rounds.map(r => {
      const critChip = r.crit === 'CRUSH'
        ? `<span class="crit-badge">🔥 绝对碾压</span>`
        : r.crit === 'CRIT'
          ? `<span class="crit-badge">⚡ 暴击压制</span>`
          : '';
      const winTag = r.win === 'A'
        ? `<span style="color:var(--c1);font-weight:700;">◀ 甲胜</span>`
        : r.win === 'B'
          ? `<span style="color:var(--c6);font-weight:700;">乙胜 ▶</span>`
          : `<span class="muted">平局</span>`;
      return `
        <div class="battle-round${instant ? ' revealed' : ''}${instant && r.crit ? ' crit-round' : ''}" data-ridx="${r.idx}">
          <div class="between xs">
            <div class="row" style="gap:6px;">
              <span style="font-weight:700;">第 ${r.idx} 关 · ${r.label}（权重 ${r.weightPct}%）</span>
              ${critChip}
            </div>
            <span>${winTag}</span>
          </div>
          <div class="battle-bar-pair">
            <div>
              <div class="between xs mono">
                <span class="muted">${r.rawA}</span>
                <b style="color:var(--c1);">+${r.wA.toFixed(1)}</b>
              </div>
              <div class="battle-bar-left" style="margin-top:4px;">
                <div class="beam-fill beam-a" data-target="${Math.min(100, r.sA)}" style="width:${instant ? Math.min(100, r.sA) : 0}%;background:linear-gradient(90deg, #1d4ed8, #60a5fa);"></div>
              </div>
            </div>
            <div class="mono xs muted" style="text-align:center;font-weight:700;">
              ${r.sA.toFixed(0)} : ${r.sB.toFixed(0)}
            </div>
            <div>
              <div class="between xs mono">
                <b style="color:var(--c6);">+${r.wB.toFixed(1)}</b>
                <span class="muted">${r.rawB}</span>
              </div>
              <div class="battle-bar-right" style="margin-top:4px;">
                <div class="beam-fill beam-b" data-target="${Math.min(100, r.sB)}" style="width:${instant ? Math.min(100, r.sB) : 0}%;background:linear-gradient(90deg, #fb7185, #be123c);"></div>
              </div>
            </div>
          </div>
        </div>
      `;
    }).join('');

    const winBannerText = winner === 'A'
      ? `🏆 ${verdictTag}！胜者：${itemName(mode, fA)}（${totA.toFixed(2)} vs ${totB.toFixed(2)}，领先 +${(totA - totB).toFixed(2)} 分）`
      : winner === 'B'
        ? `🏆 ${verdictTag}！胜者：${itemName(mode, fB)}（${totB.toFixed(2)} vs ${totA.toFixed(2)}，领先 +${(totB - totA).toFixed(2)} 分）`
        : `🤝 势均力敌，打成平手（${totA.toFixed(2)} 分）`;

    const histHtml = gauntletActive && gauntletHistory.length
      ? `<div class="sub-box xs"><span style="font-weight:600;">擂台战绩记录：</span>${gauntletHistory.map(h => `<span class="badge" style="margin:2px;">${h.win ? '✅' : '❌'} vs ${A.esc(h.opp)} (${h.scA}:${h.scB})</span>`).join('')}</div>`
      : '';

    wrap.innerHTML = `
      <div id="battle-stage-root" class="stack-md">
        <div class="battle-hero-grid">
          <canvas id="battle-confetti" class="battle-confetti-canvas"></canvas>
          ${renderFighterCard(mode, fA, 'A', instant ? totA : 0, instant && winner === 'A')}
          ${renderHexRadarSVG(mode, fA, fB)}
          ${renderFighterCard(mode, fB, 'B', instant ? totB : 0, instant && winner === 'B')}
        </div>

        <!-- Live Tug-of-War Power Gauge -->
        <div class="stack-sm" style="gap:4px;">
          <div class="between xs mono">
            <span style="color:var(--c1);font-weight:700;">⚔️ ${A.esc(itemName(mode, fA))} <span id="tug-pct-a">${initPctA.toFixed(0)}%</span></span>
            <span class="muted">实时战力拉锯条</span>
            <span style="color:var(--c6);font-weight:700;"><span id="tug-pct-b">${(100 - initPctA).toFixed(0)}%</span> ${A.esc(itemName(mode, fB))} ⚔️</span>
          </div>
          <div class="tug-bar-wrap">
            <div id="tug-bar-a" class="tug-bar-a" style="width:${initPctA.toFixed(1)}%;"></div>
            <div class="tug-bar-b"></div>
            <div id="tug-spark" class="tug-spark" style="left:${initPctA.toFixed(1)}%;"></div>
          </div>
        </div>

        <div class="sub-box xs" style="text-align:center;font-weight:500;">${clashNote}</div>

        <div id="battle-result-banner" class="sub-box${instant ? '' : ' hidden'}" style="text-align:center;font-weight:700;font-size:14px;border-color:var(--gold);background:var(--gold-soft);color:var(--fg);">
          ${winBannerText}
        </div>

        <div class="stack-sm">${roundsHtml}</div>
        ${histHtml}
      </div>
    `;

    const setTug = (a, b) => {
      const pct = a + b > 0 ? Math.max(8, Math.min(92, (100 * a) / (a + b))) : 50;
      const bar = document.getElementById('tug-bar-a');
      const spk = document.getElementById('tug-spark');
      const pa = document.getElementById('tug-pct-a');
      const pb = document.getElementById('tug-pct-b');
      if (bar) bar.style.width = pct.toFixed(1) + '%';
      if (spk) spk.style.left = pct.toFixed(1) + '%';
      if (pa) pa.textContent = pct.toFixed(0) + '%';
      if (pb) pb.textContent = (100 - pct).toFixed(0) + '%';
    };

    const finishDuel = (withCelebration = false) => {
      clearTimers();
      wrap.querySelectorAll('.battle-round').forEach(el => {
        el.classList.add('revealed');
        el.querySelectorAll('.beam-fill').forEach(bf => { bf.style.width = bf.dataset.target + '%'; });
      });
      const scA = document.getElementById('fighter-score-A');
      const scB = document.getElementById('fighter-score-B');
      if (scA) scA.textContent = totA.toFixed(2);
      if (scB) scB.textContent = totB.toFixed(2);
      setTug(totA, totB);

      const cardA = document.getElementById('fighter-card-A');
      const cardB = document.getElementById('fighter-card-B');
      if (winner === 'A' && cardA) cardA.classList.add('winner');
      if (winner === 'B' && cardB) cardB.classList.add('winner');
      const ban = document.getElementById('battle-result-banner');
      if (ban) ban.classList.remove('hidden');

      if (withCelebration) {
        playSfx('win');
        launchConfetti(winner);
      }

      if (gauntletActive && !duel._gauntletRecorded) {
        duel._gauntletRecorded = true;
        const win = winner !== 'B';
        gauntletHistory.push({ opp: itemName(mode, fB), scA: totA.toFixed(1), scB: totB.toFixed(1), win });
        if (win) {
          gauntletStreak += 1;
          duel.gauntletStreak = gauntletStreak;
          document.getElementById('battle-gauntlet-status').textContent =
            `🔥 守擂者【${itemName(mode, fA)}】豪取 ${gauntletStreak} 连胜！点击继续迎接下一位挑战者`;
          document.getElementById('battle-gauntlet-next').classList.remove('hidden');
        } else {
          document.getElementById('battle-gauntlet-status').textContent =
            `💥 擂台终结！【${itemName(mode, fA)}】止步 ${gauntletStreak} 连胜（败于 ${itemName(mode, fB)}）`;
          document.getElementById('battle-gauntlet-next').classList.add('hidden');
        }
      }
      lastResult = duel;
    };

    if (instant) {
      finishDuel(false);
      return;
    }

    isAnimating = true;
    const skipBtn = document.getElementById('battle-skip-btn');
    if (skipBtn) {
      skipBtn.classList.remove('hidden');
      skipBtn.onclick = () => finishDuel(true);
    }

    let accA = 0, accB = 0;
    rounds.forEach((r, idx) => {
      const t = setTimeout(() => {
        const rowEl = wrap.querySelector(`.battle-round[data-ridx="${r.idx}"]`);
        if (rowEl) {
          rowEl.classList.add('revealed');
          if (r.crit) rowEl.classList.add('crit-round');
          requestAnimationFrame(() => {
            rowEl.querySelectorAll('.beam-fill').forEach(bf => { bf.style.width = bf.dataset.target + '%'; });
          });
          // Midpoint clash shockwave ring
          const pair = rowEl.querySelector('.battle-bar-pair');
          if (pair) {
            const ring = document.createElement('div');
            ring.className = 'clash-ring';
            pair.appendChild(ring);
            setTimeout(() => ring.remove(), 580);
          }
        }

        const prevA = accA, prevB = accB;
        accA += r.wA;
        accB += r.wB;
        animateNumber(document.getElementById('fighter-score-A'), prevA, accA, 320);
        animateNumber(document.getElementById('fighter-score-B'), prevB, accB, 320);
        setTug(accA, accB);

        if (r.win === 'A') {
          spawnFloatPts('A', `+${r.wA.toFixed(1)}${r.crit ? ' ⚡' : ''}`, 'var(--c1)');
          const loserCard = document.getElementById('fighter-card-B');
          if (loserCard) { loserCard.classList.remove('fighter-hit'); void loserCard.offsetWidth; loserCard.classList.add('fighter-hit'); }
        } else if (r.win === 'B') {
          spawnFloatPts('B', `+${r.wB.toFixed(1)}${r.crit ? ' ⚡' : ''}`, 'var(--c6)');
          const loserCard = document.getElementById('fighter-card-A');
          if (loserCard) { loserCard.classList.remove('fighter-hit'); void loserCard.offsetWidth; loserCard.classList.add('fighter-hit'); }
        }

        if (r.crit) {
          playSfx('crit');
          const stageRoot = document.getElementById('battle-stage-root');
          if (stageRoot) { stageRoot.classList.remove('battle-shake'); void stageRoot.offsetWidth; stageRoot.classList.add('battle-shake'); }
        } else {
          playSfx('hit');
        }

        if (idx === rounds.length - 1) {
          animTimers.push(setTimeout(() => finishDuel(true), 420));
        }
      }, 220 + idx * 460);
      animTimers.push(t);
    });
  }

  function startBattle(instant = false) {
    const A = window.VRApp;
    ensureDefaultFighters();
    syncModeButtons();
    if (!A.state.fighterA || !A.state.fighterB) return;
    const duel = computeDuel(A.state.battleMode, A.state.fighterA, A.state.fighterB);
    renderBattleStage(duel, instant);
  }

  function pickRandomOpponent(excludeKey) {
    const A = window.VRApp;
    const pool = getPool(A.state.battleMode);
    const topPool = pool.slice(0, A.state.battleMode === 'streamers' ? 40 : 120);
    const cands = topPool.filter(x => itemKey(A.state.battleMode, x) !== excludeKey);
    if (!cands.length) return pool[0];
    return cands[Math.floor(Math.random() * cands.length)];
  }

  function startGauntlet() {
    const A = window.VRApp;
    ensureDefaultFighters();
    gauntletActive = true;
    gauntletStreak = 0;
    gauntletHistory = [];
    document.getElementById('battle-gauntlet-bar').classList.remove('hidden');
    document.getElementById('battle-gauntlet-next').classList.remove('hidden');
    A.state.fighterB = pickRandomOpponent(itemKey(A.state.battleMode, A.state.fighterA));
    A.updateBattlePill();
    startBattle(false);
  }

  function nextGauntletChallenger() {
    const A = window.VRApp;
    if (!gauntletActive || !A.state.fighterA) return;
    A.state.fighterB = pickRandomOpponent(itemKey(A.state.battleMode, A.state.fighterA));
    A.updateBattlePill();
    startBattle(false);
  }

  function stopGauntlet() {
    gauntletActive = false;
    gauntletStreak = 0;
    gauntletHistory = [];
    document.getElementById('battle-gauntlet-bar').classList.add('hidden');
  }

  function pickRandomBattle() {
    const A = window.VRApp;
    stopGauntlet();
    const pool = getPool(A.state.battleMode);
    const topPool = pool.slice(0, A.state.battleMode === 'streamers' ? 35 : 100);
    if (topPool.length < 2) return;
    const i1 = Math.floor(Math.random() * topPool.length);
    let i2 = Math.floor(Math.random() * (topPool.length - 1));
    if (i2 >= i1) i2 += 1;
    A.state.fighterA = topPool[i1];
    A.state.fighterB = topPool[i2];
    A.updateBattlePill();
    startBattle(false);
  }

  function setupCombo(inputId, listId, side) {
    const input = document.getElementById(inputId);
    const list = document.getElementById(listId);
    const showMatches = () => {
      const A = window.VRApp;
      const mode = A.state.battleMode;
      const q = input.value.trim().toLowerCase();
      const pool = getPool(mode);
      const matches = q
        ? pool.filter(x => itemName(mode, x).toLowerCase().includes(q) || (mode === 'users' && String(x.uid).includes(q)) || (mode === 'streamers' && x.en.toLowerCase().includes(q))).slice(0, 20)
        : pool.slice(0, 15);
      if (!matches.length) {
        list.innerHTML = `<div class="combo-item muted">未找到匹配选手</div>`;
      } else {
        list.innerHTML = matches.map((x, idx) => {
          const nm = itemName(mode, x);
          const av = mode === 'users' ? A.renderAvatarHtml(x.uid, nm, 24) : A.renderStreamerAvatarHtml(x.id, 24);
          const sc = (x.dyn != null ? x.dyn : (mode === 'streamers' ? x.dhi : x.uai)).toFixed(1);
          return `<div class="combo-item" data-midx="${idx}"><div class="row" style="gap:6px;flex-wrap:nowrap;min-width:0;">${av}<strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${A.esc(nm)}</strong></div><span class="mono xs muted">#${x.dynRk || x.rk} · ${sc}</span></div>`;
        }).join('');
        list.querySelectorAll('.combo-item[data-midx]').forEach(el => {
          el.addEventListener('mousedown', ev => {
            ev.preventDefault();
            const chosen = matches[Number(el.dataset.midx)];
            if (side === 'A') A.state.fighterA = chosen;
            else A.state.fighterB = chosen;
            input.value = itemName(mode, chosen);
            list.classList.add('hidden');
            A.updateBattlePill();
            if (side === 'A' && gauntletActive) stopGauntlet();
            startBattle(true);
          });
        });
      }
      list.classList.remove('hidden');
    };

    input.addEventListener('focus', () => {
      window.VRApp.ensureAllUsersLoaded();
      showMatches();
    });
    input.addEventListener('input', showMatches);
    input.addEventListener('blur', () => setTimeout(() => list.classList.add('hidden'), 150));
  }

  function render() {
    const A = window.VRApp;
    if (!A || !A.state.DATA) return;
    ensureDefaultFighters();
    syncModeButtons();
    const inA = document.getElementById('battle-search-a');
    const inB = document.getElementById('battle-search-b');
    if (inA && A.state.fighterA) inA.value = itemName(A.state.battleMode, A.state.fighterA);
    if (inB && A.state.fighterB) inB.value = itemName(A.state.battleMode, A.state.fighterB);
    startBattle(true);
  }

  function init() {
    setupCombo('battle-search-a', 'battle-combo-a', 'A');
    setupCombo('battle-search-b', 'battle-combo-b', 'B');
    document.querySelectorAll('.bmode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const A = window.VRApp;
        stopGauntlet();
        A.state.battleMode = btn.dataset.bmode;
        A.state.fighterA = null;
        A.state.fighterB = null;
        render();
      });
    });
    document.getElementById('battle-fight-btn').addEventListener('click', () => startBattle(false));
    document.getElementById('battle-gauntlet-btn').addEventListener('click', startGauntlet);
    document.getElementById('battle-gauntlet-next').addEventListener('click', nextGauntletChallenger);
    document.getElementById('battle-gauntlet-stop').addEventListener('click', stopGauntlet);
    document.getElementById('battle-random-btn').addEventListener('click', pickRandomBattle);
    document.getElementById('battle-sfx-btn').addEventListener('click', e => {
      sfxEnabled = !sfxEnabled;
      e.currentTarget.textContent = sfxEnabled ? '🔊 音效开' : '🔇 已静音';
    });
    document.getElementById('battle-export-btn').addEventListener('click', () => {
      if (!lastResult) startBattle(true);
      if (window.VRPng && lastResult) window.VRPng.exportBattle(lastResult);
    });
  }

  return { init, render, startBattle, getLastResult: () => lastResult };
})();
