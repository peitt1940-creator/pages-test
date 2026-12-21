// 博物館大盜：俯視 3D 畫面（全部用程式畫，不載外部模型）
import * as THREE from '/vendor/three.module.min.js';
import { T } from '/shared/physics.js';
import { THIEF_CHARS, GUARD_CHARS } from '/shared/data.js';

const CHAR_COLOR = Object.fromEntries([...THIEF_CHARS, ...GUARD_CHARS].map((c) => [c.id, c.color]));
const ZONE_FLOOR = [0x3b4468, 0x40405c, 0x3d4a5e];

export class View {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setClearColor(0x0b0e1a);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 200);
    this.camTarget = new THREE.Vector3(17, 0, 17);
    this.camPos = new THREE.Vector3(17, 20, 28);
    this.ents = new Map();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  clear() {
    this.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach((m) => { m.map?.dispose(); m.dispose(); }); });
    this.scene = new THREE.Scene();
    this.ents = new Map();
  }

  build(st, role) {
    this.clear();
    this.st = st; this.role = role;
    const S = this.scene;
    S.add(new THREE.HemisphereLight(0xc9d6ff, 0x1a1a2a, 1.1));
    const sun = new THREE.DirectionalLight(0xfff1d6, 1.3);
    sun.position.set(10, 30, 5); S.add(sun);
    this.ambient = S.children[0];

    const { w, h } = st;
    const tiles = st.tiles;
    const tileAt = (x, y) => Number(tiles[y * w + x]);

    // 地板：每間展廳一塊
    this.roomFloors = [];
    for (const r of st.rooms) {
      const geo = new THREE.PlaneGeometry(10, 10);
      geo.rotateX(-Math.PI / 2);
      const col = r.id === st.guardRoomId ? 0x2f4a6b : ZONE_FLOOR[r.zone];
      const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: col }));
      m.position.set(r.x0 + 5, 0, r.y0 + 5);
      m.userData.base = new THREE.Color(col);
      S.add(m); this.roomFloors.push(m);
      // 地毯花紋
      const rug = new THREE.Mesh(new THREE.PlaneGeometry(6, 6).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x6b2a35, transparent: true, opacity: 0.35 }));
      rug.position.set(r.x0 + 5, 0.01, r.y0 + 5); S.add(rug);
      // 展廳名稱（地上的字）
      const lbl = this.textPlane(r.name, 3.6, 0.6, 'rgba(255,255,255,0.55)');
      lbl.position.set(r.x0 + 5, 0.02, r.y0 + 9.3); S.add(lbl);
    }
    // 門口地板
    for (const d of st.doors) for (const [x, y] of d.tiles) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x55607f }));
      m.position.set(x + 0.5, 0, y + 0.5); S.add(m);
    }

    // 牆、柱、展櫃、欄杆（用 Instanced 省效能）
    const counts = { [T.WALL]: 0, [T.PILLAR]: 0, [T.CASE]: 0, [T.BARS]: 0 };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const t = tileAt(x, y); if (t in counts) counts[t]++; }
    const mk = (geo, mat, n) => { const im = new THREE.InstancedMesh(geo, mat, Math.max(1, n)); im.count = 0; S.add(im); return im; };
    const walls = mk(new THREE.BoxGeometry(1, 1.4, 1), new THREE.MeshLambertMaterial({ color: 0x8c93ad }), counts[T.WALL]);
    const wallTops = mk(new THREE.BoxGeometry(1.001, 0.06, 1.001), new THREE.MeshLambertMaterial({ color: 0xc9a55a }), counts[T.WALL]);
    const pillars = mk(new THREE.CylinderGeometry(0.42, 0.48, 1.8, 10), new THREE.MeshLambertMaterial({ color: 0xe6dcc4 }), counts[T.PILLAR]);
    const caseBase = mk(new THREE.BoxGeometry(0.9, 0.7, 0.9), new THREE.MeshLambertMaterial({ color: 0x5a3e2b }), counts[T.CASE]);
    const caseGlass = mk(new THREE.BoxGeometry(0.86, 0.55, 0.86), new THREE.MeshLambertMaterial({ color: 0xbfe9ff, transparent: true, opacity: 0.22 }), counts[T.CASE]);
    const bars = mk(new THREE.BoxGeometry(0.9, 1.3, 0.12), new THREE.MeshLambertMaterial({ color: 0x9aa3b5, transparent: true, opacity: 0.8 }), counts[T.BARS]);
    const M = new THREE.Matrix4();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = tileAt(x, y);
      if (t === T.WALL) {
        M.makeTranslation(x + 0.5, 0.7, y + 0.5); walls.setMatrixAt(walls.count++, M);
        M.makeTranslation(x + 0.5, 1.42, y + 0.5); wallTops.setMatrixAt(wallTops.count++, M);
      } else if (t === T.PILLAR) {
        M.makeTranslation(x + 0.5, 0.9, y + 0.5); pillars.setMatrixAt(pillars.count++, M);
      } else if (t === T.CASE) {
        M.makeTranslation(x + 0.5, 0.35, y + 0.5); caseBase.setMatrixAt(caseBase.count++, M);
        M.makeTranslation(x + 0.5, 0.98, y + 0.5); caseGlass.setMatrixAt(caseGlass.count++, M);
      } else if (t === T.BARS) {
        const horiz = tileAt(x - 1, y) === T.BARS || tileAt(x + 1, y) === T.BARS;
        M.makeRotationY(horiz ? 0 : Math.PI / 2).setPosition(x + 0.5, 0.65, y + 0.5);
        bars.setMatrixAt(bars.count++, M);
      }
    }
    for (const im of [walls, wallTops, pillars, caseBase, caseGlass, bars]) im.instanceMatrix.needsUpdate = true;

    // 監獄標示
    const jl = this.textPlane('監獄', 1.6, 0.5, '#ff9b9b');
    jl.position.set(st.jail.x, 0.03, st.jail.y); S.add(jl);
    const jd = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.65, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff9b9b, transparent: true, opacity: 0.6 }));
    jd.position.set(st.jail.doorX, 0.03, st.jail.doorY); S.add(jd);

    // 出口
    this.exitMeshes = st.exits.map((e) => {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 1.1, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x5fd68a, transparent: true, opacity: 0.7 }));
      ring.position.y = 0.04; g.add(ring);
      const lbl = this.textSprite('出口・' + e.name, '#5fd68a'); lbl.position.y = 1.6; g.add(lbl);
      g.position.set(e.x, 0, e.y); S.add(g); return g;
    });

    // 展品
    this.artMeshes = st.arts.map((a) => {
      const g = this.artifactMesh(a.shape);
      g.position.set(a.x, 0.72, a.y);
      if (a.treasure) {
        const glow = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.55, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf2c14e }));
        glow.position.y = -0.0; g.add(glow);
      }
      const lbl = this.textSprite(a.name + (a.treasure ? '★' : ''), a.treasure ? '#f2c14e' : '#e6e6e6', role === 'host' ? 1.4 : 0.8);
      lbl.position.y = 1.15; g.add(lbl);
      S.add(g); return g;
    });

    // 監視器
    this.camMeshes = st.cams.map((c) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.22, 0.22), new THREE.MeshLambertMaterial({ color: 0x222222 }));
      body.position.y = 1.6; g.add(body);
      const cone = new THREE.Mesh(new THREE.CircleGeometry(c.range, 20, -c.half, c.half * 2).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.12, depthWrite: false }));
      cone.position.y = 0.05; g.add(cone);
      g.position.set(c.x, 0, c.y);
      g.userData = { c, cone, body };
      S.add(g); return g;
    });

    // 感應器
    this.sensorMeshes = st.sensors.map((s) => {
      let m;
      if (s.kind === 'laser') {
        const len = 2.1;
        m = new THREE.Mesh(new THREE.BoxGeometry(s.dir === 'V' ? 0.05 : len, 0.05, s.dir === 'V' ? len : 0.05), new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
        m.position.set(s.x, 0.5, s.y);
      } else if (s.kind === 'plate') {
        m = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xb06bff, transparent: true, opacity: 0.35 }));
        m.position.set(s.x, 0.03, s.y);
      } else {
        m = new THREE.Group();
        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), new THREE.MeshLambertMaterial({ color: 0xff7a59 }));
        dome.position.y = 0.15; m.add(dome);
        const ring = new THREE.Mesh(new THREE.RingGeometry(s.radius - 0.06, s.radius, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff7a59, transparent: true, opacity: 0.35 }));
        ring.position.y = 0.03; m.add(ring);
        m.position.set(s.x, 0, s.y);
      }
      m.userData = { s };
      S.add(m); return m;
    });

    // 配電箱
    for (const b of st.breakers) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.8, 0.3), new THREE.MeshLambertMaterial({ color: 0xf2c14e }));
      m.position.set(b.x, 0.4, b.y); S.add(m);
      const l = this.textSprite('配電箱', '#f2c14e', 0.7); l.position.set(b.x, 1.2, b.y); S.add(l);
    }
    // 道具箱
    this.boxMeshes = st.boxes.map((b) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshLambertMaterial({ color: 0x9b6bff, emissive: 0x3a1a77 }));
      m.position.set(b.x, 0.3, b.y); S.add(m); return m;
    });

    // 門鎖
    this.doorMeshes = st.doors.map((d) => {
      const g = new THREE.Group();
      const bar = new THREE.Mesh(new THREE.BoxGeometry(d.dir === 'V' ? 0.2 : 2, 1.2, d.dir === 'V' ? 2 : 0.2), new THREE.MeshLambertMaterial({ color: 0xd94a4a, transparent: true, opacity: 0.8 }));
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

  artifactMesh(shape) {
    const g = new THREE.Group();
    const L = (c, e = 0) => new THREE.MeshLambertMaterial({ color: c, emissive: e });
    const add = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
    switch (shape) {
      case 'cabbage':
        add(new THREE.CylinderGeometry(0.1, 0.16, 0.4, 8), L(0xf3f6ee), 0, 0.2);
        add(new THREE.SphereGeometry(0.2, 8, 6), L(0x3fa35a), 0, 0.42).scale.set(1, 1.4, 0.8);
        break;
      case 'meat':
        add(new THREE.BoxGeometry(0.34, 0.12, 0.3), L(0xf0d3a0), 0, 0.06);
        add(new THREE.BoxGeometry(0.34, 0.1, 0.3), L(0xb5653a), 0, 0.17);
        add(new THREE.BoxGeometry(0.34, 0.06, 0.3), L(0x5a2c14), 0, 0.25);
        break;
      case 'ding':
        add(new THREE.CylinderGeometry(0.24, 0.2, 0.28, 12), L(0x6f7d4c), 0, 0.3);
        for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; add(new THREE.CylinderGeometry(0.035, 0.035, 0.18, 6), L(0x5b6b3c), Math.cos(a) * 0.14, 0.09, Math.sin(a) * 0.14); }
        add(new THREE.TorusGeometry(0.06, 0.02, 6, 10), L(0x6f7d4c), -0.12, 0.5).rotation.y = Math.PI / 2;
        add(new THREE.TorusGeometry(0.06, 0.02, 6, 10), L(0x6f7d4c), 0.12, 0.5).rotation.y = Math.PI / 2;
        break;
      case 'jue': {
        const m = add(new THREE.TorusGeometry(0.16, 0.05, 8, 16, Math.PI * 1.8), L(0x8fd6b0, 0x0d3322), 0, 0.3);
        m.rotation.x = 0;
        break;
      }
      case 'painting':
        add(new THREE.BoxGeometry(0.5, 0.62, 0.05), L(0xb8892e), 0, 0.42);
        add(new THREE.PlaneGeometry(0.4, 0.52), L(0x6b5a3a), 0, 0.42, 0.03);
        add(new THREE.SphereGeometry(0.08, 8, 6), L(0xd8b48a), 0, 0.52, 0.04).scale.set(1, 1.2, 0.3);
        break;
      case 'stele':
        add(new THREE.BoxGeometry(0.38, 0.55, 0.14), L(0x3d3d48), 0, 0.28);
        for (let i = 0; i < 3; i++) add(new THREE.BoxGeometry(0.3, 0.02, 0.01), L(0xb0b0c0), 0, 0.42 - i * 0.14, 0.075);
        break;
      case 'mask':
        add(new THREE.CylinderGeometry(0.12, 0.26, 0.5, 10, 1, true), L(0xe6b422, 0x4a3200), 0, 0.3);
        add(new THREE.SphereGeometry(0.15, 10, 8), L(0xf2c14e, 0x4a3200), 0, 0.42).scale.set(1, 1.15, 0.9);
        add(new THREE.BoxGeometry(0.3, 0.04, 0.02), L(0x2a3b9a), 0, 0.2, 0.14);
        break;
      case 'fossil':
        add(new THREE.BoxGeometry(0.42, 0.2, 0.22), L(0xe8e0c8), 0, 0.12);
        add(new THREE.BoxGeometry(0.2, 0.08, 0.22), L(0xe8e0c8), 0.16, 0.04);
        for (let i = 0; i < 4; i++) add(new THREE.ConeGeometry(0.025, 0.07, 4), L(0xffffff), -0.15 + i * 0.07, 0.0, 0.1).rotation.x = Math.PI;
        break;
      case 'gem':
        add(new THREE.OctahedronGeometry(0.18), L(0x2b5cff, 0x0a1a66), 0, 0.3);
        break;
      case 'warrior':
        add(new THREE.CylinderGeometry(0.1, 0.14, 0.38, 8), L(0xa5684a), 0, 0.2);
        add(new THREE.SphereGeometry(0.09, 8, 6), L(0xa5684a), 0, 0.47);
        add(new THREE.BoxGeometry(0.06, 0.04, 0.06), L(0x7a4a33), 0, 0.57);
        break;
      default:
        add(new THREE.BoxGeometry(0.3, 0.3, 0.3), L(0xffffff), 0, 0.15);
    }
    return g;
  }

  playerMesh(char, team, name, isMe) {
    const g = new THREE.Group();
    const col = char === 'dog' ? 0x8a5a2b : (CHAR_COLOR[char] ?? 0xcccccc);
    if (char === 'dog') {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.25, 0.22), new THREE.MeshLambertMaterial({ color: col })); b.position.y = 0.25; g.add(b);
      const hd = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshLambertMaterial({ color: 0x6b4420 })); hd.position.set(0.3, 0.38, 0); g.add(hd);
      g.userData = { mats: [b.material, hd.material] };
      return g;
    }
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.32, 0.7, 12), new THREE.MeshLambertMaterial({ color: col }));
    body.position.y = 0.36; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), new THREE.MeshLambertMaterial({ color: 0xf0c9a0 }));
    head.position.y = 0.92; g.add(head);
    const mats = [body.material, head.material];
    if (team === 'thief') {
      const mask = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.08, 12, 1, true), new THREE.MeshLambertMaterial({ color: 0x111111, side: THREE.DoubleSide }));
      mask.position.y = 0.95; g.add(mask);
      const beanie = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x1d1d2b }));
      beanie.position.y = 0.98; g.add(beanie);
      const bag = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.3, 0.3), new THREE.MeshLambertMaterial({ color: 0x3a2a1a }));
      bag.position.set(-0.3, 0.45, 0); g.add(bag);
      mats.push(mask.material, beanie.material, bag.material);
    } else {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.12, 12), new THREE.MeshLambertMaterial({ color: 0x14306b }));
      cap.position.y = 1.1; g.add(cap);
      const brim = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.3), new THREE.MeshLambertMaterial({ color: 0x14306b }));
      brim.position.set(0.2, 1.05, 0); g.add(brim);
      const badge = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.1, 0.1), new THREE.MeshLambertMaterial({ color: 0xf2c14e }));
      badge.position.set(0.3, 0.55, 0.08); g.add(badge);
      mats.push(cap.material, brim.material, badge.material);
    }
    // 腳下的圈
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.46, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: isMe ? 0xf2c14e : team === 'thief' ? 0xb06bff : 0x4aa3ff, transparent: true, opacity: 0.9 }));
    ring.position.y = 0.03; g.add(ring);
    const label = this.textSprite(name, isMe ? '#f2c14e' : team === 'thief' ? '#d7b5ff' : '#a9d4ff', this.role === 'host' ? 1.8 : 0.9);
    label.position.y = 1.55; g.add(label);
    const carry = new THREE.Mesh(new THREE.OctahedronGeometry(0.16), new THREE.MeshLambertMaterial({ color: 0xf2c14e, emissive: 0x664400 }));
    carry.position.y = 1.3; carry.visible = false; g.add(carry);
    const alarm = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.7, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.9 }));
    alarm.position.y = 0.05; alarm.visible = false; g.add(alarm);
    for (const m of mats) m.transparent = true;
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
    // 展品狀態
    st.arts.forEach((a, i) => { this.artMeshes[i].visible = snap.arts[i] === 0; this.artMeshes[i].children[0].rotation.y = now * 0.6; });
    // 監視器擺動
    const tSince = now - st.t0;
    this.camMeshes.forEach((g, i) => {
      const c = g.userData.c;
      const ang = c.base + Math.sin(((tSince + c.phase) / c.period) * Math.PI * 2) * c.sweep;
      g.rotation.y = -ang;
      const off = snap.camOff?.[i];
      const watched = opts.watching?.includes(i);
      g.userData.cone.material.opacity = off ? 0.03 : watched ? 0.35 : 0.12;
      g.userData.cone.material.color.setHex(watched ? 0x7cf0ff : 0xffe08a);
      g.userData.body.material.color.setHex(off ? 0x777777 : 0x222222);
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
    this.boxMeshes.forEach((m, i) => { m.visible = !!snap.boxes[i]; m.rotation.y = now; m.position.y = 0.3 + Math.sin(now * 2 + i) * 0.06; });
    // 出口閃爍
    this.exitMeshes.forEach((g) => { g.children[0].material.opacity = 0.45 + 0.3 * Math.sin(now * 4); });
    // 煙霧
    const smokes = snap.smokes || [];
    while (this.smokePool.length < smokes.length * 5) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshLambertMaterial({ color: 0xbfc3cc, transparent: true, opacity: 0.75, depthWrite: false }));
      this.scene.add(m); this.smokePool.push(m);
    }
    this.smokePool.forEach((m, i) => {
      const s = smokes[Math.floor(i / 5)];
      m.visible = !!s;
      if (!s) return;
      const k = i % 5, a = k * 1.3 + now * 0.4;
      m.position.set(s[0] + Math.cos(a) * s[2] * 0.45, 0.7 + (k % 2) * 0.5, s[1] + Math.sin(a) * s[2] * 0.45);
      m.scale.setScalar(s[2] * 0.6);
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

  render() {
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);
    this.renderer.render(this.scene, this.camera);
  }

  // 把地圖座標換成螢幕座標（給視野遮罩用）
  toScreen(x, y) {
    const v = new THREE.Vector3(x, 0.5, y).project(this.camera);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h };
  }
}
