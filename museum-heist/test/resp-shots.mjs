// v1.4 響應式截圖：5 種尺寸 × 首頁、單人設定、選角、遊戲、結束，另加老師大廳
import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const OUT = process.env.OUT || '/tmp/resp'; fs.mkdirSync(OUT, { recursive: true });
const PORT = 10894, URL = `http://127.0.0.1:${PORT}`;
const srv = spawn('node', ['server.js'], { cwd: '/home/claude/mh', env: { ...process.env, PORT, TEACHER_PASSWORD: 'demo', FAST_TEST: process.env.ROUND || '25' }, stdio: ['ignore', 'pipe', 'pipe'] });
srv.stderr.on('data', (d) => console.log('[srv-err]', String(d)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(800);
const b = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: [...chromium.args, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'], headless: true });
const VPS = (process.env.VPS || 'phoneP:390x844:m,phoneL:844x390:m,padP:820x1180:m,padL:1180x820:m,desk:1440x900:d').split(',').map((s) => { const [n, wh, t] = s.split(':'); const [w, h] = wh.split('x').map(Number); return { n, w, h, mobile: t === 'm' }; });
const report = [];
const check = (p, tag) => p.evaluate((tag) => {
  const out = { tag, hscroll: document.documentElement.scrollWidth > innerWidth + 1, off: [] };
  const scr = document.querySelector('.screen.show');
  if (scr && scr.id === 'game') {
    for (const el of document.querySelectorAll('#game button, #minimap, .hud.top, #joyBase')) {
      const r = el.getBoundingClientRect(); if (!r.width || getComputedStyle(el).display === 'none' || el.offsetParent === null) continue;
      if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.off.push((el.id || el.className) + ` ${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}`);
    }
    // 上方資訊列和小地圖是否重疊
    const a = document.querySelector('.hud.top').getBoundingClientRect(), m = document.querySelector('#minimap').getBoundingClientRect();
    if (a.right > m.left && a.bottom > m.top && a.top < m.bottom) out.off.push('hud 和小地圖重疊');
  }
  return out;
}, tag);
async function run(vp) {
  const p = await b.newPage();
  await p.setViewport({ width: vp.w, height: vp.h, deviceScaleFactor: 1, isMobile: vp.mobile, hasTouch: vp.mobile, isLandscape: vp.w > vp.h });
  const errs = []; p.on('pageerror', (e) => errs.push('PAGEERR ' + e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push('console ' + m.text()); });
  const shot = async (k) => { await p.screenshot({ path: `${OUT}/${vp.n}_${k}.png` }); report.push(await check(p, `${vp.n}_${k}`)); };
  await p.goto(URL + '/?hq=1&debug=1'); await sleep(1500);
  await shot('0home');
  // 老師大廳
  await p.click('#btnTeacher'); await sleep(300); await shot('0bteacher');
  await p.type('#inPw', 'demo'); await p.click('#btnCreate'); await sleep(900); await shot('0clobby');
  await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await p.goto(URL + '/?hq=1&debug=1'); await sleep(1200);
  await p.click('#btnSolo'); await sleep(300);
  await p.type('#soloName', '午夜黑貓');
  await p.click('#solo [data-mode="2v2"]'); await p.click('#solo [data-team="thief"]'); await sleep(200);
  const cards = await p.$$('#soloChars .ccard'); await cards[1].click(); await sleep(200);
  await shot('1solo');
  await p.click('#btnSoloGo'); await sleep(900);
  await shot('2pick');
  await p.waitForFunction(() => window.__mh?.S?.st?.t0, { timeout: 40000 });
  await sleep(3500);
  await p.evaluate(() => { const { S, socket } = window.__mh; S.input = { x: 1, y: 0.3 }; socket.emit('in', { x: 1, y: 0.3 }); });
  await sleep(2500);
  if (!vp.mobile) { await p.keyboard.down('Shift'); await sleep(200); await p.keyboard.up('Shift'); }
  await shot('3game');
  for (let k = 0; k < 90; k++) { await sleep(1000); if (await p.$eval('#final', (e) => e.classList.contains('show')).catch(() => false)) break; }
  await sleep(1500);
  await shot('4final');
  await p.close();
  return { vp: vp.n, errs };
}
const res = [];
try { for (const vp of VPS) res.push(await run(vp)); } catch (e) { console.log('FAIL', e.message); }
console.log(JSON.stringify(res));
for (const r of report) if (r.hscroll || r.off.length) console.log('ISSUE', JSON.stringify(r));
console.log('checked', report.length);
await b.close(); srv.kill();
