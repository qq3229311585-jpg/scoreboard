/**
 * proview.js — 专业数据面板的 HTML 生成（纯字符串，不碰 DOM）
 *
 * 依赖 analytics.js 的分析结果。浏览器里挂到 window.SBProView。
 * 所有用户输入（名字）都经过 esc() 转义。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root) root.SBProView = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const CA = 'var(--c-a)';
  const CB = 'var(--c-b)';

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pct(x, digits = 0) {
    if (x == null || !Number.isFinite(x)) return '—';
    return (x * 100).toFixed(digits) + '%';
  }
  function fmtSec(ms) {
    if (ms == null) return '—';
    if (ms < 60000) return (ms / 1000).toFixed(1) + '″';
    const m = Math.floor(ms / 60000), s = Math.round((ms % 60000) / 1000);
    return `${m}′${String(s).padStart(2, '0')}″`;
  }
  function fmtDur(ms) {
    if (!ms) return '—';
    const m = Math.floor(ms / 60000), s = Math.round((ms % 60000) / 1000);
    return m ? `${m}分${s ? s + '秒' : ''}` : `${s}秒`;
  }
  function section(title, body, extra = '') {
    return `<section class="pv-section">
      <div class="pv-section-head"><h3 class="pv-title">${title}</h3>${extra}</div>
      ${body}
    </section>`;
  }
  function legend(names) {
    return `<span class="pv-legend"><i style="background:${CA}"></i>${esc(names[0])}<i style="background:${CB}"></i>${esc(names[1])}</span>`;
  }

  // ────────────────────────────────────────
  // 头部：对阵 + 局分
  // ────────────────────────────────────────
  /**
   * @param {{names:string[], winner:0|1|null, games:[number,number][], major:string, meta:string, badge?:string}} o
   */
  function hero(o) {
    const w = o.winner;
    const chips = (o.games || []).map(([a, b], i) => {
      const gw = a > b ? 0 : b > a ? 1 : null;
      return `<span class="pv-chip ${gw === 0 ? 'is-a' : gw === 1 ? 'is-b' : ''}"><em>${i + 1}</em>${a}<span>:</span>${b}</span>`;
    }).join('');
    return `<header class="pv-hero">
      ${o.badge ? `<div class="pv-hero-badge">${esc(o.badge)}</div>` : ''}
      <div class="pv-hero-row">
        <div class="pv-side ${w === 0 ? 'win' : w === 1 ? 'lose' : ''}">
          <span class="pv-dot" style="background:${CA}"></span>
          <span class="pv-name">${esc(o.names[0])}</span>
          ${w === 0 ? '<span class="pv-crown">胜</span>' : ''}
        </div>
        <div class="pv-major">${esc(o.major)}</div>
        <div class="pv-side right ${w === 1 ? 'win' : w === 0 ? 'lose' : ''}">
          ${w === 1 ? '<span class="pv-crown">胜</span>' : ''}
          <span class="pv-name">${esc(o.names[1])}</span>
          <span class="pv-dot" style="background:${CB}"></span>
        </div>
      </div>
      ${chips ? `<div class="pv-chips">${chips}</div>` : ''}
      <div class="pv-meta">${esc(o.meta)}</div>
    </header>`;
  }

  // ────────────────────────────────────────
  // 技术统计对比（转播式双向条）
  // ────────────────────────────────────────
  function compareRow(row) {
    const { label, va, vb, fa, fb, sa = '', sb = '', lowerBetter = false } = row;
    const A = Number.isFinite(va) ? Math.max(0, va) : 0;
    const B = Number.isFinite(vb) ? Math.max(0, vb) : 0;
    const tot = A + B;
    const wa = tot > 0 ? (A / tot) * 100 : 50;
    let lead = -1;
    if (Number.isFinite(va) && Number.isFinite(vb) && va !== vb) lead = (va > vb) !== lowerBetter ? 0 : 1;
    return `<div class="pv-cmp">
      <div class="pv-cmp-top">
        <span class="pv-cmp-v ${lead === 0 ? 'lead' : ''}">${fa}${sa ? `<small>${sa}</small>` : ''}</span>
        <span class="pv-cmp-l">${label}</span>
        <span class="pv-cmp-v right ${lead === 1 ? 'lead' : ''}">${sb ? `<small>${sb}</small>` : ''}${fb}</span>
      </div>
      <div class="pv-cmp-bar">
        <span style="width:${wa.toFixed(1)}%;background:${CA};opacity:${lead === 1 ? .45 : 1}"></span>
        <span style="width:${(100 - wa).toFixed(1)}%;background:${CB};opacity:${lead === 0 ? .45 : 1}"></span>
      </div>
    </div>`;
  }
  function frac(won, total) { return total ? `${won}/${total}` : ''; }
  function rateOrNull(won, total) { return total ? won / total : null; }

  function statCompare(an, names) {
    const t = an.totals;
    const rows = [];
    rows.push({ label: '总得分', va: t.points[0], vb: t.points[1], fa: t.points[0], fb: t.points[1] });
    rows.push({ label: '发球得分率', va: t.serveRate[0], vb: t.serveRate[1], fa: pct(t.serveRate[0]), fb: pct(t.serveRate[1]),
      sa: frac(t.servedWon[0], t.served[0]), sb: frac(t.servedWon[1], t.served[1]) });
    rows.push({ label: '接发得分率', va: t.receiveRate[0], vb: t.receiveRate[1], fa: pct(t.receiveRate[0]), fb: pct(t.receiveRate[1]),
      sa: frac(t.receiveWon[0], t.receive[0]), sb: frac(t.receiveWon[1], t.receive[1]) });
    if (t.dr[0] != null || t.dr[1] != null) {
      rows.push({ label: '统治力 DR', va: t.dr[0], vb: t.dr[1],
        fa: t.dr[0] == null ? '—' : t.dr[0].toFixed(2), fb: t.dr[1] == null ? '—' : t.dr[1].toFixed(2) });
    }
    const gp = t.gamePoints;
    if (gp[0].chances || gp[1].chances) {
      rows.push({ label: '局点兑现', va: rateOrNull(gp[0].won, gp[0].chances), vb: rateOrNull(gp[1].won, gp[1].chances),
        fa: gp[0].chances ? `${gp[0].won}/${gp[0].chances}` : '—', fb: gp[1].chances ? `${gp[1].won}/${gp[1].chances}` : '—' });
      rows.push({ label: '挽救局点', va: t.gamePointsSaved[0], vb: t.gamePointsSaved[1], fa: t.gamePointsSaved[0], fb: t.gamePointsSaved[1] });
    }
    if (t.pressure.rallies) {
      rows.push({ label: '高压分', va: t.pressure.won[0], vb: t.pressure.won[1], fa: t.pressure.won[0], fb: t.pressure.won[1],
        sa: pct(t.pressure.won[0] / t.pressure.rallies), sb: pct(t.pressure.won[1] / t.pressure.rallies) });
    }
    if (t.deuce.games) {
      rows.push({ label: '平分局', va: t.deuce.gamesWon[0], vb: t.deuce.gamesWon[1], fa: `${t.deuce.gamesWon[0]} 胜`, fb: `${t.deuce.gamesWon[1]} 胜` });
    }
    rows.push({ label: '最长连得', va: t.streak.max[0], vb: t.streak.max[1], fa: t.streak.max[0], fb: t.streak.max[1] });
    rows.push({ label: '3 分以上连得', va: t.streak.runs3[0], vb: t.streak.runs3[1], fa: `${t.streak.runs3[0]} 次`, fb: `${t.streak.runs3[1]} 次` });
    if (t.interval.games) {
      const it = t.interval;
      rows.push({ label: `先到 ${an.rules.interval} 分且拿下`, va: it.ledAndWon[0], vb: it.ledAndWon[1],
        fa: `${it.ledAndWon[0]}/${it.led[0]}`, fb: `${it.ledAndWon[1]}/${it.led[1]}` });
    }
    rows.push({ label: '胜率贡献', va: Math.max(0, t.wpa[0]), vb: Math.max(0, t.wpa[1]),
      fa: `${t.wpa[0] >= 0 ? '+' : ''}${Math.round(t.wpa[0] * 100)}`, fb: `${t.wpa[1] >= 0 ? '+' : ''}${Math.round(t.wpa[1] * 100)}` });

    const help = `<details class="pv-help"><summary>指标说明</summary>
      <p><b>发球 / 接发得分率</b>：自己发球时赢下这一球的比例 / 对方发球时抢下这一球的比例。羽毛球每球都计分，接发得分率高说明压制力强。</p>
      <p><b>统治力 DR</b>：接发得分率 ÷ 发球失分率，网球数据分析常用指标。大于 1 说明“抢到的比丢掉的多”。</p>
      <p><b>局点兑现 / 挽救局点</b>：差一分拿下本局时赢下那一球的次数 / 对方差一分时救下的次数。</p>
      <p><b>高压分</b>：按比分局面算出的“这一球对整场胜负影响有多大”，排在本场前 25% 的球。</p>
      <p><b>胜率贡献</b>：每一球让自己的整场胜率涨了多少（百分点），全部加起来。关键分赢得多，贡献就高。</p>
    </details>`;
    return section('技术统计', `<div class="pv-card pv-cmp-list">${rows.map(compareRow).join('')}${help}</div>`, legend(names));
  }

  // ────────────────────────────────────────
  // 胜率走势图
  // ────────────────────────────────────────
  function winProbChart(an, names, dark) {
    const R = an.rallies;
    const W = 360, H = 150, pl = 34, pr = 10, pt = 14, pb = 20;
    const iw = W - pl - pr, ih = H - pt - pb;
    const pts = [R[0].wpBefore, ...R.map(r => r.wpAfter)];
    const n = pts.length - 1;
    const x = i => pl + (n ? i / n : 0) * iw;
    const y = v => pt + (1 - v) * ih;
    const mid = y(0.5);
    const line = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
    const area = `M${x(0).toFixed(1)} ${mid.toFixed(1)} ` + pts.map((v, i) => `L${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ') + ` L${x(n).toFixed(1)} ${mid.toFixed(1)} Z`;
    const grid = dark ? 'rgba(255,255,255,.10)' : 'rgba(0,0,0,.10)';
    const axis = dark ? 'rgba(255,255,255,.42)' : 'rgba(0,0,0,.45)';
    const stroke = dark ? 'rgba(255,255,255,.92)' : 'rgba(20,20,26,.85)';
    // 分局分界
    let bounds = '';
    R.forEach((r, i) => {
      if (i > 0 && r.game !== R[i - 1].game) {
        const bx = x(i).toFixed(1);
        bounds += `<line x1="${bx}" y1="${pt}" x2="${bx}" y2="${H - pb}" stroke="${grid}" stroke-dasharray="3 3"/>
          <text x="${(+bx + 3).toFixed(1)}" y="${H - pb - 4}" font-size="8.5" fill="${axis}">第${r.game}局</text>`;
      }
    });
    // 关键球标记
    const marks = an.keyRallies.map((k, idx) => {
      const cx = x(k.i + 1), cy = y(R[k.i].wpAfter);
      return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="5.5" style="fill:${k.p === 0 ? CA : CB}" stroke="${dark ? '#0b0b0f' : '#fff'}" stroke-width="1.5"/>
        <text x="${cx.toFixed(1)}" y="${(cy + 2.8).toFixed(1)}" font-size="7.5" font-weight="700" text-anchor="middle" fill="#fff">${idx + 1}</text>`;
    }).join('');
    const uid = 'wp' + Math.random().toString(36).slice(2, 8);
    const svg = `<svg class="pv-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="胜率走势">
      <defs>
        <clipPath id="${uid}t"><rect x="0" y="0" width="${W}" height="${mid.toFixed(1)}"/></clipPath>
        <clipPath id="${uid}b"><rect x="0" y="${mid.toFixed(1)}" width="${W}" height="${(H - mid).toFixed(1)}"/></clipPath>
      </defs>
      <line x1="${pl}" y1="${y(1).toFixed(1)}" x2="${W - pr}" y2="${y(1).toFixed(1)}" stroke="${grid}"/>
      <line x1="${pl}" y1="${y(0).toFixed(1)}" x2="${W - pr}" y2="${y(0).toFixed(1)}" stroke="${grid}"/>
      <path d="${area}" style="fill:${CA}" fill-opacity=".28" clip-path="url(#${uid}t)"/>
      <path d="${area}" style="fill:${CB}" fill-opacity=".28" clip-path="url(#${uid}b)"/>
      <line x1="${pl}" y1="${mid.toFixed(1)}" x2="${W - pr}" y2="${mid.toFixed(1)}" stroke="${axis}" stroke-opacity=".5" stroke-dasharray="2 3"/>
      ${bounds}
      <path d="${line}" fill="none" stroke="${stroke}" stroke-width="1.6" stroke-linejoin="round"/>
      ${marks}
      <text x="${pl - 5}" y="${y(1) + 3}" font-size="9" text-anchor="end" fill="${axis}">100%</text>
      <text x="${pl - 5}" y="${mid + 3}" font-size="9" text-anchor="end" fill="${axis}">50%</text>
      <text x="${pl - 5}" y="${y(0) + 3}" font-size="9" text-anchor="end" fill="${axis}">0%</text>
    </svg>`;
    const body = `<div class="pv-card pv-chart">${svg}
      <div class="pv-caption">纵轴是 <b style="color:${CA}">${esc(names[0])}</b> 赢下整场的概率，只按比分局面计算（双方每球 50:50），越靠上越接近胜利。数字圈 = 本场最关键的 3 球。</div>
    </div>`;
    return section('胜率走势', body);
  }

  // ────────────────────────────────────────
  // 势头图
  // ────────────────────────────────────────
  function momentumChart(an, names, dark) {
    const M = an.momentum;
    const W = 360, H = 84, pl = 6, pr = 6, pt = 6, pb = 6;
    const iw = W - pl - pr, ih = H - pt - pb, mid = pt + ih / 2;
    const bw = iw / M.length;
    const maxAbs = Math.max(0.35, ...M.map(Math.abs));
    const bars = M.map((m, i) => {
      const h = (Math.abs(m) / maxAbs) * (ih / 2 - 2);
      const yy = m >= 0 ? mid - h : mid;
      return `<rect x="${(pl + i * bw + bw * 0.12).toFixed(2)}" y="${yy.toFixed(1)}" width="${Math.max(0.6, bw * 0.76).toFixed(2)}" height="${Math.max(0.4, h).toFixed(1)}" rx="${Math.min(1.5, bw / 3).toFixed(2)}" style="fill:${m >= 0 ? CA : CB}"/>`;
    }).join('');
    let bounds = '';
    const grid = dark ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.14)';
    an.rallies.forEach((r, i) => {
      if (i > 0 && r.game !== an.rallies[i - 1].game) {
        const bx = (pl + i * bw).toFixed(1);
        bounds += `<line x1="${bx}" y1="${pt}" x2="${bx}" y2="${H - pb}" stroke="${grid}" stroke-dasharray="3 3"/>`;
      }
    });
    const svg = `<svg class="pv-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="势头">
      <line x1="${pl}" y1="${mid}" x2="${W - pr}" y2="${mid}" stroke="${grid}"/>${bounds}${bars}</svg>`;
    return section('比赛势头', `<div class="pv-card pv-chart">${svg}<div class="pv-caption">每根柱子是打完这一球时的势头（近几球的加权得分，越近权重越大）。向上偏 ${esc(names[0])}，向下偏 ${esc(names[1])}。</div></div>`);
  }

  // ────────────────────────────────────────
  // 关键球
  // ────────────────────────────────────────
  function keyMoments(an, names) {
    if (!an.keyRallies.length) return '';
    const items = an.keyRallies.map((k, idx) => {
      const who = esc(names[k.p]);
      const before = k.p === 0 ? k.wpBefore : 1 - k.wpBefore;
      const after = k.p === 0 ? k.wpAfter : 1 - k.wpAfter;
      let tag = '';
      if (k.matchPointFor != null) tag = k.p === k.matchPointFor ? '兑现赛点' : '挽救赛点';
      else if (k.gamePointFor != null) tag = k.p === k.gamePointFor ? '兑现局点' : '挽救局点';
      else if (k.deuce) tag = '平分球';
      return `<li class="pv-key">
        <span class="pv-key-no" style="background:${k.p === 0 ? CA : CB}">${idx + 1}</span>
        <div class="pv-key-body">
          <div class="pv-key-top"><b>第${k.game}局 ${k.a}:${k.b}</b>${tag ? `<span class="pv-tag">${tag}</span>` : ''}</div>
          <div class="pv-key-sub">${who} 拿下这一球，整场胜率 ${pct(before)} → ${pct(after)}</div>
        </div>
        <span class="pv-key-lev">${Math.round(k.leverage * 100)}<small>杠杆</small></span>
      </li>`;
    }).join('');
    return section('关键球', `<ol class="pv-card pv-keys">${items}</ol>`);
  }

  // ────────────────────────────────────────
  // 分局拆解
  // ────────────────────────────────────────
  function gameBreakdown(an, names) {
    const rows = an.games.map(g => {
      const lw = g.winner;
      const lead = g.maxLead[0] || g.maxLead[1]
        ? `<span style="color:${CA}">${g.maxLead[0]}</span> / <span style="color:${CB}">${g.maxLead[1]}</span>` : '—';
      const iv = g.intervalScore ? `${g.intervalScore[0]}:${g.intervalScore[1]}` : '—';
      const flags = [];
      if (g.deuce) flags.push('平分');
      if (g.comeback >= 4) flags.push(`逆转 ${g.comeback} 分`);
      if (!g.finished) flags.push('提前结束');
      return `<div class="pv-game">
        <div class="pv-game-head">
          <span class="pv-game-no">第${g.index}局</span>
          <span class="pv-game-score"><b class="${lw === 0 ? 'w' : ''}" style="${lw === 0 ? `color:${CA}` : ''}">${g.score[0]}</b><i>:</i><b class="${lw === 1 ? 'w' : ''}" style="${lw === 1 ? `color:${CB}` : ''}">${g.score[1]}</b></span>
          <span class="pv-game-flags">${flags.map(f => `<span class="pv-tag">${f}</span>`).join('')}</span>
        </div>
        <div class="pv-game-grid">
          <div><b>${g.leadChanges}</b><span>领先交换</span></div>
          <div><b>${lead}</b><span>最大领先</span></div>
          <div><b>${iv}</b><span>${an.rules.interval} 分时</span></div>
          <div><b>${fmtDur(g.durationMs)}</b><span>用时</span></div>
          <div><b>${fmtSec(g.paceMedianMs)}</b><span>每分节拍</span></div>
          <div><b>${g.ties}</b><span>打平次数</span></div>
        </div>
      </div>`;
    }).join('');
    return section('分局拆解', `<div class="pv-card pv-games">${rows}</div>`);
  }

  // ────────────────────────────────────────
  // 节奏
  // ────────────────────────────────────────
  function paceCard(an) {
    const p = an.pace;
    if (!p) return '';
    const trend = p.firstHalfMs && p.secondHalfMs ? p.secondHalfMs / p.firstHalfMs : null;
    let note = '前后半程节奏差不多。';
    if (trend && trend > 1.2) note = `后半程每分慢了约 ${Math.round((trend - 1) * 100)}%，通常是体能下降或回合变长。`;
    else if (trend && trend < 0.83) note = `后半程每分快了约 ${Math.round((1 - trend) * 100)}%，回合变短、节奏被提起来了。`;
    const body = `<div class="pv-card">
      <div class="pv-kpis">
        <div><b>${fmtSec(p.medianMs)}</b><span>每分节拍（中位数）</span></div>
        <div><b>${fmtSec(p.p25Ms)}–${fmtSec(p.p75Ms)}</b><span>一半的分落在这个区间</span></div>
      </div>
      <div class="pv-caption">节拍 = 两次得分之间的时间（含捡球、发球准备）。已剔除每局第一分和 3 分钟以上的暂停。${note}</div>
    </div>`;
    return section('比赛节奏', body);
  }

  // ────────────────────────────────────────
  // 实力推算
  // ────────────────────────────────────────
  function strengthCard(an, names) {
    const im = an.implied;
    if (!im || !im.ci) return '';
    const fav = im.share >= 0.5 ? 0 : 1;
    const share = fav === 0 ? im.share : 1 - im.share;
    const lo = fav === 0 ? im.ci[0] : 1 - im.ci[1];
    const hi = fav === 0 ? im.ci[1] : 1 - im.ci[0];
    const mp = fav === 0 ? im.matchProb : 1 - im.matchProb;
    const mlo = fav === 0 ? im.matchProbLo : 1 - im.matchProbHi;
    const mhi = fav === 0 ? im.matchProbHi : 1 - im.matchProbLo;
    const wide = hi - lo > 0.2;
    const fmt = `${an.rules.totalSets} 局 ${an.rules.setWin} 胜`;
    const gauge = `<div class="pv-gauge"><span class="pv-gauge-range" style="left:${(mlo * 100).toFixed(1)}%;width:${((mhi - mlo) * 100).toFixed(1)}%;background:${fav === 0 ? CA : CB}"></span><span class="pv-gauge-pin" style="left:${(mp * 100).toFixed(1)}%"></span><span class="pv-gauge-mid"></span></div>`;
    const body = `<div class="pv-card pv-strength">
      <div class="pv-strength-big"><b style="color:${fav === 0 ? CA : CB}">${pct(mp)}</b><span>${esc(names[fav])} 再打一场${fmt}的胜率</span></div>
      ${gauge}
      <div class="pv-caption">按本场每球 ${pct(share)} 的得分率（95% 区间 ${pct(lo)}–${pct(hi)}）推算，区间对应的胜率是 ${pct(mlo)}–${pct(mhi)}。每球多赢几个百分点，到整场会被放大成明显的胜率差。${wide ? `本场只有 ${an.totals.rallies} 球，样本偏少，区间比较宽。` : ''}</div>
    </div>`;
    return section('实力推算', body);
  }

  function dataNote(an, names) {
    const notes = [];
    if (an.serveInferred) {
      notes.push(an.sport === 'tabletennis'
        ? '发球方按乒乓球换发规则推算。'
        : '发球方按“赢球方发下一球”的规则推算。');
      if (an.serveAssumed) notes.push(`这场没记录首发，默认 ${esc(names[0])} 先发，首局发球数据可能有偏差。`);
    }
    return notes.length ? `<div class="pv-note">${notes.join('')}</div>` : '';
  }

  /** 完整专业面板（羽毛球 / 乒乓球） */
  function render(an, names, opts = {}) {
    if (!an) return '';
    const dark = opts.dark !== false;
    return [
      statCompare(an, names),
      winProbChart(an, names, dark),
      keyMoments(an, names),
      momentumChart(an, names, dark),
      gameBreakdown(an, names),
      strengthCard(an, names),
      paceCard(an),
      dataNote(an, names),
    ].join('');
  }

  // ────────────────────────────────────────
  // 跨场：对阵技术对比 / Elo 榜
  // ────────────────────────────────────────
  function profileCompare(pa, pb, names) {
    if (!pa || !pb) return '';
    const rows = [
      { label: '胜场', va: pa.wins, vb: pb.wins, fa: pa.wins, fb: pb.wins },
      { label: '每球得分率', va: pa.pointRate, vb: pb.pointRate, fa: pct(pa.pointRate, 1), fb: pct(pb.pointRate, 1) },
      { label: '发球得分率', va: pa.serveRate, vb: pb.serveRate, fa: pct(pa.serveRate), fb: pct(pb.serveRate) },
      { label: '接发得分率', va: pa.receiveRate, vb: pb.receiveRate, fa: pct(pa.receiveRate), fb: pct(pb.receiveRate) },
      { label: '局点兑现', va: pa.gpRate, vb: pb.gpRate, fa: pa.gpChances ? `${pa.gpWon}/${pa.gpChances}` : '—', fb: pb.gpChances ? `${pb.gpWon}/${pb.gpChances}` : '—' },
      { label: '高压分胜率', va: pa.pressureRate, vb: pb.pressureRate, fa: pct(pa.pressureRate), fb: pct(pb.pressureRate) },
      { label: '平分局胜', va: pa.deuceWon, vb: pb.deuceWon, fa: pa.deuceWon, fb: pb.deuceWon },
      { label: '单场最长连得', va: pa.maxRun, vb: pb.maxRun, fa: pa.maxRun, fb: pb.maxRun },
    ];
    const ci = pa.pointCI;
    const note = ci ? `<div class="pv-caption">累计 ${pa.rallies} 球。${esc(names[0])} 每球得分率 95% 区间 ${pct(ci[0], 1)}–${pct(ci[1], 1)}${ci[0] > 0.5 ? '，整体确实更强。' : ci[1] < 0.5 ? `，整体确实是 ${esc(names[1])} 更强。` : '，区间跨过 50%，两人差距还说不准。'}</div>` : '';
    return section('交手技术对比', `<div class="pv-card pv-cmp-list">${rows.map(compareRow).join('')}${note}</div>`, legend(names));
  }

  function eloBoard(list, title) {
    if (!list || !list.length) return '';
    const rows = list.slice(0, 8).map((p, i) => `<div class="pv-elo">
      <span class="pv-elo-rank">${i + 1}</span>
      <span class="pv-elo-name">${esc(p.name)}</span>
      <span class="pv-elo-rec">${p.wins}胜${p.matches - p.wins}负</span>
      <span class="pv-elo-val">${p.rating}</span>
    </div>`).join('');
    return section(title || '等级分（Elo）', `<div class="pv-card">${rows}<div class="pv-caption">初始 1500 分，赢强者涨得多、输弱者掉得多，按比赛先后逐场计算。前 5 场变化幅度加倍，方便尽快定位水平。</div></div>`);
  }

  return { esc, pct, fmtSec, hero, statCompare, winProbChart, momentumChart, keyMoments, gameBreakdown, paceCard, strengthCard, dataNote, render, profileCompare, eloBoard, compareRow };
});
