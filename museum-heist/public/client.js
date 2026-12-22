// 博物館大盜：網頁端（畫面切換、操作、預測移動、小地圖）
import { View } from '/render.js';
import { moveCircle, T } from '/shared/physics.js';
import { CONFIG, THIEF_CHARS, GUARD_CHARS, ITEMS, SIGNALS, VERSION } from '/shared/data.js';

const $ = (id) => document.getElementById(id);
const CHARS = Object.fromEntries([...THIEF_CHARS, ...GUARD_CHARS].map((c) => [c.id, c]));
const SKILL_SHORT = { shadow: '隱身', locksmith: '卡門', hacker: '干擾', mover: '衝刺', magician: '換位', captain: '衝刺', watcher: '加強', dogman: '吠叫', tech: '放感應' };
const HINT_LABEL = { steal: '偷取', rescue: '救隊友', unlock: '撬鎖', sabotage: '破壞<br>配電箱', restore: '修復<br>供電' };
const IA_LABEL = { steal: '偷取中…', rescue: '開門救人中…', unlock: '撬鎖中…', sabotage: '破壞配電箱中…', restore: '修復供電中…' };

const socket = io({ reconnectionDelay: 800, reconnectionDelayMax: 4000 });
const S = {
  screen: 'home', role: null, isHost: false, pid: null, name: '', code: null,
  st: null, snaps: [], clockOff: 0, local: null, me: null, input: { x: 0, y: 0 }, lastSent: { x: 9, y: 9, t: 0 },
  watching: [], mapMode: false, pickData: null, connectedOnce: false,
};
$('ver').textContent = '版本 ' + VERSION;

// ── 畫面切換 ──
function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('show', s.id === id));
  S.screen = id;
  // v1.4：手機、平板直拿橫拿都能玩，不再要求轉成橫的
}
document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));
const params = new URLSearchParams(location.search);
if (params.get('room')) $('inCode').value = params.get('room').replace(/\D/g, '').slice(0, 4);

function toast(text, ms = 2200) {
  const t = $('toast'); t.textContent = text; t.classList.add('show');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), ms);
}
const ask = (ev, d) => new Promise((r) => socket.emit(ev, d, r));

// ── 連線 ──
socket.on('connect', async () => {
  $('wake').classList.remove('show');
  socket.emit('timeSync', (srv) => { S.clockOff = srv - Date.now() / 1000; });
  if (!S.connectedOnce) {
    S.connectedOnce = true;
    show(params.get('room') ? 'join' : 'home');
  }
  // 重新連線：恢復身分
  const hs = JSON.parse(sessionStorage.getItem('mh_host') || 'null');
  const ps = JSON.parse(sessionStorage.getItem('mh_player') || 'null');
  if (hs) {
    const r = await ask('hostRejoin', hs);
    if (r?.ok) { S.isHost = true; S.code = r.code; if (r.phase === 'lobby') show('hostLobby'); return; }
    sessionStorage.removeItem('mh_host');
  } else if (ps) {
    const r = await ask('join', ps);
    if (r?.ok) { S.pid = r.pid; S.name = r.name; S.code = r.code; if (r.phase === 'lobby') enterLobby(); return; }
    sessionStorage.removeItem('mh_player');
  }
});
socket.on('disconnect', () => { if (S.connectedOnce) toast('連線中斷，重新連線中…', 4000); });
setInterval(() => socket.connected && socket.emit('timeSync', (srv) => { S.clockOff = S.clockOff * 0.7 + (srv - Date.now() / 1000) * 0.3; }), 15000);
const serverNow = () => Date.now() / 1000 + S.clockOff;

// ── 學生加入 ──
$('btnJoin').onclick = () => { show('join'); setTimeout(() => $('inCode').focus(), 50); };
$('btnDoJoin').onclick = async () => {
  const code = $('inCode').value.trim(), name = $('inName').value.trim();
  $('joinErr').textContent = '';
  if (!/^\d{4}$/.test(code)) return ($('joinErr').textContent = '房號是 4 位數字');
  if (!name) return ($('joinErr').textContent = '請輸入暱稱');
  const r = await ask('join', { code, name });
  if (!r?.ok) return ($('joinErr').textContent = r?.msg || '加入失敗');
  S.pid = r.pid; S.name = r.name; S.code = r.code; S.isHost = false; S.solo = false;
  sessionStorage.setItem('mh_player', JSON.stringify({ code: r.code, pid: r.pid, key: r.key }));
  sessionStorage.removeItem('mh_host');
  enterLobby();
};
$('inName').addEventListener('keydown', (e) => e.key === 'Enter' && $('btnDoJoin').click());
function enterLobby() {
  $('lobbyCode').textContent = S.code; $('lobbyName').textContent = S.name;
  show('lobby');
}

// ── 單人挑戰（v1.3）──
const SOLO = { mode: '1v1', team: 'thief', char: null };
function renderSoloChars() {
  const pool = SOLO.team === 'thief' ? THIEF_CHARS : GUARD_CHARS;
  if (!pool.some((c) => c.id === SOLO.char)) SOLO.char = pool[0].id;
  document.querySelectorAll('#solo [data-mode]').forEach((b) => b.classList.toggle('sel', b.dataset.mode === SOLO.mode));
  document.querySelectorAll('#solo [data-team]').forEach((b) => b.classList.toggle('sel', b.dataset.team === SOLO.team));
  $('soloGoal').textContent = SOLO.team === 'thief'
    ? '目標：4 分鐘內把文物送到綠色出口，總價值達到全館 60%。被抓的隊友可以去警衛室救出來。'
    : '目標：守住文物到時間結束，或把所有大盜關進警衛室。碰到大盜就能抓人。';
  const box = $('soloChars'); box.innerHTML = '';
  for (const c of pool) {
    const el = document.createElement('div');
    el.className = 'ccard' + (SOLO.char === c.id ? ' mine' : '');
    el.innerHTML = `<div class="dot" style="background:#${c.color.toString(16).padStart(6, '0')}"></div><h3></h3><p><b>被動：</b><span class="ps"></span></p><p><b>技能：</b><span class="sk"></span>（冷卻 ${c.cd} 秒）</p>`;
    el.querySelector('h3').textContent = c.name;
    el.querySelector('.ps').textContent = c.passive;
    el.querySelector('.sk').textContent = c.skill;
    el.onclick = () => { SOLO.char = c.id; renderSoloChars(); };
    box.appendChild(el);
  }
}
document.querySelectorAll('#solo [data-mode]').forEach((b) => (b.onclick = () => { SOLO.mode = b.dataset.mode; renderSoloChars(); }));
document.querySelectorAll('#solo [data-team]').forEach((b) => (b.onclick = () => { SOLO.team = b.dataset.team; renderSoloChars(); }));
function openSolo() {
  $('soloErr').textContent = '';
  if (!$('soloName').value) $('soloName').value = localStorage.getItem('mh_solo_name') || S.name || '';
  renderSoloChars();
  show('solo');
}
$('btnSolo').onclick = openSolo;
$('btnSoloGo').onclick = async () => {
  $('soloErr').textContent = '';
  const name = $('soloName').value.trim();
  if (!name) return ($('soloErr').textContent = '請輸入暱稱');
  $('btnSoloGo').disabled = true;
  const r = await ask('soloStart', { name, mode: SOLO.mode, team: SOLO.team, char: SOLO.char });
  $('btnSoloGo').disabled = false;
  if (!r?.ok) return ($('soloErr').textContent = r?.msg || '開始失敗，請再試一次');
  localStorage.setItem('mh_solo_name', name);
  S.pid = r.pid; S.name = r.name; S.code = r.code; S.isHost = false; S.solo = true;
  sessionStorage.setItem('mh_player', JSON.stringify({ code: r.code, pid: r.pid, key: r.key }));
  sessionStorage.removeItem('mh_host');
};

// ── 老師 ──
$('btnTeacher').onclick = () => {
  const tok = localStorage.getItem('mh_teacher_token');
  $('pwBox').style.display = tok ? 'none' : 'block';
  $('btnForget').style.display = tok ? 'inline-block' : 'none';
  $('teacherErr').textContent = '';
  show('teacher');
};
$('btnForget').onclick = () => { localStorage.removeItem('mh_teacher_token'); $('btnTeacher').click(); };
$('btnCreate').onclick = async () => {
  $('teacherErr').textContent = '';
  let tok = localStorage.getItem('mh_teacher_token');
  if (!tok) {
    const r = await ask('teacherLogin', { password: $('inPw').value });
    if (!r?.ok) return ($('teacherErr').textContent = r?.msg || '登入失敗');
    tok = r.token; localStorage.setItem('mh_teacher_token', tok); $('inPw').value = '';
  }
  const r = await ask('createRoom', { token: tok });
  if (!r?.ok) {
    localStorage.removeItem('mh_teacher_token');
    $('pwBox').style.display = 'block';
    return ($('teacherErr').textContent = r?.msg || '建立失敗');
  }
  S.isHost = true; S.code = r.code;
  sessionStorage.setItem('mh_host', JSON.stringify({ code: r.code, hostKey: r.hostKey }));
  sessionStorage.removeItem('mh_player');
  $('hostCode').textContent = r.code;
  const url = location.origin + '/?room=' + r.code;
  $('joinUrl').textContent = url;
  try { const q = qrcode(0, 'M'); q.addData(url); q.make(); $('qr').innerHTML = q.createSvgTag({ cellSize: 6, margin: 1, scalable: true }); } catch { $('qr').textContent = ''; }
  show('hostLobby');
};
$('btnStart').onclick = async () => {
  $('hostErr').textContent = '';
  const r = await ask('host', { cmd: 'start' });
  if (!r?.ok) $('hostErr').textContent = r?.msg || '無法開始';
};
$('btnCloseRoom').onclick = () => { sessionStorage.removeItem('mh_host'); location.href = '/'; };
$('btnStopMatch').onclick = async () => { if (confirm('確定要結束這場比賽，回到大廳嗎？')) await ask('host', { cmd: 'stop' }); };
$('btnBackLobby').onclick = async () => {
  if (S.solo) return openSolo();
  if (S.isHost) await ask('host', { cmd: 'stop' });
  else enterLobby();
};
$('btnFinalHome').onclick = () => { sessionStorage.removeItem('mh_player'); S.solo = false; S.pid = null; show('home'); };

socket.on('lobby', (d) => {
  S.code = d.code;
  const live = d.players.filter((p) => p.connected);
  if (S.isHost) {
    $('hostCode').textContent = d.code;
    if (!$('joinUrl').textContent) {
      const url = location.origin + '/?room=' + d.code;
      $('joinUrl').textContent = url;
      try { const q = qrcode(0, 'M'); q.addData(url); q.make(); $('qr').innerHTML = q.createSvgTag({ cellSize: 6, margin: 1, scalable: true }); } catch {}
    }
    $('pCount').textContent = live.length;
    $('hostPlayers').innerHTML = '';
    for (const p of d.players) {
      const li = document.createElement('li');
      if (!p.connected) li.className = 'off';
      li.innerHTML = `<span></span>`;
      li.firstChild.textContent = p.name;
      if (d.phase === 'lobby') {
        const b = document.createElement('button'); b.className = 'small ghost'; b.textContent = '移出';
        b.onclick = () => ask('host', { cmd: 'kick', pid: p.id });
        li.appendChild(b);
      }
      $('hostPlayers').appendChild(li);
    }
    $('btnStart').disabled = live.length < d.min || d.phase !== 'lobby';
  } else {
    $('lobbyPlayers').innerHTML = '';
    for (const p of live) { const li = document.createElement('li'); li.textContent = p.name; $('lobbyPlayers').appendChild(li); }
  }
});
socket.on('phase', (d) => {
  if (d.phase === 'lobby') { $('result').classList.remove('show'); S.st = null; if (S.isHost) show('hostLobby'); else if (S.pid) enterLobby(); }
});
socket.on('kicked', () => { sessionStorage.removeItem('mh_player'); S.pid = null; show('home'); toast('你被老師移出房間了'); });
socket.on('closed', () => { sessionStorage.clear(); show('home'); toast('房間已經關閉'); });
socket.on('toast', (d) => toast(d.text));

// ── 選角 ──
socket.on('pick', (d) => {
  $('result').classList.remove('show');
  // v1.5：單人挑戰在設定畫面已經選好角色，不再跳出選角頁，直接等遊戲開始
  if (S.solo && !S.isHost && d.list.find((x) => x.id === S.pid)?.char) {
    S.pickData = d;
    $('btnSoloGo').disabled = true; $('btnSoloGo').textContent = '準備中…';
    return;
  }
  S.pickData = d; S.pickEnds = performance.now() / 1000 + d.endsIn;
  const mine = d.list.find((x) => x.id === S.pid);
  $('pickRound').textContent = `第 ${d.round} / ${d.of} 局`;
  const cards = $('pickCards'); cards.innerHTML = '';
  if (S.isHost || !mine) {
    $('pickTeam').innerHTML = '<span>大家正在選角色</span>';
    $('pickGoal').textContent = '';
  } else {
    $('pickTeam').innerHTML = mine.team === 'thief' ? '你是 <span class="team-thief">大盜</span>' : '你是 <span class="team-guard">守衛</span>';
    $('pickGoal').textContent = mine.team === 'thief'
      ? '目標：4 分鐘內把文物送到綠色出口，總價值達到全館 60%。被抓的隊友可以去警衛室救出來。'
      : '目標：守住文物到時間結束，或把所有大盜關進警衛室。碰到大盜就能抓人。';
    const pool = mine.team === 'thief' ? THIEF_CHARS : GUARD_CHARS;
    for (const c of pool) {
      const who = d.list.find((x) => x.team === mine.team && x.char === c.id);
      const el = document.createElement('div');
      el.className = 'ccard' + (mine.char === c.id ? ' mine' : who && who.id !== S.pid ? ' taken' : '');
      el.innerHTML = `<div class="dot" style="background:#${c.color.toString(16).padStart(6, '0')}"></div><h3></h3><p><b>被動：</b><span class="ps"></span></p><p><b>技能：</b><span class="sk"></span>（冷卻 ${c.cd} 秒）</p><div class="who"></div>`;
      el.querySelector('h3').textContent = c.name;
      el.querySelector('.ps').textContent = c.passive;
      el.querySelector('.sk').textContent = c.skill;
      el.querySelector('.who').textContent = who ? (who.id === S.pid ? '你選了這個' : who.name + ' 選了') : '';
      el.onclick = () => { if (!who || who.id === S.pid) socket.emit('choose', { char: c.id }); };
      cards.appendChild(el);
    }
  }
  $('pickList').innerHTML = d.list.map((x) => `<span class="${x.team === 'thief' ? 't' : 'g'}">${x.team === 'thief' ? '大盜' : '守衛'}・${esc(x.name)}${x.char ? '：' + CHARS[x.char].name : ''}</span>`).join('');
  show('pick');
});
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ── 遊戲 ──
let view = null;
socket.on('roundStart', (st) => {
  $('result').classList.remove('show');
  $('btnSoloGo').disabled = false; $('btnSoloGo').textContent = '開始挑戰';
  if (!view) {
    try { view = new View($('view')); }
    catch (e) {
      // 沒有 3D 繪圖功能（WebGL）的瀏覽器：告訴使用者，不要卡在選角畫面
      console.error(e);
      $('pickGoal').textContent = '這台裝置的瀏覽器打不開 3D 畫面（WebGL），請換 iPad 或電腦上的 Chrome、Safari 再試。';
      if (S.solo) { $('pickRound').textContent = ''; $('pickTeam').innerHTML = ''; $('pickCards').innerHTML = ''; $('pickList').innerHTML = ''; }
      show('pick');
      return;
    }
  }
  st.tilesArr = Array.from(st.tiles, Number);
  S.st = st; S.role = st.role; S.snaps = []; S.me = null; S.local = null; S.watching = []; S.feed = [];
  S.clockOff = st.serverNow - Date.now() / 1000;
  S.mapView = { w: st.w, h: st.h, tiles: st.tilesArr, lockedTiles: new Set() };
  view.build(st, st.role);
  buildMinimapBase();
  const g = $('game');
  g.className = 'screen show ' + st.role;
  $('hudRole').className = 'pill role ' + st.role;
  $('hudRole').textContent = st.role === 'host' ? '老師觀戰' : (st.role === 'thief' ? '大盜・' : '守衛・') + CHARS[st.char].name;
  $('hudRound').textContent = `第 ${st.roundNo} / ${st.of} 局`;
  $('bSkill').firstChild.textContent = SKILL_SHORT[st.char] || '技能';
  $('camPanel').classList.remove('show'); $('sigPanel').classList.remove('show'); $('bigMap').classList.remove('show');
  buildCamPanel(); buildSigPanel();
  show('game');
  view.resize();
  if (st.role !== 'host') toast(st.role === 'thief' ? '你是大盜！把文物送到綠色出口' : '你是守衛！守住文物，碰到大盜就能抓人', 3000);
});

socket.on('s', (snap) => {
  if (!S.st) return;
  S.snaps.push(snap);
  if (S.snaps.length > 4) S.snaps.shift();
  const mv = S.mapView;
  mv.lockedTiles = new Set();
  snap.doors.forEach((v, i) => { if (v > 0) for (const [x, y] of S.st.doors[i].tiles) mv.lockedTiles.add(y * mv.w + x); });
  if (snap.me) {
    S.me = snap.me;
    if (!S.local) S.local = { x: snap.me.x, y: snap.me.y, face: snap.me.face };
    const err = Math.hypot(snap.me.x - S.local.x, snap.me.y - S.local.y);
    if (err > 1.6 || snap.me.j) { S.local.x = snap.me.x; S.local.y = snap.me.y; }
    else { S.local.x += (snap.me.x - S.local.x) * 0.18; S.local.y += (snap.me.y - S.local.y) * 0.18; }
  }
  if (snap.watch) S.watching = snap.watch;
  updateHud(snap);
});

function updateHud(snap) {
  const st = S.st, me = snap.me;
  const m = Math.floor(snap.tl / 60), s = snap.tl % 60;
  $('hudTimer').textContent = `${m}:${String(s).padStart(2, '0')}`;
  $('hudTimer').style.color = snap.tl <= 30 ? '#ff6b6b' : '';
  $('lootBar').style.width = Math.min(100, (snap.sv / st.totalValue) * 100) + '%';
  $('lootTxt').textContent = `${snap.sv} / ${Math.ceil(st.totalValue * CONFIG.winRatio)}`;
  // 事件與訊號
  const lines = [...(snap.ev || []).map((t) => ({ t, sig: false })), ...(snap.sig || []).map((x) => ({ t: `${x[0]}：${x[1]}`, sig: true }))];
  const html = lines.slice(-5).map((l) => `<div class="${l.sig ? 'sig' : ''}">${esc(l.t)}</div>`).join('');
  if (html !== S.feedHtml) { $('feed').innerHTML = html; S.feedHtml = html; }
  if (S.role === 'host') { updateHostSide(snap); return; }
  if (!me) return;
  // 互動鈕
  const act = $('bAct');
  const lbl = me.hint ? HINT_LABEL[me.hint] : '互動';
  if (act.dataset.lbl !== lbl) { act.innerHTML = lbl; act.dataset.lbl = lbl; }
  act.classList.toggle('idle', !me.hint && !me.ia);
  // 技能冷卻
  $('bSkill').querySelector('.cd').style.transform = `scaleY(${me.cd / me.cdMax})`;
  // 道具
  for (let i = 0; i < 2; i++) {
    const b = $('bItem' + i), it = me.items[i];
    b.textContent = it ? ITEMS[it].name : '空';
    b.classList.toggle('empty', !it);
  }
  $('bWatch').classList.toggle('on', S.watching.length > 0);
  $('bMap').innerHTML = me.lockCd || me.lightCd ? `門禁 ${me.lockCd || '✓'}<br>強光 ${me.lightCd || '✓'}` : '門禁<br>強光';
  // 進度條
  const pg = $('progress');
  if (me.ia) { pg.classList.add('show'); pg.querySelector('i').style.width = Math.min(100, me.ia[1] * 100) + '%'; pg.querySelector('span').textContent = IA_LABEL[me.ia[0]] || ''; }
  else pg.classList.remove('show');
  // 狀態列
  let line = '';
  if (me.j) line = '你被關進警衛室了！隊友在警衛室門口按住 2 秒就能救你';
  else if (S.watching.length) line = '監控中，移動搖桿就會離開';
  else if (me.c) line = `搬著「${st.arts.find((a) => a.id === me.c)?.name}」，送到綠色出口！`;
  else if (me.dis) line = `變裝中，還有 ${me.dis} 秒`;
  else if (me.inv) line = '隱身中';
  else if (me.rev && S.role === 'thief') line = '你被發現了！守衛看得到你的位置';
  $('statusLine').textContent = line;
  $('statusLine').style.color = me.rev && S.role === 'thief' ? '#ff6b6b' : '';
}

function updateHostSide(snap) {
  const rows = snap.e.filter((e) => e[1] === 'p').map((e) => {
    const f = e[6];
    const st = f & 1 ? '被關' : f & 2 ? '搬運中' : f & 8 ? '變裝' : f & 4 ? '隱身' : '';
    return `<li><span class="${e[8] === 'thief' ? 't' : 'g'}">${e[8] === 'thief' ? '盜' : '守'} ${esc(e[7])}</span><span>${CHARS[e[5]]?.name || ''} ${st}</span></li>`;
  }).join('');
  if (rows !== S.hostRows) { $('hostRoster').innerHTML = rows; S.hostRows = rows; }
}

// ── 每格畫面 ──
let lastFrame = performance.now();
function frame() {
  requestAnimationFrame(frame);
  const nowMs = performance.now();
  const dt = Math.min(0.1, (nowMs - lastFrame) / 1000);
  lastFrame = nowMs;
  if (S.screen === 'pick' && S.pickEnds) $('pickTimer').textContent = Math.max(0, Math.ceil(S.pickEnds - nowMs / 1000)) + ' 秒';
  if (S.screen !== 'game' || !S.st || !view) return;
  const snaps = S.snaps;
  if (!snaps.length) return;
  const now = serverNow();
  predict(dt);
  // 內插其他人的位置（落後 0.12 秒）
  const rt = now - 0.12;
  let a = snaps[snaps.length - 1], b = a;
  for (let i = snaps.length - 1; i > 0; i--) { if (snaps[i - 1].t <= rt) { a = snaps[i - 1]; b = snaps[i]; break; } }
  const span = b.t - a.t;
  const k = span > 0 ? Math.max(0, Math.min(1.3, (rt - a.t) / span)) : 1;
  const prevMap = new Map(a.e.map((e) => [e[0], e]));
  const ents = b.e.map((e) => {
    const p = prevMap.get(e[0]);
    const x = p ? p[2] + (e[2] - p[2]) * k : e[2], y = p ? p[3] + (e[3] - p[3]) * k : e[3];
    return { id: e[0], kind: e[1], x, y, face: e[4], char: e[5], flags: e[6], name: e[7], team: e[8], carrying: e[9] };
  });
  if (S.me && S.local && S.role !== 'host') {
    const me = S.me;
    let flags = (me.j ? 1 : 0) | (me.c ? 2 : 0) | (me.inv ? 4 : 0) | (me.rev ? 16 : 0);
    ents.push({ id: S.pid, kind: 'p', x: S.local.x, y: S.local.y, face: S.local.face, char: S.st.char, flags, name: S.name || '我', team: S.role, isMe: true });
  }
  view.sync(ents, now);
  view.updateWorld(b, now, { watching: S.watching });
  if (S.role !== 'host' && S.local) {
    const cam = S.watching.length ? S.st.cams[S.watching[0]] : null;
    if (cam) {
      const ang = cam.base + Math.sin(((now - S.st.t0 + cam.phase) / cam.period) * Math.PI * 2) * cam.sweep;
      view.follow(cam.x + Math.cos(ang) * cam.range * 0.45, cam.y + Math.sin(ang) * cam.range * 0.45, dt, true);
    }
    else view.follow(S.local.x, S.local.y, dt);
  }
  view.render();
  drawVision(b);
  drawMinimap($('minimap'), b, ents, false);
  if ($('bigMap').classList.contains('show')) drawMinimap($('bigMapCv'), b, ents, true);
}
requestAnimationFrame(frame);

function predict(dt) {
  const me = S.me, L = S.local;
  if (!me || !L || S.role === 'host') return;
  if (me.j || me.ia || S.watching.length) return;
  let sp = S.role === 'thief' ? CONFIG.thiefSpeed : CONFIG.guardSpeed;
  if (S.st.char === 'captain') sp *= 1.15;
  if (me.dash) sp *= 1.8;
  if (me.c && S.st.char !== 'mover' && S.st.arts.find((a) => a.id === me.c)?.treasure) sp *= CONFIG.heavySlow;
  const { x, y } = S.input;
  if (!x && !y) return;
  moveCircle(S.mapView, L, x * sp * dt, y * sp * dt, CONFIG.radius, S.role === 'thief');
  L.face = Math.atan2(y, x);
}

function drawVision(snap) {
  const v = $('vision');
  if (S.role === 'host' || !S.local || S.watching.length) { v.style.background = 'none'; return; }
  const zone = Math.max(0, Math.min(2, Math.floor((S.local.x - 1) / 11)));
  const R = snap.dark[zone] ? CONFIG.visionDark : CONFIG.visionLit;
  const c = view.toScreen(S.local.x, S.local.y);
  const e = view.toScreen(S.local.x + R, S.local.y);
  const r = Math.max(60, Math.hypot(e.x - c.x, e.y - c.y));
  v.style.background = `radial-gradient(circle at ${c.x}px ${c.y}px, rgba(0,0,0,0) ${r * 0.72}px, rgba(4,6,14,${snap.dark[zone] ? 0.9 : 0.7}) ${r * 1.05}px)`;
}

// ── 小地圖 ──
let mmBase = null;
function buildMinimapBase() {
  const st = S.st, px = 8;
  const c = document.createElement('canvas'); c.width = st.w * px; c.height = st.h * px;
  const g = c.getContext('2d');
  g.fillStyle = '#0b0f1c'; g.fillRect(0, 0, c.width, c.height);
  const col = { [T.FLOOR]: '#3a4466', [T.WALL]: '#8c93ad', [T.PILLAR]: '#e6dcc4', [T.CASE]: '#6b4a33', [T.BARS]: '#9aa3b5' };
  for (let y = 0; y < st.h; y++) for (let x = 0; x < st.w; x++) {
    g.fillStyle = col[st.tilesArr[y * st.w + x]] || '#000'; g.fillRect(x * px, y * px, px, px);
  }
  g.fillStyle = 'rgba(255,255,255,0.55)'; g.font = `bold ${px * 1.2}px sans-serif`; g.textAlign = 'center';
  for (const r of st.rooms) g.fillText(r.name, (r.x0 + 5) * px, (r.y0 + 9.2) * px);
  mmBase = { c, px };
}

function drawMinimap(cv, snap, ents, big) {
  if (!mmBase) return;
  const st = S.st;
  const size = big ? Math.min(cv.clientWidth, cv.clientHeight) : cv.clientWidth;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (cv.width !== Math.round(size * dpr)) { cv.width = Math.round(size * dpr); cv.height = Math.round(size * dpr); }
  const g = cv.getContext('2d');
  const s = cv.width / st.w;
  g.drawImage(mmBase.c, 0, 0, cv.width, cv.height);
  // 停電
  snap.dark.forEach((d, z) => { if (d) { g.fillStyle = 'rgba(0,0,10,0.6)'; g.fillRect((z * 11 + 1) * s, 0, 11 * s, cv.height); } });
  snap.lit.forEach((l, r) => { if (l) { const rm = st.rooms[r]; g.fillStyle = 'rgba(255,246,200,0.35)'; g.fillRect(rm.x0 * s, rm.y0 * s, 10 * s, 10 * s); } });
  // 出口
  g.fillStyle = '#5fd68a';
  for (const e of st.exits) { g.beginPath(); g.arc(e.x * s, e.y * s, s * 1.1, 0, 7); g.fill(); }
  // 展品
  st.arts.forEach((a, i) => { if (snap.arts[i] !== 0) return; g.fillStyle = a.treasure ? '#f2c14e' : '#e8e8e8'; g.fillRect((a.x - 0.45) * s, (a.y - 0.45) * s, s * 0.9, s * 0.9); });
  // 門
  st.doors.forEach((d, i) => {
    const v = snap.doors[i];
    if (big && S.role === 'guard') { g.strokeStyle = v ? (v === -1 ? '#f2c14e' : '#ff5a5a') : 'rgba(120,200,255,0.9)'; g.lineWidth = s * 0.25; g.strokeRect((d.x - 1) * s, (d.y - 1) * s, 2 * s, 2 * s); }
    else if (v) { g.fillStyle = v === -1 ? '#f2c14e' : '#ff5a5a'; g.fillRect((d.x - 0.8) * s, (d.y - 0.8) * s, 1.6 * s, 1.6 * s); }
  });
  // 監視器
  if (S.role !== 'thief') {
    const now = serverNow() - st.t0;
    st.cams.forEach((c, i) => {
      const ang = c.base + Math.sin(((now + c.phase) / c.period) * Math.PI * 2) * c.sweep;
      g.fillStyle = S.watching.includes(i) ? 'rgba(124,240,255,0.45)' : snap.camOff?.[i] ? 'rgba(120,120,120,0.2)' : 'rgba(255,224,138,0.18)';
      g.beginPath(); g.moveTo(c.x * s, c.y * s); g.arc(c.x * s, c.y * s, c.range * s, ang - c.half, ang + c.half); g.closePath(); g.fill();
      if (big) { g.fillStyle = '#fff'; g.font = `${s * 0.9}px sans-serif`; g.fillText('C' + (i + 1), c.x * s, c.y * s); }
    });
  }
  // 人
  for (const e of ents) {
    const col = e.isMe ? '#f2c14e' : e.kind === 'g' ? '#c58b4a' : e.team === 'thief' ? '#c58cff' : '#5fb0ff';
    g.fillStyle = col; g.beginPath(); g.arc(e.x * s, e.y * s, s * (e.isMe ? 0.9 : 0.7), 0, 7); g.fill();
    if (e.isMe) { g.strokeStyle = '#fff'; g.lineWidth = s * 0.2; g.stroke(); }
  }
  // 警報
  for (const a of snap.al || []) { g.strokeStyle = '#ff3b3b'; g.lineWidth = s * 0.3; g.beginPath(); g.arc(a[0] * s, a[1] * s, s * (1.2 + ((performance.now() / 300) % 1)), 0, 7); g.stroke(); }
  for (const x of snap.sig || []) { g.strokeStyle = '#f2c14e'; g.lineWidth = s * 0.25; g.beginPath(); g.arc(x[2] * s, x[3] * s, s * 1.5, 0, 7); g.stroke(); }
}

$('minimap').addEventListener('pointerdown', (e) => { e.stopPropagation(); openBigMap(); });
function openBigMap() {
  $('bigMap').classList.add('show');
  $('bigMapTip').textContent = S.role === 'guard' ? '點門口方框＝上鎖 10 秒；點展廳裡面＝開強光 5 秒' : '綠點是出口，白色方塊是文物，金色是鎮館之寶';
}
$('bigMapClose').onclick = () => $('bigMap').classList.remove('show');
$('bigMapCv').addEventListener('pointerdown', (e) => {
  if (S.role !== 'guard') return;
  const r = e.target.getBoundingClientRect();
  const x = ((e.clientX - r.left) / r.width) * S.st.w, y = ((e.clientY - r.top) / r.height) * S.st.h;
  const d = S.st.doors.find((d) => Math.abs(d.x - x) < 1.4 && Math.abs(d.y - y) < 1.4);
  if (d) {
    if (S.me?.lockCd) return toast(`門禁還要 ${S.me.lockCd} 秒才能再用`);
    socket.emit('lock', { door: d.id }); toast('門鎖上了'); return;
  }
  const room = S.st.rooms.find((rm) => x >= rm.x0 && x < rm.x0 + 10 && y >= rm.y0 && y < rm.y0 + 10);
  if (room) {
    if (S.me?.lightCd) return toast(`強光還要 ${S.me.lightCd} 秒才能再用`);
    socket.emit('light', { room: room.id }); toast(`${room.name} 開強光！`);
    $('bigMap').classList.remove('show');
  }
});

// ── 搖桿 ──
const joy = $('joy'), base = $('joyBase'), knob = $('joyKnob');
let joyId = null, joyC = null;
joy.addEventListener('pointerdown', (e) => {
  joyId = e.pointerId; joy.setPointerCapture(e.pointerId);
  const r = joy.getBoundingClientRect();
  base.style.left = e.clientX - r.left - 75 + 'px'; base.style.top = e.clientY - r.top - 75 + 'px'; base.style.bottom = 'auto';
  joyC = { x: e.clientX, y: e.clientY };
  setJoy(e);
});
joy.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) setJoy(e); });
const endJoy = (e) => { if (e.pointerId !== joyId) return; joyId = null; S.input = { x: 0, y: 0 }; knob.style.transform = ''; sendInput(true); };
joy.addEventListener('pointerup', endJoy); joy.addEventListener('pointercancel', endJoy);
function setJoy(e) {
  let dx = e.clientX - joyC.x, dy = e.clientY - joyC.y;
  const m = Math.hypot(dx, dy), max = 60;
  if (m > max) { dx = (dx / m) * max; dy = (dy / m) * max; }
  knob.style.transform = `translate(${dx}px, ${dy}px)`;
  const mag = Math.min(1, m / max);
  S.input = mag < 0.12 ? { x: 0, y: 0 } : { x: (dx / max), y: (dy / max) };
  sendInput();
}
function sendInput(force) {
  const t = performance.now(), L = S.lastSent, I = S.input;
  if (!force && Math.abs(I.x - L.x) + Math.abs(I.y - L.y) < 0.06 && t - L.t < 250) return;
  if (!force && t - L.t < 60) return;
  socket.emit('in', { x: Math.round(I.x * 100) / 100, y: Math.round(I.y * 100) / 100 });
  S.lastSent = { x: I.x, y: I.y, t };
}
setInterval(() => S.screen === 'game' && sendInput(), 120);

// 鍵盤（電腦用）v1.4：改用實體按鍵位置，中文輸入法、大寫鎖定、按住 Shift 時都有效
const keys = new Set();
const CODE = { KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', ArrowUp: 'arrowup', ArrowDown: 'arrowdown', ArrowLeft: 'arrowleft', ArrowRight: 'arrowright', ShiftLeft: 'shift', ShiftRight: 'shift', KeyE: 'e', Space: ' ', KeyQ: 'q', Digit1: '1', Digit2: '2', Numpad1: '1', Numpad2: '2', KeyM: 'm' };
const keyOf = (e) => CODE[e.code] || (e.key || '').toLowerCase();
window.addEventListener('keydown', (e) => {
  if (S.screen !== 'game' || e.target.tagName === 'INPUT') return;
  const k = keyOf(e);
  document.body.classList.add('kb'); // 有在用鍵盤 → 顯示鍵盤說明
  if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
  if (e.repeat) return;
  keys.add(k);
  if (k === 'e' || k === ' ') socket.emit('act', { on: true });
  if (k === 'q') socket.emit('skill');
  if (k === '1') socket.emit('item', { slot: 0 });
  if (k === '2') socket.emit('item', { slot: 1 });
  if (k === 'm') openBigMap();
  keyInput();
});
window.addEventListener('keyup', (e) => {
  const k = keyOf(e);
  keys.delete(k);
  if (S.screen !== 'game') return;
  if (k === 'e' || k === ' ') socket.emit('act', { on: false });
  keyInput();
});
window.addEventListener('blur', () => {
  if (!keys.size) return;
  const acting = keys.has('e') || keys.has(' ');
  keys.clear();
  if (S.screen === 'game') { if (acting) socket.emit('act', { on: false }); keyInput(); }
});
function keyInput() {
  if (joyId !== null) return;
  let x = 0, y = 0;
  if (keys.has('w') || keys.has('arrowup')) y -= 1;
  if (keys.has('s') || keys.has('arrowdown')) y += 1;
  if (keys.has('a') || keys.has('arrowleft')) x -= 1;
  if (keys.has('d') || keys.has('arrowright')) x += 1;
  const slow = keys.has('shift') ? 0.5 : 1;
  const m = Math.hypot(x, y) || 1;
  S.input = { x: (x / m) * slow, y: (y / m) * slow };
  sendInput(true);
}

// ── 按鈕 ──
const hold = (el, on, off) => {
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); on(); });
  el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off);
};
hold($('bAct'), () => socket.emit('act', { on: true }), () => socket.emit('act', { on: false }));
$('bSkill').addEventListener('pointerdown', (e) => { e.preventDefault(); if (S.me?.cd > 0) return toast(`技能還要 ${Math.ceil(S.me.cd)} 秒`); socket.emit('skill'); });
for (const i of [0, 1]) $('bItem' + i).addEventListener('pointerdown', (e) => { e.preventDefault(); socket.emit('item', { slot: i }); });
$('bMap').addEventListener('pointerdown', (e) => { e.preventDefault(); openBigMap(); });
$('bWatch').addEventListener('pointerdown', (e) => { e.preventDefault(); $('camPanel').classList.toggle('show'); $('sigPanel').classList.remove('show'); });
$('bSig').addEventListener('pointerdown', (e) => { e.preventDefault(); $('sigPanel').classList.toggle('show'); $('camPanel').classList.remove('show'); });

function buildSigPanel() {
  const p = $('sigPanel'); p.innerHTML = '';
  SIGNALS.forEach((t, i) => {
    const b = document.createElement('button'); b.textContent = t;
    b.onclick = () => { socket.emit('sig', { i }); p.classList.remove('show'); };
    p.appendChild(b);
  });
}
function buildCamPanel() {
  const p = $('camPanel'); p.innerHTML = '';
  if (S.role !== 'guard') return;
  const max = S.st.char === 'watcher' ? 2 : 1;
  S.st.cams.forEach((c, i) => {
    const b = document.createElement('button');
    b.textContent = `C${i + 1} ${S.st.rooms[c.room].name}`;
    b.onclick = () => {
      let w = S.watching.slice();
      if (w.includes(i)) w = w.filter((x) => x !== i);
      else { w.push(i); if (w.length > max) w.shift(); }
      S.watching = w;
      socket.emit('watch', { cams: w });
      [...p.children].forEach((bb, j) => bb.classList.toggle('on', w.includes(j)));
    };
    p.appendChild(b);
  });
  const stop = document.createElement('button'); stop.textContent = '離開監控';
  stop.onclick = () => { S.watching = []; socket.emit('watch', { cams: [] }); p.classList.remove('show'); [...p.children].forEach((bb) => bb.classList.remove('on')); };
  p.appendChild(stop);
}

// ── 結果 ──
socket.on('roundEnd', (d) => {
  const meTeam = d.teams.find((t) => t.id === S.pid)?.team;
  S.myTeam = meTeam;
  const win = d.winner === 'thief' ? '大盜獲勝！' : '守衛獲勝！';
  $('resTitle').textContent = S.isHost || !meTeam ? win : meTeam === d.winner ? `你們贏了！（${win}）` : `這局輸了（${win}）`;
  $('resTitle').style.color = d.winner === 'thief' ? 'var(--thief)' : 'var(--guard)';
  $('resReason').textContent = d.reason;
  $('resLoot').textContent = d.stolen.length ? `被偷走的文物：${d.stolen.join('、')}（${d.stolenValue} / ${d.totalValue}）` : '這局沒有文物被偷走';
  $('resNext').textContent = d.last ? (S.solo ? '馬上公布結果和電腦難度…' : '馬上公布最後結果…') : `${d.endsIn} 秒後進入下一局，陣營交換`;
  $('result').classList.add('show');
  S.watching = [];
});
socket.on('final', (d) => {
  $('result').classList.remove('show');
  const statBits = (st = {}) => [st.steal && `偷出 ${st.steal} 件`, st.rescue && `救人 ${st.rescue} 次`, st.catch && `抓到 ${st.catch} 次`, st.unmask && `識破變裝 ${st.unmask} 次`].filter(Boolean).join('、');
  if (d.solo) {
    // 單人挑戰：不排名，只說輸贏和自己的表現
    const w = d.history?.[0]?.winner;
    const me = d.scores.find((s) => s.id === S.pid);
    const won = w && S.myTeam === w;
    $('finalScoresTitle').textContent = '這局結果'; $('finalScores').style.listStyle = 'none';
    $('finalScores').innerHTML = `<li>${won ? '你們贏了！' : '這局輸了'}<small>${esc(d.history?.[0]?.reason || '')}</small></li>` +
      `<li>你的表現<small>${statBits(me?.stats) || '這局沒有偷出或抓到'}</small></li>`;
  } else {
    $('finalScoresTitle').textContent = '排名'; $('finalScores').style.listStyle = '';
    $('finalScores').innerHTML = d.scores.map((s) => `<li>${esc(s.name)}　${s.score} 分<small>${statBits(s.stats) || '—'}</small></li>`).join('');
  }
  $('finalArts').innerHTML = d.artifacts.map((a) => `
    <div class="art ${a.stolen ? 'stolen' : 'safe'}"><span class="tag">${a.stolen ? '被偷走・' + a.by.map(esc).join('、') : '守住了'}</span>
      <h3>${esc(a.name)}</h3><div class="m">${esc(a.museum)}</div><p>${esc(a.intro)}</p></div>`).join('');
  S.solo = !!d.solo;
  $('finalSolo').textContent = d.solo ? `這局電腦是：${d.solo.difficulty}（${d.solo.mode === '2v2' ? '2 對 2' : '1 對 1'}）` : '';
  $('btnFinalHome').style.display = d.solo ? 'inline-block' : 'none';
  $('btnBackLobby').textContent = d.solo ? '再來一局' : S.isHost ? '回大廳（可以再開一場）' : '回大廳';
  S.st = null;
  show('final');
});

// iPad：避免雙擊縮放、橡皮筋捲動
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('touchmove', (e) => { if (S.screen === 'game') e.preventDefault(); }, { passive: false });

// 測試用：網址加 ?debug=1 才開放，平常不會出現
if (params.get('debug') === '1') window.__mh = { S, socket };
