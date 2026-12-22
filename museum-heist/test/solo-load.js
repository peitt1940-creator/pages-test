// 單人房壓力測試：同時開 N 間 2對2 單人房，量每間收到畫面更新的間隔；第 N+1 間應該被擋
// 用法：PORT=10893 node test/solo-load.js [間數]
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';
const N = Number(process.argv[2]) || 8;
const PORT = 10893, BASE = `http://127.0.0.1:${PORT}`;
const srv = spawn('node', ['server.js'], { cwd: new URL('..', import.meta.url).pathname, env: { ...process.env, PORT, TEACHER_PASSWORD: 'x', FAST_TEST: '60' }, stdio: ['ignore', 'pipe', 'inherit'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(900);
const clients = [];
for (let i = 0; i < N + 1; i++) {
  const s = io(BASE, { transports: ['websocket'] });
  await new Promise((r) => s.on('connect', r));
  const c = { s, gaps: [], last: 0 };
  s.on('s', () => { const t = Date.now(); if (c.last) c.gaps.push(t - c.last); c.last = t; });
  const r = await new Promise((res) => s.emit('soloStart', { name: 'L' + i, mode: '2v2', team: i % 2 ? 'guard' : 'thief', char: i % 2 ? 'captain' : 'mover' }, res));
  c.ok = r.ok; c.msg = r.msg;
  clients.push(c);
}
import fs from 'node:fs';
const cpu = () => { const f = fs.readFileSync(`/proc/${srv.pid}/stat`, 'utf8').split(') ')[1].split(' '); return (Number(f[11]) + Number(f[12])) / 100; };
const c0 = cpu();
await sleep(20000);
const used = cpu() - c0;
const okN = clients.filter((c) => c.ok).length;
const all = clients.flatMap((c) => c.gaps.slice(5)).sort((a, b) => a - b);
const p = (q) => all[Math.floor(all.length * q)] || 0;
console.log(`開成功 ${okN} 間，第 ${N + 1} 間：${clients[N].ok ? '沒被擋（錯）' : '被擋：' + clients[N].msg}`);
console.log(`畫面更新間隔（應約 100ms）：中位數 ${p(0.5)}ms、95% ${p(0.95)}ms、最大 ${all[all.length - 1]}ms`);
console.log(`伺服器 CPU：20 秒用了 ${used.toFixed(2)} 秒 ＝ 平均 ${(used / 20).toFixed(3)} 顆核心（Render 免費方案約 0.1 顆）`);
for (const c of clients) c.s.close();
srv.kill();
process.exit(0);
