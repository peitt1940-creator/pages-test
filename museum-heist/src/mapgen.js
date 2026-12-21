// 隨機產生博物館地圖：3×3 展廳、門、出口、監視器、感應裝置、展品位置
import { T, blocksMove } from '../public/shared/physics.js';
import { ROOM_NAMES, EXIT_NAMES } from '../public/shared/data.js';

const CELL = 11;           // 每間展廳含一面牆的寬度
const INNER = 10;          // 展廳內部 10×10 格
export const GRID = CELL * 3 + 1; // 34

// 展廳樣式（內部座標 0~9），P=柱子（擋視線），C=展櫃（不擋視線）
const TEMPLATES = [
  { name: '四柱廳', P: [[2, 2], [7, 2], [2, 7], [7, 7]], C: [] },
  { name: '中央展台', P: [], C: [[3, 4], [4, 4], [5, 4], [6, 4], [3, 5], [4, 5], [5, 5], [6, 5]] },
  { name: '雙排展櫃', P: [], C: [[2, 3], [3, 3], [6, 3], [7, 3], [2, 6], [3, 6], [6, 6], [7, 6]] },
  { name: '環形展櫃', P: [], C: [[3, 3], [4, 3], [5, 3], [6, 3], [3, 6], [4, 6], [5, 6], [6, 6], [3, 4], [6, 5]] },
  { name: '隔板廳', P: [[4, 2], [4, 3], [4, 4], [5, 5], [5, 6], [5, 7]], C: [] },
  { name: '空曠大廳', P: [[3, 4], [6, 5]], C: [] },
  { name: '角落展櫃', P: [], C: [[2, 2], [2, 3], [3, 2], [7, 7], [6, 7], [7, 6]] },
  { name: '斜列展台', P: [], C: [[2, 6], [3, 5], [6, 3], [7, 2]] },
];

function rng(seed) {
  // mulberry32
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, r) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function generateMap(seed = Date.now(), opts = {}) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const m = tryGenerate(seed + attempt * 7919, opts, attempt >= 25);
    if (m) return m;
  }
  throw new Error('地圖產生失敗');
}

function tryGenerate(seed, opts, plain) {
  const r = rng(seed);
  const w = GRID, h = GRID;
  const tiles = new Array(w * h).fill(T.FLOOR);
  const set = (x, y, t) => { tiles[y * w + x] = t; };
  const get = (x, y) => tiles[y * w + x];

  // 牆
  for (let i = 0; i < w; i++) {
    for (let k = 0; k <= 3; k++) { set(i, k * CELL, T.WALL); set(k * CELL, i, T.WALL); }
  }

  // 展廳
  const names = shuffle(ROOM_NAMES.slice(), r);
  const rooms = [];
  for (let cy = 0; cy < 3; cy++) for (let cx = 0; cx < 3; cx++) {
    rooms.push({ id: rooms.length, cx, cy, x0: cx * CELL + 1, y0: cy * CELL + 1, zone: cx, name: names[rooms.length] });
  }
  const roomAt = (x, y) => {
    const cx = Math.floor((x - 1) / CELL), cy = Math.floor((y - 1) / CELL);
    if (cx < 0 || cy < 0 || cx > 2 || cy > 2) return -1;
    const rm = rooms[cy * 3 + cx];
    if (x < rm.x0 || y < rm.y0 || x >= rm.x0 + INNER || y >= rm.y0 + INNER) return -1;
    return rm.id;
  };

  // 警衛室（不在正中央）
  const guardRoomId = shuffle([0, 1, 2, 3, 5, 6, 7, 8], r)[0];
  const guardRoom = rooms[guardRoomId];
  guardRoom.name = '警衛室';

  // 門：先做生成樹確保連通，再隨機加門
  const edges = [];
  for (let cy = 0; cy < 3; cy++) for (let cx = 0; cx < 3; cx++) {
    const a = cy * 3 + cx;
    if (cx < 2) edges.push([a, a + 1, 'V']);
    if (cy < 2) edges.push([a, a + 3, 'H']);
  }
  shuffle(edges, r);
  const parent = rooms.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const chosen = [];
  for (const e of edges) {
    if (find(e[0]) !== find(e[1])) { parent[find(e[0])] = find(e[1]); chosen.push(e); }
    else if (r() < 0.55) chosen.push(e);
  }
  const doors = [];
  for (const [a, b, dir] of chosen) {
    const ra = rooms[a];
    const off = 3 + Math.floor(r() * 3); // 3~5
    let t1, t2, cx, cy;
    if (dir === 'V') { // 左右相鄰，門開在直牆上
      const x = ra.x0 + INNER; t1 = [x, ra.y0 + off]; t2 = [x, ra.y0 + off + 1];
      cx = x + 0.5; cy = ra.y0 + off + 1;
    } else {
      const y = ra.y0 + INNER; t1 = [ra.x0 + off, y]; t2 = [ra.x0 + off + 1, y];
      cx = ra.x0 + off + 1; cy = y + 0.5;
    }
    set(t1[0], t1[1], T.FLOOR); set(t2[0], t2[1], T.FLOOR);
    doors.push({ id: doors.length, a, b, dir, tiles: [t1, t2], x: cx, y: cy });
  }

  // 監獄：警衛室內部左上角 2×2，欄杆圍起來
  const gx = guardRoom.x0, gy = guardRoom.y0;
  for (let i = 0; i <= 2; i++) { set(gx + 2, gy + i, T.BARS); set(gx + i, gy + 2, T.BARS); }
  const jail = { x: gx + 1, y: gy + 1, doorX: gx + 3.2, doorY: gy + 3.2, room: guardRoomId };

  // 展廳樣式
  const tplUsed = {};
  for (const rm of rooms) {
    if (rm.id === guardRoomId) { rm.template = '警衛室'; continue; }
    const tpl = plain ? TEMPLATES[5] : TEMPLATES[Math.floor(r() * TEMPLATES.length)];
    rm.template = tpl.name;
    for (const [px, py] of tpl.P) set(rm.x0 + px, rm.y0 + py, T.PILLAR);
    for (const [px, py] of tpl.C) set(rm.x0 + px, rm.y0 + py, T.CASE);
    tplUsed[rm.id] = tpl;
  }

  // 出口：四個方向各一個候選，開兩個
  const exitCands = [];
  {
    const top = rooms[Math.floor(r() * 3)];
    exitCands.push({ side: 'N', room: top.id, x: top.x0 + 4 + Math.floor(r() * 2) + 0.5, y: 1.0 });
    const right = rooms[2 + 3 * Math.floor(r() * 3)];
    exitCands.push({ side: 'E', room: right.id, x: GRID - 2 + 1.0, y: right.y0 + 4 + Math.floor(r() * 2) + 0.5 });
    const bottom = rooms[6 + Math.floor(r() * 3)];
    exitCands.push({ side: 'S', room: bottom.id, x: bottom.x0 + 4 + Math.floor(r() * 2) + 0.5, y: GRID - 2 + 1.0 });
    const left = rooms[3 * Math.floor(r() * 3)];
    exitCands.push({ side: 'W', room: left.id, x: 1.0, y: left.y0 + 4 + Math.floor(r() * 2) + 0.5 });
  }
  const exits = shuffle(exitCands.filter((e) => e.room !== guardRoomId), r).slice(0, 2)
    .map((e, i) => ({ ...e, id: i, name: EXIT_NAMES[e.side] }));
  if (exits.length < 2) return null;

  const isFree = (x, y) => get(x, y) === T.FLOOR;
  const nearDoorOrExit = (x, y) =>
    doors.some((d) => Math.abs(d.x - (x + 0.5)) + Math.abs(d.y - (y + 0.5)) < 3.2) ||
    exits.some((e) => Math.abs(e.x - (x + 0.5)) + Math.abs(e.y - (y + 0.5)) < 3.2);

  // 展品位置：放在展櫃上（把一格地板變成展櫃），每間展廳最多一件
  // v1.1：出口所在的展廳排到最後才用，避免大盜一出生就摸到文物
  const exitRoomIds = new Set(exits.map((e) => e.room));
  const nonGuard = rooms.filter((rm) => rm.id !== guardRoomId).map((rm) => rm.id);
  const artRooms = [...shuffle(nonGuard.filter((id) => !exitRoomIds.has(id)), r), ...shuffle(nonGuard.filter((id) => exitRoomIds.has(id)), r)];
  const artSpots = [];
  for (const rid of artRooms) {
    const rm = rooms[rid];
    const cands = [];
    for (let y = 2; y <= 7; y++) for (let x = 2; x <= 7; x++) {
      const tx = rm.x0 + x, ty = rm.y0 + y;
      if (isFree(tx, ty) && !nearDoorOrExit(tx, ty)) cands.push([tx, ty]);
    }
    if (!cands.length) continue;
    const [tx, ty] = cands[Math.floor(r() * cands.length)];
    set(tx, ty, T.CASE);
    artSpots.push({ room: rid, tx, ty, x: tx + 0.5, y: ty + 0.5 });
    if (artSpots.length >= (opts.artifacts || 6)) break;
  }
  if (artSpots.length < (opts.artifacts || 6)) return null;

  // 連通檢查：除了監獄內部，所有地板都要走得到
  const start = [guardRoom.x0 + 6, guardRoom.y0 + 6];
  if (!isFree(start[0], start[1])) return null;
  const seen = new Uint8Array(w * h);
  const q = [start];
  seen[start[1] * w + start[0]] = 1;
  while (q.length) {
    const [x, y] = q.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const i = ny * w + nx;
      if (seen[i] || blocksMove(tiles[i])) continue;
      seen[i] = 1; q.push([nx, ny]);
    }
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (tiles[y * w + x] !== T.FLOOR || seen[y * w + x]) continue;
    const inJail = x >= gx && x <= gx + 1 && y >= gy && y <= gy + 1;
    if (!inJail) return null;
  }
  // 每件展品旁邊要有走得到的格子
  for (const a of artSpots) {
    const ok = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen[(a.ty + dy) * w + a.tx + dx]);
    if (!ok) return null;
  }

  // 隨機取空地
  const freeTilesIn = (rid, margin = 1) => {
    const rm = rooms[rid];
    const out = [];
    for (let y = margin; y < INNER - margin; y++) for (let x = margin; x < INNER - margin; x++) {
      const tx = rm.x0 + x, ty = rm.y0 + y;
      if (isFree(tx, ty) && seen[ty * w + tx]) out.push([tx, ty]);
    }
    return out;
  };
  const used = new Set();
  const pick = (rid, margin, avoidDoors = true) => {
    const c = freeTilesIn(rid, margin).filter(([x, y]) => !used.has(y * w + x) && (!avoidDoors || !nearDoorOrExit(x, y)));
    if (!c.length) return null;
    const p = c[Math.floor(r() * c.length)];
    used.add(p[1] * w + p[0]);
    return p;
  };

  // 監視器：放在展廳內角落，朝展廳中心
  const cameras = [];
  const camRooms = shuffle(rooms.filter((rm) => rm.id !== guardRoomId).map((rm) => rm.id), r).slice(0, 6);
  for (const rid of camRooms) {
    const rm = rooms[rid];
    const corners = [[0.6, 0.6], [INNER - 0.6, 0.6], [0.6, INNER - 0.6], [INNER - 0.6, INNER - 0.6]];
    const [ox, oy] = corners[Math.floor(r() * 4)];
    const x = rm.x0 + ox, y = rm.y0 + oy;
    const base = Math.atan2(rm.y0 + INNER / 2 - y, rm.x0 + INNER / 2 - x);
    cameras.push({ id: cameras.length, room: rid, x, y, base, sweep: 0.75, period: 6 + r() * 2, phase: r() * 6, range: 8.5, half: 0.6 });
  }

  // 感應裝置
  const sensors = [];
  const laserDoors = shuffle(doors.slice(), r).slice(0, 3);
  for (const d of laserDoors) {
    sensors.push({ id: sensors.length, kind: 'laser', x: d.x, y: d.y, door: d.id, dir: d.dir, period: 4, on: 2.2, phase: r() * 4, hidden: false });
  }
  const plateRooms = shuffle(artSpots.map((a) => a.room), r).slice(0, 3);
  for (const rid of plateRooms) {
    const p = pick(rid, 1);
    if (p) sensors.push({ id: sensors.length, kind: 'plate', x: p[0] + 0.5, y: p[1] + 0.5, tx: p[0], ty: p[1], hidden: true });
  }
  const motionRooms = shuffle(rooms.filter((rm) => rm.id !== guardRoomId).map((rm) => rm.id), r).slice(0, 2);
  for (const rid of motionRooms) {
    const p = pick(rid, 2);
    if (p) sensors.push({ id: sensors.length, kind: 'motion', x: p[0] + 0.5, y: p[1] + 0.5, radius: 2.5, hidden: true });
  }

  // 配電箱：每一直排（照明區）一個
  const breakers = [];
  for (let zx = 0; zx < 3; zx++) {
    const cands = [rooms[3 + zx], rooms[zx], rooms[6 + zx]];
    for (const rm of cands) {
      const p = pick(rm.id, 1);
      if (p) { breakers.push({ id: zx, zone: zx, room: rm.id, x: p[0] + 0.5, y: p[1] + 0.5 }); break; }
    }
  }
  if (breakers.length < 3) return null;

  // 道具箱
  const boxes = [];
  const boxRooms = shuffle(rooms.filter((rm) => rm.id !== guardRoomId).map((rm) => rm.id), r).slice(0, 3);
  for (const rid of boxRooms) {
    const p = pick(rid, 1);
    if (p) boxes.push({ id: boxes.length, x: p[0] + 0.5, y: p[1] + 0.5 });
  }

  // 出生點
  const guardSpawn = { x: guardRoom.x0 + 6.5, y: guardRoom.y0 + 6.5 };
  const thiefSpawns = exits.map((e) => {
    const dx = e.side === 'W' ? 2 : e.side === 'E' ? -2 : 0;
    const dy = e.side === 'N' ? 2 : e.side === 'S' ? -2 : 0;
    return { x: e.x + dx, y: e.y + dy };
  });

  return {
    seed, w, h, tiles, rooms, doors, exits, jail, guardRoomId, cameras, sensors, breakers, boxes,
    artSpots, guardSpawn, thiefSpawns, roomAt,
  };
}
