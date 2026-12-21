// 共用的移動與視線計算（伺服器判定、網頁預測都用同一份）

export const T = { FLOOR: 0, WALL: 1, PILLAR: 2, CASE: 3, BARS: 4, OUTSIDE: 5 };

// 擋路的格子
export function blocksMove(t) { return t === T.WALL || t === T.PILLAR || t === T.CASE || t === T.BARS || t === T.OUTSIDE; }
// 擋視線的格子（展櫃是玻璃、欄杆有縫，不擋）
export function blocksSight(t) { return t === T.WALL || t === T.PILLAR || t === T.OUTSIDE; }

// map: { w, h, tiles(Array), lockedTiles: Set of index（只擋大盜） }
export function tileAt(map, x, y) {
  if (x < 0 || y < 0 || x >= map.w || y >= map.h) return T.OUTSIDE;
  return map.tiles[y * map.w + x];
}

export function solidFor(map, tx, ty, isThief) {
  const t = tileAt(map, tx, ty);
  if (blocksMove(t)) return true;
  if (isThief && map.lockedTiles && map.lockedTiles.has(ty * map.w + tx)) return true;
  return false;
}

function collides(map, x, y, r, isThief) {
  const x0 = Math.floor(x - r), x1 = Math.floor(x + r);
  const y0 = Math.floor(y - r), y1 = Math.floor(y + r);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (!solidFor(map, tx, ty, isThief)) continue;
      // 圓形與方格最近點距離
      const cx = Math.max(tx, Math.min(x, tx + 1));
      const cy = Math.max(ty, Math.min(y, ty + 1));
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy < r * r) return true;
    }
  }
  return false;
}

// 分軸移動，撞牆會沿牆滑動
export function moveCircle(map, pos, dx, dy, r, isThief) {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 0.2));
  const sx = dx / steps, sy = dy / steps;
  let x = pos.x, y = pos.y;
  for (let i = 0; i < steps; i++) {
    if (!collides(map, x + sx, y, r, isThief)) x += sx;
    if (!collides(map, x, y + sy, r, isThief)) y += sy;
  }
  pos.x = x; pos.y = y;
  return pos;
}

// 兩點之間有沒有被牆或柱子擋住
export function lineOfSight(map, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const dist = Math.hypot(dx, dy);
  const n = Math.ceil(dist / 0.25);
  for (let i = 1; i < n; i++) {
    const x = ax + (dx * i) / n, y = ay + (dy * i) / n;
    if (blocksSight(tileAt(map, Math.floor(x), Math.floor(y)))) return false;
  }
  return true;
}

// 點到線段距離（判斷煙霧有沒有擋在中間）
export function segPointDist(ax, ay, bx, by, px, py) {
  const vx = bx - ax, vy = by - ay;
  const len2 = vx * vx + vy * vy || 1e-9;
  let t = ((px - ax) * vx + (py - ay) * vy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(ax + vx * t - px, ay + vy * t - py);
}

export function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
