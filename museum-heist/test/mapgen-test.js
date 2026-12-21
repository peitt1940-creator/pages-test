import { generateMap } from '../src/mapgen.js';
let ok = 0, fail = 0; const t0 = Date.now();
for (let s = 1; s <= 300; s++) {
  try { const m = generateMap(s * 101); if (m.artSpots.length === 6 && m.exits.length === 2 && m.breakers.length === 3) ok++; else { fail++; console.log('bad', s); } }
  catch (e) { fail++; console.log('err', s, e.message); }
}
console.log('maps ok', ok, 'fail', fail, 'ms/map', (Date.now() - t0) / 300);
const m = generateMap(42);
const ch = ['.', '#', 'P', 'c', '|', 'X'];
const g = [];
for (let y = 0; y < m.h; y++) { let row = ''; for (let x = 0; x < m.w; x++) row += ch[m.tiles[y * m.w + x]]; g.push(row.split('')); }
for (const a of m.artSpots) g[a.ty][a.tx] = 'A';
for (const e of m.exits) g[Math.min(m.h-1,Math.floor(e.y))][Math.min(m.w-1,Math.floor(e.x))] = 'E';
for (const c of m.cameras) g[Math.floor(c.y)][Math.floor(c.x)] = 'C';
console.log(g.map(r => r.join('')).join('\n'));
console.log(m.rooms.map(r => r.name + ':' + r.template).join(' / '));
