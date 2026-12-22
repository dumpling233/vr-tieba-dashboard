// Dual-Mode 1v1 Battle PK & Gauntlet Arena (Streamers VR-DHI & Users VR-UAI)
window.VRBattle = (function () {
  let animTimers = [];
  let isAnimating = false;
  let gauntletActive = false;
  let gauntletStreak = 0;
  let gauntletHistory = [];
  let lastResult = null;

  function clearTimers() {
    animTimers.forEach(t => clearTimeout(t));
    animTimers = [];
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
      };
    });

    const totA = Math.round(rounds.reduce((acc, r) => acc + r.wA, 0) * 100) / 100;
    const totB = Math.round(rounds.reduce((acc, r) => acc + r.wB, 0) * 100) / 100;
    const winner = totA > totB ? 'A' : totB > totA ? 'B' : 'DRAW';

    // Preference clash commentary for user battles
    let clashNote = '';
    if (!isS) {
      const pA = new Set((fA.prefs || []).map(p => p.id));
      const shared = (fB.prefs || []).filter(p => pA.has(p.id)).map(p => p.id);
      if (fA.topS && fA.topS === fB.topS && fA.topP > 0 && fB.topP > 0) {
        clashNote = `🤝 同担友军内战！双方头号主推均为【${fA.topS}】（专注度 ${fA.topP}% vs ${fB.topP}%）`;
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

    return { mode, fA, fB, rounds, totA, totB, winner, clashNote, gauntletStreak: gauntletActive ? gauntletStreak : 0 };
  }

  function renderFighterCard(mode, item, side, runningScore, isWinner) {
    const A = window.VRApp;
    const name = itemName(mode, item);
    const av = mode === 'users'
      ? A.renderAvatarHtml(item.uid, name, 54)
      : `<span class="avatar-mono" style="width:54px;height:54px;background:${A.hashColor(item.id)};font-size:18px;margin:0 auto;">${A.esc(name.slice(0, 2))}</span>`;
    let subBadge = '';
    if (mode === 'users') {
      const tier = A.getUserTier(item);
      subBadge = `<span class="badge" style="color:${tier.color};background:${tier.bg};font-weight:600;">${tier.icon} ${tier.label}</span>`;
    } else {
      subBadge = `<span class="badge">${A.esc(item.gen)} · ${A.esc(item.tier.split(' ')[0])}</span>`;
    }
    const crown = isWinner ? `<div style="position:absolute;top:6px;right:8px;font-size:18px;">🏆</div>` : '';
    const sideLabel = side === 'A' ? '<span class="badge" style="background:var(--primary-soft);color:var(--primary);">甲虫</span>' : '<span class="badge" style="background:rgba(225,29,72,0.12);color:var(--c6);">乙虫</span>';
    const extraLine = mode === 'users'
      ? `主推 ${A.esc(item.topS)} (${item.topP}%)`
      : `UV ${item.uv.toLocaleString()} · 7日 ${item.tr7.toFixed(2)}×`;

    return `
      <div id="fighter-card-${side}" class="fighter-card${isWinner ? ' winner' : ''}">
        ${crown}
        <div style="display:flex;justify-content:center;margin-bottom:6px;">${sideLabel}</div>
        <div style="display:flex;justify-content:center;margin-bottom:6px;">${av}</div>
        <div style="font-weight:700;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${A.esc(name)}</div>
        <div style="margin:4px 0;">${subBadge}</div>
        <div class="xs muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${extraLine}</div>
        <div id="fighter-score-${side}" class="mono" style="font-size:26px;font-weight:800;margin-top:6px;color:${side === 'A' ? 'var(--c1)' : 'var(--c6)'};">${runningScore.toFixed(2)}</div>
        <div class="xs muted mono">全吧 #${item.dynRk || item.rk}</div>
      </div>
    `;
  }

  function renderBattleStage(duel, instant = false) {
    const A = window.VRApp;
    clearTimers();
    const wrap = document.getElementById('battle-arena-body');
    const { mode, fA, fB, rounds, totA, totB, winner, clashNote } = duel;

    const roundsHtml = rounds.map(r => {
      const winTag = r.win === 'A'
        ? `<span style="color:var(--c1);font-weight:700;">◀ 甲胜</span>`
        : r.win === 'B'
          ? `<span style="color:var(--c6);font-weight:700;">乙胜 ▶</span>`
          : `<span class="muted">平局</span>`;
      return `
        <div class="battle-round${instant ? ' revealed' : ''}" data-ridx="${r.idx}">
          <div class="between xs">
            <span style="font-weight:700;">第 ${r.idx} 关 · ${r.label}（权重 ${r.weightPct}%）</span>
            <span>${winTag}</span>
          </div>
          <div class="battle-bar-pair">
            <div>
              <div class="between xs mono">
                <span class="muted">${r.rawA}</span>
                <b style="color:var(--c1);">+${r.wA.toFixed(1)}</b>
              </div>
              <div class="battle-bar-left" style="margin-top:4px;">
                <div class="bar-fill" style="width:${Math.min(100, r.sA)}%;background:var(--c1);"></div>
              </div>
            </div>
            <div class="mono xs muted" style="text-align:center;">
              <div>${r.sA.toFixed(0)} : ${r.sB.toFixed(0)}</div>
            </div>
            <div>
              <div class="between xs mono">
                <b style="color:var(--c6);">+${r.wB.toFixed(1)}</b>
                <span class="muted">${r.rawB}</span>
              </div>
              <div class="battle-bar-right" style="margin-top:4px;">
                <div class="bar-fill" style="width:${Math.min(100, r.sB)}%;background:var(--c6);"></div>
              </div>
            </div>
          </div>
        </div>
      `;
    }).join('');

    const winBannerText = winner === 'A'
      ? `🏆 胜者：${itemName(mode, fA)}（${totA.toFixed(2)} vs ${totB.toFixed(2)}，领先 +${(totA - totB).toFixed(2)} 分）`
      : winner === 'B'
        ? `🏆 胜者：${itemName(mode, fB)}（${totB.toFixed(2)} vs ${totA.toFixed(2)}，领先 +${(totB - totA).toFixed(2)} 分）`
        : `🤝 势均力敌，打成平手（${totA.toFixed(2)} 分）`;

    const histHtml = gauntletActive && gauntletHistory.length
      ? `<div class="sub-box xs"><span style="font-weight:600;">擂台战绩记录：</span>${gauntletHistory.map(h => `<span class="badge" style="margin:2px;">${h.win ? '✅' : '❌'} vs ${A.esc(h.opp)} (${h.scA}:${h.scB})</span>`).join('')}</div>`
      : '';

    wrap.innerHTML = `
      <div class="battle-header-grid">
        ${renderFighterCard(mode, fA, 'A', instant ? totA : 0, instant && winner === 'A')}
        <div class="fighter-vs">⚔️<div class="xs muted" style="margin-top:2px;">VS</div></div>
        ${renderFighterCard(mode, fB, 'B', instant ? totB : 0, instant && winner === 'B')}
      </div>

      <div class="sub-box xs" style="text-align:center;font-weight:500;">${clashNote}</div>

      <div id="battle-result-banner" class="sub-box${instant ? '' : ' hidden'}" style="text-align:center;font-weight:700;font-size:14px;border-color:var(--gold);background:var(--gold-soft);color:var(--fg);">
        ${winBannerText}
      </div>

      <div class="stack-sm">${roundsHtml}</div>
      ${histHtml}
    `;

    const finishDuel = () => {
      clearTimers();
      wrap.querySelectorAll('.battle-round').forEach(el => el.classList.add('revealed'));
      const scA = document.getElementById('fighter-score-A');
      const scB = document.getElementById('fighter-score-B');
      if (scA) scA.textContent = totA.toFixed(2);
      if (scB) scB.textContent = totB.toFixed(2);
      const cardA = document.getElementById('fighter-card-A');
      const cardB = document.getElementById('fighter-card-B');
      if (winner === 'A' && cardA) cardA.classList.add('winner');
      if (winner === 'B' && cardB) cardB.classList.add('winner');
      const ban = document.getElementById('battle-result-banner');
      if (ban) ban.classList.remove('hidden');

      // Update gauntlet streak on completion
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
      finishDuel();
      return;
    }

    isAnimating = true;
    const skipBtn = document.getElementById('battle-skip-btn');
    if (skipBtn) {
      skipBtn.classList.remove('hidden');
      skipBtn.onclick = finishDuel;
    }

    let accA = 0, accB = 0;
    rounds.forEach((r, idx) => {
      const t = setTimeout(() => {
        const el = wrap.querySelector(`.battle-round[data-ridx="${r.idx}"]`);
        if (el) el.classList.add('revealed');
        accA += r.wA;
        accB += r.wB;
        const scA = document.getElementById('fighter-score-A');
        const scB = document.getElementById('fighter-score-B');
        if (scA) scA.textContent = accA.toFixed(2);
        if (scB) scB.textContent = accB.toFixed(2);
        if (idx === rounds.length - 1) {
          const tEnd = setTimeout(finishDuel, 260);
          animTimers.push(tEnd);
        }
      }, 260 + idx * 340);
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
          const av = mode === 'users' ? A.renderAvatarHtml(x.uid, nm, 22) : '';
          const sc = (x.dyn != null ? x.dyn : (mode === 'streamers' ? x.dhi : x.uai)).toFixed(1);
          return `
            <div class="combo-item" data-midx="${idx}">
              <div class="row" style="gap:6px;flex-wrap:nowrap;min-width:0;">
                ${av}
                <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${A.esc(nm)}</strong>
              </div>
              <span class="mono xs muted">#${x.dynRk || x.rk} · ${sc}</span>
            </div>
          `;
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
    document.getElementById('battle-export-btn').addEventListener('click', () => {
      if (!lastResult) startBattle(true);
      if (window.VRPng && lastResult) window.VRPng.exportBattle(lastResult);
    });
  }

  return { init, render, startBattle, getLastResult: () => lastResult };
})();
