// 博物館大盜 v1.3：單人模式的電腦玩家
// 電腦只拿到「跟真人同一個位置看得到的畫面」（伺服器過濾後的 snapshot），不會偷看全地圖。
// 難度三級：簡單／普通／困難，差在反應快慢、移動速度、會不會用道具和門禁強光、記不記得剛看到的人。

export const DIFFS = {
  easy: { id: 'easy', label: '簡單', hide: 0, think: 0.45, speed: 0.7, flee: 2.0, mem: 1.5, itemP: 0.03, skillP: 0.25, tools: 0, noise: 0.4, rescue: 0.35, predict: 0, treasure: 0.2, sabotage: 0 },
  normal: { id: 'normal', label: '普通', hide: 1, think: 0.25, speed: 0.84, flee: 4.0, mem: 3, itemP: 0.08, skillP: 0.55, tools: 0.5, noise: 0.15, rescue: 0.8, predict: 0.2, treasure: 0.5, sabotage: 0.15 },
  hard: { id: 'hard', label: '困難', hide: 1, think: 0.12, speed: 0.96, flee: 5.5, mem: 5, itemP: 0.15, skillP: 0.9, tools: 1, noise: 0.04, rescue: 1, predict: 0.5, treasure: 0.8, sabotage: 0.35 },
};
import { lineOfSight } from '../public/shared/physics.js';
export const pickDifficulty = () => Object.values(DIFFS)[Math.floor(Math.random() * 3)];

const SOLID = new Set(['1', '2', '3', '4', '5']);
const K = (w, x, y) => y * w + x;

// 格子地圖上找路（4 方向），avoid 是要繞開的格子（守衛附近、上鎖的門）
function findPath(st, sx, sy, gx, gy, avoid) {
  const w = st.w, h = st.h, tiles = st.tiles;
  const solid = (x, y) => x < 0 || y < 0 || x >= w || y >= h || SOLID.has(tiles[K(w, x, y)]);
  const prev = new Map([[K(w, sx, sy), -1]]);
  let fr = [[sx, sy]];
  let steps = 0;
  while (fr.length && steps++ < 400) {
    const nx = [];
    for (const [x, y] of fr) {
      if (x === gx && y === gy) {
        const out = []; let c = K(w, x, y);
        while (c !== -1) { out.unshift([c % w, Math.floor(c / w)]); c = prev.get(c); }
        return out;
      }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = x + dx, b = y + dy, k = K(w, a, b);
        if (solid(a, b) || prev.has(k)) continue;
        if (avoid && avoid.has(k) && !(a === gx && b === gy)) continue;
        prev.set(k, K(w, x, y)); nx.push([a, b]);
      }
    }
    fr = nx;
  }
  return null;
}
const walkable = (st, x, y) => x >= 0 && y >= 0 && x < st.w && y < st.h && !SOLID.has(st.tiles[K(st.w, x, y)]);
const besideTile = (st, x, y, me) => {
  let best = [x, y], bd = Infinity;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (!walkable(st, x + dx, y + dy)) continue;
    const d = Math.hypot(x + dx + 0.5 - me.x, y + dy + 0.5 - me.y);
    if (d < bd) { bd = d; best = [x + dx, y + dy]; }
  }
  return best;
};
const tileOf = (st, x, y) => [Math.min(st.w - 2, Math.max(1, Math.floor(x))), Math.min(st.h - 2, Math.max(1, Math.floor(y)))];

export class Bot {
  constructor(id, diff) {
    this.id = id; this.d = diff;
    this.st = null; this.sn = null;
    this.acc = Math.random() * diff.think;
    this.mem = {};
  }

  onEvent(ev, data) {
    if (ev === 'roundStart') {
      this.st = data; this.mem = {}; this.camCells = null;
      this.mapView = { w: data.w, h: data.h, tiles: Array.from(data.tiles, Number), lockedTiles: new Set() };
    }
    else if (ev === 's') this.sn = data;
  }

  // 每個伺服器 tick 呼叫；到了反應時間才重新決定
  update(dt, round) {
    if (!this.st || !this.sn) return;
    this.acc += dt;
    if (this.acc < this.d.think) return;
    const el = this.acc; this.acc = 0;
    const o = this.decide(el);
    const send = (ev, data) => round.input(this.id, ev, data);
    send('in', { x: o.mx, y: o.my });
    if (o.act !== this.lastAct) { send('act', { on: o.act }); this.lastAct = o.act; }
    if (o.item !== undefined) send('item', { slot: o.item });
    if (o.skill) send('skill', {});
    if (o.light !== undefined) send('light', { room: o.light });
    if (o.lock !== undefined) send('lock', { door: o.lock });
  }

  avoidSet(points, r) {
    const st = this.st, s = new Set();
    for (const [px, py] of points) {
      const fx = Math.floor(px), fy = Math.floor(py);
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) s.add(K(st.w, fx + dx, fy + dy));
    }
    if (this.team === 'thief') {
      // 上鎖的門（大盜過不去）
      this.st.doors.forEach((d, i) => { if (this.sn.doors[i] > 0) for (const [x, y] of d.tiles) s.add(K(st.w, x, y)); });
      // 困難：繞開監視器會掃到的範圍
      if (this.d.hide && this.d.speed >= 0.95) {
        if (!this.camCells) {
          this.camCells = new Set();
          for (const c of st.cams) for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
            const x = Math.floor(c.x) + dx, y = Math.floor(c.y) + dy, r = Math.hypot(x + 0.5 - c.x, y + 0.5 - c.y);
            if (r > c.range * 0.85 || r < 0.5) continue;
            let da = Math.atan2(y + 0.5 - c.y, x + 0.5 - c.x) - c.base; da = Math.atan2(Math.sin(da), Math.cos(da));
            if (Math.abs(da) <= c.sweep + c.half * 0.6 && lineOfSight(this.mapView, c.x, c.y, x + 0.5, y + 0.5)) this.camCells.add(K(st.w, x, y));
          }
        }
        for (const k of this.camCells) s.add(k);
      }
      // 普通／困難：繞開看得到的壓力板和雷射
      if (this.d.hide) for (const sn of this.st.sensors) {
        if (sn.kind === 'plate') s.add(K(st.w, Math.floor(sn.x), Math.floor(sn.y)));
        if (sn.kind === 'laser') for (let k = -1; k <= 1; k++) s.add(K(st.w, Math.floor(sn.x) + (sn.dir === 'V' ? 0 : k), Math.floor(sn.y) + (sn.dir === 'V' ? k : 0)));
      }
    }
    return s;
  }

  steer(goal, avoid) {
    const st = this.st, me = this.sn.me, m = this.mem;
    const [sx, sy] = tileOf(st, me.x, me.y);
    const gk = goal[0] + ',' + goal[1];
    if (!m.path || m.pathGoal !== gk || m.pathAge > (avoid && m.danger ? 0.25 : 0.8)) {
      m.path = (avoid && findPath(st, sx, sy, goal[0], goal[1], avoid)) || findPath(st, sx, sy, goal[0], goal[1], null);
      m.pathGoal = gk; m.pathAge = 0;
    }
    const p = m.path;
    let nxt = goal;
    if (p) {
      let i = p.findIndex(([x, y]) => x === sx && y === sy);
      if (i < 0) i = 0;
      nxt = p[Math.min(p.length - 1, i + 1)];
    }
    return this.vec(nxt[0] + 0.5 - me.x, nxt[1] + 0.5 - me.y);
  }

  vec(x, y) {
    const m = Math.hypot(x, y) || 1;
    let a = Math.atan2(y, x) + (Math.random() - 0.5) * 2 * this.d.noise;
    return { mx: Math.cos(a) * this.d.speed, my: Math.sin(a) * this.d.speed };
  }

  // 從自己出發走 8 步內的格子裡，挑「守衛看不到＋離守衛遠＋近」的位置
  hideSpot(g, guards) {
    const st = this.st, me = this.sn.me, w = st.w;
    const [sx, sy] = tileOf(st, me.x, me.y);
    const danger = new Set();
    for (const gg of guards) { const gx = Math.floor(gg[2]), gy = Math.floor(gg[3]); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) danger.add(K(w, gx + dx, gy + dy)); }
    const gd = (x, y) => Math.min(...guards.map((gg) => Math.hypot(x - gg[2], y - gg[3])));
    const myD = gd(me.x, me.y);
    const seen = new Map([[K(w, sx, sy), 0]]);
    let fr = [[sx, sy]], best = null, bs = -1e9;
    for (let step = 1; step <= 8 && fr.length; step++) {
      const nx = [];
      for (const [x, y] of fr) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = x + dx, b = y + dy, k = K(w, a, b);
        if (!walkable(st, a, b) || seen.has(k) || danger.has(k)) continue;
        // 只往「離守衛越來越遠」的方向擴展，避免為了躲到牆後反而朝守衛走
        if (gd(a + 0.5, b + 0.5) < myD - 0.4) continue;
        seen.set(k, step); nx.push([a, b]);
        let sc = 0;
        for (const gg of guards) {
          const dd = Math.hypot(a + 0.5 - gg[2], b + 0.5 - gg[3]);
          sc += Math.min(dd, 9);
          if (!lineOfSight(this.mapView, gg[2], gg[3], a + 0.5, b + 0.5)) sc += 6;
        }
        sc -= step * 0.35;
        if (me.c) sc -= 0.25 * Math.min(...st.exits.map((e) => Math.hypot(e.x - a, e.y - b)));
        if (sc > bs) { bs = sc; best = [a, b]; }
      }
      fr = nx;
    }
    return best;
  }

  decide(el) {
    const st = this.st, sn = this.sn, me = sn.me, d = this.d, m = this.mem;
    const out = { act: false, mx: 0, my: 0 };
    if (!me || me.j) return out;
    this.team = st.role;
    m.pathAge = (m.pathAge || 0) + el;
    // 卡住偵測：想走卻 2 秒沒移動，就隨便換個鄰近目標
    if (m.lx !== undefined && Math.hypot(me.x - m.lx, me.y - m.ly) < 0.05 && m.moving) m.stuck = (m.stuck || 0) + el; else m.stuck = 0;
    m.lx = me.x; m.ly = me.y;
    const ents = sn.e || [];
    let mv = null, goal = null, avoid = null;
    const dist = (x, y) => Math.hypot(x - me.x, y - me.y);

    if (this.team === 'thief') {
      // 記住剛看到的守衛位置一小段時間（簡單 1.5 秒、普通 3 秒、困難 5 秒），轉角看不到也不會馬上忘記
      m.ghosts = m.ghosts || new Map();
      for (const g of m.ghosts.values()) g.age += el;
      for (const e of ents) if (e[8] === 'guard') m.ghosts.set(e[0], { e, age: 0 });
      for (const [k, g] of m.ghosts) if (g.age > d.mem) m.ghosts.delete(k);
      const guards = [...m.ghosts.values()].map((g) => g.e);
      const near = guards.map((g) => ({ g, d: dist(g[2], g[3]) })).sort((a, b) => a.d - b.d)[0];
      const gpts = guards.map((g) => [g[2], g[3]]);
      const danger = near && near.d < d.flee;
      m.danger = !!danger;
      avoid = this.avoidSet(gpts, danger || !d.hide ? 1 : 3);
      // 被感應器或監視器發現了（守衛知道位置）：還沒拿到文物就換一件別的目標，困難會先用技能或道具
      if (me.rev && !m.wasRev) {
        if (!me.c && Math.random() < d.hide * 0.8) m.target = null;
        if (me.cd <= 0 && Math.random() < d.skillP * 0.6) out.skill = true;
        else if (me.items.length && Math.random() < d.itemP * 3) out.item = 0;
      }
      m.wasRev = !!me.rev;
      if (near && near.d < d.flee + 1.2) {
        if (me.items.length && Math.random() < d.itemP * 4) out.item = 0;
        if (me.cd <= 0 && Math.random() < d.skillP * 0.5) out.skill = true;
      }
      const jailedMate = ents.some((e) => e[8] === 'thief' && (e[6] & 1));
      if (jailedMate && m.rescueRoll === undefined) m.rescueRoll = Math.random() < d.rescue;
      if (!jailedMate) m.rescueRoll = undefined;
      if (danger && d.hide) {
        // 普通／困難：找一個守衛看不到、離守衛遠、自己走得到的格子躲過去（每 0.3 秒重算一次）
        m.hideAge = (m.hideAge || 0) + el;
        if (!m.hide || m.hideAge > 0.3) { m.hide = this.hideSpot(near.g, guards); m.hideAge = 0; }
        if (m.hide) goal = m.hide;
      } else m.hide = null;
      if (danger && !goal) {
        // 逃跑：往遠離守衛、而且走得通的方向
        let best = null, bs = -1e9;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2, tx = me.x + Math.cos(a) * 1.2, ty = me.y + Math.sin(a) * 1.2;
          if (!walkable(st, Math.floor(tx), Math.floor(ty))) continue;
          const s = Math.hypot(tx - near.g[2], ty - near.g[3]) + (me.c ? -0.3 * Math.min(...st.exits.map((e) => Math.hypot(e.x - tx, e.y - ty))) / 10 : 0);
          if (s > bs) { bs = s; best = [tx, ty]; }
        }
        if (best) mv = this.vec(best[0] - me.x, best[1] - me.y);
      } else if (danger) {
        // 已經有躲藏目標
      } else if (me.c) {
        const ex = st.exits.slice().sort((a, b) => dist(a.x, a.y) - dist(b.x, b.y))[0];
        goal = tileOf(st, ex.x, ex.y);
      } else if (jailedMate && m.rescueRoll && dist(st.jail.doorX, st.jail.doorY) < 20) {
        goal = tileOf(st, st.jail.doorX, st.jail.doorY);
      } else {
        const tIdx = st.arts.findIndex((a) => a.id === m.target);
        if (!m.target || tIdx < 0 || sn.arts[tIdx] !== 0 || (m.targetAge = (m.targetAge || 0) + el) > 30) {
          const home = st.arts.filter((a, i) => sn.arts[i] === 0);
          home.sort((a, b) => (dist(a.x, a.y) - (a.treasure ? 8 * d.treasure : 0)) - (dist(b.x, b.y) - (b.treasure ? 8 * d.treasure : 0)));
          const pick = home[Math.random() < 0.75 ? 0 : Math.min(1, home.length - 1)];
          m.target = pick?.id; m.targetAge = 0;
        }
        const a = st.arts.find((x) => x.id === m.target);
        if (a) goal = besideTile(st, Math.floor(a.x), Math.floor(a.y), me);
      }
      if (!danger && me.hint && ['steal', 'rescue', 'unlock'].includes(me.hint)) out.act = true;
      if (!danger && me.hint === 'sabotage') { if (m.sabRoll === undefined) m.sabRoll = Math.random() < d.sabotage; if (m.sabRoll) out.act = true; } else if (me.hint !== 'sabotage') m.sabRoll = undefined;
      if (me.ia && !danger) out.act = true;
    } else {
      // 守衛：看到大盜就追；剛看到又不見了，往最後位置（困難會預判方向）追；有警報去警報點；不然巡邏文物
      const th = ents.filter((e) => e[8] === 'thief' && !(e[6] & 1)).map((e) => ({ e, d: dist(e[2], e[3]) })).sort((a, b) => a.d - b.d)[0];
      if (th) {
        const prev = m.seen;
        const vx = prev ? (th.e[2] - prev.x) / Math.max(0.1, m.seenAge || 0.1) : 0, vy = prev ? (th.e[3] - prev.y) / Math.max(0.1, m.seenAge || 0.1) : 0;
        m.seen = { x: th.e[2], y: th.e[3], vx, vy, id: th.e[0] }; m.seenAge = 0;
        if (th.d < 1.6) mv = this.vec(th.e[2] - me.x, th.e[3] - me.y);
        else goal = tileOf(st, th.e[2] + vx * d.predict, th.e[3] + vy * d.predict);
        if (th.d < 3.2 && me.cd <= 0 && Math.random() < d.skillP) out.skill = true;
        // 門禁：大盜跑向門口時把那扇門鎖起來
        if (d.tools && me.lockCd <= 0 && th.d > 2 && Math.random() < d.tools * 0.5) {
          let bi = -1, bd = 4;
          st.doors.forEach((dr, i) => { const dd = Math.hypot(dr.x - th.e[2], dr.y - th.e[3]); if (dd < bd && sn.doors[i] === 0) { bd = dd; bi = i; } });
          if (bi >= 0) out.lock = bi;
        }
      } else if (m.seen && (m.seenAge = (m.seenAge || 0) + el) < d.mem) {
        const s = m.seen, k = Math.min(2, m.seenAge) * d.predict;
        goal = tileOf(st, s.x + s.vx * k, s.y + s.vy * k);
      } else {
        m.seen = null;
        const al = (sn.al || [])[0];
        if (al) {
          goal = tileOf(st, al[0], al[1]);
          // 強光：警報響的展廳打強光，讓大盜現形
          if (d.tools && me.lightCd <= 0 && Math.random() < d.tools * 0.6) {
            const rm = st.rooms.find((r) => al[0] >= r.x0 && al[0] < r.x0 + 10 && al[1] >= r.y0 && al[1] < r.y0 + 10);
            if (rm) out.light = rm.id;
          }
        } else {
          // 巡邏：優先去還在展櫃裡、價值高的文物
          if (!m.patrol || (m.patrolAge = (m.patrolAge || 0) + el) > 8 || dist(m.patrol.x, m.patrol.y) < 1.8) {
            const home = st.arts.filter((a, i) => sn.arts[i] === 0);
            const pool = home.length ? home : st.arts;
            m.patrol = (Math.random() < 0.5 && d.treasure > 0.4 ? pool.find((a) => a.treasure) : null) || pool[Math.floor(Math.random() * pool.length)];
            m.patrolAge = 0;
          }
          goal = besideTile(st, Math.floor(m.patrol.x), Math.floor(m.patrol.y), me);
        }
      }
      if (me.hint === 'restore' || me.ia) out.act = true;
    }

    if (m.stuck > 2) { m.stuck = 0; m.path = null; const a = Math.random() * Math.PI * 2; mv = this.vec(Math.cos(a), Math.sin(a)); }
    if (!mv && goal) mv = this.steer(goal, avoid);
    if (mv) { out.mx = mv.mx; out.my = mv.my; }
    m.moving = !!(mv && (Math.abs(out.mx) + Math.abs(out.my) > 0.1));
    return out;
  }
}
