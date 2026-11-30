import { describe, it, expect } from 'vitest';
import '../analytics.js';
import '../proview.js';

const A = globalThis.SBAnalytics;
const PV = globalThis.SBProView;

function mkRecord(seq, names = ['甲', '乙']) {
  const events = [];
  let a = 0, b = 0, ca = 0, cb = 0, set = 1, t = 0;
  for (const ch of seq) {
    const p = ch === 'A' ? 0 : 1;
    if (p === 0) { a++; ca++; } else { b++; cb++; }
    t += 10000;
    events.push({ p, delta: 1, setIndex: set, t, elapsedMs: t, pointMs: 10000, cumA: ca, cumB: cb });
    if ((a >= 21 || b >= 21) && (Math.abs(a - b) >= 2 || a >= 30 || b >= 30)) { a = 0; b = 0; set++; }
  }
  return { sport: 'badminton', rules: { ptWin: 21, setWin: 2, totalSets: 3 }, names, events, winner: 0 };
}

describe('专业数据面板', () => {
  const seq = 'AB'.repeat(19) + 'AAA' + 'BBA'.repeat(6) + 'A'.repeat(9);
  it('生成的 HTML 没有 NaN / undefined，标签成对', () => {
    const r = mkRecord(seq);
    const an = A.analyzeRally(r);
    const html = PV.render(an, r.names, { dark: true }) + PV.render(an, r.names, { dark: false });
    expect(html).not.toMatch(/NaN|undefined/);
    for (const tag of ['section', 'div', 'svg', 'ol', 'li', 'details']) {
      const open = (html.match(new RegExp(`<${tag}[\\s>]`, 'g')) || []).length;
      const close = (html.match(new RegExp(`</${tag}>`, 'g')) || []).length;
      expect(open).toBe(close);
    }
    expect(html).toContain('技术统计');
    expect(html).toContain('胜率走势');
  });
  it('名字会被转义', () => {
    const r = mkRecord(seq, ['<img src=x onerror=alert(1)>', '"乙"']);
    const an = A.analyzeRally(r);
    const html = PV.hero({ names: r.names, winner: 0, games: an.games.map(g => g.score), major: '2 : 0', meta: '' })
      + PV.render(an, r.names);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
});
