// TanbonoTa バランス確認用シミュレーション（公開しない）
// ゲームのページで読み込んで使う：
//   await import('/_work/balance-sim.js?v=1') のかわりに fetch して eval する（ゲームの関数・変数をそのまま使うため）
// 1手の流れは index.html の place() と同じ（演出なし）。敵の数字は P で差し替えて試せる。
(() => {
  // 何も渡さなければ index.html の今の数字（関数）をそのまま使う
  const P0 = {
    monHp: s => monsterHp(s), monAtk: s => monsterAtk(s), monLvl: s => monsterLvl(s),
    cap: s => monsterCap(s), rate: s => spawnRate(s), hard: s => hardRate(s),
    bossEvery: BOSS_EVERY, bossHp: s => bossHp(s), bossAtk: s => bossAtk(s), drain: BOSS_DEF_DRAIN,
  };

  function spawn(P) {
    const pick = cands => (Math.random() < P.hard(clears) ? cands.reduce((a, b) => (b.hard > a.hard ? b : a)) : cands[rnd(cands.length)]);
    if (killsToBoss >= P.bossEvery && !bossOnBoard()) {
      const bc = bossCandidates();
      if (bc.length) {
        const p = pick(bc);
        const b = { m: 1, boss: true, d: 0, hp: P.bossHp(clears), atk: P.bossAtk(clears), lvl: 1, born: T.turn };
        for (const [r, c] of monCells(b, p.r, p.c)) grid[r][c] = b;
        killsToBoss = 0; T.bosses++;
        return;
      }
    }
    if (monsters().filter(o => !o.m.boss).length >= P.cap(clears)) return;
    if (Math.random() >= P.rate(clears)) return;
    const cands = spawnCandidates();
    if (!cands.length) return;
    const p = pick(cands);
    grid[p.r][p.c] = { m: 1, hp: P.monHp(clears), atk: P.monAtk(clears), lvl: 1, born: T.turn };
  }

  function hit(m, dmg) {
    const pos = monPos(m); if (!pos) return;
    m.hp -= dmg;
    if (m.hp <= 0) {
      for (const [a, b] of monCells(m, pos[0], pos[1])) grid[a][b] = null;
      if (m.boss) { score += BOSS_SCORE; T.bossKills++; T.bossLife.push(T.turn - m.born); floorNo++; T.floorTurn[floorNo] = T.turn; }
      else { killsToBoss++; score++; T.kills++; }
    }
  }

  // place() と同じ順番
  function simPlace(i, r0, c0, P) {
    const p = pieces[i];
    for (const [r, c] of p.cells) grid[r0 + r][c0 + c] = p.type;
    pieces[i] = randPiece();
    const cl = findClears(grid);
    const combo = comboOf(cl);
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (inClears(cl, r, c) && !isMon(grid[r][c])) grid[r][c] = null;
    if (cl.rows.length || cl.cols.length) {
      const touched = new Map();
      for (const o of monsters()) if (monLines(cl, o.m, o.r, o.c)) touched.set(o.m, monLines(cl, o.m, o.r, o.c) * player.atk * combo);
      for (const [m, d] of touched) hit(m, d);
      player.atk += cl.cols.length; player.def += cl.rows.length;
    }
    if (cl.areas.length) {
      const hits = monsters().filter(o => cl.areas.includes(areaOf(o.r, o.c))).map(o => o.m);
      for (const m of hits) hit(m, 2 * player.atk * combo);
      player.maxHp += cl.areas.length; player.hp = player.maxHp;
    }
    clears += cl.rows.length + cl.cols.length + cl.areas.length;
    const att = monsters();
    let taken = 0;
    for (const o of att) taken += Math.max(0, o.m.atk - player.def);
    player.hp -= taken; T.taken += taken;
    const bossOn = att.some(o => o.m.boss);
    if (bossOn) T.takenBoss += taken; else T.takenNormal += taken;
    if (bossOn) T.bossTurns++;
    T.heals += cl.areas.length;
    if (taken === 0 && att.length) T.blocks++;
    if (player.def > 0 && att.some(o => o.m.boss)) player.def = Math.max(0, player.def - P.drain);
    if (player.hp > 0) spawn(P);
  }

  // ---- ボット：1手先まで読む。エリアの入れ替えも1回だけ試す ----
  function holes(g) {
    let h = 0;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      if (g[r][c]) continue;
      let blocked = 0;
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= N || cc >= N || g[rr][cc]) blocked++;
      }
      if (blocked === 4) h++;
    }
    return h;
  }
  function evaluate(g, p, r0, c0) {
    const t = g.map(row => row.slice());
    for (const [r, c] of p.cells) t[r0 + r][c0 + c] = p.type;
    const cl = findClears(t);
    let v = 0;
    const save = grid; grid = t;
    for (const o of monsters()) {
      const d = damageOf(cl, o.m, o.r, o.c);
      if (!d) continue;
      if (d >= o.m.hp) v += o.m.boss ? 600 : 120; else v += d * (o.m.boss ? 4 : 8);
    }
    grid = save;
    const lowHp = player.hp < player.maxHp * .5;
    v += cl.cols.length * 14 + cl.rows.length * 12 + cl.areas.length * (16 + (lowHp ? (player.maxHp - player.hp) * 3 : 0));
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (inClears(cl, r, c) && !isMon(t[r][c])) t[r][c] = null;
    let filled = 0; for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (t[r][c]) filled++;
    v -= holes(t) * 10 + filled * 1.2;
    return v;
  }
  function bestMove() {
    let best = null;
    const pairs = [[-1, -1]];
    for (let a = 0; a < NA; a++) for (let b = a + 1; b < NA; b++) pairs.push([a, b]);
    for (const [a, b] of pairs) {
      if (a >= 0) swapAreas(a, b);
      for (let i = 0; i < 3; i++) for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        if (!fits(pieces[i], r, c)) continue;
        const v = evaluate(grid, pieces[i], r, c) + Math.random() * .5;
        if (!best || v > best.v) best = { v, a, b, i, r, c };
      }
      if (a >= 0) swapAreas(a, b);
    }
    return best;
  }

  let T;
  async function runGame(m, P, maxTurns) {
    setMode(m);
    grid = Array.from({ length: N }, () => Array(N).fill(null));
    pieces = [randPiece(), randPiece(), randPiece()];
    score = 0; killsToBoss = 0; bossCount = 0; clears = 0; floorNo = 1; floorUp = false;
    player = { hp: PLAYER_START.hp, maxHp: PLAYER_START.hp, atk: PLAYER_START.atk, def: PLAYER_START.def };
    T = { floorTurn: { 1: 0 }, takenBoss: 0, takenNormal: 0, bossTurns: 0, heals: 0, turn: 0, kills: 0, bosses: 0, bossKills: 0, bossLife: [], taken: 0, blocks: 0, snaps: {}, end: 'cap', maxMons: 0 };
    while (T.turn < maxTurns) {
      const mv = bestMove();
      if (!mv) { T.end = 'stuck'; break; }
      if (mv.a >= 0) swapAreas(mv.a, mv.b);
      T.turn++;
      simPlace(mv.i, mv.r, mv.c, P);
      const ms = monsters();
      T.maxMons = Math.max(T.maxMons, ms.length);
      if ([10, 25, 50, 100, 200, 300].includes(T.turn)) T.snaps[T.turn] = {
        clears, score, atk: player.atk, def: player.def, hp: player.hp, maxHp: player.maxHp, mons: ms.length,
        monAtk: ms.length ? Math.max(...ms.map(o => o.m.atk)) : 0, boss: ms.some(o => o.m.boss) };
      if (player.hp <= 0) { T.end = 'hp'; break; }
      if (!anyMoveLeft()) { T.end = 'stuck'; break; }
      if (T.turn % 10 === 0) await new Promise(r => setTimeout(r, 0));
    }
    return { mode: m, turns: T.turn, score, clears, kills: T.kills, bosses: T.bosses, bossKills: T.bossKills, bossLife: T.bossLife,
      floor: floorNo, floorTurn: T.floorTurn, atk: player.atk, def: player.def, maxHp: player.maxHp, taken: T.taken, takenBoss: T.takenBoss, takenNormal: T.takenNormal, bossTurns: T.bossTurns, heals: T.heals, blocks: T.blocks, end: T.end, maxMons: T.maxMons, snaps: T.snaps };
  }

  const avg = a => a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : 0;
  const med = a => { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
  function summarize(rs) {
    const ends = {}; for (const r of rs) ends[r.end] = (ends[r.end] || 0) + 1;
    const snap = {};
    for (const t of [10, 25, 50, 100, 200, 300]) {
      const ss = rs.map(r => r.snaps[t]).filter(Boolean);
      if (ss.length) snap[t] = { n: ss.length, clears: avg(ss.map(s => s.clears)), score: avg(ss.map(s => s.score)), atk: avg(ss.map(s => s.atk)),
        def: avg(ss.map(s => s.def)), maxHp: avg(ss.map(s => s.maxHp)), hp: avg(ss.map(s => s.hp)), mons: avg(ss.map(s => s.mons)),
        monAtk: avg(ss.map(s => s.monAtk)), bossOn: avg(ss.map(s => s.boss ? 1 : 0)) };
    }
    return { games: rs.length, turnsMed: med(rs.map(r => r.turns)), turnsAvg: avg(rs.map(r => r.turns)), scoreMed: med(rs.map(r => r.score)),
      scoreAvg: avg(rs.map(r => r.score)), kills: avg(rs.map(r => r.kills)), bosses: avg(rs.map(r => r.bosses)), bossKills: avg(rs.map(r => r.bossKills)),
      bossLife: avg(rs.flatMap(r => r.bossLife)), firstBossTurn: null, blocksPerTurn: +(rs.reduce((x, r) => x + r.blocks, 0) / rs.reduce((x, r) => x + r.turns, 0)).toFixed(2),
      takenPerTurn: +(rs.reduce((x, r) => x + r.taken, 0) / rs.reduce((x, r) => x + r.turns, 0)).toFixed(2), ends,
      bossDmgShare: +(rs.reduce((x, r) => x + r.takenBoss, 0) / Math.max(1, rs.reduce((x, r) => x + r.taken, 0))).toFixed(2),
      bossTurnShare: +(rs.reduce((x, r) => x + r.bossTurns, 0) / rs.reduce((x, r) => x + r.turns, 0)).toFixed(2),
      healsPerGame: avg(rs.map(r => r.heals)), clearsAvg: avg(rs.map(r => r.clears)), maxMons: avg(rs.map(r => r.maxMons)), snap };
  }

  // 階ごと：その階に着いた人のうち何%がその階で終わったか、その階に何手いたか
  function floorStats(rs) {
    const out = {};
    for (let f = 1; f <= 10; f++) {
      const reached = rs.filter(r => r.floor >= f);
      if (!reached.length) break;
      const died = reached.filter(r => r.floor === f && r.end !== 'cap');
      const stay = reached.filter(r => r.floor > f).map(r => r.floorTurn[f + 1] - r.floorTurn[f]);
      out[f] = { reach: Math.round(100 * reached.length / rs.length) + '%', die: Math.round(100 * died.length / reached.length) + '%', turns: avg(stay) };
    }
    return out;
  }
  window.SIM = {
    floorStats,
    _best: bestMove,   // 実際のゲームでボットに打たせるとき用
    P0,
    async run(m, n, P = P0, maxTurns = 300) {
      const keepSave = window.save; window.save = () => {};
      const rs = [];
      for (let k = 0; k < n; k++) rs.push(await runGame(m, P, maxTurns));
      window.save = keepSave;
      gameEnded = true;   // 終わったあとにページを閉じても、シミュレーションの盤が保存されないように
      return { sum: summarize(rs), rs };
    },
  };
})();
