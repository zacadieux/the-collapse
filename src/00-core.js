import * as THREE from './three.module.min.js';
import * as CANNON from './cannon-es.js';
{
const $cache = new Map(); // elements looked up by plain #id are kept: the screens never replace them
const $ = s => { let e = $cache.get(s); if (e && e.isConnected) return e; e = document.querySelector(s); if (e && /^#[\w-]+$/.test(s)) $cache.set(s, e); return e; };
const setHtml = (e, h) => { if (e._h !== h) { e._h = h; e.innerHTML = h; } }; // only touch the page when the text changed
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- tuning (kept engine-agnostic so it ports to Unreal) ----------
const CFG = {
  block: 1.2, towerW: 6, towerD: 4, towerH: 7, towerZ: 0,
  roundTime: 60, gravity: -14,
  rampTopZ: -40, lip: [-10, 3.2], lipAngle: 32, slopeAngle: 30, arcR: 9, rampW: 9,
  kickV: 20, runSpeed: 5.2, botSpeed: 4.3, jumpV: 7.2, shoveV: 7, outY: 1.5,
};
const SET = Object.assign({ vol: .8, quality: 'high', diff: 'normal', bots: 4, roundTime: 60, target: 10, fps: 0, tower: 'random', events: 1, items: 1, rules: 'classic', replay: 1 },
  (() => { try { return JSON.parse(localStorage.getItem('collapse.settings') || '{}'); } catch (e) { return {}; } })());
// Free the graphics memory of something taken out of the scene for good. Geometry and materials that are
// shared (cached, or part of the world built at start-up) carry userData.keep and stay.
function freeMesh(o) {
  if (!o) return;
  o.traverse(c => {
    if (c.geometry && !c.geometry.userData.keep) c.geometry.dispose();
    if (c.material) for (const m of Array.isArray(c.material) ? c.material : [c.material]) if (!m.userData.keep) m.dispose();
  });
}
const keepAll = o => o.traverse(c => { if (c.geometry) c.geometry.userData.keep = true; if (c.material) for (const m of Array.isArray(c.material) ? c.material : [c.material]) m.userData.keep = true; });
const saveSet = () => { try { localStorage.setItem('collapse.settings', JSON.stringify(SET)); } catch (e) {} };
const DIFF = {
  easy: { speed: 3.6, aggr: [.02, .1], think: 1.5, lcd: 1.4, spread: 1.8, hunt: .3 },
  normal: { speed: 4.3, aggr: [.05, .25], think: 1, lcd: 1, spread: .8, hunt: .45 },
  hard: { speed: 5, aggr: [.18, .4], think: .65, lcd: .7, spread: .35, hunt: .6 },
};
const DF = () => DIFF[SET.diff] || DIFF.normal;
const B = CFG.block;
const TOWER_C = new THREE.Vector3(0, CFG.towerH * B / 2, CFG.towerZ + CFG.towerD * B / 2);
const COLORS = ['#ff4d6d', '#3fa7ff', '#ffd23f', '#5bd17a', '#b07cff', '#ff8c3a', '#2fd3c6', '#ff7ad9', '#a0e85b'];
const CNAMES = ['Red', 'Blue', 'Yellow', 'Green', 'Violet', 'Orange', 'Teal', 'Pink', 'Lime'];
// extra colours you can unlock for your own character (bots never use them)
const EXTRA_COLORS = ['#f4f1ea', '#3a3f6b', '#e0a526', '#8b5a3c'], EXTRA_NAMES = ['Snow', 'Midnight', 'Gold', 'Cocoa'];
const ALL_COLORS = [...COLORS, ...EXTRA_COLORS];
const colorName = c => COLORS.includes(c) ? CNAMES[COLORS.indexOf(c)] : EXTRA_NAMES[EXTRA_COLORS.indexOf(c)] || 'Custom';
const TYPES = ['Boulder', 'Crates', 'Ram car', 'Wrecking ball', 'Log', 'Barrel bomb', 'Scatter'];
// what the ramp hands out: each launcher gets a random object, with the next one shown in advance
const DEAL = [22, 16, 14, 12, 12, 12, 12];
const deal = () => { let r = Math.random() * DEAL.reduce((a, b) => a + b); for (let i = 0; i < DEAL.length; i++) if ((r -= DEAL[i]) < 0) return i; return 0; };

// ---------- renderer & scene ----------
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
// sky dome: gradient + sun glow, drawn behind everything
const SKY = { top: new THREE.Color('#3346a8'), mid: new THREE.Color('#e9799a'), hor: new THREE.Color('#ffc58a'), sunCol: new THREE.Color('#fff1c9') };
const sunDir = new THREE.Vector3(-28, 45, 12).normalize();
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, toneMapped: false,
  uniforms: { top: { value: SKY.top }, mid: { value: SKY.mid }, hor: { value: SKY.hor }, sunDir: { value: sunDir }, sunCol: { value: SKY.sunCol } },
  vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }',
  fragmentShader: `uniform vec3 top, mid, hor, sunDir, sunCol; varying vec3 vDir;
    void main(){ vec3 d = normalize(vDir); float h = d.y;
      vec3 c = mix(hor, mid, smoothstep(-0.02, 0.22, h)); c = mix(c, top, smoothstep(0.22, 0.75, h));
      float s = max(dot(d, normalize(sunDir)), 0.0); c += sunCol * (pow(s, 900.0) * 3.0 + pow(s, 14.0) * 0.35 + pow(s, 3.0) * 0.08);
      if (h < 0.0) c = mix(hor, vec3(0.16, 0.45, 0.55), smoothstep(0.0, -0.15, h));
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(450, 48, 24), skyMat); sky.frustumCulled = false; sky.renderOrder = -1; scene.add(sky);
scene.fog = new THREE.Fog(0xf6b48e, 80, 260);
const hemi = new THREE.HemisphereLight(0xffe6cc, 0x8a4a3a, .55); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
sun.position.copy(sunDir).multiplyScalar(60); sun.target.position.set(0, 0, -10); sun.position.add(sun.target.position); scene.add(sun, sun.target);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 1, far: 160 });
const rim = new THREE.DirectionalLight(0xb7a6ff, .5); rim.position.set(30, 18, 40); scene.add(rim); // cool back light so silhouettes pop
// image-based lighting from the sky, so metal and paint pick up reflections
{
  const pm = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMat));
  const gnd = new THREE.Mesh(new THREE.CircleGeometry(49, 32), new THREE.MeshBasicMaterial({ color: 0x2a7a8a })); gnd.rotation.x = -Math.PI / 2; gnd.position.y = -2; envScene.add(gnd);
  scene.environment = pm.fromScene(envScene, 0.02, 0.1, 200).texture; pm.dispose();
}
const camA = new THREE.PerspectiveCamera(55, 1, 0.1, 1000), camB = new THREE.PerspectiveCamera(55, 1, 0.1, 1000);
camA.position.set(20, 16, 24); camB.position.set(0, 22, -35);

// ---------- procedural textures & geometry helpers ----------
function canvasTex(w, h, draw, rep) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (rep) t.repeat.set(rep[0], rep[1]); t.userData.redraw = () => { draw(g, w, h); t.needsUpdate = true; }; return t;
}
function speckle(g, w, h, n, cols, a0 = .15, a1 = .5, s0 = 1, s1 = 3) {
  for (let i = 0; i < n; i++) { g.globalAlpha = rand(a0, a1); g.fillStyle = cols[i % cols.length]; const s = rand(s0, s1); g.fillRect(rand(0, w), rand(0, h), s, s); }
  g.globalAlpha = 1;
}
const sandTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#dba06a'; g.fillRect(0, 0, w, h); speckle(g, w, h, 2600, ['#c98c57', '#e8b583', '#b9794a', '#f0c495'], .2, .6);
  g.strokeStyle = 'rgba(160,100,60,.18)'; g.lineWidth = 2;
  for (let i = 0; i < 10; i++) { g.beginPath(); const y = rand(0, h); g.moveTo(0, y); for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin(x * .05 + i) * 4); g.stroke(); }
}, [70, 70]);
const dirtTex = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#c4834f'; g.fillRect(0, 0, w, h); speckle(g, w, h, 3000, ['#a86c3e', '#d89a66', '#8f5a33'], .2, .6, 1, 4); }, [6, 6]);
const stoneTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); speckle(g, w, h, 900, ['#d8d0c4', '#efe8dc', '#c9bfb0'], .3, .8, 1, 3);
  g.strokeStyle = 'rgba(120,90,60,.35)'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
  g.strokeStyle = 'rgba(110,80,55,.35)'; g.lineWidth = 1.5; g.beginPath(); const x = rand(20, 100); g.moveTo(x, 6); g.lineTo(x + rand(-14, 14), 40); g.lineTo(x + rand(-20, 20), 70); g.stroke();
});
const woodTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#b97a45'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 4; i++) { g.fillStyle = ['#b07040', '#c4864f', '#a96a3a', '#bd7e48'][i]; g.fillRect(0, i * 32 + 1, w, 30); }
  g.strokeStyle = 'rgba(70,40,20,.25)'; g.lineWidth = 1; for (let i = 0; i < 40; i++) { g.beginPath(); const y = rand(0, h); g.moveTo(0, y); g.bezierCurveTo(40, y + rand(-3, 3), 90, y + rand(-3, 3), w, y); g.stroke(); }
  g.fillStyle = 'rgba(60,35,15,.6)'; for (let i = 1; i < 4; i++) g.fillRect(0, i * 32 - 1, w, 2);
  g.strokeStyle = 'rgba(60,35,15,.7)'; g.lineWidth = 5; g.strokeRect(2, 2, w - 4, h - 4);
});
const crateTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#c8873f'; g.fillRect(0, 0, w, h); speckle(g, w, h, 300, ['#a86c30', '#d99a55'], .2, .5);
  g.fillStyle = 'rgba(70,40,15,.55)'; for (let i = 1; i < 5; i++) g.fillRect(0, i * 25.6 - 1, w, 2);
  g.fillStyle = '#8a5524'; g.fillRect(0, 0, w, 14); g.fillRect(0, h - 14, w, 14); g.fillRect(0, 0, 14, h); g.fillRect(w - 14, 0, 14, h);
  g.save(); g.translate(w / 2, h / 2); g.rotate(Math.PI / 4); g.fillRect(-90, -7, 180, 14); g.restore();
  g.fillStyle = '#3a2a1a'; for (const [x, y] of [[7, 7], [w - 7, 7], [7, h - 7], [w - 7, h - 7]]) { g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
});
const metalTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#7f93a8'; g.fillRect(0, 0, w, h); speckle(g, w, h, 500, ['#6b7f94', '#9fb2c4'], .2, .5);
  const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, 'rgba(255,255,255,.18)'); gr.addColorStop(1, 'rgba(0,0,0,.12)'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.fillStyle = '#5c646e'; g.fillRect(0, h / 2 - 2, w, 4); g.strokeStyle = '#4a515a'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
  for (let x = 14; x < w; x += 20) for (const y of [12, h / 2 - 9, h / 2 + 9, h - 12]) { g.fillStyle = '#4c535c'; g.beginPath(); g.arc(x, y, 3.2, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.arc(x - 1, y - 1, 1.2, 0, 7); g.fill(); }
});
const hazardTex = canvasTex(128, 32, (g, w, h) => { g.fillStyle = '#ffd23f'; g.fillRect(0, 0, w, h); g.fillStyle = '#2a1633'; for (let x = -32; x < w + 32; x += 32) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 16, h); g.lineTo(x + 32, 0); g.lineTo(x + 16, 0); g.fill(); } });
const rampTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#e8743b'; g.fillRect(0, 0, w, h); speckle(g, w, h, 900, ['#d4652f', '#f08a50'], .2, .5);
  g.fillStyle = 'rgba(110,45,20,.45)'; for (let i = 0; i < 8; i++) g.fillRect(0, i * 32, w, 2);
  g.fillStyle = 'rgba(255,244,224,.85)'; // chevrons pointing down the ramp
  for (const y of [40, 168]) { g.beginPath(); g.moveTo(w / 2 - 50, y); g.lineTo(w / 2, y + 40); g.lineTo(w / 2 + 50, y); g.lineTo(w / 2 + 50, y + 18); g.lineTo(w / 2, y + 58); g.lineTo(w / 2 - 50, y + 18); g.fill(); }
});
const candyTex = canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#fff4e0'; g.fillRect(0, 0, w, h); g.fillStyle = '#ff4d6d'; for (let x = -64; x < 128; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 16, 0); g.lineTo(x + 16 + 64, h); g.lineTo(x + 64, h); g.fill(); } });
const bannerTex = canvasTex(1024, 128, (g, w, h) => {
  g.fillStyle = '#ff4d6d'; g.fillRect(0, 0, w, h); g.fillStyle = '#2a1633'; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10);
  g.font = '84px Bungee, Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#2a1633'; g.fillText('THE COLLAPSE', w / 2 + 4, h / 2 + 8); g.fillStyle = '#ffd23f'; g.fillText('THE COLLAPSE', w / 2, h / 2 + 4);
});
if (document.fonts) document.fonts.load('84px Bungee').then(() => bannerTex.userData.redraw()).catch(() => {});
const softTex = canvasTex(64, 64, (g, w, h) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.5, 'rgba(255,255,255,.5)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, w, h); });

// rounded box: a box with bevelled edges and corners (same idea as three's RoundedBoxGeometry addon)
function roundedBox(w, h, d, r = .08, seg = 2) {
  const s = seg * 2 + 1; r = Math.min(r, w / 2, h / 2, d / 2);
  const g = new THREE.BoxGeometry(1, 1, 1, s, s, s).toNonIndexed();
  const pos = g.attributes.position, nor = g.attributes.normal, half = .5 / s, inner = new THREE.Vector3(w / 2 - r, h / 2 - r, d / 2 - r), v = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i); n.copy(v);
    n.x -= Math.sign(n.x) * half; n.y -= Math.sign(n.y) * half; n.z -= Math.sign(n.z) * half; n.normalize();
    pos.setXYZ(i, inner.x * Math.sign(v.x) + n.x * r, inner.y * Math.sign(v.y) + n.y * r, inner.z * Math.sign(v.z) + n.z * r); nor.setXYZ(i, n.x, n.y, n.z);
  }
  return g;
}
// lumpy rock: icosphere with every shared vertex pushed in or out by the same amount
function rockGeo(radius, detail, rough = .22) {
  const g = new THREE.IcosahedronGeometry(radius, detail), p = g.attributes.position, off = new Map(), v = new THREE.Vector3();
  const cols = [], base = new THREE.Color('#7d6b66');
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    if (!off.has(key)) off.set(key, 1 + rand(-rough, rough * .6));
    v.multiplyScalar(off.get(key)); v.y *= .9; p.setXYZ(i, v.x, v.y, v.z);
  }
  for (let i = 0; i < p.count; i += 3) { const c = base.clone().offsetHSL(rand(-.02, .02), rand(-.05, .05), rand(-.08, .08)); for (let k = 0; k < 3; k++) cols.push(c.r, c.g, c.b); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); g.computeVertexNormals(); return g;
}

