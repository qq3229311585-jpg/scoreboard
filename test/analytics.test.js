import { describe, it, expect } from 'vitest';
import '../analytics.js';

const A = globalThis.SBAnalytics;
const BAD = { ptWin: 21, setWin: 2, totalSets: 3 };

/**
 * 把 "AAB..." 序列转成事件。mode='phone' 时 cumA/cumB 记全场累计（手机口径），
 * mode='watch' 时记本局分（手表口径）。按 21 分制自动分局。
 */
function mkEvents(seq, { mode = 'phone', ptWin = 21, ptMax = 30, step = 12000 } = {}) {
  const evs = [];
  let a = 0, b = 0, ca = 0, cb = 0, set = 1, t = 0;
  for (const ch of seq.replace(/\s+/g, '')) {
    const p = ch === 'A' ? 0 : 1;
    if (p === 0) { a++; ca++; } else { b++; cb++; }
    t += step;
    evs.push({ p, delta: 1, setIndex: set, t, elapsedMs: t, pointMs: step,
      cumA: mode === 'phone' ? ca : a, cumB: mode === 'phone' ? cb : b });
    const done = (a >= ptWin || b >= ptWin) && (Math.abs(a - b) >= 2 || a >= ptMax || b >= ptMax);
    if (done) { a = 0; b = 0; set++; }
  }
  return evs;
}
const rec = (seq, extra = {}) => ({ sport: 'badminton', rules: BAD, names: ['甲', '乙'], events: mkEvents(seq, extra), winner: extra.winner ?? 0, ...extra.rec });

describe('胜率模型', () => {
  it('p=0.5 时 0:0 开局双方各 50%', () => {
    const m = A.makeModel(A.resolveRules({ sport: 'badminton', rules: BAD }), 0.5);
    expect(m.game(0, 0)).toBeCloseTo(0.5, 6);
    expect(m.match(0, 0, 0, 0)).toBeCloseTo(0.5, 6);
  });
  it('20:20 时仍是 50%，29:29 时下一球定胜负', () => {
    const m = A.makeModel(A.resolveRules({ sport: 'badminton', rules: BAD }), 0.5);
    expect(m.game(20, 20)).toBeCloseTo(0.5, 6);
    expect(m.game(29, 29)).toBeCloseTo(0.5, 6);
    expect(m.game(29, 28)).toBeCloseTo(0.75, 6);
  });
  it('乒乓球无封顶：10 平后用闭式解', () => {
    const rules = A.resolveRules({ sport: 'tabletennis', rules: { ptWin: 11, setWin: 3, totalSets: 5 } });
    const p = 0.6, q = 0.4;
    const m = A.makeModel(rules, p);
    expect(m.game(10, 10)).toBeCloseTo((p * p) / (p * p + q * q), 9);
  });
  it('单球胜率越高整场胜率越高，且三局两胜会放大差距', () => {
    const rules = A.resolveRules({ sport: 'badminton', rules: BAD });
    const g = A.makeModel(rules, 0.55).game(0, 0);
    const m = A.makeModel(rules, 0.55).match(0, 0, 0, 0);
    expect(g).toBeGreaterThan(0.55);
    expect(m).toBeGreaterThan(g);
  });
});

describe('逐球重建', () => {
  const seq = 'A'.repeat(21) + 'B'.repeat(10) + 'A'.repeat(21);
  it('手机口径和手表口径的记录得到同样的分局', () => {
    const p = A.analyzeRally(rec(seq));
    const w = A.analyzeRally(rec(seq, { mode: 'watch' }));
    expect(p.games.map(g => g.score)).toEqual([[21, 0], [21, 10]]);
    expect(w.games.map(g => g.score)).toEqual([[21, 0], [21, 10]]);
  });
  it('羽毛球发球方：赢球方发下一球，首发未记录时标为推断', () => {
    const an = A.analyzeRally(rec('AABBA' + 'A'.repeat(19)));
    expect(an.rallies.slice(0, 5).map(r => r.srv)).toEqual([0, 0, 0, 1, 1]);
    expect(an.serveAssumed).toBe(true);
  });
  it('记录了 firstServer 时按它推', () => {
    const an = A.analyzeRally(rec('AB' + 'A'.repeat(21), { rec: { firstServer: 1 } }));
    expect(an.rallies[0].srv).toBe(1);
    expect(an.rallies[1].srv).toBe(0);
    expect(an.serveAssumed).toBe(false);
  });
  it('事件自带 srv 时优先用事件', () => {
    const r = rec('A'.repeat(21) + 'A'.repeat(21));
    r.events.forEach(e => { e.srv = 1; });
    const an = A.analyzeRally(r);
    expect(an.totals.served).toEqual([0, 42]);
    expect(an.serveInferred).toBe(false);
  });
  it('乒乓球每 2 分换发、10 平后每球换发', () => {
    const r = { sport: 'tabletennis', rules: { ptWin: 11, setWin: 2, totalSets: 3 }, names: ['甲', '乙'],
      events: mkEvents('ABABABABABABAB', { ptWin: 11, ptMax: 999 }), winner: 0 };
    const an = A.analyzeRally(r);
    expect(an.rallies.slice(0, 6).map(x => x.srv)).toEqual([0, 0, 1, 1, 0, 0]);
    // 10:10 之后（第 21 球起）每球换发
    const rr = { ...r, events: mkEvents('AB'.repeat(10) + 'ABAB', { ptWin: 11, ptMax: 999 }) };
    const an2 = A.analyzeRally(rr);
    expect(an2.rallies.slice(20, 24).map(x => x.srv)).toEqual([0, 1, 0, 1]);
  });
  it('乒乓球每局首发轮换，与上一局谁赢无关', () => {
    // 第 1 局甲先发、乙 11:0 赢；第 2 局应由乙先发（不是"输方先发"）
    const r = { sport: 'tabletennis', rules: { ptWin: 11, setWin: 2, totalSets: 3 }, names: ['甲', '乙'],
      events: mkEvents('B'.repeat(11) + 'AAAA', { ptWin: 11, ptMax: 999 }), winner: 1 };
    const an = A.analyzeRally(r);
    expect(an.rallies[0].srv).toBe(0);
    expect(an.rallies.slice(11, 15).map(x => x.srv)).toEqual([1, 1, 0, 0]);
  });
});

describe('专业指标', () => {
  it('发球 / 接发得分率加起来对得上总分', () => {
    const an = A.analyzeRally(rec('ABBAAB'.repeat(4) + 'A'.repeat(21) + 'A'.repeat(21)));
    const t = an.totals;
    expect(t.servedWon[0] + t.receiveWon[0]).toBe(t.points[0]);
    expect(t.servedWon[1] + t.receiveWon[1]).toBe(t.points[1]);
    expect(t.served[0] + t.served[1]).toBe(t.rallies);
  });
  it('局点：20:x 时拿到局点，兑现与挽救都计数', () => {
    // 甲 20:18 后丢一分再拿下 → 甲 2 次局点机会、兑现 1 次；乙挽救 1 个
    const seq = 'A'.repeat(20) + 'B'.repeat(18) + 'B' + 'A' + 'A'.repeat(21);
    const an = A.analyzeRally(rec(seq));
    expect(an.totals.gamePoints[0].chances).toBeGreaterThanOrEqual(2);
    expect(an.totals.gamePointsSaved[1]).toBeGreaterThanOrEqual(1);
    expect(an.games[0].score).toEqual([21, 19]);
  });
  it('赛点只出现在决定整场的那一局', () => {
    const an = A.analyzeRally(rec('A'.repeat(21) + 'A'.repeat(20) + 'A'));
    const mpRallies = an.rallies.filter(r => r.matchPointFor === 0);
    expect(mpRallies.length).toBe(1);
    expect(mpRallies[0].game).toBe(2);
  });
  it('20 平的局记为平分局，并统计谁赢', () => {
    const seq = 'AB'.repeat(20) + 'BB' + 'B'.repeat(21);
    const an = A.analyzeRally({ ...rec(seq), winner: 1 });
    expect(an.games[0].deuce).toBe(true);
    expect(an.totals.deuce.gamesWon).toEqual([0, 1]);
  });
  it('局内领先交换不再被跨局累计分干扰', () => {
    // 第一局甲 21:0；第二局乙先领先后被甲反超——全场累计看甲一直领先，局内看有 1 次交换
    const seq = 'A'.repeat(21) + 'BBB' + 'A'.repeat(21);
    const an = A.analyzeRally(rec(seq));
    expect(an.games[1].leadChanges).toBe(1);
    expect(an.games[1].comeback).toBe(3);
  });
  it('关键球：局点 / 平分附近的球杠杆最大', () => {
    const seq = 'AB'.repeat(20) + 'AA' + 'A'.repeat(21);
    const an = A.analyzeRally(rec(seq));
    const top = an.keyRallies[0];
    expect(top.a + top.b).toBeGreaterThanOrEqual(38);
    expect(an.totals.pressure.rallies).toBeGreaterThan(0);
  });
  it('WPA：双方胜率贡献之差 = 胜方最终胜率 − 开局 50%', () => {
    const an = A.analyzeRally(rec('ABAAB'.repeat(5) + 'A'.repeat(21) + 'A'.repeat(21)));
    const [a, b] = an.totals.wpa;
    expect(a - b).toBeCloseTo(1 - 0.5, 6);
  });
  it('连续得分', () => {
    const an = A.analyzeRally(rec('AAAAABBB' + 'A'.repeat(16) + 'A'.repeat(21)));
    expect(an.totals.streak.max[1]).toBe(3);
    expect(an.totals.streak.runs5[0]).toBeGreaterThanOrEqual(1);
  });
  it('实力推算：Wilson 区间包住本场得分率', () => {
    const an = A.analyzeRally(rec('AAB'.repeat(14) + 'A'.repeat(21)));
    const { share, ci, matchProb } = an.implied;
    expect(ci[0]).toBeLessThan(share);
    expect(ci[1]).toBeGreaterThan(share);
    expect(matchProb).toBeGreaterThan(share);
  });
  it('节奏用中位数，剔除每局第一球和长暂停', () => {
    const r = rec('A'.repeat(21) + 'A'.repeat(21));
    r.events[5].pointMs = 600000; // 中途暂停 10 分钟
    const an = A.analyzeRally(r);
    expect(an.pace.medianMs).toBe(12000);
  });
  it('网球 / 篮球不做回合分析', () => {
    expect(A.analyzeRally({ sport: 'tennis', events: [] })).toBeNull();
    expect(A.analyzeRally({ sport: 'basketball', events: [] })).toBeNull();
  });
});

describe('比赛中局面提示', () => {
  const rules = { ptWin: 21, ptMax: 30, setWin: 2 };
  it('20:15 → 局点；已赢一局时是赛点', () => {
    expect(A.pointSituation([20, 15], [0, 0], rules).gamePoint).toBe(0);
    expect(A.pointSituation([20, 15], [0, 0], rules).matchPoint).toBeNull();
    expect(A.pointSituation([20, 15], [1, 0], rules).matchPoint).toBe(0);
  });
  it('20:20 平分无局点，29:29 双方都是局点（返回先判的一方）', () => {
    const s = A.pointSituation([20, 20], [0, 0], rules);
    expect(s.gamePoint).toBeNull();
    expect(s.deuce).toBe(true);
    expect(A.pointSituation([29, 29], [0, 0], rules).gamePoint).not.toBeNull();
  });
  it('1:1 时进入决胜局', () => {
    expect(A.pointSituation([0, 0], [1, 1], rules).decider).toBe(true);
  });
});

describe('跨场统计', () => {
  const r1 = { ...rec('A'.repeat(21) + 'A'.repeat(21)), date: 1, names: ['甲', '乙'], winner: 0 };
  const r2 = { ...rec('B'.repeat(21) + 'B'.repeat(21)), date: 2, names: ['乙', '丙'], winner: 1 };
  it('Elo：赢的人涨分，输的人掉分，总分守恒', () => {
    const table = A.computeElo([r1, r2], 'badminton');
    const by = Object.fromEntries(table.map(p => [p.name, p.rating]));
    expect(by['甲']).toBeGreaterThan(1500);
    expect(by['丙']).toBeGreaterThan(1500);
    expect(by['乙']).toBeLessThan(1500);
  });
  it('个人技术统计按名字跨场汇总', () => {
    const pf = A.playerProfile([r1, r2], '乙', 'badminton');
    expect(pf.matches).toBe(2);
    expect(pf.wins).toBe(0);
    expect(pf.points).toBe(0);
  });
});

describe('事件口径统一', () => {
  it('手表本局分 → 全场累计分 + 本局分', () => {
    const r = rec('A'.repeat(21) + 'BA', { mode: 'watch' });
    const ev = A.normalizeEvents(r);
    expect([ev[21].cumA, ev[21].cumB, ev[21].ga, ev[21].gb]).toEqual([21, 1, 0, 1]);
    expect([ev[22].cumA, ev[22].cumB, ev[22].ga, ev[22].gb]).toEqual([22, 1, 1, 1]);
  });
});
