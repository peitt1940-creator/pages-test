// 機器人模擬：老師開房＋2～6 個玩家打完一整場，檢查流程、判定與流量
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';

const N = Number(process.argv[2] || 6);
const PORT = 10500 + N;
const URL = `http://127.0.0.1:${PORT}`;
const srv = spawn('node', ['server.js'], { env: { ...process.env, PORT, TEACHER_PASSWORD: 'test123', FAST_TEST: process.env.ROUND || '40' }, stdio: ['ignore', 'pipe', 'pipe'] });
let srvErr = '';
srv.stdout.on('data', (d) => process.env.VERBOSE && process.stdout.write('[srv] ' + d));
srv.stderr.on('data', (d) => { srvErr += d; process.stdout.write('[srv-err] ' + d); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(700);
const ask = (s, ev, d) => new Promise((r) => s.emit(ev, d, r));
const fails = [];
const check = (c, msg) => { if (!c) { fails.push(msg); console.log('✗', msg); } };

// 老師
const host = io(URL, { transports: ['websocket'] });
await new Promise((r) => host.on('connect', r));
const bad = await ask(host, 'teacherLogin', { password: 'wrong' });
check(!bad.ok, '錯誤密碼應該被拒');
const login = await ask(host, 'teacherLogin', { password: 'test123' });
check(login.ok, '老師登入');
const noTok = await ask(host, 'createRoom', { token: 'x' });
check(!noTok.ok, '假 token 不能開房');
const cr = await ask(host, 'createRoom', { token: login.token });
check(cr.ok && /^\d{4}$/.test(cr.code), '開房拿到 4 位數房號');
let hostSnaps = 0, finalData = null, roundEnds = [];
host.on('s', () => hostSnaps++);
host.on('final', (d) => (finalData = d));
host.on('roundEnd', (d) => roundEnds.push(d));

// 玩家
const bots = [];
let bytes = 0, snaps = 0;
for (let i = 0; i < N; i++) {
  const s = io(URL, { transports: ['websocket'] });
  await new Promise((r) => s.on('connect', r));
  const j = await ask(s, 'join', { code: cr.code, name: '機器人' + (i + 1) });
  check(j.ok, '玩家加入 ' + i);
  const b = { s, pid: j.pid, key: j.key, st: null, snap: null, team: null };
  s.on('pick', (d) => {
    const me = d.list.find((x) => x.id === b.pid);
    if (!me || me.char) return;
    b.team = me.team;
    const pool = me.team === 'thief' ? ['shadow', 'locksmith', 'hacker', 'mover', 'magician'] : ['captain', 'watcher', 'dogman', 'tech'];
    s.emit('choose', { char: pool[(i + d.round) % pool.length] });
  });
  s.on('roundStart', (d) => { b.st = d; b.team = d.role; });
  s.on('s', (d) => { b.snap = d; snaps++; bytes += JSON.stringify(d).length; });
  bots.push(b);
}
const dup = await ask(io(URL, { transports: ['websocket'] }), 'join', { code: cr.code, name: '機器人1' });
check(!dup.ok, '重複暱稱應被拒');
const st = await ask(host, 'host', { cmd: 'start' });
check(st.ok, '老師開始比賽');

// 機器人行為：大盜找最近展品→偷→往出口；守衛追看得到的大盜，偶爾鎖門、強光、看監視器
function path(st, sx, sy, gx, gy) {
  const w = st.w, tiles = st.tiles;
  const solid = (x, y) => x < 0 || y < 0 || x >= w || y >= st.h || '1234'.includes(tiles[y * w + x]);
  const k = (x, y) => y * w + x;
  const prev = new Map([[k(sx, sy), -1]]); let fr = [[sx, sy]];
  while (fr.length) {
    const nx = [];
    for (const [x, y] of fr) {
      if (x === gx && y === gy) { const out = []; let c = k(x, y); while (c !== -1) { out.unshift([c % w, Math.floor(c / w)]); c = prev.get(c); } return out; }
      for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) { const a = x + dx, bb = y + dy; if (solid(a, bb) || prev.has(k(a, bb))) continue; prev.set(k(a, bb), k(x, y)); nx.push([a, bb]); }
    }
    fr = nx;
  }
  return null;
}
function walkable(st, tx, ty) { const ch = st.tiles[ty * st.w + tx]; return ch === '0'; }
function adjFree(st, x, y) { for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) if (walkable(st, x + dx, y + dy)) return [x + dx, y + dy]; return [x, y]; }
let tick = 0;
const brain = setInterval(() => {
  tick++;
  for (const b of bots) {
    const st = b.st, sn = b.snap;
    if (!st || !sn || !sn.me) continue;
    const me = sn.me;
    if (me.j) continue;
    let goal = null;
    if (b.team === 'thief') {
      if (me.c) { const ex = st.exits[0]; goal = [Math.min(st.w - 2, Math.max(1, Math.floor(ex.x))), Math.min(st.h - 2, Math.max(1, Math.floor(ex.y)))]; }
      else {
        let best = null, bd = 1e9;
        st.arts.forEach((a, i) => { if (sn.arts[i] !== 0) return; const d = Math.hypot(a.x - me.x, a.y - me.y); if (d < bd) { bd = d; best = a; } });
        if (best) goal = adjFree(st, Math.floor(best.x), Math.floor(best.y));
      }
      if (me.hint && ['steal', 'rescue', 'unlock'].includes(me.hint)) b.s.emit('act', { on: true });
      else if (!me.ia) b.s.emit('act', { on: false });
      if (tick % 37 === (b.pid.charCodeAt(0) % 37) && me.items.length) b.s.emit('item', { slot: 0 });
      if (tick % 53 === 5) b.s.emit('skill');
    } else {
      const th = sn.e.find((e) => e[8] === 'thief' && !(e[6] & 1));
      if (th) goal = [Math.floor(th[2]), Math.floor(th[3])];
      else { const a = st.arts[(tick >> 5) % st.arts.length]; goal = adjFree(st, Math.floor(a.x), Math.floor(a.y)); }
      if (tick % 61 === 3) b.s.emit('lock', { door: tick % st.doors.length });
      if (tick % 71 === 7) b.s.emit('light', { room: tick % 9 });
      if (tick % 97 === 11) b.s.emit('skill');
      if (tick % 89 === 13) { b.s.emit('watch', { cams: [0] }); }
      if (me.hint === 'restore') b.s.emit('act', { on: true });
    }
    if (tick % 150 === 0) b.s.emit('sig', { i: 0 });
    let mx = 0, my = 0;
    if (goal) {
      const p = path(st, Math.floor(me.x), Math.floor(me.y), goal[0], goal[1]);
      const nxt = p && p.length > 1 ? p[1] : goal;
      mx = nxt[0] + 0.5 - me.x; my = nxt[1] + 0.5 - me.y;
      const m = Math.hypot(mx, my) || 1; mx /= m; my /= m;
    }
    mx += (Math.random() - 0.5) * 0.3; my += (Math.random() - 0.5) * 0.3;
    b.s.emit('in', { x: mx, y: my });
  }
}, 100);

// 中途斷線重連測試
await sleep(9000);
{
  const b = bots[N - 1];
  b.s.disconnect();
  await sleep(800);
  const s2 = io(URL, { transports: ['websocket'] });
  await new Promise((r) => s2.on('connect', r));
  let gotStart = false;
  s2.on('roundStart', (d) => { b.st = d; b.team = d.role; gotStart = true; });
  s2.on('s', (d) => { b.snap = d; snaps++; bytes += JSON.stringify(d).length; });
  s2.on('pick', () => {});
  const rj = await ask(s2, 'join', { code: cr.code, pid: b.pid, key: b.key });
  check(rj.ok && rj.pid === b.pid, '斷線後用原身分重連');
  await sleep(500);
  check(gotStart || rj.phase !== 'play', '重連後收到地圖');
  b.s = s2;
}

const limit = Date.now() + 1000 * 60 * 4;
while (!finalData && Date.now() < limit) await sleep(500);
clearInterval(brain);
check(!!finalData, '整場打完收到最終結果');
check(roundEnds.length === 3, '共 3 局，實際 ' + roundEnds.length);
if (finalData) {
  console.log('各局：', finalData.history.map((h) => h.winner + '(' + h.reason + ')').join(' / '));
  console.log('排名：', finalData.scores.map((s) => `${s.name} ${s.score}分 偷${s.stats.steal} 抓${s.stats.catch} 救${s.stats.rescue}`).join('；'));
  console.log('文物：', finalData.artifacts.map((a) => a.name + (a.stolen ? '（被偷）' : '')).join('、'));
  check(finalData.artifacts.length >= 6 && finalData.artifacts.every((a) => a.intro), '最後有文物介紹');
}
for (const r of roundEnds) console.log(`第${r.round}局 ${r.winner} 偷走 ${r.stolenValue}/${r.totalValue} 陣營:`, r.teams.map((t) => t.name.slice(-1) + t.team[0]).join(' '));
// 每人當守衛次數
const gc = {}; for (const r of roundEnds) for (const t of r.teams) if (t.team === 'guard') gc[t.name] = (gc[t.name] || 0) + 1;
console.log('當守衛次數：', JSON.stringify(gc));
const perSnap = bytes / Math.max(1, snaps);
console.log(`快照 ${snaps} 筆，平均 ${perSnap.toFixed(0)} bytes（未壓縮 JSON）；老師畫面收到 ${hostSnaps} 筆`);
check(hostSnaps > 50, '老師觀戰有收到畫面');
check(!srvErr, '伺服器沒有錯誤輸出');
for (const b of bots) b.s.close();
host.close(); srv.kill();
console.log(fails.length ? `\n失敗 ${fails.length} 項` : '\n全部通過');
process.exit(fails.length ? 1 : 0);
