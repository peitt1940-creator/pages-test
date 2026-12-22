// 博物館大盜 伺服器：提供網頁＋即時連線
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { Match } from './src/game.js';
import { Bot, pickDifficulty } from './src/bot.js';
import { CONFIG, THIEF_CHARS, GUARD_CHARS, VERSION } from './public/shared/data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 10000;
const TEACHER_PASSWORD = process.env.TEACHER_PASSWORD || '';
const STARTED = new Date();
if (process.env.FAST_TEST) { CONFIG.roundSeconds = Number(process.env.FAST_TEST) || 30; CONFIG.pickSeconds = 2; CONFIG.resultSeconds = 2; }
if (process.env.DEMO_ROUNDS) { CONFIG.roundsPerMatch = Number(process.env.DEMO_ROUNDS); CONFIG.pickSeconds = 6; CONFIG.resultSeconds = 5; }

// ── 靜態檔案（先壓縮放記憶體，省流量） ──
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon' };
const files = new Map();
function addFile(urlPath, absPath) {
  const buf = fs.readFileSync(absPath);
  const ext = path.extname(absPath);
  const gz = ['.html', '.js', '.css', '.svg', '.json'].includes(ext) ? zlib.gzipSync(buf, { level: 9 }) : null;
  files.set(urlPath, { buf, gz, type: MIME[ext] || 'application/octet-stream', etag: '"' + crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16) + '"' });
}
function walk(dir, base) {
  for (const f of fs.readdirSync(dir)) {
    const abs = path.join(dir, f);
    const url = base + '/' + f;
    if (fs.statSync(abs).isDirectory()) walk(abs, url); else addFile(url, abs);
  }
}
walk(path.join(__dirname, 'public'), '');
addFile('/vendor/three.module.min.js', path.join(__dirname, 'node_modules/three/build/three.module.min.js'));

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok'); }
  const f = files.get(url === '/' ? '/index.html' : url);
  if (!f) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('找不到這個頁面'); }
  if (req.headers['if-none-match'] === f.etag) { res.writeHead(304); return res.end(); }
  const headers = { 'content-type': f.type, etag: f.etag, 'cache-control': url.startsWith('/vendor/') ? 'public, max-age=86400' : 'no-cache' };
  if (f.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    headers['content-encoding'] = 'gzip';
    res.writeHead(200, headers); return res.end(f.gz);
  }
  res.writeHead(200, headers); res.end(f.buf);
});

const io = new Server(server, { perMessageDeflate: { threshold: 256, zlibDeflateOptions: { level: 1, memLevel: 7 } }, pingInterval: 20000, pingTimeout: 25000 });

// ── 老師身分 ──
const teacherToken = () => crypto.createHmac('sha256', TEACHER_PASSWORD).update('museum-heist-teacher').digest('hex');
const failByIp = new Map();
function ipOf(socket) { return (socket.handshake.headers['x-forwarded-for'] || socket.handshake.address || '').split(',')[0].trim(); }

// ── 房間 ──
const rooms = new Map();
const newCode = () => {
  for (let i = 0; i < 1000; i++) {
    const c = String(Math.floor(1000 + Math.random() * 9000));
    if (!rooms.has(c)) return c;
  }
  return null;
};
const MAX_SOLO = 8; // 測過：本機 10 間單人房約用 0.12 顆核心，Render 免費方案只有 0.1 顆
const BOT_NAMES = ['夜鷹', '銀狐', '黑豹', '石像', '貓頭鷹', '飛鼠', '海盜', '雪豹', '烏鴉', '狐狸'];
const cleanName = (s) => String(s || '').replace(/[<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 8);

function makeRoom(code, solo = null) {
  const room = {
    code, solo: !!solo, hostSocket: null, hostKey: crypto.randomBytes(12).toString('hex'), createdAt: Date.now(), lastActive: Date.now(),
    players: new Map(), // id → { id, name, key, socketId, connected }
    emitTo(id, ev, data) {
      if (id === 'host') { if (this.hostSocket) io.to(this.hostSocket).emit(ev, data); return; }
      const p = this.players.get(id);
      if (p?.bot) { p.bot.onEvent(ev, data); return; }
      if (p?.socketId && p.connected) io.to(p.socketId).emit(ev, data);
    },
    broadcast(ev, data) { io.to('room:' + code).emit(ev, data); },
    playerIds() { return [...this.players.values()].filter((p) => p.connected).map((p) => p.id); },
  };
  room.match = new Match(room, solo ? { solo } : {});
  rooms.set(code, room);
  return room;
}

function lobbyState(room) {
  return {
    code: room.code, phase: room.match.phase, version: VERSION,
    players: [...room.players.values()].map((p) => ({ id: p.id, name: p.name, connected: p.connected })),
    min: CONFIG.minPlayers, max: CONFIG.maxPlayers,
  };
}
const pushLobby = (room) => room.broadcast('lobby', lobbyState(room));

io.on('connection', (socket) => {
  let room = null, pid = null, isHost = false;

  socket.on('hello', (cb) => typeof cb === 'function' && cb({ version: VERSION, teacherReady: !!TEACHER_PASSWORD, thiefChars: THIEF_CHARS, guardChars: GUARD_CHARS }));

  socket.on('teacherLogin', (d, cb) => {
    if (typeof cb !== 'function') return;
    if (!TEACHER_PASSWORD) return cb({ ok: false, msg: '伺服器還沒設定老師密碼' });
    const ip = ipOf(socket);
    const f = failByIp.get(ip) || { n: 0, until: 0 };
    if (f.until > Date.now()) return cb({ ok: false, msg: '錯太多次，請 1 分鐘後再試' });
    const pw = String(d?.password || '');
    const a = Buffer.from(crypto.createHash('sha256').update(pw).digest('hex'));
    const b = Buffer.from(crypto.createHash('sha256').update(TEACHER_PASSWORD).digest('hex'));
    if (!crypto.timingSafeEqual(a, b)) {
      f.n++; if (f.n >= 5) { f.until = Date.now() + 60000; f.n = 0; }
      failByIp.set(ip, f);
      return cb({ ok: false, msg: '密碼不對' });
    }
    failByIp.delete(ip);
    cb({ ok: true, token: teacherToken() });
  });

  socket.on('createRoom', (d, cb) => {
    if (typeof cb !== 'function') return;
    if (!TEACHER_PASSWORD || String(d?.token || '') !== teacherToken()) return cb({ ok: false, msg: '老師密碼已失效，請重新輸入' });
    if ([...rooms.values()].filter((r) => !r.solo).length >= 20) return cb({ ok: false, msg: '目前房間太多，請稍後再試' });
    const code = newCode();
    room = makeRoom(code); isHost = true; room.hostSocket = socket.id;
    socket.join('room:' + code);
    cb({ ok: true, code, hostKey: room.hostKey });
    pushLobby(room);
    console.log(`[房間 ${code}] 建立`);
  });

  socket.on('hostRejoin', (d, cb) => {
    if (typeof cb !== 'function') return;
    const r = rooms.get(String(d?.code || ''));
    if (!r || r.hostKey !== d?.hostKey) return cb({ ok: false });
    room = r; isHost = true; room.hostSocket = socket.id; room.lastActive = Date.now();
    socket.join('room:' + r.code);
    cb({ ok: true, code: r.code, phase: r.match.phase });
    socket.emit('lobby', lobbyState(r));
    if (r.match.phase === 'play' && r.match.round) socket.emit('roundStart', r.match.round.staticFor('host'));
    if (r.match.phase === 'pick') r.match.sendPick();
  });

  socket.on('join', (d, cb) => {
    if (typeof cb !== 'function') return;
    const r = rooms.get(String(d?.code || '').trim());
    if (!r) return cb({ ok: false, msg: '找不到這個房號' });
    // 斷線重連
    if (d?.pid && d?.key) {
      const p = r.players.get(d.pid);
      if (p && p.key === d.key) {
        p.socketId = socket.id; p.connected = true; room = r; pid = p.id;
        socket.join('room:' + r.code);
        cb({ ok: true, pid: p.id, key: p.key, code: r.code, name: p.name, phase: r.match.phase });
        pushLobby(r);
        if (r.match.phase === 'play' && r.match.round?.ps.has(p.id)) socket.emit('roundStart', r.match.round.staticFor(p.id));
        if (r.match.phase === 'pick') r.match.sendPick();
        return;
      }
    }
    if (r.solo) return cb({ ok: false, msg: '找不到這個房號' });
    if (r.match.phase !== 'lobby') return cb({ ok: false, msg: '比賽進行中，請等下一場' });
    const name = cleanName(d?.name);
    if (!name) return cb({ ok: false, msg: '請輸入暱稱' });
    if ([...r.players.values()].filter((p) => p.connected).length >= CONFIG.maxPlayers) return cb({ ok: false, msg: '房間已滿（最多 6 人）' });
    if ([...r.players.values()].some((p) => p.name === name)) return cb({ ok: false, msg: '這個暱稱有人用了，換一個吧' });
    const p = { id: crypto.randomBytes(5).toString('hex'), key: crypto.randomBytes(10).toString('hex'), name, socketId: socket.id, connected: true, score: 0, guardCount: 0, stats: {} };
    r.players.set(p.id, p);
    room = r; pid = p.id;
    socket.join('room:' + r.code);
    cb({ ok: true, pid: p.id, key: p.key, code: r.code, name, phase: r.match.phase });
    pushLobby(r);
  });

  // v1.3 單人挑戰：不用老師密碼，空位由電腦補上，只打 1 局
  socket.on('soloStart', (d, cb) => {
    if (typeof cb !== 'function') return;
    const mode = d?.mode === '2v2' ? '2v2' : d?.mode === '1v1' ? '1v1' : null;
    const team = d?.team === 'guard' ? 'guard' : d?.team === 'thief' ? 'thief' : null;
    const pool = team === 'guard' ? GUARD_CHARS : THIEF_CHARS;
    const char = pool.find((c) => c.id === d?.char)?.id;
    if (!mode || !team || !char) return cb({ ok: false, msg: '請選好模式、陣營和角色' });
    const name = cleanName(d?.name) || '玩家';
    // 同一個連線只留一間單人房：先關掉舊的
    if (room?.solo) { socket.leave('room:' + room.code); closeRoom(room.code, null); room = null; pid = null; } // v1.5：先離開舊房，舊房關閉時不會把畫面切回大廳
    if ([...rooms.values()].filter((r) => r.solo).length >= MAX_SOLO) return cb({ ok: false, msg: '現在玩單人挑戰的人太多了，請稍後再試' });
    const code = newCode();
    if (!code) return cb({ ok: false, msg: '請稍後再試' });
    const diff = pickDifficulty();
    const per = mode === '2v2' ? 2 : 1;
    const human = { id: crypto.randomBytes(5).toString('hex'), key: crypto.randomBytes(10).toString('hex'), name, socketId: socket.id, connected: true, score: 0, guardCount: 0, stats: {} };
    const teams = { [human.id]: team };
    const bots = new Map();
    const names = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
    const botPlayers = [];
    const addBot = (t) => {
      const id = 'b' + crypto.randomBytes(4).toString('hex');
      const b = new Bot(id, diff); bots.set(id, b);
      botPlayers.push({ id, key: '', name: '電腦・' + names.pop(), bot: b, connected: true, score: 0, guardCount: 0, stats: {} });
      teams[id] = t;
    };
    for (let i = 1; i < per; i++) addBot(team);
    for (let i = 0; i < per; i++) addBot(team === 'thief' ? 'guard' : 'thief');
    const r = makeRoom(code, { humanId: human.id, team, char, mode, diff, bots, teams });
    r.players.set(human.id, human);
    for (const bp of botPlayers) r.players.set(bp.id, bp);
    room = r; pid = human.id;
    socket.join('room:' + code);
    cb({ ok: true, pid: human.id, key: human.key, code, name, phase: 'pick' });
    const err = r.match.start();
    if (err) console.error('[單人]', err);
    console.log(`[單人 ${code}] ${mode} ${team}/${char} 難度 ${diff.label}`);
  });

  // 老師操作
  socket.on('host', (d, cb) => {
    if (!isHost || !room) return;
    const reply = typeof cb === 'function' ? cb : () => {};
    room.lastActive = Date.now();
    if (d?.cmd === 'start') {
      if (room.match.phase !== 'lobby') return reply({ ok: false, msg: '比賽已經開始了' });
      const err = room.match.start();
      reply(err ? { ok: false, msg: err } : { ok: true });
      pushLobby(room);
    } else if (d?.cmd === 'kick') {
      if (room.match.phase !== 'lobby') return reply({ ok: false, msg: '比賽中不能移出玩家' });
      const p = room.players.get(d.pid);
      if (p) { room.emitTo(p.id, 'kicked', {}); room.players.delete(p.id); pushLobby(room); }
      reply({ ok: true });
    } else if (d?.cmd === 'stop') {
      room.match.stop();
      // 斷線的人在回大廳時移除
      for (const [id, p] of room.players) if (!p.connected) room.players.delete(id);
      pushLobby(room);
      reply({ ok: true });
    }
  });

  // 遊戲輸入
  for (const ev of ['in', 'act', 'skill', 'item', 'watch', 'lock', 'light', 'sig', 'choose']) {
    socket.on(ev, (d) => {
      if (!room || !pid) return;
      room.lastActive = Date.now();
      room.match.input(pid, ev, d);
    });
  }

  socket.on('timeSync', (cb) => typeof cb === 'function' && cb(Date.now() / 1000));

  socket.on('disconnect', () => {
    if (!room) return;
    if (isHost && room.hostSocket === socket.id) room.hostSocket = null;
    if (pid) {
      const p = room.players.get(pid);
      if (p && p.socketId === socket.id) {
        p.connected = false;
        const e = room.match.round?.ps.get(pid);
        if (e) { e.mx = 0; e.my = 0; e.interactHeld = false; e.watching = []; }
        if (room.match.phase === 'lobby') room.players.delete(pid);
        pushLobby(room);
      }
    }
  });
});

function closeRoom(code, why) {
  const r = rooms.get(code);
  if (!r) return;
  if (why) r.broadcast('closed', {});
  r.match.stop();
  rooms.delete(code);
}

// 清掉沒人用的房間（多人房 10 分鐘沒人、30 分鐘沒動作；單人房真人離開 2 分鐘）
setInterval(() => {
  const t = Date.now();
  for (const [code, r] of rooms) {
    if (r.solo) {
      const human = [...r.players.values()].find((p) => !p.bot);
      if (!human?.connected && t - r.lastActive > 2 * 60 * 1000) { closeRoom(code, null); console.log(`[單人 ${code}] 關閉（玩家離開）`); }
      else if (t - r.lastActive > 15 * 60 * 1000) { closeRoom(code, 'idle'); console.log(`[單人 ${code}] 關閉（太久沒動作）`); }
      continue;
    }
    const anyone = r.hostSocket || [...r.players.values()].some((p) => p.connected);
    if (!anyone && t - r.lastActive > 10 * 60 * 1000) { r.match.stop(); rooms.delete(code); console.log(`[房間 ${code}] 關閉（沒人）`); }
    else if (t - r.lastActive > 30 * 60 * 1000) { r.broadcast('closed', {}); r.match.stop(); rooms.delete(code); console.log(`[房間 ${code}] 關閉（太久沒動作）`); }
  }
}, 60 * 1000).unref();

process.on('uncaughtException', (err) => console.error('[錯誤]', err));
process.on('unhandledRejection', (err) => console.error('[錯誤]', err));

server.listen(PORT, '0.0.0.0', () => {
  console.log(`博物館大盜 ${VERSION} 啟動於 port ${PORT}（${STARTED.toISOString()}）${TEACHER_PASSWORD ? '' : '  ⚠ 尚未設定 TEACHER_PASSWORD'}`);
});
