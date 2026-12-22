// 博物館大盜：俯視 3D 畫面（全部用程式畫，不載外部模型或圖檔）
// v1.2：擬真美術——材質貼圖（大理石、木地板、磨石子）、陰影、反光、展櫃玻璃、文物細節
import * as THREE from '/vendor/three.module.min.js';
import { T } from '/shared/physics.js';
import { THIEF_CHARS, GUARD_CHARS } from '/shared/data.js';

const CHAR_COLOR = Object.fromEntries([...THIEF_CHARS, ...GUARD_CHARS].map((c) => [c.id, c.color]));

// ---------- 程式產生的貼圖（只做一次，換局重複使用） ----------
const TEX = new Map();
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function canvasTex(key, w, h, draw, { repeat = [1, 1], srgb = true } = {}) {
  let t = TEX.get(key);
  if (t) return t;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h, rng(key.length * 7919 + key.charCodeAt(0)));
  t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.userData.keep = true;
  TEX.set(key, t);
  return t;
}
function speckle(g, w, h, r, n, colors, size = [1, 2]) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[Math.floor(r() * colors.length)];
    const s = size[0] + r() * (size[1] - size[0]);
    g.fillRect(r() * w, r() * h, s, s);
  }
}
const shade = (hex, k) => { const c = new THREE.Color(hex); c.multiplyScalar(k); return '#' + c.getHexString(); };

const TEXTURES = {
  // 展區 0：拋光大理石方磚（1 格 = 1 公尺，貼圖涵蓋 4×4 公尺）
  marble: () => canvasTex('marble', 512, 512, (g, w, h, r) => {
    const n = 4, s = w / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const v = 0.94 + r() * 0.08;
      g.fillStyle = shade(0xddd6ca, v); g.fillRect(x * s, y * s, s, s);
      g.save(); g.beginPath(); g.rect(x * s, y * s, s, s); g.clip();
      for (let k = 0; k < 4; k++) {
        g.strokeStyle = `rgba(${90 + r() * 40},${85 + r() * 30},${80 + r() * 30},${0.12 + r() * 0.2})`;
        g.lineWidth = 0.6 + r() * 1.6;
        g.beginPath();
        let px = x * s + r() * s, py = y * s;
        g.moveTo(px, py);
        for (let j = 0; j < 6; j++) { px += (r() - 0.5) * s * 0.5; py += s / 6; g.lineTo(px, py); }
        g.stroke();
      }
      speckle(g, w, h, r, 40, ['rgba(255,255,255,0.25)', 'rgba(120,110,100,0.12)']);
      g.restore();
    }
    g.strokeStyle = 'rgba(70,62,55,0.55)'; g.lineWidth = 2;
    for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, h); g.stroke(); g.beginPath(); g.moveTo(0, i * s); g.lineTo(w, i * s); g.stroke(); }
  }, { repeat: [2.5, 2.5] }),
  // 展區 1：橡木長條地板（貼圖涵蓋 2×2 公尺）
  wood: () => canvasTex('wood', 512, 512, (g, w, h, r) => {
    const rows = 20, rh = h / rows;
    for (let i = 0; i < rows; i++) {
      let x = -r() * 200;
      while (x < w) {
        const len = 140 + r() * 200;
        const base = [0x8f5f36, 0x96653a, 0x895a33, 0x9a6a3d][Math.floor(r() * 4)];
        g.fillStyle = shade(base, 0.95 + r() * 0.1); g.fillRect(x, i * rh, len, rh);
        for (let k = 0; k < 6; k++) {
          g.strokeStyle = `rgba(40,22,10,${0.08 + r() * 0.12})`; g.lineWidth = 0.8;
          const yy = i * rh + r() * rh; g.beginPath(); g.moveTo(x, yy);
          g.bezierCurveTo(x + len * 0.3, yy + (r() - 0.5) * 6, x + len * 0.7, yy + (r() - 0.5) * 6, x + len, yy + (r() - 0.5) * 3); g.stroke();
        }
        g.fillStyle = 'rgba(30,16,8,0.45)'; g.fillRect(x, i * rh, 1.2, rh);
        x += len;
      }
      g.fillStyle = 'rgba(30,16,8,0.4)'; g.fillRect(0, i * rh, w, 1.2);
    }
  }, { repeat: [5, 5] }),
  // 展區 2：深色磨石子（貼圖涵蓋 5×5 公尺，含 1 公尺分隔銅條）
  terrazzo: () => canvasTex('terrazzo', 512, 512, (g, w, h, r) => {
    g.fillStyle = '#4a4f5a'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 9000, ['#5d6370', '#3a3e47', '#7a7f8a', '#2e3139'], [1, 2.5]);
    speckle(g, w, h, r, 700, ['#a9a39a', '#c9c2b5', '#8c6f5a', '#6e7f8f'], [2, 5]);
    g.strokeStyle = 'rgba(190,150,80,0.55)'; g.lineWidth = 2;
    const s = w / 5;
    for (let i = 0; i <= 5; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, h); g.stroke(); g.beginPath(); g.moveTo(0, i * s); g.lineTo(w, i * s); g.stroke(); }
  }, { repeat: [2, 2] }),
  // 警衛室：灰藍塑膠地磚
  vinyl: () => canvasTex('vinyl', 256, 256, (g, w, h, r) => {
    const n = 4, s = w / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { g.fillStyle = shade((x + y) % 2 ? 0x56657a : 0x4d5b6f, 0.95 + r() * 0.1); g.fillRect(x * s, y * s, s, s); }
    speckle(g, w, h, r, 1500, ['rgba(255,255,255,0.05)', 'rgba(0,0,0,0.08)']);
    g.strokeStyle = 'rgba(20,25,35,0.5)'; g.lineWidth = 1.5;
    for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, h); g.stroke(); g.beginPath(); g.moveTo(0, i * s); g.lineTo(w, i * s); g.stroke(); }
  }, { repeat: [5, 5] }),
  // 地毯（兩種顏色）
  rug: (tone) => canvasTex('rug' + tone, 512, 512, (g, w, h, r) => {
    const [bg, bd] = tone === 0 ? ['#6a1d28', '#c39a4c'] : ['#1f2f57', '#c9a75e'];
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = bd; g.lineWidth = 10; g.strokeRect(22, 22, w - 44, h - 44);
    g.lineWidth = 3; g.strokeRect(44, 44, w - 88, h - 88);
    g.fillStyle = bd; g.globalAlpha = 0.5;
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) {
      const cx = 90 + x * 66, cy = 90 + y * 66;
      g.beginPath(); g.moveTo(cx, cy - 16); g.lineTo(cx + 16, cy); g.lineTo(cx, cy + 16); g.lineTo(cx - 16, cy); g.closePath(); g.fill();
    }
    g.globalAlpha = 1;
    speckle(g, w, h, r, 12000, ['rgba(0,0,0,0.12)', 'rgba(255,255,255,0.05)']);
  }),
  // 牆面：上半米色灰泥、金色掛畫線、下半深色護牆木板、黑色踢腳板
  wallFace: () => canvasTex('wallFace', 128, 256, (g, w, h, r) => {
    g.fillStyle = '#d6cdbb'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 1800, ['rgba(255,255,255,0.12)', 'rgba(90,80,60,0.08)']);
    const rail = h * 0.55;
    g.fillStyle = '#4b3526'; g.fillRect(0, rail, w, h - rail);
    g.strokeStyle = 'rgba(25,15,8,0.6)'; g.lineWidth = 2; g.strokeRect(10, rail + 12, w - 20, h - rail - 40);
    g.fillStyle = 'rgba(255,220,170,0.08)'; g.fillRect(12, rail + 14, w - 24, 3);
    g.fillStyle = '#b8924a'; g.fillRect(0, rail - 5, w, 5);
    g.fillStyle = '#1c1612'; g.fillRect(0, h - 16, w, 16);
  }),
  // 牆頂：石材壓頂
  wallCap: () => canvasTex('wallCap', 128, 128, (g, w, h, r) => {
    g.fillStyle = '#c4a465'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 1400, ['rgba(110,80,40,0.14)', 'rgba(255,240,200,0.16)'], [1, 3]);
  }),
  // 館外：深色步道石磚
  pavers: () => canvasTex('pavers', 256, 256, (g, w, h, r) => {
    const rows = 8, rh = h / rows;
    for (let i = 0; i < rows; i++) for (let x = -(i % 2) * 32; x < w; x += 64) {
      g.fillStyle = shade(0x2b3038, 0.85 + r() * 0.3); g.fillRect(x + 1, i * rh + 1, 62, rh - 2);
    }
    speckle(g, w, h, r, 2500, ['rgba(255,255,255,0.04)', 'rgba(0,0,0,0.15)']);
  }, { repeat: [30, 30] }),
  doorSill: () => canvasTex('doorSill', 128, 128, (g, w, h, r) => {
    g.fillStyle = '#3d3a38'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 1500, ['#4a4744', '#2f2d2b', '#5a5652']);
    g.fillStyle = '#a8843f'; g.fillRect(0, 0, w, 4); g.fillRect(0, h - 4, w, 4);
  }),
  crate: () => canvasTex('crate', 128, 128, (g, w, h, r) => {
    g.fillStyle = '#7a5532'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) { g.fillStyle = shade(0x7a5532, 0.85 + r() * 0.3); g.fillRect(0, i * 32 + 1, w, 30); }
    g.fillStyle = '#4d331d'; g.fillRect(0, 0, w, 12); g.fillRect(0, h - 12, w, 12); g.fillRect(0, 0, 12, h); g.fillRect(w - 12, 0, 12, h);
    g.save(); g.translate(w / 2, h / 2); g.rotate(Math.PI / 4); g.fillRect(-w * 0.7, -6, w * 1.4, 12); g.restore();
    g.fillStyle = '#e8d7ff'; g.font = 'bold 48px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.globalAlpha = 0.85; g.fillText('?', w / 2, h / 2 + 2);
  }),
  breaker: () => canvasTex('breaker', 128, 192, (g, w, h, r) => {
    g.fillStyle = '#8b9096'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 800, ['rgba(255,255,255,0.08)', 'rgba(0,0,0,0.12)']);
    g.strokeStyle = '#555a60'; g.lineWidth = 4; g.strokeRect(8, 8, w - 16, h - 16);
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#1b1b1b' : '#f2c14e'; g.beginPath(); g.moveTo(i * 20 - 10, 20); g.lineTo(i * 20 + 10, 20); g.lineTo(i * 20 - 10, 40); g.lineTo(i * 20 - 30, 40); g.fill(); }
    g.fillStyle = '#f2c14e'; g.beginPath(); g.moveTo(w / 2 + 8, 70); g.lineTo(w / 2 - 14, 112); g.lineTo(w / 2, 112); g.lineTo(w / 2 - 8, 150); g.lineTo(w / 2 + 16, 104); g.lineTo(w / 2 + 2, 104); g.closePath(); g.fill();
  }),
  plate: () => canvasTex('plate', 128, 128, (g, w, h) => {
    g.fillStyle = '#5c6068'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(20,20,25,0.6)'; g.lineWidth = 2;
    for (let i = 8; i < w; i += 14) { g.beginPath(); g.moveTo(i, 4); g.lineTo(i, h - 4); g.stroke(); }
    g.strokeStyle = '#b06bff'; g.lineWidth = 4; g.strokeRect(3, 3, w - 6, h - 6);
  }),
  painting: () => canvasTex('painting', 256, 320, (g, w, h, r) => {
    const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, '#5f6b4a'); bg.addColorStop(0.5, '#6e6a45'); bg.addColorStop(1, '#3b3523'); g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(160,170,140,0.35)'; g.beginPath(); g.moveTo(0, 120); g.bezierCurveTo(60, 90, 120, 140, 256, 100); g.lineTo(256, 150); g.lineTo(0, 170); g.fill();
    g.fillStyle = '#2a2116'; g.beginPath(); g.ellipse(128, 300, 110, 150, 0, Math.PI, 0); g.fill();
    g.fillStyle = '#1e1810'; g.beginPath(); g.ellipse(128, 110, 52, 70, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#c9a274'; g.beginPath(); g.ellipse(128, 112, 34, 46, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(108, 170); g.lineTo(148, 170); g.lineTo(170, 230); g.lineTo(86, 230); g.closePath(); g.fill();
    g.fillStyle = '#c29a6c'; g.beginPath(); g.ellipse(120, 280, 40, 14, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(70,40,20,0.5)'; g.lineWidth = 2; g.beginPath(); g.moveTo(118, 132); g.quadraticCurveTo(128, 136, 140, 131); g.stroke();
    speckle(g, w, h, r, 4000, ['rgba(0,0,0,0.06)', 'rgba(255,230,180,0.05)']);
    const vg = g.createRadialGradient(128, 160, 60, 128, 160, 200); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.45)'); g.fillStyle = vg; g.fillRect(0, 0, w, h);
  }),
  stele: () => canvasTex('stele', 256, 384, (g, w, h, r) => {
    g.fillStyle = '#34343c'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, r, 6000, ['#3f3f48', '#2a2a30', '#4a4a52', '#26262b'], [1, 3]);
    g.fillStyle = 'rgba(200,200,210,0.55)';
    for (let y = 20; y < 130; y += 14) for (let x = 14; x < w - 14; x += 12) { if (r() < 0.8) { const k = r(); if (k < 0.3) g.fillRect(x, y, 6, 8); else if (k < 0.6) { g.beginPath(); g.arc(x + 4, y + 4, 3.5, 0, Math.PI * 2); g.fill(); } else g.fillRect(x, y + 3, 9, 2); } }
    g.strokeStyle = 'rgba(200,200,210,0.5)'; g.lineWidth = 1.5;
    for (let y = 150; y < 240; y += 10) { g.beginPath(); g.moveTo(14, y); for (let x = 14; x < w - 14; x += 6) g.lineTo(x, y + (r() - 0.5) * 6); g.stroke(); }
    g.font = '11px serif'; const GR = 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ';
    for (let y = 262; y < h - 14; y += 13) { let s = ''; for (let i = 0; i < 30; i++) s += GR[Math.floor(r() * GR.length)]; g.fillText(s, 14, y); }
  }),
  nemes: () => canvasTex('nemes', 64, 256, (g, w, h) => {
    for (let y = 0; y < h; y += 16) { g.fillStyle = (y / 16) % 2 ? '#1f3a9e' : '#e9b93a'; g.fillRect(0, y, w, 16); }
  }, { repeat: [1, 1] }),
  glow: () => canvasTex('glow', 128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }),
  smoke: () => canvasTex('smoke', 128, 128, (g, w, h, r) => {
    for (let i = 0; i < 26; i++) {
      const x = w / 2 + (r() - 0.5) * w * 0.5, y = h / 2 + (r() - 0.5) * h * 0.5, rad = 18 + r() * 30;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(235,238,242,0.35)'); gr.addColorStop(1, 'rgba(235,238,242,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }
  }),
};

// 簡易「室內環境光」：讓玻璃、金屬、大理石有反光
function makeEnvMap(renderer) {
  const sc = new THREE.Scene();
  sc.add(new THREE.Mesh(new THREE.BoxGeometry(20, 10, 20), new THREE.MeshBasicMaterial({ color: 0x2a2a33, side: THREE.BackSide })));
  const lamp = (x, y, z, sx, sz, c) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.2, sz), new THREE.MeshBasicMaterial({ color: c })); m.position.set(x, y, z); sc.add(m); };
  lamp(0, 4.8, 0, 6, 6, 0xfff1dc); lamp(-6, 4.8, -5, 2, 2, 0xffd9a8); lamp(6, 4.8, 5, 2, 2, 0xffd9a8);
  const side = new THREE.Mesh(new THREE.BoxGeometry(0.2, 3, 8), new THREE.MeshBasicMaterial({ color: 0x9fb4ff })); side.position.set(9.8, 2, 0); sc.add(side);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(sc, 0.04);
  pm.dispose();
  rt.texture.userData.keep = true;
  return rt.texture;
}

const NO_AUTO_LOW = typeof location !== 'undefined' && new URLSearchParams(location.search).has('hq');
const std = (opts) => new THREE.MeshStandardMaterial(opts);
const additive = (map, color, opacity) => new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
const V2 = (pts) => pts.map((p) => new THREE.Vector2(p[0], p[1]));

export class View {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.pixelRatio = Math.min(2, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setClearColor(0x0b0e1a);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.envMap = makeEnvMap(this.renderer);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 200);
    this.camTarget = new THREE.Vector3(17, 0, 17);
    this.camPos = new THREE.Vector3(17, 20, 28);
    this.ents = new Map();
    this.perf = { frames: 0, t0: performance.now(), level: 0 };
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // v1.4：直拿的手機或平板，畫面變窄，把垂直視角放大，左右看到的範圍維持跟橫拿差不多
    const a = w / h, base = 42;
    if (a < 1.25) {
      const hf = 2 * Math.atan(Math.tan((base / 2) * Math.PI / 180) * 1.25);
      this.camera.fov = Math.min(78, 2 * Math.atan(Math.tan(hf / 2) / a) * 180 / Math.PI);
    } else this.camera.fov = base;
    this.camera.updateProjectionMatrix();
  }

  clear() {
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) [].concat(o.material).forEach((m) => { if (m.map && !m.map.userData.keep) m.map.dispose(); m.dispose(); });
    });
    this.scene = new THREE.Scene();
    this.ents = new Map();
  }

  build(st, role) {
    this.clear();
    this.st = st; this.role = role;
    const S = this.scene;
    S.environment = this.envMap;
    S.environmentIntensity = 0.55;

    // 燈光：夜間博物館——偏冷的環境光＋一盞投陰影的主燈
    const hemi = new THREE.HemisphereLight(0xc4d2ff, 0x2a2230, 0.9);
    S.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff0dc, 2.1);
    sun.position.set(26, 30, 25);
    sun.target.position.set(17, 0, 17);
    sun.castShadow = this.perf.level < 1;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera; sc.left = -26; sc.right = 26; sc.top = 26; sc.bottom = -26; sc.near = 5; sc.far = 80;
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
    S.add(sun); S.add(sun.target);
    this.sun = sun;
    this.ambient = hemi;

    const { w, h } = st;
    const tiles = st.tiles;
    const tileAt = (x, y) => Number(tiles[y * w + x]);
    const glowTex = TEXTURES.glow();

    // 館外地面
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(140, 140).rotateX(-Math.PI / 2), std({ map: TEXTURES.pavers(), roughness: 0.95, color: 0x9aa0aa }));
    ground.position.set(w / 2, -0.02, h / 2); ground.receiveShadow = true; S.add(ground);

    // 地板：每個展區一種材質（大理石／木地板／磨石子），警衛室是塑膠地磚
    const floorMat = (r) => {
      if (r.id === st.guardRoomId) return std({ map: TEXTURES.vinyl(), roughness: 0.6 });
      if (r.zone === 0) return std({ map: TEXTURES.marble(), color: 0x9c968c, roughness: 0.25, envMapIntensity: 0.9 });
      if (r.zone === 1) return std({ map: TEXTURES.wood(), roughness: 0.45 });
      return std({ map: TEXTURES.terrazzo(), roughness: 0.32 });
    };
    this.roomFloors = [];
    for (const r of st.rooms) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2), floorMat(r));
      m.position.set(r.x0 + 5, 0, r.y0 + 5);
      m.receiveShadow = true;
      m.userData.base = new THREE.Color(0xffffff);
      S.add(m); this.roomFloors.push(m);
      // 一半的展廳鋪地毯
      if (r.id !== st.guardRoomId && r.id % 2 === 0) {
        const rug = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 5.6).rotateX(-Math.PI / 2), std({ map: TEXTURES.rug(r.id % 4 === 0 ? 0 : 1), roughness: 0.95 }));
        rug.position.set(r.x0 + 5, 0.008, r.y0 + 5); rug.receiveShadow = true; S.add(rug);
      }
      // 天花板投射燈打在地上的光暈
      for (const [dx, dy] of [[2.6, 2.6], [7.4, 2.6], [2.6, 7.4], [7.4, 7.4]]) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 4.2).rotateX(-Math.PI / 2), additive(glowTex, 0xffd9a0, 0.14));
        p.position.set(r.x0 + dx, 0.012, r.y0 + dy); S.add(p);
      }
      const lbl = this.textPlane(r.name, 3.6, 0.6, 'rgba(255,240,215,0.6)');
      lbl.position.set(r.x0 + 5, 0.02, r.y0 + 9.3); S.add(lbl);
    }
    // 門口地板（深色石材門檻）
    const sillMat = std({ map: TEXTURES.doorSill(), roughness: 0.4 });
    for (const d of st.doors) for (const [x, y] of d.tiles) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), sillMat);
      m.position.set(x + 0.5, 0.001, y + 0.5); m.receiveShadow = true; S.add(m);
    }

    // 牆、柱、展櫃、欄杆（用 Instanced 省效能）
    const counts = { [T.WALL]: 0, [T.PILLAR]: 0, [T.CASE]: 0, [T.BARS]: 0 };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const t = tileAt(x, y); if (t in counts) counts[t]++; }
    const ims = [];
    const mk = (geo, mat, n, cast = true) => { const im = new THREE.InstancedMesh(geo, mat, Math.max(1, n)); im.count = 0; im.castShadow = cast; im.receiveShadow = true; S.add(im); ims.push(im); return im; };
    const walls = mk(new THREE.BoxGeometry(1, 1.4, 1), std({ map: TEXTURES.wallFace(), roughness: 0.85 }), counts[T.WALL]);
    const wallTops = mk(new THREE.BoxGeometry(1.02, 0.08, 1.02), std({ map: TEXTURES.wallCap(), roughness: 0.6 }), counts[T.WALL]);
    const marbleWhite = std({ color: 0xece6da, roughness: 0.35, envMapIntensity: 0.9 });
    const pBase = mk(new THREE.BoxGeometry(0.86, 0.16, 0.86), marbleWhite, counts[T.PILLAR]);
    const pShaft = mk(new THREE.CylinderGeometry(0.33, 0.37, 1.5, 16), std({ color: 0xece6da, roughness: 0.35, flatShading: true }), counts[T.PILLAR]);
    const pRing = mk(new THREE.TorusGeometry(0.36, 0.05, 6, 16).rotateX(Math.PI / 2), marbleWhite, counts[T.PILLAR] * 2);
    const pCap = mk(new THREE.BoxGeometry(0.84, 0.14, 0.84), marbleWhite, counts[T.PILLAR]);
    // 展櫃：白色展台＋深色底座＋玻璃罩＋黃銅頂框
    const plinth = mk(new THREE.BoxGeometry(0.8, 0.66, 0.8), std({ color: 0xe9e4da, roughness: 0.7 }), counts[T.CASE]);
    const plinthFoot = mk(new THREE.BoxGeometry(0.84, 0.06, 0.84), std({ color: 0x222024, roughness: 0.5 }), counts[T.CASE]);
    const brassMat = std({ color: 0xc9a24f, metalness: 0.9, roughness: 0.3 });
    const frameEdge = mk(new THREE.BoxGeometry(0.8, 0.03, 0.03), brassMat, counts[T.CASE] * 4);
    const framePost = mk(new THREE.BoxGeometry(0.03, 0.62, 0.03), brassMat, counts[T.CASE] * 4);
    const glass = mk(new THREE.BoxGeometry(0.76, 0.62, 0.76), std({ color: 0xdff3ff, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.16, envMapIntensity: 2.2, depthWrite: false }), counts[T.CASE], false);
    glass.renderOrder = 2;
    // 鐵欄杆：每格 4 根直桿＋上下橫桿
    const steel = std({ color: 0x6f7682, metalness: 0.85, roughness: 0.35 });
    const rods = mk(new THREE.CylinderGeometry(0.035, 0.035, 1.3, 6), steel, counts[T.BARS] * 4);
    const rails = mk(new THREE.BoxGeometry(1, 0.06, 0.08), steel, counts[T.BARS] * 2);
    // 空展櫃放裝飾品（陶瓶、碗、半身像），讓展廳不空
    const artTiles = new Set(st.arts.map((a) => Math.floor(a.y) * w + Math.floor(a.x)));
    const vase = mk(new THREE.LatheGeometry(V2([[0, 0], [0.09, 0], [0.12, 0.08], [0.15, 0.2], [0.11, 0.33], [0.06, 0.4], [0.075, 0.46], [0, 0.46]]), 18), std({ color: 0xffffff, roughness: 0.35 }), counts[T.CASE]);
    const bowl = mk(new THREE.LatheGeometry(V2([[0, 0], [0.07, 0], [0.09, 0.02], [0.18, 0.12], [0.2, 0.16], [0.18, 0.16], [0.08, 0.05], [0, 0.04]]), 20), std({ color: 0xffffff, roughness: 0.4, metalness: 0.3 }), counts[T.CASE]);
    const bustMat = std({ color: 0xe8e2d6, roughness: 0.5 });
    const bustH = mk(new THREE.SphereGeometry(0.11, 14, 10).translate(0, 0.38, 0), bustMat, counts[T.CASE]);
    const bustB = mk(new THREE.CylinderGeometry(0.07, 0.15, 0.27, 12).translate(0, 0.14, 0), bustMat, counts[T.CASE]);
    const vaseColors = [0x2f5d8c, 0x8b3a2a, 0x2e6b4f, 0xd9cfb8, 0x6a4a8c];
    const bowlColors = [0xb8863b, 0x6f7d4c, 0xc9b48a];
    const M = new THREE.Matrix4(), C = new THREE.Color();
    const put = (im, m) => im.setMatrixAt(im.count++, m);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = tileAt(x, y);
      const cx = x + 0.5, cz = y + 0.5;
      if (t === T.WALL) {
        put(walls, M.makeTranslation(cx, 0.7, cz));
        put(wallTops, M.makeTranslation(cx, 1.44, cz));
      } else if (t === T.PILLAR) {
        put(pBase, M.makeTranslation(cx, 0.08, cz));
        put(pShaft, M.makeTranslation(cx, 0.91, cz));
        put(pRing, M.makeTranslation(cx, 0.2, cz));
        put(pRing, M.makeTranslation(cx, 1.62, cz));
        put(pCap, M.makeTranslation(cx, 1.73, cz));
      } else if (t === T.CASE) {
        put(plinth, M.makeTranslation(cx, 0.36, cz));
        put(plinthFoot, M.makeTranslation(cx, 0.03, cz));
        put(glass, M.makeTranslation(cx, 1.0, cz));
        for (let k = 0; k < 4; k++) {
          const ox = [0, 0, -0.385, 0.385][k], oz = [-0.385, 0.385, 0, 0][k];
          put(frameEdge, M.makeRotationY(k < 2 ? 0 : Math.PI / 2).setPosition(cx + ox, 1.315, cz + oz));
          put(framePost, M.makeTranslation(cx + (k % 2 ? 0.385 : -0.385), 1.0, cz + (k < 2 ? 0.385 : -0.385)));
        }
        if (!artTiles.has(y * w + x)) {
          const k = (x * 7 + y * 13) % 3;
          M.makeRotationY((x * 31 + y * 17) % 6).setPosition(cx, 0.69, cz);
          if (k === 0) { vase.setColorAt(vase.count, C.setHex(vaseColors[(x + y) % vaseColors.length])); put(vase, M); }
          else if (k === 1) { bowl.setColorAt(bowl.count, C.setHex(bowlColors[(x + 2 * y) % bowlColors.length])); put(bowl, M); }
          else { put(bustH, M); put(bustB, M); }
        }
      } else if (t === T.BARS) {
        const horiz = tileAt(x - 1, y) === T.BARS || tileAt(x + 1, y) === T.BARS;
        for (let i = 0; i < 4; i++) {
          const o = -0.375 + i * 0.25;
          put(rods, M.makeTranslation(horiz ? cx + o : cx, 0.65, horiz ? cz : cz + o));
        }
        for (const yy of [0.08, 1.25]) put(rails, M.makeRotationY(horiz ? 0 : Math.PI / 2).setPosition(cx, yy, cz));
      }
    }
    for (const im of ims) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }

    // 監獄標示
    const jl = this.textPlane('監獄', 1.6, 0.5, '#ff9b9b');
    jl.position.set(st.jail.x, 0.03, st.jail.y); S.add(jl);
    const jd = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.65, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff9b9b, transparent: true, opacity: 0.6 }));
    jd.position.set(st.jail.doorX, 0.03, st.jail.doorY); S.add(jd);

    // 出口：綠色光圈＋逃生燈的綠光
    this.exitMeshes = st.exits.map((e) => {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 1.1, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x5fd68a, transparent: true, opacity: 0.7 }));
      ring.position.y = 0.04; g.add(ring);
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4).rotateX(-Math.PI / 2), additive(glowTex, 0x5fd68a, 0.45));
      glow.position.y = 0.03; g.add(glow);
      const lbl = this.textSprite('出口・' + e.name, '#5fd68a'); lbl.position.y = 1.6; g.add(lbl);
      g.position.set(e.x, 0, e.y); S.add(g); return g;
    });

    // 展品：展櫃裡的文物＋從上方打下的聚光（第一個子物件是會旋轉的文物本體）
    this.artMeshes = st.arts.map((a) => {
      const g = new THREE.Group();
      g.add(this.artifactMesh(a.shape));
      g.position.set(a.x, 0.69, a.y);
      const spot = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2), additive(glowTex, a.treasure ? 0xffd27a : 0xfff0d0, a.treasure ? 0.5 : 0.3));
      spot.position.y = -0.675; g.add(spot);
      if (a.treasure) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.52, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf2c14e }));
        ring.position.y = 0.005; g.add(ring);
      }
      const lbl = this.textSprite(a.name + (a.treasure ? '★' : ''), a.treasure ? '#f2c14e' : '#e6e6e6', role === 'host' ? 1.4 : 0.8);
      lbl.position.y = 1.15; g.add(lbl);
      S.add(g); return g;
    });

    // 監視器：支架＋白色機身＋鏡頭＋紅燈
    this.camMeshes = st.cams.map((c) => {
      const g = new THREE.Group();
      const head = new THREE.Group(); head.position.y = 1.62; g.add(head);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.2), std({ color: 0xe8e8ea, roughness: 0.4 }));
      body.position.x = 0.12; body.castShadow = true; head.add(body);
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.06, 12).rotateZ(Math.PI / 2), std({ color: 0x111111, roughness: 0.1, metalness: 0.5 }));
      lens.position.x = 0.33; head.add(lens);
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 4), new THREE.MeshBasicMaterial({ color: 0xff3030 }));
      led.position.set(0.3, 0.08, 0.07); head.add(led);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.25, 0.06), std({ color: 0x333336, roughness: 0.5 }));
      arm.position.y = 1.78; g.add(arm);
      const cone = new THREE.Mesh(new THREE.CircleGeometry(c.range, 24, -c.half, c.half * 2).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xffb84d, transparent: true, opacity: 0.2, depthWrite: false }));
      cone.position.y = 0.05; g.add(cone);
      g.position.set(c.x, 0, c.y);
      g.userData = { c, cone, body, led };
      S.add(g); return g;
    });

    // 感應器
    this.sensorMeshes = st.sensors.map((s) => {
      let m;
      if (s.kind === 'laser') {
        const len = 2.1, V = s.dir === 'V';
        m = new THREE.Group();
        const beam = new THREE.Mesh(new THREE.BoxGeometry(V ? 0.035 : len, 0.035, V ? len : 0.035), new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
        beam.position.y = 0.5; m.add(beam);
        const haze = new THREE.Mesh(new THREE.BoxGeometry(V ? 0.16 : len, 0.16, V ? len : 0.16), new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false }));
        haze.position.y = 0.5; m.add(haze);
        m.position.set(s.x, 0, s.y);
      } else if (s.kind === 'plate') {
        m = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.03, 0.9), std({ map: TEXTURES.plate(), roughness: 0.4, metalness: 0.6 }));
        m.position.set(s.x, 0.015, s.y); m.receiveShadow = true;
      } else {
        m = new THREE.Group();
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.08, 16), std({ color: 0xf0f0f0, roughness: 0.5 }));
        base.position.y = 0.04; m.add(base);
        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), std({ color: 0x3a1a18, roughness: 0.1, metalness: 0.2 }));
        dome.position.y = 0.08; m.add(dome);
        const ring = new THREE.Mesh(new THREE.RingGeometry(s.radius - 0.06, s.radius, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff7a59, transparent: true, opacity: 0.35 }));
        ring.position.y = 0.03; m.add(ring);
        m.position.set(s.x, 0, s.y);
      }
      m.userData = { s };
      S.add(m); return m;
    });

    // 配電箱
    const brMat = std({ map: TEXTURES.breaker(), roughness: 0.45, metalness: 0.6 });
    for (const b of st.breakers) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.85, 0.3), brMat);
      m.position.set(b.x, 0.425, b.y); m.castShadow = true; m.receiveShadow = true; S.add(m);
      const l = this.textSprite('配電箱', '#f2c14e', 0.7); l.position.set(b.x, 1.2, b.y); S.add(l);
    }
    // 道具箱：木箱＋紫色光暈
    const crateMat = std({ map: TEXTURES.crate(), roughness: 0.8, emissive: 0x3a1a77, emissiveIntensity: 0.4 });
    this.boxMeshes = st.boxes.map((b) => {
      const g = new THREE.Group();
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), crateMat); crate.castShadow = true; g.add(crate);
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6).rotateX(-Math.PI / 2), additive(glowTex, 0xa070ff, 0.5));
      glow.position.y = 0.02; g.add(glow);
      g.position.set(b.x, 0, b.y); g.userData = { crate };
      S.add(g); return g;
    });

    // 門鎖：紅色柵欄
    this.doorMeshes = st.doors.map((d) => {
      const g = new THREE.Group();
      const bar = new THREE.Mesh(new THREE.BoxGeometry(d.dir === 'V' ? 0.2 : 2, 1.2, d.dir === 'V' ? 2 : 0.2), std({ color: 0xd94a4a, emissive: 0x551010, transparent: true, opacity: 0.78, metalness: 0.3, roughness: 0.3 }));
      bar.position.y = 0.6; g.add(bar);
      g.position.set(d.x, 0, d.y); g.visible = false; g.userData = { bar };
      S.add(g); return g;
    });

    // 停電遮罩（每一直排一塊）與強光
    this.darkPlanes = [0, 1, 2].map((z) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(11, 34).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000008, transparent: true, opacity: 0.6, depthWrite: false }));
      m.position.set(z * 11 + 6, 2.2, 17); m.visible = false; S.add(m); return m;
    });
    this.lightPlanes = st.rooms.map((r) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfff6c8, transparent: true, opacity: 0.25, depthWrite: false }));
      m.position.set(r.x0 + 5, 1.6, r.y0 + 5); m.visible = false; S.add(m); return m;
    });

    // 煙霧、警報（用池子重複使用）
    this.smokePool = []; this.alarmPool = []; this.tempPool = [];

    if (role === 'host') {
      this.camTarget.set(14.8, 0, 17.8);
      this.camPos.set(14.8, 41, 38);
    }
  }

  textCanvas(text, color, scale = 1) {
    const c = document.createElement('canvas');
    const fs = 48;
    const ctx = c.getContext('2d');
    ctx.font = `700 ${fs}px "PingFang TC","Noto Sans TC",sans-serif`;
    const w = Math.ceil(ctx.measureText(text).width) + 24;
    c.width = w; c.height = fs + 20;
    ctx.font = `700 ${fs}px "PingFang TC","Noto Sans TC",sans-serif`;
    ctx.fillStyle = 'rgba(10,14,26,0.65)';
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(0, 0, w, c.height, 14) : ctx.rect(0, 0, w, c.height); ctx.fill();
    ctx.fillStyle = color; ctx.textBaseline = 'middle'; ctx.fillText(text, 12, c.height / 2 + 2);
    return { c, aspect: w / c.height };
  }

  textSprite(text, color = '#fff', scale = 1) {
    const { c, aspect } = this.textCanvas(text, color);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    const hgt = 0.42 * scale;
    sp.scale.set(hgt * aspect, hgt, 1);
    sp.renderOrder = 10;
    return sp;
  }

  textPlane(text, wid, hgt, color) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 96;
    const ctx = c.getContext('2d');
    ctx.font = '700 64px "PingFang TC","Noto Sans TC",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = color; ctx.fillText(text, 256, 50);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(wid, hgt * 1.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    return m;
  }

  // 文物模型：高度不超過 0.55、底面不超過 0.6（要放進玻璃罩）
  artifactMesh(shape) {
    const g = new THREE.Group();
    const add = (geo, mat, x = 0, y = 0, z = 0, parent = g) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
    const gold = std({ color: 0xe7b53c, metalness: 1, roughness: 0.22 });
    const woodStand = std({ color: 0x3a2417, roughness: 0.5 });
    switch (shape) {
      case 'cabbage': { // 翠玉白菜：白色菜梗漸層到翠綠菜葉，葉上有小蟲
        const white = std({ color: 0xf0f1e6, roughness: 0.18, envMapIntensity: 1.3 });
        const green = std({ color: 0x3e9b57, roughness: 0.22, emissive: 0x0b2a12, envMapIntensity: 1.3 });
        add(new THREE.BoxGeometry(0.4, 0.04, 0.18), woodStand, 0, 0.02);
        const cab = new THREE.Group(); cab.position.y = 0.11; cab.rotation.z = Math.PI / 2 - 0.15; g.add(cab);
        add(new THREE.LatheGeometry(V2([[0, -0.17], [0.05, -0.17], [0.08, -0.08], [0.09, 0.02], [0.06, 0.08], [0, 0.08]]), 16), white, 0, 0, 0, cab);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const leaf = add(new THREE.SphereGeometry(1, 12, 10), green, Math.cos(a) * 0.045, 0.1, Math.sin(a) * 0.045, cab);
          leaf.scale.set(0.06, 0.13, 0.035); leaf.rotation.set(Math.sin(a) * 0.35, a, -Math.cos(a) * 0.35);
        }
        add(new THREE.CapsuleGeometry(0.012, 0.035, 4, 6), std({ color: 0x1f5e2c, roughness: 0.3 }), 0.06, 0.2, 0.02, cab).rotation.z = 0.8;
        break;
      }
      case 'meat': { // 肉形石：層層紋理、表面有毛孔，放在金色托座上
        add(new THREE.LatheGeometry(V2([[0, 0], [0.14, 0], [0.12, 0.04], [0.15, 0.06], [0.13, 0.08], [0, 0.08]]), 20), gold, 0, 0);
        const geo = new THREE.SphereGeometry(1, 36, 18);
        const pos = geo.attributes.position, col = [];
        const bands = [0xd2a56a, 0xf0dcb6, 0xb8703c, 0xf3e3c2, 0xa55a2c, 0x5a2a12];
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
          const n = 1 + 0.06 * Math.sin(x * 9 + z * 7) * Math.cos(z * 11) + (y > 0.6 ? 0.03 * Math.sin(x * 40) * Math.sin(z * 40) : 0);
          pos.setXYZ(i, x * n, Math.max(-0.75, y) * n, z * n);
          const b = Math.min(bands.length - 1, Math.max(0, Math.floor(((y + 1) / 2) * bands.length + Math.sin(x * 6) * 0.4)));
          const c = new THREE.Color(bands[b]); if (y > 0.85) c.multiplyScalar(0.8 + 0.2 * Math.sin(x * 50 + z * 37));
          col.push(c.r, c.g, c.b);
        }
        geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.computeVertexNormals();
        const m = add(geo, std({ vertexColors: true, roughness: 0.55 }), 0, 0.2); m.scale.set(0.17, 0.13, 0.14);
        break;
      }
      case 'ding': { // 毛公鼎：青銅綠鏽、三足、雙立耳
        const bronze = std({ color: 0x55613f, metalness: 0.65, roughness: 0.55 });
        add(new THREE.LatheGeometry(V2([[0, 0.14], [0.16, 0.14], [0.22, 0.2], [0.25, 0.33], [0.27, 0.39], [0.245, 0.39], [0.225, 0.34], [0.2, 0.22], [0, 0.19]]), 28), std({ color: 0x55613f, metalness: 0.65, roughness: 0.55, side: THREE.DoubleSide }), 0, 0);
        for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + Math.PI / 6; add(new THREE.CylinderGeometry(0.03, 0.04, 0.17, 10), bronze, Math.cos(a) * 0.15, 0.085, Math.sin(a) * 0.15); }
        for (const s of [-1, 1]) { const ear = add(new THREE.TorusGeometry(0.055, 0.016, 8, 12, Math.PI), bronze, s * 0.2, 0.39, 0); ear.rotation.y = Math.PI / 2; }
        add(new THREE.TorusGeometry(0.235, 0.012, 6, 28).rotateX(Math.PI / 2), std({ color: 0x3e8f77, roughness: 0.8 }), 0, 0.28);
        break;
      }
      case 'jue': { // 人獸形玉玦：兩個叉腰的人頂著一隻獸
        const jade = std({ color: 0x9fd4b2, roughness: 0.25, emissive: 0x0d2a1c, envMapIntensity: 1.3 });
        add(new THREE.BoxGeometry(0.3, 0.04, 0.16), woodStand, 0, 0.02);
        const body = new THREE.Group(); body.position.y = 0.06; g.add(body);
        for (const s of [-1, 1]) {
          add(new THREE.BoxGeometry(0.05, 0.16, 0.03), jade, s * 0.06, 0.1, 0, body);
          add(new THREE.SphereGeometry(0.03, 10, 8), jade, s * 0.06, 0.21, 0, body);
          add(new THREE.TorusGeometry(0.025, 0.008, 6, 10), jade, s * 0.095, 0.12, 0, body);
        }
        const beast = add(new THREE.CapsuleGeometry(0.025, 0.17, 4, 8), jade, 0, 0.27, 0, body); beast.rotation.z = Math.PI / 2;
        add(new THREE.SphereGeometry(0.03, 10, 8), jade, 0.12, 0.29, 0, body);
        break;
      }
      case 'painting': { // 名畫：金框，立在小畫架上
        const frame = new THREE.Group(); frame.position.y = 0.3; frame.rotation.x = -0.12; g.add(frame);
        const fm = std({ color: 0xc89a3a, metalness: 0.85, roughness: 0.35 });
        add(new THREE.BoxGeometry(0.42, 0.05, 0.05), fm, 0, 0.255, 0, frame); add(new THREE.BoxGeometry(0.42, 0.05, 0.05), fm, 0, -0.255, 0, frame);
        add(new THREE.BoxGeometry(0.05, 0.56, 0.05), fm, -0.185, 0, 0, frame); add(new THREE.BoxGeometry(0.05, 0.56, 0.05), fm, 0.185, 0, 0, frame);
        add(new THREE.PlaneGeometry(0.32, 0.46), std({ map: TEXTURES.painting(), roughness: 0.75 }), 0, 0, 0.005, frame);
        add(new THREE.BoxGeometry(0.33, 0.47, 0.01), std({ color: 0x2a1d12 }), 0, 0, -0.01, frame);
        add(new THREE.BoxGeometry(0.03, 0.32, 0.03), woodStand, 0, 0.14, -0.12).rotation.x = 0.45;
        break;
      }
      case 'stele': { // 羅塞塔石碑：深色花崗岩，正面三段文字
        const granite = std({ color: 0x3a3a42, roughness: 0.8 });
        const face = std({ map: TEXTURES.stele(), roughness: 0.75 });
        add(new THREE.BoxGeometry(0.34, 0.48, 0.12), [granite, granite, granite, granite, face, granite], 0, 0.26);
        add(new THREE.BoxGeometry(0.4, 0.03, 0.18), std({ color: 0x15151a, roughness: 0.4 }), 0, 0.015);
        break;
      }
      case 'mask': { // 黃金面具：金色臉、藍金條紋頭巾、胡鬚
        const nemesMat = std({ map: TEXTURES.nemes(), metalness: 0.7, roughness: 0.3 });
        add(new THREE.CylinderGeometry(0.08, 0.1, 0.06, 16), std({ color: 0x15151a, roughness: 0.4 }), 0, 0.03);
        const head = new THREE.Group(); head.position.y = 0.24; g.add(head);
        add(new THREE.CylinderGeometry(0.13, 0.22, 0.34, 20, 1, true, Math.PI * 0.3, Math.PI * 1.4), nemesMat, 0, 0.02, -0.01, head);
        add(new THREE.SphereGeometry(0.13, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), nemesMat, 0, 0.17, -0.01, head);
        const face = add(new THREE.SphereGeometry(0.1, 18, 14), std({ color: 0xf0c04a, metalness: 0.75, roughness: 0.3, emissive: 0x4a3000 }), 0, 0.06, 0.08, head); face.scale.set(0.95, 1.15, 0.8);
        for (const s of [-1, 1]) {
          add(new THREE.BoxGeometry(0.05, 0.22, 0.03), nemesMat, s * 0.14, -0.06, 0.07, head);
          add(new THREE.SphereGeometry(0.016, 8, 6), std({ color: 0x111111, roughness: 0.2 }), s * 0.04, 0.09, 0.16, head);
        }
        add(new THREE.CylinderGeometry(0.02, 0.025, 0.1, 8), std({ color: 0x1f3a9e, metalness: 0.5, roughness: 0.3 }), 0, -0.07, 0.13, head);
        add(new THREE.CylinderGeometry(0.21, 0.25, 0.05, 24, 1, false, -Math.PI * 0.4, Math.PI * 0.8), std({ color: 0x2a4bb0, metalness: 0.5, roughness: 0.35 }), 0, -0.17, 0, head);
        break;
      }
      case 'fossil': { // 暴龍「蘇」的頭骨：深褐色，放在黑色鐵架上
        const bone = std({ color: 0x4e3b2c, roughness: 0.85 });
        const steelM = std({ color: 0x1a1a1e, metalness: 0.8, roughness: 0.4 });
        add(new THREE.BoxGeometry(0.4, 0.03, 0.2), steelM, 0, 0.015);
        add(new THREE.CylinderGeometry(0.012, 0.012, 0.14, 6), steelM, -0.08, 0.1); add(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 6), steelM, 0.1, 0.09);
        const skullGeo = new THREE.BoxGeometry(0.44, 0.17, 0.15, 6, 3, 3);
        const p = skullGeo.attributes.position;
        for (let i = 0; i < p.count; i++) { const x = p.getX(i), k = 1 - Math.max(0, x) * 1.6; p.setY(i, p.getY(i) * k + (x > 0 ? -0.02 : 0)); p.setZ(i, p.getZ(i) * (1 - Math.max(0, x) * 1.2)); }
        skullGeo.computeVertexNormals();
        add(skullGeo, bone, 0, 0.26);
        add(new THREE.BoxGeometry(0.4, 0.05, 0.12), bone, 0.01, 0.16).rotation.z = -0.08;
        const hole = std({ color: 0x0c0a08, roughness: 1 });
        for (const s of [-1, 1]) { add(new THREE.SphereGeometry(0.03, 10, 8), hole, -0.1, 0.29, s * 0.065); add(new THREE.SphereGeometry(0.035, 10, 8), hole, -0.02, 0.25, s * 0.06); }
        const tooth = std({ color: 0xcdbb9a, roughness: 0.6 });
        for (let i = 0; i < 7; i++) for (const s of [-1, 1]) add(new THREE.ConeGeometry(0.01, 0.045, 5), tooth, -0.05 + i * 0.035, 0.19, s * 0.045).rotation.x = Math.PI;
        break;
      }
      case 'gem': { // 希望鑽石：深藍寶石，外圈一圈白鑽，放在絲絨墊上
        add(new THREE.BoxGeometry(0.4, 0.06, 0.3), std({ color: 0x1b1f3a, roughness: 0.95 }), 0, 0.03);
        const pend = new THREE.Group(); pend.position.set(0, 0.17, 0); pend.rotation.x = -1.1; g.add(pend);
        add(new THREE.LatheGeometry(V2([[0, -0.07], [0.075, 0], [0.085, 0.015], [0.06, 0.04], [0, 0.04]]), 8), std({ color: 0x1d3fae, metalness: 0.1, roughness: 0.03, emissive: 0x081540, envMapIntensity: 3, flatShading: true }), 0, 0, 0, pend).rotation.x = Math.PI / 2;
        const ice = std({ color: 0xffffff, metalness: 0.3, roughness: 0.05, envMapIntensity: 3, flatShading: true });
        for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; add(new THREE.OctahedronGeometry(0.016), ice, Math.cos(a) * 0.11, Math.sin(a) * 0.11, 0.01, pend); }
        add(new THREE.TorusGeometry(0.15, 0.006, 6, 32, Math.PI), std({ color: 0xd9dde3, metalness: 1, roughness: 0.2 }), 0, 0.11, 0, pend);
        break;
      }
      case 'warrior': { // 兵馬俑：陶土色、戰袍、雙手在前、髮髻
        const clay = std({ color: 0x9a6a4f, roughness: 0.95 });
        const clayDark = std({ color: 0x7d5440, roughness: 0.95 });
        add(new THREE.BoxGeometry(0.22, 0.03, 0.18), clayDark, 0, 0.015);
        for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.03, 0.035, 0.15, 10), clay, s * 0.045, 0.1, 0);
        add(new THREE.CylinderGeometry(0.075, 0.11, 0.13, 14), clay, 0, 0.22);
        add(new THREE.CylinderGeometry(0.08, 0.075, 0.13, 14), clayDark, 0, 0.34);
        for (const yy of [0.31, 0.36]) add(new THREE.TorusGeometry(0.081, 0.006, 4, 16).rotateX(Math.PI / 2), clay, 0, yy);
        for (const s of [-1, 1]) { const arm = add(new THREE.CapsuleGeometry(0.025, 0.11, 4, 8), clay, s * 0.075, 0.33, 0.04); arm.rotation.x = -0.7; arm.rotation.z = s * 0.2; }
        add(new THREE.SphereGeometry(0.03, 8, 6), clay, 0, 0.28, 0.1);
        add(new THREE.SphereGeometry(0.055, 14, 12), clay, 0, 0.45);
        add(new THREE.SphereGeometry(0.025, 8, 6), clayDark, 0.03, 0.5, -0.02);
        break;
      }
      default:
        add(new THREE.BoxGeometry(0.3, 0.3, 0.3), std({ color: 0xffffff }), 0, 0.15);
    }
    return g;
  }

  playerMesh(char, team, name, isMe) {
    const g = new THREE.Group();
    const S = (m) => { m.castShadow = true; return m; };
    if (char === 'dog') {
      const fur = std({ color: 0x8a5a2b, roughness: 0.9, transparent: true }), dark = std({ color: 0x4a2f17, roughness: 0.9, transparent: true });
      const b = S(new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.3, 4, 10).rotateZ(Math.PI / 2), fur)); b.position.y = 0.3; g.add(b);
      const hd = S(new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.15, 0.15), fur)); hd.position.set(0.28, 0.42, 0); g.add(hd);
      const snout = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.07, 0.09), dark); snout.position.set(0.39, 0.39, 0); g.add(snout);
      for (const s of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.08, 4), dark); ear.position.set(0.25, 0.53, s * 0.05); g.add(ear);
        for (const fx of [-0.13, 0.13]) { const leg = S(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 6), dark)); leg.position.set(fx, 0.1, s * 0.07); g.add(leg); }
      }
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.16, 6), fur); tail.position.set(-0.27, 0.4, 0); tail.rotation.z = 0.9; g.add(tail);
      g.userData = { mats: [fur, dark] };
      return g;
    }
    const col = CHAR_COLOR[char] ?? 0xcccccc;
    const mats = [];
    const M = (o) => { const m = std({ roughness: 0.7, ...o, transparent: true }); mats.push(m); return m; };
    const add = (geo, mat, x, y, z) => { const m = S(new THREE.Mesh(geo, mat)); m.position.set(x, y, z); g.add(m); return m; };
    const coat = M({ color: col }), pants = M({ color: team === 'thief' ? 0x1a1a22 : 0x1d2a44 }), skin = M({ color: 0xf0c9a0, roughness: 0.6 }), shoe = M({ color: 0x111111, roughness: 0.4 });
    for (const s of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.075, 0.07, 0.34, 10), pants, 0, 0.19, s * 0.1);
      add(new THREE.BoxGeometry(0.17, 0.06, 0.1), shoe, 0.03, 0.03, s * 0.1);
      const arm = add(new THREE.CapsuleGeometry(0.06, 0.24, 4, 8), coat, 0, 0.62, s * 0.26); arm.rotation.x = s * 0.15;
      add(new THREE.SphereGeometry(0.055, 8, 6), skin, 0, 0.45, s * 0.28);
    }
    add(new THREE.CapsuleGeometry(0.2, 0.22, 4, 12), coat, 0, 0.62, 0).scale.set(0.85, 1, 1.1);
    add(new THREE.SphereGeometry(0.19, 16, 12), skin, 0, 1.02, 0);
    if (team === 'thief') {
      const black = M({ color: 0x111111, roughness: 0.5 });
      add(new THREE.CylinderGeometry(0.195, 0.195, 0.07, 16, 1, true), M({ color: 0x111111, roughness: 0.5, side: THREE.DoubleSide }), 0, 1.04, 0);
      add(new THREE.SphereGeometry(0.2, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), M({ color: 0x24243a, roughness: 0.9 }), 0, 1.06, 0);
      add(new THREE.BoxGeometry(0.16, 0.3, 0.3), M({ color: 0x4a3420, roughness: 0.8 }), -0.25, 0.66, 0);
      add(new THREE.BoxGeometry(0.03, 0.32, 0.04), black, -0.1, 0.7, 0.12);
      add(new THREE.BoxGeometry(0.03, 0.32, 0.04), black, -0.1, 0.7, -0.12);
    } else {
      const navy = M({ color: 0x14306b, roughness: 0.6 });
      add(new THREE.CylinderGeometry(0.2, 0.2, 0.1, 16), navy, 0, 1.16, 0);
      add(new THREE.BoxGeometry(0.2, 0.025, 0.3), navy, 0.17, 1.12, 0);
      add(new THREE.BoxGeometry(0.02, 0.09, 0.09), M({ color: 0xf2c14e, metalness: 0.8, roughness: 0.3 }), 0.21, 0.72, 0.08);
      add(new THREE.TorusGeometry(0.2, 0.03, 6, 20).rotateX(Math.PI / 2), M({ color: 0x111111, roughness: 0.4 }), 0, 0.45, 0);
      add(new THREE.CylinderGeometry(0.03, 0.03, 0.18, 8).rotateZ(Math.PI / 2), M({ color: 0x222222, metalness: 0.6, roughness: 0.3 }), 0.2, 0.47, -0.17);
    }
    // 腳下的圈
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.46, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: isMe ? 0xf2c14e : team === 'thief' ? 0xb06bff : 0x4aa3ff, transparent: true, opacity: 0.9 }));
    ring.position.y = 0.03; g.add(ring);
    const label = this.textSprite(name, isMe ? '#f2c14e' : team === 'thief' ? '#d7b5ff' : '#a9d4ff', this.role === 'host' ? 1.8 : 0.9);
    label.position.y = 1.6; g.add(label);
    const carry = new THREE.Mesh(new THREE.OctahedronGeometry(0.16), std({ color: 0xf2c14e, emissive: 0x664400, metalness: 0.8, roughness: 0.25 }));
    carry.position.y = 1.4; carry.visible = false; g.add(carry);
    const alarm = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.7, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.9 }));
    alarm.position.y = 0.05; alarm.visible = false; g.add(alarm);
    g.userData = { mats, carry, alarm, label, ring };
    return g;
  }

  // ents: [{ id, kind, x, y, face, char, flags, name, team, carrying, isMe }]
  sync(ents, now) {
    const seen = new Set();
    for (const e of ents) {
      const key = e.id + ':' + e.char + ':' + e.team + ':' + e.name;
      let o = this.ents.get(e.id);
      if (o && o.userData.key !== key) { this.scene.remove(o); this.ents.delete(e.id); o = null; }
      if (!o) {
        o = this.playerMesh(e.char, e.team, e.name, e.isMe);
        o.userData.key = key;
        this.scene.add(o); this.ents.set(e.id, o);
      }
      seen.add(e.id);
      o.position.set(e.x, 0, e.y);
      o.rotation.y = -(e.face || 0);
      if (o.userData.label) o.userData.label.material.rotation = 0;
      const f = e.flags || 0;
      const op = (f & 4) ? 0.3 : (f & 1) ? 0.6 : 1;
      for (const m of o.userData.mats) m.opacity = op;
      if (o.userData.carry) { o.userData.carry.visible = !!(f & 2); o.userData.carry.rotation.y = now * 3; }
      if (o.userData.alarm) {
        o.userData.alarm.visible = !!(f & 16) && this.role !== 'thief';
        o.userData.alarm.scale.setScalar(1 + 0.2 * Math.sin(now * 10));
      }
    }
    for (const [id, o] of this.ents) if (!seen.has(id)) { this.scene.remove(o); this.ents.delete(id); }
  }

  updateWorld(snap, now, opts = {}) {
    const st = this.st;
    if (!st || !snap) return;
    // 展品狀態（第一個子物件是文物本體，慢慢轉）
    st.arts.forEach((a, i) => { this.artMeshes[i].visible = snap.arts[i] === 0; this.artMeshes[i].children[0].rotation.y = now * 0.5; });
    // 監視器擺動
    const tSince = now - st.t0;
    this.camMeshes.forEach((g, i) => {
      const c = g.userData.c;
      const ang = c.base + Math.sin(((tSince + c.phase) / c.period) * Math.PI * 2) * c.sweep;
      g.rotation.y = -ang;
      const off = snap.camOff?.[i];
      const watched = opts.watching?.includes(i);
      g.userData.cone.material.opacity = off ? 0.04 : watched ? 0.38 : 0.2;
      g.userData.cone.material.color.setHex(watched ? 0x7cf0ff : 0xffb84d);
      g.userData.body.material.color.setHex(off ? 0x777777 : 0xe8e8ea);
      g.userData.led.visible = !off && Math.sin(now * 6 + i) > -0.2;
    });
    // 雷射閃爍
    for (const m of this.sensorMeshes) {
      const s = m.userData.s;
      if (s.kind === 'laser') m.visible = ((tSince + s.phase) % s.period) < s.on;
    }
    // 門
    this.doorMeshes.forEach((g, i) => {
      const v = snap.doors[i];
      g.visible = v !== 0;
      g.userData.bar.material.color.setHex(v === -1 ? 0xf2c14e : 0xd94a4a);
    });
    // 停電、強光
    this.darkPlanes.forEach((m, z) => { m.visible = !!snap.dark[z]; });
    this.lightPlanes.forEach((m, r) => { m.visible = !!snap.lit[r]; m.material.opacity = 0.18 + 0.1 * Math.sin(now * 8); });
    this.roomFloors.forEach((m, r) => {
      const z = st.rooms[r].zone;
      m.material.color.copy(m.userData.base).multiplyScalar(snap.dark[z] ? 0.35 : 1);
    });
    // 道具箱
    this.boxMeshes.forEach((g, i) => {
      g.visible = !!snap.boxes[i];
      const c = g.userData.crate; c.rotation.y = now * 0.8; c.position.y = 0.32 + Math.sin(now * 2 + i) * 0.05;
    });
    // 出口閃爍
    this.exitMeshes.forEach((g) => { g.children[0].material.opacity = 0.45 + 0.3 * Math.sin(now * 4); });
    // 煙霧：一團用 6 片半透明煙霧貼圖
    const smokes = snap.smokes || [];
    while (this.smokePool.length < smokes.length * 6) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEXTURES.smoke(), color: 0xcfd3da, transparent: true, opacity: 0.9, depthWrite: false }));
      this.scene.add(sp); this.smokePool.push(sp);
    }
    this.smokePool.forEach((m, i) => {
      const s = smokes[Math.floor(i / 6)];
      m.visible = !!s;
      if (!s) return;
      const k = i % 6, a = k * 1.05 + now * 0.35;
      m.position.set(s[0] + Math.cos(a) * s[2] * 0.4, 0.6 + (k % 3) * 0.45, s[1] + Math.sin(a) * s[2] * 0.4);
      m.scale.setScalar(s[2] * (1.5 + 0.15 * Math.sin(now + k)));
      m.material.rotation = now * 0.2 + k;
    });
    // 警報點（守衛、老師）
    const al = snap.al || [];
    while (this.alarmPool.length < al.length) {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.0, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.8, depthWrite: false }));
      this.scene.add(m); this.alarmPool.push(m);
    }
    this.alarmPool.forEach((m, i) => {
      const a = al[i]; m.visible = !!a;
      if (a) { m.position.set(a[0], 0.06, a[1]); m.scale.setScalar(1 + ((now * 2) % 1) * 1.5); m.material.opacity = 0.9 - ((now * 2) % 1) * 0.8; }
    });
    // 技術員臨時感應器
    const tp = snap.temp || [];
    while (this.tempPool.length < tp.length) {
      const m = new THREE.Mesh(new THREE.RingGeometry(2.4, 2.5, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff7a59, transparent: true, opacity: 0.5 }));
      this.scene.add(m); this.tempPool.push(m);
    }
    this.tempPool.forEach((m, i) => { const p = tp[i]; m.visible = !!p; if (p) m.position.set(p[0], 0.04, p[1]); });
  }

  follow(x, y, dt, zoomOut = false) {
    if (this.role === 'host') return;
    const back = zoomOut ? 15 : 11.5, up = zoomOut ? 21 : 16.5;
    this.camTarget.lerp(new THREE.Vector3(x, 0, y), Math.min(1, dt * 8));
    this.camPos.set(this.camTarget.x, up, this.camTarget.z + back);
  }

  // 效能保護：每 3 秒看一次，太卡（每秒不到 28 張）就先關陰影，還是卡再降解析度
  checkPerf() {
    if (NO_AUTO_LOW) return;
    const p = this.perf; p.frames++;
    const t = performance.now(), el = t - p.t0;
    if (el < 3000) return;
    const fps = (p.frames * 1000) / el;
    p.frames = 0; p.t0 = t;
    if (fps >= 28 || p.level >= 2) return;
    p.level++;
    if (p.level === 1 && this.sun) this.sun.castShadow = false;
    if (p.level === 2) { this.renderer.setPixelRatio(1); this.resize(); }
    console.log('[畫面] 偵測到較慢的裝置，降低畫質到等級', p.level, '（約', Math.round(fps), 'fps）');
  }

  render() {
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);
    this.renderer.render(this.scene, this.camera);
    this.checkPerf();
  }

  // 把地圖座標換成螢幕座標（給視野遮罩用）
  toScreen(x, y) {
    const v = new THREE.Vector3(x, 0.5, y).project(this.camera);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h };
  }
}
