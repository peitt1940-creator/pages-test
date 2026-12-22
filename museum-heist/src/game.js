// 一個房間的比賽流程與每局的判定（伺服器權威）
import { CONFIG, TEAM_SPLIT, THIEF_CHARS, GUARD_CHARS, ITEMS, GUARD_TOOLS, ARTIFACTS, SIGNALS } from '../public/shared/data.js';
import { moveCircle, lineOfSight, segPointDist, angleDiff, solidFor, T, tileAt, blocksMove } from '../public/shared/physics.js';
import { generateMap } from './mapgen.js';

const now = () => Date.now() / 1000;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const round1 = (v) => Math.round(v * 100) / 100;

// v1.3：所有房間共用一個計時器（原本每間房各一個，房間多時很耗 CPU）
const ACTIVE = new Set();
let LOOP = null;
function schedule(m) {
  ACTIVE.add(m);
  if (!LOOP) LOOP = setInterval(() => { for (const x of [...ACTIVE]) { try { x.step(); } catch (e) { console.error('[錯誤] 遊戲迴圈', e); ACTIVE.delete(x); } } }, 1000 / CONFIG.tickRate);
}
function unschedule(m) {
  ACTIVE.delete(m);
  if (!ACTIVE.size && LOOP) { clearInterval(LOOP); LOOP = null; }
}

export class Match {
  constructor(room, opts = {}) {
    this.room = room;               // { players: Map, emitTo(id, ev, data), broadcast(ev, data) }
    this.phase = 'lobby';
    this.roundNo = 0;
    this.history = [];              // 每局結果
    this.artifactLog = new Map();   // 本場出現過的文物 id → { stolenBy:[], appeared }
    this.opts = opts;
    this.phaseEndsAt = 0;
    this.round = null;
    this.timer = null;
  }

  log(...a) { if (!this.opts.quiet) console.log(`[房間 ${this.room.code}]`, ...a); }

  // v1.3：單人模式只打 1 局；opts.solo = { humanId, team, char, mode, diff, bots: Map(id → Bot), teams }
  get rounds() { return this.opts.solo ? 1 : CONFIG.roundsPerMatch; }
  get resultSeconds() { return this.opts.solo ? Math.min(6, CONFIG.resultSeconds) : CONFIG.resultSeconds; }

  // ── 比賽流程 ──────────────────────────────────────
  start() {
    const ids = this.room.playerIds();
    if (ids.length < CONFIG.minPlayers) return '至少要 2 位玩家';
    if (ids.length > CONFIG.maxPlayers) return '最多 6 位玩家';
    this.roster = ids.slice();
    for (const id of ids) {
      const p = this.room.players.get(id);
      p.score = 0; p.guardCount = 0; p.lastTeam = null;
      p.stats = { steal: 0, value: 0, rescue: 0, catch: 0, unmask: 0, escape: 0 };
    }
    this.roundNo = 0;
    this.history = [];
    this.artifactLog = new Map();
    this.nextRound();
    return null;
  }

  stop() {
    unschedule(this); this.timer = null;
    clearTimeout(this.phaseTimer);
    this.phase = 'lobby';
    this.round = null;
    this.room.broadcast('phase', { phase: 'lobby' });
  }

  assignTeams() {
    if (this.opts.solo) return { teams: { ...this.opts.solo.teams } };
    const ids = this.roster.filter((id) => this.room.players.has(id));
    const [nT, nG] = TEAM_SPLIT[ids.length] || TEAM_SPLIT[Math.min(6, Math.max(2, ids.length))];
    const order = ids.map((id) => ({ id, p: this.room.players.get(id), r: Math.random() }))
      .sort((a, b) => (a.p.guardCount - b.p.guardCount) || ((a.p.lastTeam === 'guard') - (b.p.lastTeam === 'guard')) || (a.r - b.r));
    const teams = {};
    order.forEach((o, i) => { teams[o.id] = i < nG ? 'guard' : 'thief'; });
    for (const o of order) {
      if (teams[o.id] === 'guard') o.p.guardCount++;
      o.p.lastTeam = teams[o.id];
    }
    return { teams, nT, nG };
  }

  nextRound() {
    this.roundNo++;
    const { teams } = this.assignTeams();
    this.pick = { teams, chars: {} };
    this.phase = 'pick';
    const pickSec = this.opts.solo ? 1 : CONFIG.pickSeconds; // v1.5：單人不顯示選角頁，只留 1 秒讓畫面準備
    if (this.opts.solo) this.pick.chars[this.opts.solo.humanId] = this.opts.solo.char;
    this.phaseEndsAt = now() + pickSec;
    this.sendPick();
    clearTimeout(this.phaseTimer);
    this.phaseTimer = setTimeout(() => this.beginPlay(), pickSec * 1000);
  }

  sendPick() {
    const list = Object.entries(this.pick.teams).map(([id, team]) => ({
      id, team, name: this.room.players.get(id)?.name || '?', char: this.pick.chars[id] || null,
    }));
    this.room.broadcast('pick', { round: this.roundNo, of: this.rounds, endsIn: Math.max(0, this.phaseEndsAt - now()), list });
  }

  choose(pid, charId) {
    if (this.phase !== 'pick') return;
    const team = this.pick.teams[pid];
    if (!team) return;
    const pool = team === 'thief' ? THIEF_CHARS : GUARD_CHARS;
    if (!pool.some((c) => c.id === charId)) return;
    const taken = Object.entries(this.pick.chars).some(([id, c]) => id !== pid && c === charId && this.pick.teams[id] === team);
    if (taken) return;
    this.pick.chars[pid] = charId;
    this.sendPick();
    const all = Object.keys(this.pick.teams).every((id) => this.pick.chars[id]);
    if (all && !this.opts.solo) { clearTimeout(this.phaseTimer); this.phaseTimer = setTimeout(() => this.beginPlay(), 1500); }
  }

  beginPlay() {
    if (this.phase !== 'pick') return;
    // 沒選的自動分配
    for (const [id, team] of Object.entries(this.pick.teams)) {
      if (this.pick.chars[id]) continue;
      const pool = team === 'thief' ? THIEF_CHARS : GUARD_CHARS;
      const used = new Set(Object.entries(this.pick.chars).filter(([i]) => this.pick.teams[i] === team).map(([, c]) => c));
      const free = pool.filter((c) => !used.has(c.id));
      this.pick.chars[id] = (free[Math.floor(Math.random() * free.length)] || pool[0]).id;
    }
    this.round = new Round(this, this.pick.teams, this.pick.chars, this.opts.seed ? this.opts.seed + this.roundNo : undefined);
    this.phase = 'play';
    for (const id of Object.keys(this.pick.teams)) this.room.emitTo(id, 'roundStart', this.round.staticFor(id));
    this.room.emitTo('host', 'roundStart', this.round.staticFor('host'));
    this.sendAcc = 0;
    this.timer = true;
    schedule(this);
  }

  // 測試用：把這場從共用計時器拿掉，改由測試程式自己推進
  detach() { unschedule(this); }

  // 共用計時器每 1/20 秒呼叫一次
  step() {
    if (!this.round) return;
    const dt = 1 / CONFIG.tickRate;
    this.round.tick(dt);
    if (this.opts.solo) for (const b of this.opts.solo.bots.values()) b.update(dt, this.round);
    this.sendAcc += dt;
    if (this.sendAcc >= 1 / CONFIG.sendRate - 1e-6) { this.sendAcc = 0; this.round.sendSnapshots(); }
    if (this.round.over) this.endRound();
  }

  endRound() {
    unschedule(this); this.timer = null;
    const R = this.round;
    const res = R.result();
    this.history.push(res);
    for (const a of R.arts) {
      const rec = this.artifactLog.get(a.id) || { id: a.id, stolen: false, by: [] };
      if (a.state === 'stolen') { rec.stolen = true; rec.by.push(this.room.players.get(a.stolenBy)?.name || '?'); }
      this.artifactLog.set(a.id, rec);
    }
    this.phase = 'result';
    const last = this.roundNo >= this.rounds;
    this.room.broadcast('roundEnd', { ...res, last, endsIn: this.resultSeconds, scores: this.scoreboard() });
    this.round = null;
    clearTimeout(this.phaseTimer);
    this.phaseTimer = setTimeout(() => (last ? this.finish() : this.nextRound()), this.resultSeconds * 1000);
  }

  finish() {
    this.phase = 'final';
    const arts = [...this.artifactLog.values()].map((r) => {
      const a = ARTIFACTS.find((x) => x.id === r.id);
      return { id: r.id, name: a.name, museum: a.museum, intro: a.intro, stolen: r.stolen, by: r.by };
    }).sort((a, b) => b.stolen - a.stolen);
    const solo = this.opts.solo ? { difficulty: this.opts.solo.diff.label, mode: this.opts.solo.mode } : null;
    this.room.broadcast('final', { scores: this.scoreboard(), history: this.history.map((h) => ({ winner: h.winner, reason: h.reason })), artifacts: arts, solo });
  }

  scoreboard() {
    return (this.roster || []).filter((id) => this.room.players.has(id)).map((id) => {
      const p = this.room.players.get(id);
      return { id, name: p.name, score: p.score, stats: p.stats };
    }).sort((a, b) => b.score - a.score);
  }

  addScore(pid, pts, stat, n = 1) {
    const p = this.room.players.get(pid);
    if (!p) return;
    p.score += pts;
    if (stat) p.stats[stat] = (p.stats[stat] || 0) + n;
  }

  // ── 玩家輸入 ──────────────────────────────────────
  input(pid, ev, data) {
    if (this.phase === 'pick' && ev === 'choose') return this.choose(pid, data?.char);
    if (this.phase !== 'play' || !this.round) return;
    this.round.input(pid, ev, data || {});
  }
}

// ── 一局 ──────────────────────────────────────────
export class Round {
  constructor(match, teams, chars, seed) {
    this.match = match;
    this.room = match.room;
    this.t0 = now();
    this.endsAt = this.t0 + CONFIG.roundSeconds;
    this.over = false;
    this.winner = null;
    this.reason = '';

    const map = generateMap(seed ?? Math.floor(Math.random() * 1e9));
    this.map = map;
    this.mapView = { w: map.w, h: map.h, tiles: map.tiles, lockedTiles: new Set() };

    // 展品：本局抽 6 件，其中 2 件是鎮館之寶
    const pool = ARTIFACTS.slice().sort(() => Math.random() - 0.5).slice(0, map.artSpots.length);
    // v1.1：鎮館之寶放在離出口最遠的 3 件裡，隨機挑 2 件
    const exitDist = (s) => Math.min(...map.exits.map((e) => Math.abs(e.x - s.x) + Math.abs(e.y - s.y)));
    const far = map.artSpots.map((s, i) => [i, exitDist(s)]).sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]);
    const treasureIdx = new Set(far.sort(() => Math.random() - 0.5).slice(0, 2));
    this.arts = map.artSpots.map((s, i) => ({
      id: pool[i].id, name: pool[i].name, shape: pool[i].shape, x: s.x, y: s.y, room: s.room,
      treasure: treasureIdx.has(i), value: treasureIdx.has(i) ? 300 : 100, state: 'home', carrier: null, stolenBy: null,
    }));
    this.totalValue = this.arts.reduce((s, a) => s + a.value, 0);
    this.stolenValue = 0;

    this.doors = map.doors.map((d) => ({ ...d, lockedUntil: 0, lockedBy: null, jammedUntil: 0 }));
    this.zoneDarkUntil = [0, 0, 0];
    this.roomLightUntil = new Array(9).fill(0);
    this.cams = map.cameras.map((c) => ({ ...c, disabledUntil: 0 }));
    this.sensors = map.sensors.map((s) => ({ ...s, disabledUntil: 0, lastHit: {} }));
    this.boxes = map.boxes.map((b) => ({ ...b, item: randItem(), respawnAt: 0 }));
    this.decoys = [];
    this.smokes = [];
    this.alarms = [];      // 給守衛的警報點
    this.signals = [];     // 隊伍快速訊號
    this.events = [];      // 顯示在畫面上的事件
    this.nextId = 1;

    // 玩家
    this.ps = new Map();
    let ti = 0;
    for (const [id, team] of Object.entries(teams)) {
      const charId = chars[id];
      const spawn = team === 'guard'
        ? { x: map.guardSpawn.x + (Math.random() - 0.5) * 2, y: map.guardSpawn.y + (Math.random() - 0.5) * 2 }
        : { ...map.thiefSpawns[ti++ % map.thiefSpawns.length] };
      const pos = this.findFree(spawn.x, spawn.y, team === 'thief');
      const e = {
        id, team, char: charId, name: this.room.players.get(id)?.name || '?',
        x: pos.x, y: pos.y, face: 0, mx: 0, my: 0, mag: 0,
        jailed: false, carrying: null, items: [], skillReadyAt: this.t0 + 5,
        invisUntil: 0, disguiseUntil: 0, dashUntil: 0, revealedUntil: 0, invulnUntil: this.t0 + 3, buffUntil: 0,
        interact: null, interactHeld: false, watching: [], lockReadyAt: 0, lightReadyAt: 0,
        techSensors: [], lastPos: { x: pos.x, y: pos.y },
      };
      if (team === 'thief') {
        e.items.push(charId === 'magician' ? 'decoy' : randItem());
      }
      this.ps.set(id, e);
    }
    // 警犬
    this.dog = null;
    for (const e of this.ps.values()) {
      if (e.char === 'dogman') this.dog = { owner: e.id, x: e.x + 1, y: e.y, face: 0, path: null, pathAt: 0, target: null };
    }
  }

  // 找最近的可站位置
  findFree(x, y, isThief) {
    const ok = (px, py) => {
      const r = CONFIG.radius;
      for (const [dx, dy] of [[-r, -r], [r, -r], [-r, r], [r, r], [0, 0]]) {
        if (solidFor(this.mapView, Math.floor(px + dx), Math.floor(py + dy), isThief)) return false;
      }
      return true;
    };
    if (ok(x, y)) return { x, y };
    for (let rad = 0.5; rad < 6; rad += 0.5) {
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
        const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
        if (ok(px, py)) return { x: px, y: py };
      }
    }
    return { x, y };
  }

  thieves() { return [...this.ps.values()].filter((e) => e.team === 'thief'); }
  guards() { return [...this.ps.values()].filter((e) => e.team === 'guard'); }
  zoneAt(x) { return Math.max(0, Math.min(2, Math.floor((x - 1) / 11))); }
  isDark(x, t = now()) { return this.zoneDarkUntil[this.zoneAt(x)] > t; }
  roomOf(x, y) { return this.map.roomAt(Math.floor(x), Math.floor(y)); }

  event(text, team = 'all', x = null, y = null) {
    this.events.push({ t: now(), text, team, x, y });
    if (this.events.length > 30) this.events.shift();
  }

  // ── 輸入 ──
  input(pid, ev, d) {
    const e = this.ps.get(pid);
    if (!e) return;
    const t = now();
    switch (ev) {
      case 'in': {
        let mx = Number(d.x) || 0, my = Number(d.y) || 0;
        const m = Math.hypot(mx, my);
        if (m > 1) { mx /= m; my /= m; }
        e.mx = mx; e.my = my; e.mag = Math.min(1, m);
        if (e.team === 'guard' && e.watching.length && e.mag > 0.2) e.watching = [];
        break;
      }
      case 'act': e.interactHeld = !!d.on; if (!d.on) e.interact = null; break;
      case 'skill': this.useSkill(e, t); break;
      case 'item': this.useItem(e, Number(d.slot) || 0, t); break;
      case 'watch': {
        if (e.team !== 'guard' || e.jailed) break;
        const max = e.char === 'watcher' ? 2 : 1;
        const ids = Array.isArray(d.cams) ? d.cams.map(Number).filter((i) => this.cams[i]).slice(0, max) : [];
        e.watching = ids;
        break;
      }
      case 'lock': this.lockDoor(e, Number(d.door), t); break;
      case 'light': this.strongLight(e, Number(d.room), t); break;
      case 'sig': {
        const i = Number(d.i);
        if (!(i >= 0 && i < SIGNALS.length)) break;
        if ((e.lastSig || 0) > t - 1.5) break;
        e.lastSig = t;
        this.signals.push({ t, team: e.team, from: e.id, name: e.name, text: SIGNALS[i], x: e.x, y: e.y });
        if (this.signals.length > 20) this.signals.shift();
        break;
      }
    }
  }

  useSkill(e, t) {
    if (e.jailed || t < e.skillReadyAt) return;
    const def = [...THIEF_CHARS, ...GUARD_CHARS].find((c) => c.id === e.char);
    let ok = true;
    switch (e.char) {
      case 'shadow': e.invisUntil = t + 3; break;
      case 'locksmith': {
        const d = this.nearest(this.doors, e, 4);
        if (!d) { ok = false; break; }
        d.jammedUntil = t + 20; d.lockedUntil = 0; this.refreshLocks(t);
        this.event('有一扇門被卡住了', 'all', d.x, d.y);
        break;
      }
      case 'hacker': {
        const targets = [...this.cams.map((c) => ({ o: c, x: c.x, y: c.y })), ...this.sensors.map((s) => ({ o: s, x: s.x, y: s.y }))];
        const n = this.nearest(targets, e, 5);
        if (!n) { ok = false; break; }
        n.o.disabledUntil = t + 10;
        this.event('有裝置被駭客干擾了', 'guard');
        break;
      }
      case 'mover': case 'captain': e.dashUntil = t + (e.char === 'captain' ? 1.5 : 2); break;
      case 'magician': {
        const dc = this.decoys.find((x) => x.owner === e.id);
        if (!dc) { ok = false; break; }
        const ox = e.x, oy = e.y; e.x = dc.x; e.y = dc.y; dc.x = ox; dc.y = oy;
        break;
      }
      case 'watcher': e.buffUntil = t + 10; break;
      case 'dogman': {
        if (!this.dog) { ok = false; break; }
        for (const th of this.thieves()) if (!th.jailed && dist(th, this.dog) < 6) this.reveal(th, 3, t, '警犬');
        this.event('警犬吠叫！', 'all', this.dog.x, this.dog.y);
        break;
      }
      case 'tech': {
        const s = { id: this.sensors.length, kind: 'motion', x: e.x, y: e.y, radius: 2.5, hidden: true, temp: true, owner: e.id, disabledUntil: 0, lastHit: {} };
        this.sensors.push(s); e.techSensors.push(s.id);
        if (e.techSensors.length > 2) {
          const old = this.sensors[e.techSensors.shift()];
          if (old) old.removed = true;
        }
        break;
      }
      default: ok = false;
    }
    if (ok) e.skillReadyAt = t + (def?.cd || 20);
  }

  useItem(e, slot, t) {
    if (e.team !== 'thief' || e.jailed) return;
    const it = e.items[slot];
    if (!it) return;
    e.items.splice(slot, 1);
    if (it === 'decoy') {
      this.decoys = this.decoys.filter((d) => d.owner !== e.id);
      this.decoys.push({ id: 'd' + this.nextId++, owner: e.id, char: e.char, name: e.name, x: e.x, y: e.y, face: e.face, until: t + ITEMS.decoy.seconds, carrying: e.carrying });
    } else if (it === 'smoke') {
      this.smokes.push({ x: e.x, y: e.y, r: 3, until: t + ITEMS.smoke.seconds });
    } else if (it === 'disguise') {
      e.disguiseUntil = t + ITEMS.disguise.seconds;
    }
  }

  lockDoor(e, doorId, t) {
    if (e.team !== 'guard' || e.jailed || t < e.lockReadyAt) return;
    const d = this.doors[doorId];
    if (!d || d.jammedUntil > t || d.lockedUntil > t) return;
    const mine = this.doors.filter((x) => x.lockedBy === e.id && x.lockedUntil > t).length;
    if (mine >= GUARD_TOOLS.maxLocks) return;
    d.lockedUntil = t + GUARD_TOOLS.lockSeconds; d.lockedBy = e.id;
    e.lockReadyAt = t + GUARD_TOOLS.lockCooldown * (e.char === 'tech' ? 0.5 : 1);
    this.refreshLocks(t);
    // 門上剛好有大盜就推開
    for (const th of this.thieves()) {
      const p = this.findFree(th.x, th.y, true);
      th.x = p.x; th.y = p.y;
    }
  }

  strongLight(e, roomId, t) {
    if (e.team !== 'guard' || e.jailed || t < e.lightReadyAt) return;
    const rm = this.map.rooms[roomId];
    if (!rm) return;
    if (this.zoneDarkUntil[rm.zone] > t) { this.room.emitTo(e.id, 'toast', { text: '那一區停電了，強光打不開' }); return; }
    this.roomLightUntil[roomId] = t + GUARD_TOOLS.lightSeconds;
    e.lightReadyAt = t + GUARD_TOOLS.lightCooldown;
    for (const th of this.thieves()) {
      if (!th.jailed && th.invisUntil < t && this.roomOf(th.x, th.y) === roomId) this.reveal(th, GUARD_TOOLS.lightSeconds, t, '強光');
    }
    for (const dc of this.decoys) if (this.roomOf(dc.x, dc.y) === roomId) dc.revealedUntil = t + GUARD_TOOLS.lightSeconds;
  }

  refreshLocks(t) {
    const s = new Set();
    for (const d of this.doors) {
      if (d.lockedUntil > t && d.jammedUntil <= t) for (const [x, y] of d.tiles) s.add(y * this.map.w + x);
    }
    this.mapView.lockedTiles = s;
  }

  nearest(list, p, maxD) {
    let best = null, bd = maxD;
    for (const o of list) {
      if (o.removed) continue;
      const d = Math.hypot(o.x - p.x, o.y - p.y);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  reveal(th, secs, t, why) {
    const was = th.revealedUntil > t;
    th.revealedUntil = Math.max(th.revealedUntil, t + secs);
    if (th.disguiseUntil > t && why !== '監視器') th.disguiseUntil = 0;
    if (!was) this.alarms.push({ t, x: th.x, y: th.y, why });
    if (this.alarms.length > 20) this.alarms.shift();
  }

  // ── 每次計算 ──
  tick(dt) {
    const t = now();
    if (this.over) return;
    // 鎖門過期
    if (this.doors.some((d) => d.lockedUntil && d.lockedUntil <= t)) {
      for (const d of this.doors) if (d.lockedUntil <= t) { d.lockedUntil = 0; d.lockedBy = null; }
      this.refreshLocks(t);
    }
    // 移動
    for (const e of this.ps.values()) {
      e.lastPos.x = e.x; e.lastPos.y = e.y;
      if (e.jailed) continue;
      if (e.team === 'guard' && e.watching.length) continue;
      let sp = e.team === 'thief' ? CONFIG.thiefSpeed : CONFIG.guardSpeed;
      if (e.char === 'captain') sp *= 1.15;
      if (e.dashUntil > t) sp *= 1.8;
      if (e.carrying) {
        const a = this.arts.find((x) => x.id === e.carrying);
        if (a?.treasure && e.char !== 'mover') sp *= CONFIG.heavySlow;
      }
      if (e.team === 'guard' && this.smokes.some((s) => s.until > t && Math.hypot(s.x - e.x, s.y - e.y) < s.r)) sp *= 0.6;
      if (e.interact) sp *= 0.0; // 互動時站著
      const dx = e.mx * sp * dt, dy = e.my * sp * dt;
      if (dx || dy) {
        moveCircle(this.mapView, e, dx, dy, CONFIG.radius, e.team === 'thief');
        e.face = Math.atan2(e.my, e.mx);
      }
    }
    // 分身
    for (const dc of this.decoys) {
      moveCircle(this.mapView, dc, Math.cos(dc.face) * CONFIG.thiefSpeed * dt, Math.sin(dc.face) * CONFIG.thiefSpeed * dt, CONFIG.radius, true);
    }
    this.decoys = this.decoys.filter((d) => d.until > t && !d.popped);
    this.smokes = this.smokes.filter((s) => s.until > t);

    this.tickDog(t, dt);
    this.tickInteract(t, dt);
    this.tickCatch(t);
    this.tickSensors(t);
    this.tickCameras(t);
    this.tickDeliverAndBoxes(t);

    // 結束判定
    const ths = this.thieves();
    if (this.stolenValue >= this.totalValue * CONFIG.winRatio) this.finish('thief', '大盜偷走了足夠的文物');
    else if (ths.length && ths.every((x) => x.jailed)) this.finish('guard', '所有大盜都被關進警衛室');
    else if (t >= this.endsAt) this.finish('guard', '時間到，大盜沒有達標');
  }

  finish(winner, reason) {
    if (this.over) return;
    this.over = true; this.winner = winner; this.reason = reason;
    for (const e of this.ps.values()) if (e.team === winner) this.match.addScore(e.id, 100);
    for (const th of this.thieves()) if (!th.jailed && winner === 'thief') this.match.addScore(th.id, 0, 'escape');
  }

  result() {
    return {
      round: this.match.roundNo, winner: this.winner, reason: this.reason,
      stolenValue: this.stolenValue, totalValue: this.totalValue,
      stolen: this.arts.filter((a) => a.state === 'stolen').map((a) => a.name),
      teams: [...this.ps.values()].map((e) => ({ id: e.id, name: e.name, team: e.team, char: e.char })),
    };
  }

  tickDog(t, dt) {
    const dog = this.dog;
    if (!dog) return;
    if (t >= dog.pathAt) {
      dog.pathAt = t + 0.5;
      const targets = this.thieves().filter((th) => !th.jailed && th.invisUntil < t);
      dog.path = this.bfsPath(dog, targets, 14);
    }
    let sp = 2.9 * dt;
    if (dog.path && dog.path.length) {
      const [nx, ny] = dog.path[0];
      const tx = nx + 0.5, ty = ny + 0.5;
      const dx = tx - dog.x, dy = ty - dog.y, d = Math.hypot(dx, dy);
      if (d < 0.15) dog.path.shift();
      else { moveCircle(this.mapView, dog, (dx / d) * sp, (dy / d) * sp, 0.3, false); dog.face = Math.atan2(dy, dx); }
    } else {
      const owner = this.ps.get(dog.owner);
      if (owner && dist(owner, dog) > 1.5) {
        const dx = owner.x - dog.x, dy = owner.y - dog.y, d = Math.hypot(dx, dy);
        moveCircle(this.mapView, dog, (dx / d) * sp, (dy / d) * sp, 0.3, false);
        dog.face = Math.atan2(dy, dx);
      }
    }
    for (const th of this.thieves()) {
      if (!th.jailed && th.invisUntil < t && dist(th, dog) < 1.3) this.reveal(th, 1, t, '警犬');
    }
  }

  bfsPath(from, targets, maxSteps) {
    if (!targets.length) return null;
    const w = this.map.w;
    const goal = new Set(targets.map((th) => Math.floor(th.y) * w + Math.floor(th.x)));
    const sx = Math.floor(from.x), sy = Math.floor(from.y);
    const prev = new Map([[sy * w + sx, -1]]);
    let frontier = [[sx, sy]];
    for (let step = 0; step < maxSteps && frontier.length; step++) {
      const next = [];
      for (const [x, y] of frontier) {
        const k = y * w + x;
        if (goal.has(k)) {
          const path = [];
          let c = k;
          while (c !== -1 && c !== sy * w + sx) { path.unshift([c % w, Math.floor(c / w)]); c = prev.get(c); }
          return path;
        }
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy, nk = ny * w + nx;
          if (prev.has(nk) || blocksMove(tileAt(this.mapView, nx, ny))) continue;
          prev.set(nk, k); next.push([nx, ny]);
        }
      }
      frontier = next;
    }
    return null;
  }

  // 互動（按住）
  findInteract(e, t) {
    const near = (p, d = CONFIG.interactDist) => Math.hypot(p.x - e.x, p.y - e.y) <= d;
    if (e.team === 'thief') {
      const jailedMates = this.thieves().filter((x) => x.jailed && x.id !== e.id);
      if (jailedMates.length && near({ x: this.map.jail.doorX, y: this.map.jail.doorY }, 1.6)) return { kind: 'rescue', need: 2 };
      if (!e.carrying) {
        const a = this.arts.find((x) => x.state === 'home' && near(x, 1.5));
        if (a) return { kind: 'steal', need: 1.5, target: a.id };
      }
      const d = this.doors.find((x) => x.lockedUntil > t && x.jammedUntil <= t && near(x, 1.7));
      if (d) return { kind: 'unlock', need: e.char === 'locksmith' ? 1 : 3, target: d.id };
      const b = this.map.breakers.find((x) => this.zoneDarkUntil[x.zone] <= t && near(x, 1.5));
      if (b) return { kind: 'sabotage', need: 2, target: b.id };
    } else {
      const b = this.map.breakers.find((x) => this.zoneDarkUntil[x.zone] > t && near(x, 1.5));
      if (b) return { kind: 'restore', need: 1, target: b.id };
    }
    return null;
  }

  tickInteract(t, dt) {
    for (const e of this.ps.values()) {
      if (e.jailed || !e.interactHeld) { e.interact = null; continue; }
      const cand = this.findInteract(e, t);
      if (!cand) { e.interact = null; continue; }
      if (!e.interact || e.interact.kind !== cand.kind || e.interact.target !== cand.target) {
        e.interact = { ...cand, progress: 0 };
        if (cand.kind === 'steal') e.disguiseUntil = 0;
      }
      e.interact.progress += dt;
      if (e.interact.progress < e.interact.need) continue;
      const it = e.interact; e.interact = null; e.interactHeld = false;
      this.completeInteract(e, it, t);
    }
  }

  completeInteract(e, it, t) {
    if (it.kind === 'steal') {
      const a = this.arts.find((x) => x.id === it.target && x.state === 'home');
      if (!a) return;
      a.state = 'carried'; a.carrier = e.id; e.carrying = a.id;
      this.event(`「${a.name}」從展櫃消失了！`, 'all', a.x, a.y);
    } else if (it.kind === 'rescue') {
      let n = 0;
      for (const th of this.thieves()) {
        if (!th.jailed || th.id === e.id) continue;
        th.jailed = false; n++;
        const p = this.findFree(this.map.jail.doorX + 0.6, this.map.jail.doorY + 0.6, true);
        th.x = p.x; th.y = p.y; th.invulnUntil = t + 3;
      }
      if (n) { this.match.addScore(e.id, 50 * n, 'rescue', n); this.event(`${e.name} 救出了 ${n} 位隊友！`, 'all'); }
    } else if (it.kind === 'unlock') {
      const d = this.doors[it.target];
      if (d) { d.lockedUntil = 0; d.lockedBy = null; this.refreshLocks(t); }
    } else if (it.kind === 'sabotage') {
      const b = this.map.breakers[it.target];
      this.zoneDarkUntil[b.zone] = t + GUARD_TOOLS.blackoutSeconds;
      this.event(`配電箱被破壞，${['西', '中', '東'][b.zone]}側停電了！`, 'all', b.x, b.y);
    } else if (it.kind === 'restore') {
      const b = this.map.breakers[it.target];
      this.zoneDarkUntil[b.zone] = 0;
      this.event(`${['西', '中', '東'][b.zone]}側恢復供電`, 'all');
    }
  }

  tickCatch(t) {
    for (const g of this.guards()) {
      if (g.jailed) continue;
      for (const th of this.thieves()) {
        if (th.jailed || th.invulnUntil > t) continue;
        if (dist(g, th) > CONFIG.catchDist) continue;
        const disguised = th.disguiseUntil > t;
        th.jailed = true; th.disguiseUntil = 0; th.invisUntil = 0; th.interact = null; th.interactHeld = false;
        th.mx = th.my = 0;
        if (th.carrying) {
          const a = this.arts.find((x) => x.id === th.carrying);
          if (a) { a.state = 'home'; a.carrier = null; }
          th.carrying = null;
        }
        const j = this.map.jail;
        th.x = j.x + (Math.random() - 0.5) * 0.4; th.y = j.y + (Math.random() - 0.5) * 0.4;
        this.match.addScore(g.id, disguised ? 120 : 80, disguised ? 'unmask' : 'catch');
        this.event(disguised ? `${g.name} 識破變裝，抓到 ${th.name}！` : `${g.name} 抓到了 ${th.name}！`, 'all');
      }
      for (const dc of this.decoys) {
        if (!dc.popped && dist(g, dc) < CONFIG.catchDist) { dc.popped = true; this.event(`${g.name} 抓到的是分身！`, 'all'); }
      }
    }
  }

  movers(t) {
    // 會觸發感應的對象：大盜與分身
    const list = [];
    for (const th of this.thieves()) if (!th.jailed) list.push({ o: th, x: th.x, y: th.y, fast: th.mag > CONFIG.slowWalkRatio && (th.x !== th.lastPos.x || th.y !== th.lastPos.y), shadow: th.char === 'shadow', invis: th.invisUntil > t, id: th.id });
    for (const dc of this.decoys) list.push({ o: dc, x: dc.x, y: dc.y, fast: true, decoy: true, id: dc.id });
    return list;
  }

  tickSensors(t) {
    const mv = this.movers(t);
    for (const s of this.sensors) {
      if (s.removed || s.disabledUntil > t) continue;
      for (const m of mv) {
        let hit = false;
        if (s.kind === 'laser') {
          const on = ((t - this.t0 + s.phase) % s.period) < s.on;
          if (on) hit = Math.abs(m.x - s.x) < (s.dir === 'V' ? 0.5 : 1.1) && Math.abs(m.y - s.y) < (s.dir === 'V' ? 1.1 : 0.5);
        } else if (s.kind === 'plate') {
          hit = Math.floor(m.x) === s.tx && Math.floor(m.y) === s.ty;
        } else if (s.kind === 'motion') {
          hit = !m.shadow && m.fast && Math.hypot(m.x - s.x, m.y - s.y) < s.radius;
        }
        if (!hit) continue;
        if ((s.lastHit[m.id] || 0) > t - 1.5) continue;
        s.lastHit[m.id] = t;
        if (m.decoy) { m.o.revealedUntil = t + CONFIG.revealSeconds; this.alarms.push({ t, x: m.x, y: m.y, why: '感應器' }); }
        else this.reveal(m.o, CONFIG.revealSeconds, t, '感應器');
        this.event('感應器響了！', 'guard', m.x, m.y);
      }
    }
  }

  camAngle(c, t) {
    return c.base + Math.sin(((t - this.t0 + c.phase) / c.period) * Math.PI * 2) * c.sweep;
  }

  inSmoke(ax, ay, bx, by, t) {
    return this.smokes.some((s) => s.until > t && segPointDist(ax, ay, bx, by, s.x, s.y) < s.r * 0.9);
  }

  camSees(c, x, y, t) {
    if (c.disabledUntil > t) return false;
    const d = Math.hypot(x - c.x, y - c.y);
    if (d > c.range) return false;
    const ang = Math.atan2(y - c.y, x - c.x);
    if (Math.abs(angleDiff(ang, this.camAngle(c, t))) > c.half) return false;
    if (this.isDark(c.x, t) && this.roomLightUntil[c.room] <= t) return false; // 停電時監視器看不到
    return lineOfSight(this.mapView, c.x, c.y, x, y) && !this.inSmoke(c.x, c.y, x, y, t);
  }

  tickCameras(t) {
    for (const g of this.guards()) {
      if (!g.watching.length) continue;
      const secs = g.buffUntil > t ? 8 : CONFIG.cameraRevealSeconds;
      for (const ci of g.watching) {
        const c = this.cams[ci];
        for (const th of this.thieves()) {
          if (th.jailed || th.invisUntil > t || th.disguiseUntil > t) continue;
          if (this.camSees(c, th.x, th.y, t)) this.reveal(th, secs, t, '監視器');
        }
        for (const dc of this.decoys) if (this.camSees(c, dc.x, dc.y, t)) dc.revealedUntil = t + secs;
      }
    }
  }

  tickDeliverAndBoxes(t) {
    for (const th of this.thieves()) {
      if (th.jailed) continue;
      if (th.carrying) {
        const ex = this.map.exits.find((x) => Math.hypot(x.x - th.x, x.y - th.y) < 1.4);
        if (ex) {
          const a = this.arts.find((x) => x.id === th.carrying);
          a.state = 'stolen'; a.carrier = null; a.stolenBy = th.id; th.carrying = null;
          this.stolenValue += a.value;
          this.match.addScore(th.id, a.value, 'steal');
          this.match.addScore(th.id, 0, 'value', a.value);
          this.event(`${th.name} 把「${a.name}」從${ex.name}運出去了！`, 'all');
        }
      }
      if (th.items.length < 2) {
        const b = this.boxes.find((x) => x.item && Math.hypot(x.x - th.x, x.y - th.y) < 0.9);
        if (b) { th.items.push(b.item); b.item = null; b.respawnAt = t + 30; }
      }
    }
    for (const b of this.boxes) if (!b.item && b.respawnAt <= t) b.item = randItem();
  }

  // ── 傳給網頁 ──
  staticFor(viewer) {
    const m = this.map;
    const e = this.ps.get(viewer);
    const role = viewer === 'host' ? 'host' : e?.team;
    const showHidden = role !== 'thief' || e?.char === 'hacker';
    return {
      you: viewer, role, char: e?.char || null, roundNo: this.match.roundNo, of: this.match.rounds,
      w: m.w, h: m.h, tiles: m.tiles.join(''),
      rooms: m.rooms.map((r) => ({ id: r.id, x0: r.x0, y0: r.y0, name: r.name, zone: r.zone, template: r.template })),
      doors: m.doors.map((d) => ({ id: d.id, x: d.x, y: d.y, dir: d.dir, tiles: d.tiles })),
      exits: role === 'guard' ? m.exits.map((x) => ({ ...x })) : m.exits.map((x) => ({ ...x })),
      jail: m.jail, guardRoomId: m.guardRoomId,
      cams: m.cameras.map((c) => ({ id: c.id, x: c.x, y: c.y, base: c.base, sweep: c.sweep, period: c.period, phase: c.phase, range: c.range, half: c.half, room: c.room })),
      sensors: this.sensors.filter((s) => !s.temp && (showHidden || !s.hidden)).map((s) => ({ id: s.id, kind: s.kind, x: s.x, y: s.y, dir: s.dir, period: s.period, on: s.on, phase: s.phase, radius: s.radius })),
      breakers: m.breakers, boxes: this.boxes.map((b) => ({ id: b.id, x: b.x, y: b.y })),
      arts: this.arts.map((a) => ({ id: a.id, name: a.name, shape: a.shape, x: a.x, y: a.y, treasure: a.treasure, value: a.value })),
      totalValue: this.totalValue, roundSeconds: CONFIG.roundSeconds,
      t0: this.t0, serverNow: now(),
    };
  }

  canSee(viewer, tx, ty, t) {
    const radius = this.isDark(viewer.x, t) ? CONFIG.visionDark : CONFIG.visionLit;
    const d = Math.hypot(tx - viewer.x, ty - viewer.y);
    let inRange = d <= radius;
    if (!inRange && viewer.team === 'guard' && this.isDark(viewer.x, t) && d <= CONFIG.flashlightRange) {
      inRange = Math.abs(angleDiff(Math.atan2(ty - viewer.y, tx - viewer.x), viewer.face)) < CONFIG.flashlightHalfAngle;
    }
    if (!inRange) return false;
    return lineOfSight(this.mapView, viewer.x, viewer.y, tx, ty) && !this.inSmoke(viewer.x, viewer.y, tx, ty, t);
  }

  snapshotFor(vid, t) {
    const host = vid === 'host';
    const me = this.ps.get(vid);
    const ents = [];
    const pack = (o, kind, fake) => [
      o.id, kind, round1(o.x), round1(o.y), round1(o.face || 0),
      fake ? fake.char : o.char,
      (o.jailed ? 1 : 0) | (o.carrying ? 2 : 0) | (o.invisUntil > t ? 4 : 0) | (o.disguiseUntil > t ? 8 : 0) | (o.revealedUntil > t ? 16 : 0) | (o.dashUntil > t ? 32 : 0) | (o.interact ? 64 : 0),
      fake ? fake.name : o.name, fake ? 'guard' : o.team, o.carrying || null,
    ];
    for (const o of this.ps.values()) {
      if (o.id === vid) continue;
      if (host || (me && o.team === me.team)) { ents.push(pack(o, 'p')); continue; }
      if (o.team === 'guard') {
        if (me.jailed ? dist(me, o) < 4 : this.canSee(me, o.x, o.y, t)) ents.push(pack(o, 'p'));
        continue;
      }
      // 守衛看大盜
      if (o.jailed) { ents.push(pack(o, 'p')); continue; }
      const revealed = o.revealedUntil > t;
      const invis = o.invisUntil > t;
      let seen = revealed && !invis;
      if (!seen && !invis) seen = this.canSee(me, o.x, o.y, t);
      if (!seen && !invis && me.watching.length) seen = me.watching.some((ci) => this.camSees(this.cams[ci], o.x, o.y, t));
      if (!seen) continue;
      if (o.disguiseUntil > t && !revealed) ents.push(pack(o, 'p', { char: 'captain', name: '守衛' }));
      else ents.push(pack(o, 'p'));
    }
    for (const dc of this.decoys) {
      if (host || me.team === 'thief') { ents.push([dc.id, 'd', round1(dc.x), round1(dc.y), round1(dc.face), dc.char, (dc.carrying ? 2 : 0), dc.name, 'thief', dc.carrying]); continue; }
      const seen = (dc.revealedUntil || 0) > t || this.canSee(me, dc.x, dc.y, t) || me.watching.some((ci) => this.camSees(this.cams[ci], dc.x, dc.y, t));
      if (seen) ents.push([dc.id, 'p', round1(dc.x), round1(dc.y), round1(dc.face), dc.char, (dc.carrying ? 2 : 0) | 16, dc.name, 'thief', dc.carrying]);
    }
    if (this.dog) {
      const d = this.dog;
      if (host || me.team === 'guard' || this.canSee(me, d.x, d.y, t)) ents.push(['dog', 'g', round1(d.x), round1(d.y), round1(d.face), 'dog', 0, '警犬', 'guard', null]);
    }
    const team = host ? 'host' : me.team;
    const out = {
      t, tl: Math.max(0, Math.round(this.endsAt - t)),
      e: ents,
      arts: this.arts.map((a) => (a.state === 'home' ? 0 : a.state === 'stolen' ? 2 : 1)),
      sv: this.stolenValue,
      doors: this.doors.map((d) => (d.jammedUntil > t ? -1 : d.lockedUntil > t ? Math.ceil(d.lockedUntil - t) : 0)),
      dark: this.zoneDarkUntil.map((z) => (z > t ? Math.ceil(z - t) : 0)),
      lit: this.roomLightUntil.map((z) => (z > t ? 1 : 0)),
      smokes: this.smokes.map((s) => [round1(s.x), round1(s.y), s.r]),
      boxes: this.boxes.map((b) => (b.item ? 1 : 0)),
      camOff: this.cams.map((c) => (c.disabledUntil > t ? 1 : 0)),
      ev: this.events.filter((x) => x.t > t - 4 && (x.team === 'all' || x.team === team || host)).map((x) => x.text),
      sig: this.signals.filter((x) => x.t > t - 4 && (host || x.team === team)).map((x) => [x.name, x.text, round1(x.x), round1(x.y)]),
    };
    if (host || team === 'guard') {
      out.al = this.alarms.filter((a) => a.t > t - 3).map((a) => [round1(a.x), round1(a.y), a.why]);
      out.watch = host ? [] : me.watching;
      out.temp = this.sensors.filter((s) => s.temp && !s.removed).map((s) => [round1(s.x), round1(s.y)]);
    }
    if (team === 'thief' && me.char === 'hacker') {
      out.temp = this.sensors.filter((s) => s.temp && !s.removed && Math.hypot(s.x - me.x, s.y - me.y) < 6).map((s) => [round1(s.x), round1(s.y)]);
    }
    if (me) {
      const def = [...THIEF_CHARS, ...GUARD_CHARS].find((c) => c.id === me.char);
      out.me = {
        x: round1(me.x), y: round1(me.y), face: round1(me.face), j: me.jailed ? 1 : 0, c: me.carrying,
        items: me.items, cd: Math.max(0, round1(me.skillReadyAt - t)), cdMax: def?.cd || 20,
        ia: me.interact ? [me.interact.kind, round1(me.interact.progress / me.interact.need)] : null,
        hint: me.jailed ? null : this.findInteract(me, t)?.kind || null,
        inv: me.invisUntil > t ? 1 : 0, dis: me.disguiseUntil > t ? Math.ceil(me.disguiseUntil - t) : 0,
        rev: me.revealedUntil > t ? 1 : 0, dash: me.dashUntil > t ? 1 : 0,
        lockCd: Math.max(0, Math.ceil(me.lockReadyAt - t)), lightCd: Math.max(0, Math.ceil(me.lightReadyAt - t)),
      };
    }
    return out;
  }

  sendSnapshots() {
    const t = now();
    for (const id of this.ps.keys()) this.room.emitTo(id, 's', this.snapshotFor(id, t));
    this.room.emitTo('host', 's', this.snapshotFor('host', t));
  }
}

function randItem() {
  const ks = Object.keys(ITEMS);
  return ks[Math.floor(Math.random() * ks.length)];
}
