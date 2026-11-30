/**
 * analytics.js — 羽毛球 / 乒乓球 专业数据分析（纯函数，不碰 DOM / localStorage）
 *
 * 浏览器里以 <script src="analytics.js"> 加载，挂到 window.SBAnalytics；
 * 测试里 import 后从 globalThis.SBAnalytics 取。
 *
 * 设计要点：
 *  1. 不信任 events.cumA/cumB：手机端存的是“全场累计分”，手表回传的是“本局分”。
 *     这里一律按 p / setIndex 的先后顺序逐球重建本局比分，两种来源结果一致。
 *  2. 发球方：事件里有 srv 就用；没有就按规则推断（羽毛球赢球方发球，乒乓球每 2 分换发），
 *     首发未知时按 A 方首发并标记 serveAssumed，界面上会注明。
 *  3. 胜率模型：每球独立、单球胜率 p 的马尔可夫链，精确计算“从当前比分赢下本局 / 整场”的概率，
 *     含 20 平需净胜 2 分、30 分封顶（乒乓球无封顶，平分后用闭式解）。
 *     杠杆（这一球的重要程度）= 赢这球后的整场胜率 − 输这球后的整场胜率，用 p = 0.5 计算，
 *     只反映比分局面，不带“事后谁更强”的偏见。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root) root.SBAnalytics = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const RALLY_SPORTS = ['badminton', 'tabletennis'];

  // ────────────────────────────────────────
  // 基础工具
  // ────────────────────────────────────────
  function posInt(v) {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  function median(arr) {
    if (!arr.length) return null;
    const s = [...arr].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  function quantile(arr, q) {
    if (!arr.length) return null;
    const s = [...arr].sort((a, b) => a - b);
    const pos = (s.length - 1) * q;
    const lo = Math.floor(pos), hi = Math.ceil(pos);
    return s[lo] + (s[hi] - s[lo]) * (pos - lo);
  }
  function ratio(won, total) {
    return total > 0 ? won / total : null;
  }

  /** Wilson 95% 置信区间：小样本下比“正负 1.96 倍标准误”更靠谱 */
  function wilson(won, total, z = 1.96) {
    if (!total) return null;
    const p = won / total;
    const z2 = z * z;
    const denom = 1 + z2 / total;
    const centre = (p + z2 / (2 * total)) / denom;
    const half = (z * Math.sqrt(p * (1 - p) / total + z2 / (4 * total * total))) / denom;
    return [Math.max(0, centre - half), Math.min(1, centre + half)];
  }

  /** 解析比赛规则（兼容手机、手表和旧记录） */
  function resolveRules(record) {
    const sport = record && record.sport ? record.sport : 'badminton';
    const r = (record && record.rules) || {};
    const ptWin = posInt(r.ptWin) || (sport === 'tabletennis' ? 11 : 21);
    const ptDeuce = posInt(r.ptDeuce) || Math.max(0, ptWin - 1);
    let ptMax = r.ptMax;
    if (ptMax === undefined) ptMax = sport === 'badminton' ? ptWin + 9 : null;
    ptMax = posInt(ptMax) || null;
    const savedSets = Array.isArray(record && record.setScores) ? record.setScores.length : 0;
    const totalSets = posInt(r.totalSets) || Math.max(1, savedSets);
    const setWin = posInt(r.setWin) || Math.ceil(totalSets / 2);
    return { sport, ptWin, ptDeuce, ptMax, totalSets, setWin, interval: Math.ceil(ptWin / 2) };
  }

  /** 本局胜负：0 = A 胜，1 = B 胜，-1 = 未决（与 core.js 的 checkRally 一致） */
  function gameWinner(a, b, rules) {
    const { ptWin, ptMax } = rules;
    if (a < ptWin && b < ptWin) return -1;
    if (ptMax != null && (a >= ptMax || b >= ptMax)) return a > b ? 0 : 1;
    if (a >= ptWin && a - b >= 2) return 0;
    if (b >= ptWin && b - a >= 2) return 1;
    return -1;
  }

  // ────────────────────────────────────────
  // 胜率模型
  // ────────────────────────────────────────
  function makeModel(rules, p) {
    const q = 1 - p;
    const gameMemo = new Map();
    const tieWin = (p * p) / (p * p + q * q); // 无封顶时平分后的闭式解

    function game(a, b) {
      const w = gameWinner(a, b, rules);
      if (w === 0) return 1;
      if (w === 1) return 0;
      if (rules.ptMax == null && a >= rules.ptWin - 1 && b >= rules.ptWin - 1) {
        if (a === b) return tieWin;
        return a > b ? p + q * tieWin : p * tieWin;
      }
      const key = a * 1000 + b;
      if (gameMemo.has(key)) return gameMemo.get(key);
      const v = p * game(a + 1, b) + q * game(a, b + 1);
      gameMemo.set(key, v);
      return v;
    }

    const g0 = game(0, 0);
    const setMemo = new Map();
    function fromGames(ga, gb) {
      if (ga >= rules.setWin) return 1;
      if (gb >= rules.setWin) return 0;
      const key = ga * 100 + gb;
      if (setMemo.has(key)) return setMemo.get(key);
      const v = g0 * fromGames(ga + 1, gb) + (1 - g0) * fromGames(ga, gb + 1);
      setMemo.set(key, v);
      return v;
    }

    /** 当前局分 (a,b)、已赢局数 (ga,gb) 下 A 赢下整场的概率 */
    function match(ga, gb, a, b) {
      if (ga >= rules.setWin) return 1;
      if (gb >= rules.setWin) return 0;
      const g = game(a, b);
      return g * fromGames(ga + 1, gb) + (1 - g) * fromGames(ga, gb + 1);
    }
    return { game, match, g0 };
  }

  /** 状态推进：返回某方赢下这一球后的新状态 */
  function advance(state, winner, rules) {
    let { ga, gb, a, b } = state;
    if (winner === 0) a++; else b++;
    const w = gameWinner(a, b, rules);
    if (w === 0) return { ga: ga + 1, gb, a: 0, b: 0, gameOver: true };
    if (w === 1) return { ga, gb: gb + 1, a: 0, b: 0, gameOver: true };
    return { ga, gb, a, b, gameOver: false };
  }

  // ────────────────────────────────────────
  // 逐球重建
  // ────────────────────────────────────────
  function firstServerOf(record) {
    if (record && (record.firstServer === 0 || record.firstServer === 1)) return { srv: record.firstServer, assumed: false };
    const ev0 = record && Array.isArray(record.events) ? record.events.find(e => e && (e.srv === 0 || e.srv === 1)) : null;
    if (ev0) return { srv: ev0.srv, assumed: false };
    return { srv: 0, assumed: true };
  }

  /**
   * 把事件流重建成逐球数组，每球带：本局分（打之前/打之后）、局号、已赢局数、发球方、用时。
   * 不使用 cumA/cumB，所以手机和手表两种记录口径都能得到一致结果。
   */
  function rebuildRallies(record, rules) {
    const events = (record && Array.isArray(record.events) ? record.events : [])
      .filter(e => e && (e.p === 0 || e.p === 1));
    const first = firstServerOf(record);
    const rallies = [];
    let game = 1, a = 0, b = 0, ga = 0, gb = 0;
    let lastSet = null;
    let gameFirstServer = first.srv;
    let prevWinner = null;
    let anyRecordedSrv = false;
    let gameClosed = false;

    events.forEach((ev, i) => {
      const si = Number.isInteger(ev.setIndex) ? ev.setIndex : null;
      const newGame = i > 0 && ((si != null && lastSet != null && si !== lastSet) || (si == null && gameClosed));
      if (newGame) {
        // 上一局如果没打完（提前结束 / 数据缺失），按当时领先者记局
        if (!gameClosed) {
          if (a > b) ga++; else if (b > a) gb++;
        }
        const lastGameWinner = a > b ? 0 : b > a ? 1 : prevWinner;
        game++;
        a = 0; b = 0;
        gameClosed = false;
        if (rules.sport === 'tabletennis') gameFirstServer = lastGameWinner == null ? 1 - gameFirstServer : 1 - lastGameWinner;
      }
      lastSet = si;

      let srv;
      let srvRecorded = false;
      if (ev.srv === 0 || ev.srv === 1) { srv = ev.srv; srvRecorded = true; anyRecordedSrv = true; }
      else if (rules.sport === 'tabletennis') {
        const tot = a + b;
        const deuce = a >= rules.ptDeuce && b >= rules.ptDeuce;
        srv = deuce ? (gameFirstServer + tot) % 2 : (gameFirstServer + Math.floor(tot / 2)) % 2;
      } else {
        // 羽毛球：赢球方发下一球；新一局由上一局胜方（= 上一球赢家）先发
        srv = prevWinner == null ? first.srv : prevWinner;
      }
      if (i === 0 && rules.sport !== 'tabletennis' && !srvRecorded) srv = first.srv;
      if (rules.sport === 'tabletennis' && i === 0 && srvRecorded) gameFirstServer = srv;

      const before = { a, b, ga, gb };
      if (ev.p === 0) a++; else b++;
      const w = gameWinner(a, b, rules);
      const rally = {
        i,
        p: ev.p,
        game,
        a: before.a, b: before.b,
        a2: a, b2: b,
        ga: before.ga, gb: before.gb,
        srv,
        srvRecorded,
        endsGame: w !== -1,
        elapsedMs: Number(ev.elapsedMs) || 0,
        pointMs: Number(ev.pointMs) || 0,
        t: Number(ev.t) || 0,
      };
      rallies.push(rally);
      if (w !== -1) {
        if (w === 0) ga++; else gb++;
        gameClosed = true;
      }
      prevWinner = ev.p;
    });

    return { rallies, serveAssumed: first.assumed && !anyRecordedSrv, serveInferred: !anyRecordedSrv };
  }

  // ────────────────────────────────────────
  // 单场分析
  // ────────────────────────────────────────
  /**
   * @param {object} record  历史记录（手机 saveMatch 或手表回传）
   * @returns {object|null}  非羽毛球 / 乒乓球、或少于 3 球时返回 null
   */
  function analyzeRally(record) {
    if (!record || !RALLY_SPORTS.includes(record.sport || 'badminton')) return null;
    const rules = resolveRules(record);
    const { rallies, serveAssumed, serveInferred } = rebuildRallies(record, rules);
    if (rallies.length < 3) return null;

    const neutral = makeModel(rules, 0.5);
    const N = rallies.length;

    // ── 胜率 / 杠杆 / 局点 ──
    rallies.forEach(r => {
      const st = { ga: r.ga, gb: r.gb, a: r.a, b: r.b };
      const ifA = advance(st, 0, rules);
      const ifB = advance(st, 1, rules);
      r.wpBefore = neutral.match(st.ga, st.gb, st.a, st.b);
      r.wpIfA = neutral.match(ifA.ga, ifA.gb, ifA.a, ifA.b);
      r.wpIfB = neutral.match(ifB.ga, ifB.gb, ifB.a, ifB.b);
      r.wpAfter = r.p === 0 ? r.wpIfA : r.wpIfB;
      r.leverage = r.wpIfA - r.wpIfB;
      // 局点：赢了这一球就拿下本局；赛点：拿下本局即拿下整场
      r.gamePointFor = ifA.gameOver ? 0 : ifB.gameOver ? 1 : null;
      r.matchPointFor = null;
      if (ifA.gameOver && ifA.ga >= rules.setWin) r.matchPointFor = 0;
      if (ifB.gameOver && ifB.gb >= rules.setWin) r.matchPointFor = r.matchPointFor === 0 ? 0 : 1;
      r.deuce = r.a >= rules.ptWin - 1 && r.b >= rules.ptWin - 1;
    });

    // ── 合计 ──
    const points = [0, 0];
    const served = [0, 0], servedWon = [0, 0];
    const gp = [{ chances: 0, won: 0 }, { chances: 0, won: 0 }];
    const mp = [{ chances: 0, won: 0 }, { chances: 0, won: 0 }];
    const deucePts = [0, 0];
    let deuceRallies = 0;
    const wpa = [0, 0];
    rallies.forEach(r => {
      points[r.p]++;
      served[r.srv]++;
      if (r.p === r.srv) servedWon[r.srv]++;
      if (r.gamePointFor != null) {
        gp[r.gamePointFor].chances++;
        if (r.p === r.gamePointFor) gp[r.gamePointFor].won++;
      }
      if (r.matchPointFor != null) {
        mp[r.matchPointFor].chances++;
        if (r.p === r.matchPointFor) mp[r.matchPointFor].won++;
      }
      if (r.deuce) { deuceRallies++; deucePts[r.p]++; }
      if (r.p === 0) wpa[0] += r.wpAfter - r.wpBefore;
      else wpa[1] += r.wpBefore - r.wpAfter;
    });

    const receive = [served[1], served[0]];
    const receiveWon = [served[1] - servedWon[1], served[0] - servedWon[0]];
    const serveRate = [ratio(servedWon[0], served[0]), ratio(servedWon[1], served[1])];
    const receiveRate = [ratio(receiveWon[0], receive[0]), ratio(receiveWon[1], receive[1])];
    // 统治力 DR（Dominance Ratio）：接发得分率 ÷ 发球失分率。>1 说明比对手更会“抢分”
    const dr = [0, 1].map(k => {
      const rr = receiveRate[k];
      const lost = served[k] ? (served[k] - servedWon[k]) / served[k] : null;
      return rr != null && lost ? rr / lost : null;
    });

    // ── 高压分：杠杆排在本场前 25% 的球 ──
    const levs = rallies.map(r => r.leverage);
    const levCut = Math.max(quantile(levs, 0.75) || 0, 1e-9);
    const pressure = rallies.filter(r => r.leverage >= levCut);
    const pressureWon = [pressure.filter(r => r.p === 0).length, pressure.filter(r => r.p === 1).length];

    // ── 连续得分 ──
    const maxRun = [0, 0], runs3 = [0, 0], runs5 = [0, 0];
    const runList = [];
    let cur = null;
    const closeRun = () => {
      if (!cur) return;
      maxRun[cur.p] = Math.max(maxRun[cur.p], cur.n);
      if (cur.n >= 3) { runs3[cur.p]++; runList.push(cur); }
      if (cur.n >= 5) runs5[cur.p]++;
    };
    rallies.forEach(r => {
      if (cur && cur.p === r.p) cur.n++;
      else { closeRun(); cur = { p: r.p, n: 1, startIdx: r.i, game: r.game, fromA: r.a, fromB: r.b, elapsedMs: r.elapsedMs }; }
    });
    closeRun();
    runList.sort((x, y) => y.n - x.n);

    // ── 分局 ──
    const games = [];
    rallies.forEach(r => {
      let g = games[r.game - 1];
      if (!g) {
        g = games[r.game - 1] = {
          index: r.game, rallies: [], leadChanges: 0, ties: 0, maxLead: [0, 0],
          deficit: [0, 0], intervalBy: null, intervalScore: null, gamePoints: [0, 0],
          deuce: false, startMs: r.elapsedMs - r.pointMs, endMs: r.elapsedMs,
        };
      }
      g.rallies.push(r);
      g.endMs = r.elapsedMs;
      if (r.gamePointFor != null) g.gamePoints[r.gamePointFor]++;
      if (r.deuce) g.deuce = true;
      const diff = r.a2 - r.b2;
      if (diff > 0) g.maxLead[0] = Math.max(g.maxLead[0], diff);
      if (diff < 0) g.maxLead[1] = Math.max(g.maxLead[1], -diff);
      if (diff === 0) g.ties++;
      const prevDiff = r.a - r.b;
      if (g._lastLeader == null && prevDiff !== 0) g._lastLeader = prevDiff > 0 ? 0 : 1;
      if (diff !== 0) {
        const leader = diff > 0 ? 0 : 1;
        if (g._lastLeader != null && leader !== g._lastLeader) g.leadChanges++;
        g._lastLeader = leader;
      }
      if (g.intervalBy == null && (r.a2 >= rules.interval || r.b2 >= rules.interval)) {
        g.intervalBy = r.a2 >= rules.interval ? 0 : 1;
        g.intervalScore = [r.a2, r.b2];
      }
    });
    games.forEach(g => {
      delete g._lastLeader;
      const last = g.rallies[g.rallies.length - 1];
      g.score = [last.a2, last.b2];
      g.finished = last.endsGame;
      g.winner = g.score[0] > g.score[1] ? 0 : g.score[1] > g.score[0] ? 1 : null;
      // 胜方在本局里最多落后几分（逆转幅度）
      if (g.winner != null) {
        let worst = 0;
        g.rallies.forEach(r => {
          const behind = g.winner === 0 ? r.b2 - r.a2 : r.a2 - r.b2;
          if (behind > worst) worst = behind;
        });
        g.comeback = worst;
      } else g.comeback = 0;
      g.durationMs = Math.max(0, g.endMs - Math.max(0, g.startMs));
      const paceMs = g.rallies.slice(1).map(r => r.pointMs).filter(v => v > 500 && v < 180000);
      g.paceMedianMs = median(paceMs);
      g.pointsWon = [g.rallies.filter(r => r.p === 0).length, g.rallies.filter(r => r.p === 1).length];
    });

    const deuceGames = games.filter(g => g.deuce && g.winner != null);
    const intervalGames = games.filter(g => g.intervalBy != null && g.winner != null);

    // ── 节奏：剔除每局第一球（含局间休息）和 3 分钟以上的暂停 ──
    const paceAll = [];
    rallies.forEach((r, idx) => {
      if (idx === 0 || r.a + r.b === 0) return;
      if (r.pointMs > 500 && r.pointMs < 180000) paceAll.push(r.pointMs);
    });
    const halfPace = Math.floor(paceAll.length / 2);
    const pace = paceAll.length >= 3 ? {
      medianMs: median(paceAll),
      p25Ms: quantile(paceAll, 0.25),
      p75Ms: quantile(paceAll, 0.75),
      firstHalfMs: median(paceAll.slice(0, halfPace)),
      secondHalfMs: median(paceAll.slice(halfPace)),
      samples: paceAll.length,
    } : null;

    // ── 势头：指数加权（约 4 球半衰期），+1 = A 势头，−1 = B 势头 ──
    const alpha = 0.16;
    let m = 0;
    const momentum = rallies.map(r => (m = m * (1 - alpha) + alpha * (r.p === 0 ? 1 : -1)));

    // ── 关键球：杠杆最高的 3 球 ──
    const keyRallies = [...rallies]
      .sort((x, y) => y.leverage - x.leverage)
      .slice(0, 3)
      .map(r => ({ ...r }));

    // ── 实力推算：按本场每球胜率，用同一模型推算整场胜率（含 95% 区间）──
    const share = points[0] / N;
    const ci = wilson(points[0], N);
    const implied = {
      share,
      ci,
      matchProb: makeModel(rules, clampP(share)).match(0, 0, 0, 0),
      matchProbLo: ci ? makeModel(rules, clampP(ci[0])).match(0, 0, 0, 0) : null,
      matchProbHi: ci ? makeModel(rules, clampP(ci[1])).match(0, 0, 0, 0) : null,
    };

    const winner = Number.isInteger(record.winner) ? record.winner : (games.length
      ? (games.filter(g => g.winner === 0).length > games.filter(g => g.winner === 1).length ? 0 : 1) : null);

    return {
      sport: rules.sport,
      rules,
      rallies,
      games,
      winner,
      serveAssumed,
      serveInferred,
      totals: {
        rallies: N,
        points,
        share,
        ci,
        served, servedWon, serveRate,
        receive, receiveWon, receiveRate,
        dr,
        gamePoints: gp,
        matchPoints: mp,
        // 挽救对方局点 = 对方局点机会 − 对方兑现
        gamePointsSaved: [gp[1].chances - gp[1].won, gp[0].chances - gp[0].won],
        deuce: { rallies: deuceRallies, points: deucePts, games: deuceGames.length,
          gamesWon: [deuceGames.filter(g => g.winner === 0).length, deuceGames.filter(g => g.winner === 1).length] },
        pressure: { rallies: pressure.length, won: pressureWon, threshold: levCut },
        streak: { max: maxRun, runs3, runs5, top: runList.slice(0, 5) },
        interval: {
          games: intervalGames.length,
          ledAndWon: [0, 1].map(k => intervalGames.filter(g => g.intervalBy === k && g.winner === k).length),
          led: [0, 1].map(k => intervalGames.filter(g => g.intervalBy === k).length),
        },
        leadChanges: games.reduce((s, g) => s + g.leadChanges, 0),
        ties: games.reduce((s, g) => s + g.ties, 0),
        comeback: Math.max(0, ...games.filter(g => g.winner === winner).map(g => g.comeback)),
        wpa,
      },
      pace,
      momentum,
      keyRallies,
      implied,
    };
  }
  function clampP(p) { return Math.min(0.995, Math.max(0.005, p)); }

  // ────────────────────────────────────────
  // 比赛进行中的局面提示（局点 / 赛点 / 平分 / 间歇）
  // ────────────────────────────────────────
  /**
   * @param {[number,number]} pts   本局比分
   * @param {[number,number]} sets  已赢局数
   * @param {object} rules          { ptWin, ptMax, setWin, sport }
   * @returns {{ gamePoint: 0|1|null, matchPoint: 0|1|null, deuce: boolean, decider: boolean }}
   */
  function pointSituation(pts, sets, rules) {
    const r = { ptWin: rules.ptWin, ptMax: rules.ptMax == null ? null : rules.ptMax };
    const [a, b] = pts;
    const out = { gamePoint: null, matchPoint: null, deuce: false, decider: false };
    if (gameWinner(a + 1, b, r) === 0) out.gamePoint = 0;
    else if (gameWinner(a, b + 1, r) === 1) out.gamePoint = 1;
    if (out.gamePoint != null && rules.setWin && sets[out.gamePoint] + 1 >= rules.setWin) out.matchPoint = out.gamePoint;
    out.deuce = a >= r.ptWin - 1 && b >= r.ptWin - 1 && a === b;
    out.decider = !!rules.setWin && sets[0] === rules.setWin - 1 && sets[1] === rules.setWin - 1;
    return out;
  }

  // ────────────────────────────────────────
  // 跨场：个人技术统计 + Elo 等级分
  // ────────────────────────────────────────
  /** 汇总某人在多场羽毛球 / 乒乓球里的技术数据 */
  function playerProfile(records, name, sport) {
    const agg = {
      matches: 0, wins: 0, rallies: 0, points: 0,
      served: 0, servedWon: 0, receive: 0, receiveWon: 0,
      gpChances: 0, gpWon: 0, deuceGames: 0, deuceWon: 0,
      pressure: 0, pressureWon: 0, maxRun: 0,
    };
    (records || []).forEach(rec => {
      if (sport && rec.sport !== sport) return;
      const idx = (rec.names || []).indexOf(name);
      if (idx < 0) return;
      const an = analyzeRally(rec);
      if (!an) return;
      const t = an.totals;
      agg.matches++;
      if (an.winner === idx) agg.wins++;
      agg.rallies += t.rallies;
      agg.points += t.points[idx];
      agg.served += t.served[idx];
      agg.servedWon += t.servedWon[idx];
      agg.receive += t.receive[idx];
      agg.receiveWon += t.receiveWon[idx];
      agg.gpChances += t.gamePoints[idx].chances;
      agg.gpWon += t.gamePoints[idx].won;
      agg.deuceGames += t.deuce.games;
      agg.deuceWon += t.deuce.gamesWon[idx];
      agg.pressure += t.pressure.rallies;
      agg.pressureWon += t.pressure.won[idx];
      agg.maxRun = Math.max(agg.maxRun, t.streak.max[idx]);
    });
    if (!agg.matches) return null;
    return {
      ...agg,
      pointRate: ratio(agg.points, agg.rallies),
      pointCI: wilson(agg.points, agg.rallies),
      serveRate: ratio(agg.servedWon, agg.served),
      receiveRate: ratio(agg.receiveWon, agg.receive),
      gpRate: ratio(agg.gpWon, agg.gpChances),
      deuceRate: ratio(agg.deuceWon, agg.deuceGames),
      pressureRate: ratio(agg.pressureWon, agg.pressure),
      winRate: ratio(agg.wins, agg.matches),
    };
  }

  /**
   * Elo 等级分：按时间顺序逐场更新，初始 1500，K = 32；
   * 前 5 场 K 翻倍让新人更快到位。按运动分开算。
   */
  function computeElo(records, sport) {
    const list = (records || [])
      .filter(r => r && (!sport || r.sport === sport) && Number.isInteger(r.winner) && Array.isArray(r.names) && r.names.length >= 2)
      .sort((x, y) => (x.date || 0) - (y.date || 0));
    const table = new Map();
    const get = n => {
      if (!table.has(n)) table.set(n, { name: n, rating: 1500, matches: 0, wins: 0, peak: 1500 });
      return table.get(n);
    };
    list.forEach(r => {
      const [n0, n1] = r.names;
      if (!n0 || !n1 || n0 === n1) return;
      const A = get(n0), B = get(n1);
      const ea = 1 / (1 + Math.pow(10, (B.rating - A.rating) / 400));
      const sa = r.winner === 0 ? 1 : 0;
      const kA = A.matches < 5 ? 64 : 32;
      const kB = B.matches < 5 ? 64 : 32;
      A.rating += kA * (sa - ea);
      B.rating += kB * ((1 - sa) - (1 - ea));
      A.matches++; B.matches++;
      if (sa) A.wins++; else B.wins++;
      A.peak = Math.max(A.peak, A.rating);
      B.peak = Math.max(B.peak, B.rating);
    });
    return [...table.values()]
      .map(p => ({ ...p, rating: Math.round(p.rating), peak: Math.round(p.peak) }))
      .sort((x, y) => y.rating - x.rating);
  }

  /**
   * 把事件统一成“cumA/cumB = 全场累计分，ga/gb = 本局分”。
   * 手表回传的 cumA/cumB 是本局分，直接拿去画全场走势会每局归零，这里修正。
   * 篮球 / 网球只修 cumA/cumB。返回新数组，不改原对象。
   */
  function normalizeEvents(record) {
    const evs = record && Array.isArray(record.events) ? record.events : [];
    let ca = 0, cb = 0, ga = 0, gb = 0, lastSet = null;
    const rally = RALLY_SPORTS.includes(record && record.sport);
    return evs.map(ev => {
      if (!ev || (ev.p !== 0 && ev.p !== 1)) return ev;
      const d = rally ? 1 : (Number(ev.delta) > 0 ? Number(ev.delta) : 1);
      if (lastSet != null && ev.setIndex !== lastSet) { ga = 0; gb = 0; }
      lastSet = ev.setIndex;
      if (ev.p === 0) { ca += d; ga += d; } else { cb += d; gb += d; }
      return rally ? { ...ev, cumA: ca, cumB: cb, ga, gb } : { ...ev, cumA: ca, cumB: cb };
    });
  }

  return {
    RALLY_SPORTS,
    resolveRules,
    gameWinner,
    makeModel,
    rebuildRallies,
    analyzeRally,
    pointSituation,
    playerProfile,
    computeElo,
    normalizeEvents,
    wilson,
    median,
    quantile,
  };
});
