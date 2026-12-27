// Built from src/ by build.mjs. Edit the files in src/, not this one.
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

// ---------- physics ----------
const world = new CANNON.World({ gravity: new CANNON.Vec3(0, CFG.gravity, 0) });
// cannon-es's sweep-and-prune sorts bodies by AABB but stops scanning using bounding spheres, so with
// big towers it skipped real contacts and players fell straight through blocks. Use the AABB for both.
CANNON.SAPBroadphase.checkBounds = (bi, bj, axis) => { const k = axis === 0 ? 'x' : axis === 1 ? 'y' : 'z'; return bj.aabb.lowerBound[k] < bi.aabb.upperBound[k]; };
world.broadphase = new CANNON.SAPBroadphase(world);
world.allowSleep = true; world.solver.iterations = 16;
const mBlock = new CANNON.Material('block'), mGround = new CANNON.Material('ground'), mPlayer = new CANNON.Material('player'),
  mProj = new CANNON.Material('proj'), mCar = new CANNON.Material('car');
const cm = (a, b, f, r) => world.addContactMaterial(new CANNON.ContactMaterial(a, b, { friction: f, restitution: r }));
cm(mBlock, mBlock, .6, .02); cm(mBlock, mGround, .7, .02); cm(mPlayer, mBlock, 0, 0); cm(mPlayer, mGround, .3, 0);
cm(mPlayer, mPlayer, 0, .3); cm(mProj, mGround, .5, .1); cm(mProj, mBlock, .3, .1); cm(mProj, mPlayer, .1, .3);
cm(mCar, mGround, .02, 0); cm(mCar, mBlock, .3, .05); cm(mCar, mPlayer, .1, .3); cm(mProj, mProj, .3, .1);


// ---------- static arena ----------
const deco = []; // decorations hidden on Low graphics
const ARENA_Z = 3;
const rockM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, flatShading: true });
// ---------- coastline: mainland, the tower's island, ocean ----------
// The ramp and the crowd are on the mainland (z < -9.5). The tower stands on its own cliff-sided island
// (|x| < 12, z -1.5..13), 14 m above the water, across a channel from the end of the ramp.
// Anything knocked off goes over the cliff into the sea, and shots that fall short drop into the channel.
const SEA = -14, MAIN_Z = -9.5, HEAD = { x: 12, z0: -1.5, z1: 13 };
const onLand = (x, z) => z < MAIN_Z || (Math.abs(x) < HEAD.x && z > HEAD.z0 && z < HEAD.z1);
const groundSet = new Set();
function landBox(x0, x1, z0, z1) {
  const body = new CANNON.Body({ mass: 0, material: mGround, shape: new CANNON.Box(new CANNON.Vec3((x1 - x0) / 2, 20, (z1 - z0) / 2)) });
  body.position.set((x0 + x1) / 2, -20, (z0 + z1) / 2); body.aabbNeedsUpdate = true; world.addBody(body); groundSet.add(body); return body;
}
landBox(-400, 400, -400, MAIN_Z); landBox(-HEAD.x, HEAD.x, HEAD.z0, HEAD.z1);
// smooth pseudo-noise, the same for the same point every time (so shared vertices move together)
const n3 = (x, y, z) => Math.sin(x * .31 + z * .17) * .5 + Math.sin(z * .43 - y * .29 + 1.3) * .35 + Math.sin(x * .9 + y * .7 + z * .5) * .2 + Math.sin(x * 2.1 - z * 1.7 + y * 1.3) * .08;
{
  // outlines of the land (x, z): the mainland edge, and the island walked round with rounded corners
  const jag = (x, z, amt) => [x + n3(x, 0, z) * amt, z + n3(z, 3, x) * amt];
  const seg = (pts, x0, z0, x1, z1, amt = .9) => { const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 1.6)); for (let i = 0; i < n; i++) { const t = i / n; pts.push(jag(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, amt)); } };
  const main = []; seg(main, -400, -400, -400, MAIN_Z, 0); seg(main, -400, MAIN_Z, 400, MAIN_Z); seg(main, 400, MAIN_Z, 400, -400, 0);
  const isle = [], r = 3.5, X = HEAD.x + .2, Z0 = HEAD.z0 - .2, Z1 = HEAD.z1 + .2;
  const corner = (cx, cz, a0) => { for (let a = 0; a <= 8; a++) { const t = a0 + a / 8 * Math.PI / 2; isle.push(jag(cx + Math.cos(t) * r, cz + Math.sin(t) * r, .5)); } };
  corner(-X + r, Z0 + r, Math.PI); seg(isle, -X + r, Z0, X - r, Z0); corner(X - r, Z0 + r, Math.PI * 1.5); seg(isle, X, Z0 + r, X, Z1 - r);
  corner(X - r, Z1 - r, 0); seg(isle, X - r, Z1, -X + r, Z1); corner(-X + r, Z1 - r, Math.PI / 2); seg(isle, -X, Z1 - r, -X, Z0 + r);
  for (const pts of [main, isle]) {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 26, steps: 10, bevelEnabled: false, curveSegments: 1 });
    geo.rotateX(Math.PI / 2); // shape (x, z) lies flat; the extrusion now runs from y = 0 down to y = -26
    const p = geo.attributes.position, cols = [], strata = ['#c98b5a', '#b4603f', '#d9a36d', '#a4513a', '#c27a4e', '#8f4a35'];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (y < -.3) { const k = Math.min(1, -y / 3); p.setX(i, x + n3(x, y, z) * 1.6 * k); p.setZ(i, z + n3(z, y * 1.3, x) * 1.6 * k); } // rough rock faces below the rim
      const c = new THREE.Color(strata[Math.floor((-y + n3(x, 0, z) * 1.5) / 2.2 + 60) % strata.length]).offsetHSL(0, 0, n3(x * 3, y * 3, z * 3) * .05); cols.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); geo.computeVertexNormals();
    const topTex = sandTex.clone(); topTex.needsUpdate = true; topTex.repeat.set(.12, .12);
    const land = new THREE.Mesh(geo, [new THREE.MeshStandardMaterial({ map: topTex, roughness: 1 }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, flatShading: true })]);
    land.receiveShadow = true; land.castShadow = true; scene.add(land);
  }
}
// a worn dirt patch under the tower
const pad = new THREE.Mesh(new THREE.PlaneGeometry(HEAD.x * 2 - 3, HEAD.z1 - HEAD.z0 - 3), new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 1, transparent: true, opacity: .85 }));
pad.rotation.x = -Math.PI / 2; pad.position.set(0, .02, (HEAD.z1 + HEAD.z0) / 2); pad.receiveShadow = true; scene.add(pad);

// the ocean: waves moved on the GPU, fresnel sky reflection, sun glints and foam where it meets the cliffs
const seaU = { uTime: { value: 0 }, deep: { value: new THREE.Color('#0b4f6c') }, shallow: { value: new THREE.Color('#1fa3a8') }, skyC: { value: SKY.hor }, sunDir: { value: sunDir }, sunCol: { value: SKY.sunCol },
  foamCol: { value: new THREE.Color('#f4fbff') }, fogC: { value: new THREE.Color(0xf6b48e) }, fogNear: { value: 80 }, fogFar: { value: 260 } };
const WAVES = `
  const int NW = 4; vec3 W[4]; // dir.x, dir.y, freq ; amp in A
  float wv(vec2 p, out vec2 grad) {
    vec2 d[4]; d[0] = normalize(vec2(.25, 1.)); d[1] = normalize(vec2(-.7, .6)); d[2] = normalize(vec2(.9, .25)); d[3] = normalize(vec2(-.2, -1.));
    float f[4]; f[0] = .12; f[1] = .23; f[2] = .41; f[3] = .7; float a[4]; a[0] = .55; a[1] = .28; a[2] = .14; a[3] = .06; float s[4]; s[0] = 1.1; s[1] = 1.6; s[2] = 2.2; s[3] = 3.1;
    float h = 0.; grad = vec2(0.);
    for (int i = 0; i < 4; i++) { float ph = dot(p, d[i]) * f[i] + uTime * s[i]; h += a[i] * sin(ph); grad += a[i] * f[i] * cos(ph) * d[i]; }
    return h;
  }`;
const seaMat = new THREE.ShaderMaterial({
  uniforms: seaU,
  vertexShader: `uniform float uTime; varying vec3 vW; varying vec2 vG; ${WAVES}
    void main() { vec4 w = modelMatrix * vec4(position, 1.0); vec2 g; w.y += wv(w.xz, g); vG = g; vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform float uTime; uniform vec3 deep, shallow, skyC, sunDir, sunCol, foamCol, fogC; uniform float fogNear, fogFar; varying vec3 vW; varying vec2 vG;
    float sdBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
    void main() {
      vec2 rip = vec2(sin(vW.x * 1.7 + uTime * 2.3) + sin(vW.z * 2.3 - uTime * 1.9), cos(vW.z * 1.9 + uTime * 2.1) + cos(vW.x * 1.3 - uTime * 2.6)) * .06;
      vec3 N = normalize(vec3(-vG.x - rip.x, 1.0, -vG.y - rip.y)), V = normalize(cameraPosition - vW);
      float fres = pow(1. - max(dot(N, V), 0.), 3.);
      float dist = min(sdBox(vW.xz - vec2(0., ${((HEAD.z0 + HEAD.z1) / 2).toFixed(1)}), vec2(${HEAD.x.toFixed(1)}, ${((HEAD.z1 - HEAD.z0) / 2).toFixed(1)}), 3.5), vW.z - (${MAIN_Z.toFixed(1)}));
      vec3 col = mix(shallow, deep, smoothstep(2., 40., dist));
      col = mix(col, skyC, fres * .55);
      col += sunCol * pow(max(dot(reflect(-normalize(sunDir), N), V), 0.), 180.) * 2.5;
      float foamN = sin(vW.x * 3.1 + uTime * 1.3) * sin(vW.z * 2.7 - uTime * 1.1) * .5 + .5;
      float foam = smoothstep(3.2, 0., dist + foamN * 1.5 - .6 * sin(uTime * 1.2 + vW.x * .3 + vW.z * .2)) + smoothstep(.75, .95, vW.y - (${SEA.toFixed(1)})) * .35;
      col = mix(col, foamCol, clamp(foam, 0., 1.) * .85);
      float d = length(cameraPosition - vW); col = mix(col, fogC, smoothstep(fogNear, fogFar, d));
      gl_FragColor = vec4(col, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
const sea = new THREE.Mesh(new THREE.PlaneGeometry(900, 900, 300, 300).rotateX(-Math.PI / 2), seaMat); sea.position.set(0, SEA, 150); scene.add(sea);
seaU.fogC.value.copy(scene.fog.color);
// height of the water surface at a point (same waves as the shader)
const WD = [[.25, 1], [-.7, .6], [.9, .25], [-.2, -1]].map(([x, z]) => { const l = Math.hypot(x, z); return [x / l, z / l]; }), WF = [.12, .23, .41, .7], WA = [.55, .28, .14, .06], WS = [1.1, 1.6, 2.2, 3.1];
const seaY = (x, z) => { let h = SEA; for (let i = 0; i < 4; i++) h += WA[i] * Math.sin((x * WD[i][0] + z * WD[i][1]) * WF[i] + seaU.uTime.value * WS[i]); return h; };
// sea stacks out in the water
for (let i = 0; i < 12; i++) {
  const a = rand(-.2, Math.PI + .2), d = rand(48, 150), x = Math.cos(a) * d, z = Math.sin(a) * d + 10;
  if (onLand(x, z) || Math.abs(x) < 16 && z < 30) continue;
  const h = rand(8, 30), g = rockGeo(1, 2, .25), s = new THREE.Mesh(g, rockM); s.scale.set(rand(3, 7), h, rand(3, 7)); s.position.set(x, SEA + h * .45, z); s.castShadow = true; scene.add(s); deco.push(s);
}

// mesas with banded rock strata, far inland
for (let i = 0; i < 22; i++) {
  const a = Math.PI + (i + .5) / 22 * Math.PI + rand(-.05, .05), d = rand(110, 200), h = rand(16, 46), r = rand(10, 26);
  if (Math.sin(a) * d - 15 > -60) continue;
  const g = new THREE.CylinderGeometry(r * rand(.7, .85), r, h, 9, 6), p = g.attributes.position, cols = [];
  const strata = ['#b4603f', '#c9774c', '#a4513a', '#d48a5a', '#9c4a33'];
  for (let k = 0; k < p.count; k++) {
    const y = p.getY(k), x = p.getX(k), z = p.getZ(k), rr = Math.hypot(x, z);
    if (rr > .01) { const j = 1 + rand(-.07, .07); p.setX(k, x * j); p.setZ(k, z * j); }
    const c = new THREE.Color(strata[Math.floor((y / h + .5) * 5 + .3) % 5]); cols.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
  m.position.set(Math.cos(a) * d, h / 2, Math.sin(a) * d - 15); m.rotation.y = rand(0, 6); scene.add(m);
}
// scattered rocks and cacti
const cactusM = new THREE.MeshStandardMaterial({ color: 0x4f9a5a, roughness: .8 });
for (let i = 0; i < 70; i++) {
  const x = rand(-90, 90), z = rand(-100, -18);
  if (Math.abs(x) < 10 && z > -60) continue; // keep the ramp clear
  if (Math.abs(x) > 7 && Math.abs(x) < 28 && z > -28) continue; // stands
  if (i % 3) { const r = new THREE.Mesh(rockGeo(rand(.5, 1.8), 1, .3), rockM); r.position.set(x, rand(.1, .4), z); r.rotation.set(rand(0, 3), rand(0, 3), 0); r.castShadow = r.receiveShadow = true; scene.add(r); deco.push(r); }
  else {
    const c = new THREE.Group(), hgt = rand(2.2, 4.5);
    const trunk = new THREE.Mesh(new THREE.CapsuleGeometry(.32, hgt, 4, 10), cactusM); trunk.position.y = hgt / 2 + .3; c.add(trunk);
    for (const s of [-1, 1]) if (Math.random() < .8) {
      const ah = rand(.6, 1.3), arm = new THREE.Group(); arm.position.set(s * .32, rand(1, hgt * .7), 0);
      const h1 = new THREE.Mesh(new THREE.CapsuleGeometry(.2, .5, 4, 8), cactusM); h1.rotation.z = Math.PI / 2; h1.position.x = s * .35; arm.add(h1);
      const v1 = new THREE.Mesh(new THREE.CapsuleGeometry(.2, ah, 4, 8), cactusM); v1.position.set(s * .65, ah / 2, 0); arm.add(v1); c.add(arm);
    }
    c.traverse(o => o.castShadow = true); c.position.set(x, 0, z); c.rotation.y = rand(0, 6); scene.add(c); deco.push(c);
  }
}
// grandstands with a bouncing crowd on both sides and behind the tower
const standM = new THREE.MeshStandardMaterial({ color: 0x8a5a3a, roughness: .85, map: woodTex });
const crowdCols = ['#ff4d6d', '#3fa7ff', '#ffd23f', '#5bd17a', '#b07cff', '#ff8c3a', '#2fd3c6', '#fff4e0', '#ff7ad9'];
const crowdGeo = new THREE.CapsuleGeometry(.28, .45, 3, 8), crowd = new THREE.InstancedMesh(crowdGeo, new THREE.MeshStandardMaterial({ roughness: .6 }), 420);
const crowdData = []; let crowdN = 0; const cm4 = new THREE.Matrix4();
function stand(cx, cz, rotY, len) {
  const g = new THREE.Group(); g.position.set(cx, 0, cz); g.rotation.y = rotY;
  for (let t = 0; t < 4; t++) { const step = new THREE.Mesh(roundedBox(len, .7 + t * .9, 1.6, .06), standM); step.position.set(0, (.7 + t * .9) / 2, t * 1.6); step.castShadow = step.receiveShadow = true; g.add(step); }
  const rt = candyTex.clone(); rt.needsUpdate = true; rt.repeat.set(len / 2, 1);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(len + .6, .15, 7.2), new THREE.MeshStandardMaterial({ map: rt, roughness: .6 })); roof.position.set(0, 6.4, 2.8); roof.rotation.x = -.12; roof.castShadow = true; g.add(roof);
  for (const s of [-1, 1]) for (const zz of [-.6, 6]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(.12, .12, 6.4, 8), railMetal); post.position.set(s * len / 2, 3.2, zz); g.add(post); }
  scene.add(g); g.updateMatrixWorld(true); deco.push(g);
  for (let t = 0; t < 4; t++) for (let x = -len / 2 + .6; x < len / 2 - .4 && crowdN < 420; x += rand(.65, .95)) {
    if (Math.random() < .15) continue;
    const p = new THREE.Vector3(x, .7 + t * .9 + .5, t * 1.6 + rand(-.2, .2)).applyMatrix4(g.matrixWorld);
    crowd.setColorAt(crowdN, new THREE.Color(crowdCols[Math.floor(rand(0, crowdCols.length))]));
    crowdData.push({ p, ph: rand(0, 6), sp: rand(5, 9) }); crowdN++;
  }
}
const railMetal = new THREE.MeshStandardMaterial({ color: 0xd8dde3, metalness: .8, roughness: .3 });
stand(-17, -16.5, Math.PI + .3, 16); stand(17, -16.5, Math.PI - .3, 16);
crowd.count = crowdN; crowd.castShadow = true; scene.add(crowd); deco.push(crowd);
function updateCrowd(t, excite) {
  if (!crowd.visible) return;
  for (let i = 0; i < crowdN; i++) { const c = crowdData[i], hop = Math.max(0, Math.sin(t * c.sp + c.ph)) * (.08 + excite * .35); cm4.makeTranslation(c.p.x, c.p.y + hop, c.p.z); crowd.setMatrixAt(i, cm4); }
  crowd.instanceMatrix.needsUpdate = true;
}
// rope fence along the cliff edges
const fenceM = new THREE.MeshStandardMaterial({ color: 0x6b3b2a, roughness: .9, map: woodTex }), ropeM = new THREE.MeshStandardMaterial({ color: 0xfff4e0 });
function fenceLine(x0, z0, x1, z1) {
  const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 2.6));
  for (let i = 0; i <= n; i++) {
    const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n;
    const p = new THREE.Mesh(new THREE.CylinderGeometry(.13, .16, 1.4, 8), fenceM); p.position.set(x, .7, z); p.castShadow = true; scene.add(p); deco.push(p);
  }
  const len = Math.hypot(x1 - x0, z1 - z0);
  for (const y of [.65, 1.2]) { const r = new THREE.Mesh(new THREE.CylinderGeometry(.035, .035, len, 5), ropeM); r.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); r.lookAt(x1, y, z1); r.rotateX(Math.PI / 2); scene.add(r); deco.push(r); }
}
for (const s of [-1, 1]) { fenceLine(s * 6, MAIN_Z - 1.2, s * 45, MAIN_Z - 1.2); fenceLine(s * (HEAD.x - .9), HEAD.z0 + 1.5, s * (HEAD.x - .9), HEAD.z1 - 4); }
// floodlight towers
for (const [x, z] of [[-11, -18], [11, -18], [-10.8, 11], [10.8, 11]]) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(.18, .28, 16, 8), railMetal); pole.position.y = 8; g.add(pole);
  const head = new THREE.Mesh(roundedBox(3, 1.4, .5, .1), new THREE.MeshStandardMaterial({ color: 0x2a1633, roughness: .5 })); head.position.y = 16.4; g.add(head);
  for (let k = 0; k < 6; k++) { const l = new THREE.Mesh(new THREE.CircleGeometry(.28, 16), new THREE.MeshBasicMaterial({ color: 0xfff6d8 })); l.position.set(-1 + (k % 3), 16.1 + Math.floor(k / 3) * .6, .26); g.add(l); }
  g.lookAt(0, 0, ARENA_Z); g.traverse(o => o.castShadow = true); scene.add(g); deco.push(g);
}
// drifting clouds
const clouds = new THREE.Group(), cloudM = new THREE.MeshStandardMaterial({ color: 0xfff1ea, roughness: 1, flatShading: true, fog: false });
for (let i = 0; i < 14; i++) {
  const c = new THREE.Group(); for (let k = 0; k < 5; k++) { const s = new THREE.Mesh(new THREE.IcosahedronGeometry(rand(5, 9), 1), cloudM); s.position.set(k * 6 - 12 + rand(-2, 2), rand(-1, 2), rand(-3, 3)); s.scale.y = .55; c.add(s); }
  const a = rand(0, Math.PI * 2), d = rand(180, 330); c.position.set(Math.cos(a) * d, rand(70, 120), Math.sin(a) * d); c.lookAt(0, c.position.y, 0); clouds.add(c);
}
scene.add(clouds); deco.push(clouds);

// ---------- ramp ----------
const rampM = new THREE.MeshStandardMaterial({ map: rampTex, roughness: .65 });
const railM = new THREE.MeshStandardMaterial({ map: candyTex, roughness: .45 });
const woodM = new THREE.MeshStandardMaterial({ color: 0x8a5a3a, roughness: .9, map: woodTex });
function staticBox(w, h, d, pos, quat, mat, solid = true, geo = null) {
  if (solid) {
    const body = new CANNON.Body({ mass: 0, material: mGround, shape: new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)) });
    body.position.set(pos.x, pos.y, pos.z); body.quaternion.set(quat.x, quat.y, quat.z, quat.w); body.aabbNeedsUpdate = true; world.addBody(body);
  }
  const mesh = new THREE.Mesh(geo || new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.copy(pos); mesh.quaternion.copy(quat); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh); return mesh;
}
const D2R = Math.PI / 180, TH = CFG.slopeAngle * D2R, PH = CFG.lipAngle * D2R, R = CFG.arcR;
const LOW = [CFG.lip[0] - R * Math.sin(PH), CFG.lip[1] - R * (1 - Math.cos(PH))];
const ARC0 = [LOW[0] - R * Math.sin(TH), LOW[1] + R * (1 - Math.cos(TH))];
const tz = CFG.rampTopZ, ty = ARC0[1] + (ARC0[0] - tz) * Math.tan(TH);
const slopeY = z => ty - (z - tz) * Math.tan(TH);
const rampY = z => z < ARC0[0] ? slopeY(z) : LOW[1] + R - Math.sqrt(Math.max(0, R * R - (z - LOW[0]) ** 2));
const rampDY = z => (rampY(z + .05) - rampY(z - .05)) / .1; // surface slope dy/dz
let rampV = 0; // running texture coordinate so the planks line up from slab to slab
function slab(z1, y1, z2, y2, w, rails) {
  const dz = z2 - z1, dy = y2 - y1, L = Math.hypot(dz, dy), a = Math.atan2(-dy, dz), T = .6;
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a);
  const n = new THREE.Vector3(0, Math.cos(a), Math.sin(a)), mid = new THREE.Vector3(0, (y1 + y2) / 2, (z1 + z2) / 2);
  const geo = new THREE.BoxGeometry(w, T, L + .08), uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i), -(rampV + (1 - uv.getY(i)) * L) / 8); // top face: v runs along the ramp
  rampV += L;
  staticBox(w, T, L + .08, mid.clone().addScaledVector(n, -T / 2), q, rampM, true, geo);
  if (rails) for (const s of [-1, 1]) {
    const p = mid.clone().addScaledVector(n, .45); p.x = s * (w / 2 + .2);
    staticBox(.4, .9, L, p, q, railM, true, roundedBox(.4, .9, L + .02, .12));
  }
  return a;
}
const slopeA = slab(tz, ty, ARC0[0], ARC0[1], CFG.rampW, true);
for (let i = 1, prev = ARC0; i <= 10; i++) {
  const a = -TH + (TH + PH) * i / 10, pt = [LOW[0] + R * Math.sin(a), LOW[1] + R * (1 - Math.cos(a))];
  slab(prev[0], prev[1], pt[0], pt[1], CFG.rampW, true); prev = pt;
}
const Q0 = new THREE.Quaternion();
staticBox(14, .6, 6, new THREE.Vector3(0, ty - .3, tz - 3), Q0, woodM, true, roundedBox(14, .6, 6, .1)); // launch deck
// ---------- the catapult: back centre of the attackers' side, on a platform behind the launch deck ----------
// It lobs a launcher's dealt object high over the ramp onto the tower top, or flings the launcher themselves.
const CATA = { z: -50.5, pivotY: 3.2, arm: 4.5, rest: -.62, fire: 1.9 };
staticBox(9, .6, 8, new THREE.Vector3(0, ty - .3, -50), Q0, woodM, true, roundedBox(9, .6, 8, .1));
for (const x of [-4, 4]) for (const z of [-53.6, -46.4]) staticBox(.6, ty - .6, .6, new THREE.Vector3(x, (ty - .6) / 2, z), Q0, woodM, false);
for (const z of [-53.6, -46.4]) staticBox(.3, .3, 8.6, new THREE.Vector3(0, ty * .5, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2), woodM, false);
const cataG = new THREE.Group(); cataG.position.set(0, ty, CATA.z); scene.add(cataG);
const cataArm = new THREE.Group(); cataArm.position.y = CATA.pivotY; cataArm.rotation.x = CATA.rest; cataG.add(cataArm);
let cataBall = null;
{
  const ironM = new THREE.MeshStandardMaterial({ color: 0x3a3f46, metalness: .7, roughness: .4 });
  const add = (parent, geo, mat, x, y, z, rx = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
  for (const x of [-1.4, 1.4]) add(cataG, roundedBox(.5, .5, 5.4, .08), woodM, x, .25, 0);              // base rails
  for (const z of [-2.2, 2.2]) add(cataG, roundedBox(3.3, .4, .45, .08), woodM, 0, .3, z);              // cross beams
  for (const x of [-1.4, 1.4]) for (const s of [-1, 1]) add(cataG, roundedBox(.34, 3.7, .34, .06), woodM, x, 1.75, s * .9, s * .5, 0); // A-frames
  add(cataG, new THREE.CylinderGeometry(.16, .16, 3.4, 12).rotateZ(Math.PI / 2), ironM, 0, CATA.pivotY, 0);  // axle
  add(cataG, roundedBox(3.1, .3, .4, .06), woodM, 0, .55, 1.7);                                          // the stop the arm hits
  add(cataArm, roundedBox(.42, .42, 6.2, .08), woodM, 0, 0, -1.6);                                      // the arm: bucket end at local -z
  add(cataArm, roundedBox(1.3, 1.1, 1.3, .1), new THREE.MeshStandardMaterial({ map: stoneTex, roughness: .9 }), 0, -.3, 1.6); // counterweight
  const cup = new THREE.Mesh(new THREE.SphereGeometry(.85, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI), ironM);
  cup.material = ironM.clone(); cup.material.side = THREE.DoubleSide; cup.position.set(0, .55, -CATA.arm); cup.castShadow = true; cataArm.add(cup);
  cataBall = new THREE.Mesh(rockGeo(.6, 1, .2), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, flatShading: true })); cataBall.position.set(0, .9, -CATA.arm); cataArm.add(cataBall);
  for (const s of [-1, 1]) add(cataG, roundedBox(.12, 1.6, .12, .03), ironM, s * 1.65, 4.2, 0);           // pennant poles
}
// where a shot leaves the bucket at the top of the swing
const CATA_REL = new THREE.Vector3(0, ty + CATA.pivotY + CATA.arm * Math.sin(CATA.fire) + .6, CATA.z - CATA.arm * Math.cos(CATA.fire));
// hazard strip on the lip
{ const a = PH, q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -a); const m = staticBox(CFG.rampW, .05, .9, new THREE.Vector3(0, CFG.lip[1] + .02 - .4 * Math.sin(a), CFG.lip[0] - .4 * Math.cos(a)), q, new THREE.MeshStandardMaterial({ map: hazardTex.clone(), roughness: .5 }), false); m.material.map.needsUpdate = true; m.material.map.repeat.set(5, 1); }
// timber trestle under the ramp
for (let z = tz - 5; z < CFG.lip[0] - 1; z += 3) {
  const top = z < tz ? ty : rampY(z);
  for (const s of [-1, 1]) staticBox(.5, top - .3, .5, new THREE.Vector3(s * 3.8, (top - .3) / 2, z), Q0, woodM, false);
  staticBox(.25, .25, 7.6, new THREE.Vector3(0, Math.max(.6, top * .5), z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2), woodM, false);
}
// banner arch over the deck
for (const s of [-1, 1]) staticBox(.5, 6.6, .5, new THREE.Vector3(s * 6.8, ty + 3.3, tz - 1), Q0, railMetal, false, new THREE.CylinderGeometry(.25, .3, 6.6, 10));
staticBox(13.5, 1.6, .25, new THREE.Vector3(0, ty + 6, tz - 1), Q0, new THREE.MeshStandardMaterial({ map: bannerTex, roughness: .6 }), false);
// bunting from the arch down both rails
const flagGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-.25, 0, 0, .25, 0, 0, 0, -.5, 0], 3)); flagGeo.computeVertexNormals();
const flags = new THREE.InstancedMesh(flagGeo, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .7 }), 120); let flagN = 0;
for (const s of [-1, 1]) for (let i = 0; i < 40; i++) {
  const z = tz - 1 + i * .7; if (z > CFG.lip[0] - .5) break;
  const sag = Math.sin(i / 39 * Math.PI) * .6, y = (z < tz ? ty : rampY(z)) + 2.4 - sag;
  cm4.compose(new THREE.Vector3(s * 4.7, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0)), new THREE.Vector3(1, 1, 1));
  flags.setMatrixAt(flagN, cm4); flags.setColorAt(flagN, new THREE.Color(crowdCols[i % crowdCols.length])); flagN++;
}
flags.count = flagN; scene.add(flags); deco.push(flags);
for (const s of [-1, 1]) for (let z = tz + 6; z < CFG.lip[0] - 1; z += 8) staticBox(.12, 2.8, .12, new THREE.Vector3(s * 4.7, rampY(z) + 1.4, z), Q0, railMetal, false, new THREE.CylinderGeometry(.06, .06, 2.8, 6));

const dust = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 1, 64, 1, true), new THREE.MeshBasicMaterial({ color: 0xff7a4d, transparent: true, opacity: .35, side: THREE.DoubleSide, depthWrite: false }));
dust.position.set(0, 0, ARENA_Z); dust.visible = false; scene.add(dust);
const dustTop = new THREE.Mesh(new THREE.CircleGeometry(14, 64), dust.material); dustTop.rotation.x = -Math.PI / 2; dustTop.position.y = .5; dust.add(dustTop);

// ---------- tower ----------
// Each round picks a layout. Blocks come in three kinds: sandstone (normal), wood (light, easy to knock off) and steel (heavy anchors).
const woodBlockMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: .8 });
const steelMat = new THREE.MeshStandardMaterial({ map: metalTex, metalness: .65, roughness: .35 });
// window blocks: an arched window with a lit pane (the glow map lights only the glass)
const winDraw = glow => (g, w, h) => {
  g.fillStyle = glow ? '#000' : '#ffffff'; g.fillRect(0, 0, w, h);
  if (!glow) { speckle(g, w, h, 700, ['#d8d0c4', '#efe8dc', '#c9bfb0'], .3, .8, 1, 3); g.strokeStyle = 'rgba(120,90,60,.35)'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6); }
  const arch = (pad, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(40 + pad, 108 - pad); g.lineTo(40 + pad, 56); g.arc(64, 56, 24 - pad, Math.PI, 0); g.lineTo(88 - pad, 108 - pad); g.closePath(); g.fill(); };
  if (!glow) arch(-6, 'rgba(90,60,40,.55)');
  arch(0, glow ? '#ffffff' : '#2a1d3a');
  g.fillStyle = glow ? '#000' : '#3b2a4a'; g.fillRect(62, 34, 4, 74); g.fillRect(40, 70, 48, 4); // mullions
  if (!glow) { g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(46, 50, 8, 16); }
};
const winTex = canvasTex(128, 128, winDraw(false)), winGlow = canvasTex(128, 128, winDraw(true));
const matCache = new Map();
function stoneMat(color, kind = 'plain') {
  const key = color + kind; if (matCache.has(key)) return matCache.get(key);
  const m = kind === 'window' ? new THREE.MeshStandardMaterial({ color, map: winTex, emissive: '#ffb347', emissiveMap: winGlow, emissiveIntensity: .9, roughness: .8 })
    : new THREE.MeshStandardMaterial({ color, map: stoneTex, roughness: kind === 'top' ? .55 : .85 });
  m.userData.keep = true; matCache.set(key, m); return m;
}
// each tower has its own palette: wall stones, the band course every third layer, corner stones and the top
const STYLES = {
  sand: { wall: ['#efe0c2', '#e2cfa9', '#f6ead3', '#d9c29a'], band: '#ff4d6d', corner: '#c9a77a', top: '#ffd23f', win: '#f3e3c6', flag: '#ff4d6d' },
  terracotta: { wall: ['#df8f5f', '#cf7a4d', '#e7a271', '#d38455'], band: '#2fd3c6', corner: '#a85a37', top: '#ffd23f', win: '#e9a576', flag: '#2fd3c6' },
  granite: { wall: ['#cfc9be', '#bdb6aa', '#dbd5cb', '#c4bdb1'], band: '#3f6fb5', corner: '#948c80', top: '#ebe5da', win: '#d3cdc2', flag: '#3f6fb5' },
  marble: { wall: ['#f6f1e8', '#ece5d8', '#fbf8f2'], band: '#2fd3c6', corner: '#d6cdbd', top: '#ff4d6d', win: '#f1ebe0', flag: '#ff4d6d' },
  moss: { wall: ['#bdb893', '#aca77f', '#c9c5a0', '#b3ae88'], band: '#7a9a62', corner: '#8f8a6c', top: '#8fc46a', win: '#c2bd98', flag: '#7a9a62' },
  navy: { wall: ['#eadbc3', '#dccaaa', '#f2e6d2'], band: '#2a4a8a', corner: '#b89a73', top: '#ffd23f', win: '#ecdcc4', flag: '#2a4a8a' },
  lighthouse: { wall: ['#fbf7ef', '#f2ece0'], band: '#e23b4e', corner: '#a9a397', top: '#c4beb2', win: '#fbf7ef', flag: '#e23b4e', stripes: true },
};
const BLOCK = { stone: { density: 4 }, wood: { density: 2.8 }, steel: { density: 6 } }; // kept within ~2x of each other so tall mixed stacks stay stable
// Towers are built from pieces on a grid of B-sized cells: cubes, pillars (1x1, several cells tall),
// beams (long and half a cell thick: lintels over arches, deck planks for platforms) and slabs.
// Each piece drops onto whatever is already in its footprint, so arches and platforms stack themselves.
const geoCache = new Map();
function pieceGeo(sx, sy, sz) {
  const key = `${sx},${sy},${sz}`; if (geoCache.has(key)) return geoCache.get(key);
  const w = sx * B * .98, h = sy * B * .98, d = sz * B * .98, g = roundedBox(w, h, d, .07, 2), uv = g.attributes.uv, n = uv.count / 6;
  const sc = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]]; // texture repeats once per cell on every face
  for (let f = 0; f < 6; f++) for (let i = f * n; i < (f + 1) * n; i++) uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(sc[f][0])), uv.getY(i) * Math.max(1, Math.round(sc[f][1] * 2) / 2));
  g.userData.keep = true; geoCache.set(key, g); return g;
}
const shapeCache = new Map();
function pieceShape(sx, sy, sz) {
  const key = `${sx},${sy},${sz}`; if (!shapeCache.has(key)) shapeCache.set(key, new CANNON.Box(new CANNON.Vec3(sx * B * .49, sy * B / 2, sz * B * .49))); // a hair narrower than the grid so neighbours don't grind
  return shapeCache.get(key);
}
const tealMat = new THREE.MeshStandardMaterial({ color: '#2fd3c6', map: stoneTex, roughness: .6 });
function makeBuilder(W, D) {
  const H = Array.from({ length: W }, () => new Array(D).fill(0)); // current top (in cells) of every column
  const pieces = [];
  const api = {
    W, D, H, pieces,
    // put a piece covering cells i..i+sx-1, k..k+sz-1, sy cells tall, on top of whatever is there
    put(i, k, sx, sy, sz, kind = 'stone', look = null, atLeast = 0) {
      if (i < 0 || k < 0 || i + sx > W || k + sz > D) return null;
      let base = atLeast; for (let a = i; a < i + sx; a++) for (let c = k; c < k + sz; c++) base = Math.max(base, H[a][c]);
      for (let a = i; a < i + sx; a++) for (let c = k; c < k + sz; c++) H[a][c] = base + sy;
      const p = { i, k, sx, sy, sz, base, kind, look }; pieces.push(p); return p;
    },
    cube(i, k, kind, look) { return api.put(i, k, 1, 1, 1, kind, look); },
    stack(i, k, n, pick) { for (let j = 0; j < n; j++) api.cube(i, k, pick(H[i][k])); },
    pillar(i, k, h, kind = 'stone') { return api.put(i, k, 1, h, 1, kind, 'pillar'); },
    // an arch: two pillars with a lintel beam across the gap between them
    arch(i, k, span, h, sz = 1) { for (let c = k; c < k + sz; c++) { api.pillar(i, c, h); api.pillar(i + span + 1, c, h); } api.put(i, k, span + 2, .5, sz, 'stone', 'beam'); },
    level(i, k, sx, sz) { let m = 0; for (let a = i; a < i + sx; a++) for (let c = k; c < k + sz; c++) m = Math.max(m, H[a][c]); return m; },
    // a platform: planks running front to back across the whole rectangle, all at one level
    deck(i, k, sx, sz, kind = 'wood') { const lv = api.level(i, k, sx, sz); for (let a = i; a < i + sx; a++) api.put(a, k, 1, .5, sz, kind, 'deck', lv); },
    // short steel legs under one tower of a group: pillars at the corners (and midpoints of long sides), beams, a deck
    foot(x0, z0, w, d, h = 2) {
      const xs = w >= 5 ? [x0, x0 + Math.floor((w - 1) / 2), x0 + w - 1] : [x0, x0 + w - 1];
      for (const i of xs) for (const k of [z0, z0 + d - 1]) api.pillar(i, k, h, 'steel');
      for (const k of [z0, z0 + d - 1]) api.put(x0, k, w, .5, 1, 'stone', 'beam', h);
      api.deck(x0, z0, w, d);
    },
    // grow every column of a rectangle by n cubes
    block(x0, z0, w, d, n) { for (let i = x0; i < x0 + w; i++) for (let k = z0; k < z0 + d; k++) api.stack(i, k, n, pickKind); },
    // a walkway from one tower to another: beams laid side by side, resting on the towers at each end
    span(i, k, sx, sz, alongZ) { if (alongZ) for (let a = i; a < i + sx; a++) api.put(a, k, 1, .5, sz, 'stone', 'beam'); else for (let c = k; c < k + sz; c++) api.put(i, c, sx, .5, 1, 'stone', 'beam'); },
    top() { let m = 0; for (const r of H) for (const v of r) m = Math.max(m, v); return m; },
    // raise the tower on legs: 1x1 pillars set in from the edges, beams across them, then a deck the tower sits on.
    // The footprint on the ground is much smaller than the tower, and shots can go under it.
    // inset: how many columns the top overhangs the legs on each side, so the top is wider than the base
    legs(x0 = 0, w = W, h = 2, inset = 1) {
      const a0 = x0 + inset, a1 = x0 + w - 1 - inset;
      const xs = []; for (let i = a0; i < a1; i += 3) xs.push(i); if (xs[xs.length - 1] !== a1) xs.push(a1);
      const ks = D >= 6 ? [0, Math.floor((D - 1) / 2), D - 1] : [0, D - 1]; // beams under the front and back rows, so no plank end carries a column unsupported
      for (const i of xs) for (const k of ks) { api.pillar(i, k, h, 'steel'); }
      for (const k of ks) api.put(x0, k, w, .5, 1, 'stone', 'beam', h);
      api.deck(x0, 0, w, D);
    },
  };
  return api;
}
const pickKind = y => { const r = Math.random(); return y < 1 ? (r < .25 ? 'steel' : 'stone') : r < .09 ? 'wood' : r < .13 ? 'steel' : 'stone'; };
const TOWERS = {
  block: { name: 'The Block', style: 'sand', W: 15, D: 5, build(b) { b.legs(0, b.W, 2, 3); for (let i = 0; i < b.W; i++) for (let k = 0; k < b.D; k++) b.stack(i, k, 8, pickKind); } },
  ziggurat: { name: 'Ziggurat', style: 'terracotta', W: 14, D: 6, build(b) { b.legs(0, b.W, 2, 3); for (let i = 0; i < b.W; i++) for (let k = 0; k < b.D; k++) b.stack(i, k, 2 + 3 * Math.min(i, b.W - 1 - i, k, b.D - 1 - k), pickKind); } },
  castle: { name: 'Castle', style: 'granite', W: 13, D: 7, build(b) {
    b.legs(0, b.W, 2, 3);
    for (let i = 0; i < b.W; i++) for (let k = 0; k < b.D; k++) {
      const corner = (i < 2 || i > b.W - 3) && (k < 2 || k > b.D - 3), wall = i === 0 || i === b.W - 1 || k === 0 || k === b.D - 1;
      b.stack(i, k, corner ? 10 : wall ? 7 + ((i + k) % 2) : 4, pickKind);
    }
  } },
  stairs: { name: 'Staircase', style: 'marble', W: 12, D: 5, build(b) { b.legs(0, b.W, 2, 1); for (let i = 0; i < b.W; i++) for (let k = 0; k < b.D; k++) b.stack(i, k, 2 + Math.round(Math.min(i, b.W - 3) * .8), pickKind); } }, // steps up to a three-wide landing
  ruins: { name: 'Ruins', style: 'moss', W: 14, D: 6, build(b) { b.legs(0, b.W, 2, 3); const s = rand(0, 10); for (let i = 0; i < b.W; i++) for (let k = 0; k < b.D; k++) b.stack(i, k, Math.max(2, Math.round(6 + 2.2 * Math.sin(i * .9 + s) + 1.4 * Math.cos(k * 1.3 + s * 2) + rand(-.6, .6))), pickKind); } },
  arcade: { name: 'Arcade', style: 'sand', W: 13, D: 5, build(b) {
    // three storeys of arches facing the ramp, a solid floor, then a crenellated top
    for (let n = 0; n < 3; n++) for (let i = 0; i + 3 <= b.W; i += 3) b.arch(i, 0, 1, 2, b.D);
    for (let k = 0; k < b.D; k++) for (let i = 0; i < b.W; i++) if (b.H[i][k] < 9) b.stack(i, k, Math.ceil(9 - b.H[i][k]), pickKind);
    for (let i = 0; i < b.W; i++) for (let k = 0; k < b.D; k++) b.stack(i, k, (i % 2 === 0 && (k === 0 || k === b.D - 1)) ? 2 : 1, pickKind);
  } },
  stilts: { name: 'Stilts', style: 'terracotta', W: 12, D: 6, build(b) {
    // a block house on a wide platform held up by six 2x2 legs
    for (const i of [0, 5, 10]) for (const k of [0, 4]) for (let a = 0; a < 2; a++) for (let c = 0; c < 2; c++) { b.pillar(i + a, k + c, 2, 'steel'); b.pillar(i + a, k + c, 2); }
    for (const k of [0, 1, 4, 5]) for (const i of [0, 4, 8]) b.put(i, k, 4, .5, 1, 'stone', 'beam', 4); // joists from leg to leg
    b.deck(0, 0, b.W, b.D);
    for (let i = 2; i < b.W - 2; i++) for (let k = 1; k < b.D - 1; k++) b.stack(i, k, (i === 2 || i === b.W - 3 || k === 1 || k === b.D - 2) ? 6 : 5, pickKind);
  } },
  bridge: { name: 'Twin Towers', style: 'navy', W: 13, D: 5, build(b) {
    // two towers joined halfway up by a bridge you can stand on, with open air under it
    const towerCols = [0, 1, 2, 3, 4, 8, 9, 10, 11, 12];
    b.legs(0, 5); b.legs(8, 5);
    for (const i of towerCols) for (let k = 0; k < b.D; k++) b.stack(i, k, 4, pickKind);
    for (let k = 0; k < b.D; k++) b.put(4, k, 5, .5, 1, 'stone', 'beam');
    for (const i of towerCols) for (let k = 0; k < b.D; k++) b.stack(i, k, 4, pickKind);
    for (let i = 5; i < 8; i++) for (const k of [0, b.D - 1]) b.cube(i, k, 'wood'); // railings
  } },
  triple: { name: 'Three Towers', style: 'terracotta', W: 17, D: 5, build(b) {
    // three towers on legs, the middle one tallest, joined by railed bridges to the outer two
    for (const [x, w] of [[0, 4], [6, 5], [13, 4]]) b.foot(x, 0, w, b.D);
    for (const [x, w] of [[0, 4], [6, 5], [13, 4]]) b.block(x, 0, w, b.D, 4);
    b.span(3, 1, 4, 3); b.span(10, 1, 4, 3);
    for (const i of [4, 5, 11, 12]) for (const k of [1, 3]) b.cube(i, k, 'wood'); // railings
    b.block(0, 0, 4, b.D, 3); b.block(13, 0, 4, b.D, 3); b.block(6, 0, 5, b.D, 7);
  } },
  ring: { name: 'Sky Ring', style: 'marble', W: 15, D: 10, build(b) {
    // four corner towers joined into a ring by bridges, an open courtyard in the middle;
    // the back pair rise higher and have a second bridge across the top
    const T = [[0, 0], [11, 0], [0, 6], [11, 6]];
    for (const [x, z] of T) b.foot(x, z, 4, 4);
    for (const [x, z] of T) b.block(x, z, 4, 4, 4);
    b.span(3, 1, 9, 2); b.span(3, 7, 9, 2); // front and back
    b.span(1, 3, 2, 4, true); b.span(12, 3, 2, 4, true); // left and right
    for (const [x, z] of T.slice(2)) b.block(x, z, 4, 4, 3);
    b.span(3, 7, 9, 2); // the high bridge between the back towers
    for (const [x, z] of T.slice(0, 2)) for (const [i, k] of [[x, z], [x + 3, z], [x, z + 3], [x + 3, z + 3]]) b.cube(i, k, 'stone'); // battlements on the front towers
  } },
  steps: { name: 'Stepping Towers', style: 'navy', W: 19, D: 5, build(b) {
    // four towers, each taller than the last, with a bridge from each one's roof to the next
    // (four wide: three-wide ones this tall toppled at the first hit)
    const xs = [0, 5, 10, 15], add = [3, 2, 2, 2];
    for (const x of xs) b.foot(x, 0, 4, b.D);
    for (let j = 0; j < 4; j++) {
      for (const x of xs.slice(j)) b.block(x, 0, 4, b.D, add[j]);
      if (j < 3) b.span(xs[j] + 3, 1, 3, 3);
    }
    b.block(15, 0, 4, b.D, 1);
  } },
  lighthouse: { name: 'Lighthouse', style: 'lighthouse', W: 11, D: 10, build(b) {
    // a round stone podium, a striped tower, and a lantern room with a lamp on top
    const cx = (b.W - 1) / 2, cz = (b.D - 1) / 2, dist = (i, k) => Math.hypot(i - cx, (k - cz) * 1.05);
    for (let i = 0; i < b.W; i++) for (let k = 0; k < b.D; k++) { const d = dist(i, k); if (d <= 5.2) b.stack(i, k, d <= 4.2 ? 2 : 1, () => 'stone'); }
    for (let i = 0; i < b.W; i++) for (let k = 0; k < b.D; k++) if (dist(i, k) <= 2.9) b.stack(i, k, 9, () => 'stone');
    const i0 = Math.round(cx) - 1, k0 = Math.round(cz) - 1;
    b.put(i0, k0, 3, 1, 3, 'stone', 'lamp'); // the lantern room: one glowing block, so it doesn't wobble
    b.put(i0, k0, 3, .5, 3, 'stone', 'beam');
  } },
  pagoda: { name: 'Pagoda', style: 'granite', W: 12, D: 7, build(b) {
    // tiers of colonnades and decks, each smaller than the one below
    let x0 = 0, z0 = 0, w = b.W, d = b.D;
    while (w >= 4 && d >= 3) {
      const lv = b.level(x0, z0, w, d);
      for (let i = x0; i < x0 + w; i++) for (const k of [z0, z0 + d - 1]) b.put(i, k, 1, 3, 1, 'stone', 'pillar', lv);
      b.deck(x0, z0, w, d, 'wood');
      x0 += 2; z0 += 1; w -= 4; d -= 2;
    }
    for (let i = x0 - 1; i < x0 + 3; i++) for (let k = z0 - 1; k < z0 + 2; k++) if (i >= 0 && k >= 0 && i < b.W && k < b.D) b.stack(i, k, 3, pickKind);
  } },
  skyscraper: { name: 'Skyscraper', style: 'navy', W: 9, D: 6, build(b) {
    // five open floors: columns round the edge, a floor deck on each, a parapet on the roof
    for (let f = 0; f < 5; f++) {
      const lv = b.level(0, 0, b.W, b.D);
      for (let i = 0; i < b.W; i++) for (const k of [0, b.D - 1]) b.put(i, k, 1, 2, 1, i % 2 ? 'stone' : 'steel', i % 2 ? 'pillar' : null, lv);
      for (const i of [0, b.W - 1]) for (let k = 2; k < b.D - 2; k++) b.put(i, k, 1, 2, 1, 'stone', 'pillar', lv);
      b.deck(0, 0, b.W, b.D, f % 2 ? 'wood' : 'stone');
    }
    for (let i = 0; i < b.W; i += 2) for (const k of [0, b.D - 1]) b.cube(i, k, 'stone');
  } },
  aqueduct: { name: 'Aqueduct', style: 'terracotta', W: 15, D: 4, build(b) {
    // three tiers of arches, the bottom one tall, with a walkway and parapet on top
    for (const h of [4, 2, 2]) for (let i = 0; i + 3 <= b.W; i += 3) b.arch(i, 0, 1, h, b.D);
    for (let i = 0; i < b.W; i++) for (const k of [0, b.D - 1]) if (i % 3 !== 1) b.cube(i, k, pickKind(9));
  } },
  keep: { name: 'Keep', style: 'granite', W: 13, D: 7, build(b) {
    // a walled courtyard on a solid plinth, four corner turrets, and a tall keep in the middle
    for (let i = 1; i < b.W - 1; i++) for (let k = 1; k < b.D - 1; k++) b.stack(i, k, 2, () => 'stone');
    for (let i = 0; i < b.W; i++) for (let k = 0; k < b.D; k++) {
      const turret = (i < 2 || i > b.W - 3) && (k < 2 || k > b.D - 3), keep = i >= 4 && i <= 8 && k >= 2 && k <= 4, wall = i === 0 || i === b.W - 1 || k === 0 || k === b.D - 1;
      b.stack(i, k, keep ? 9 : turret ? 7 : wall ? 5 + (i % 2) : 3, pickKind);
    }
  } },
};
const TOWER_KEYS = Object.keys(TOWERS);
let blocks = [], tops = [], lastTower = null;
// the look of a piece: wood and steel keep their textures, stone follows the tower's palette
function pieceMat(p, bl, ST, isTop) {
  if (p.kind === 'wood') return woodBlockMat; if (p.kind === 'steel') return steelMat;
  if (p.look === 'lamp') return lampMat;
  if (p.look === 'beam') return stoneMat(ST.band); if (p.look === 'pillar') return stoneMat(ST.corner); if (p.look === 'deck') return tealMat;
  if (isTop) return stoneMat(ST.top, 'top');
  const lv = Math.round(p.base), H = bl.H, W = bl.W, D = bl.D;
  const hAt = (i, k) => i < 0 || k < 0 || i >= W || k >= D ? -1 : H[i][k];
  const outX = hAt(p.i - 1, p.k) <= p.base || hAt(p.i + 1, p.k) <= p.base, outZ = hAt(p.i, p.k - 1) <= p.base || hAt(p.i, p.k + 1) <= p.base;
  if (ST.stripes) { if (lv < 2) return stoneMat(ST.wall[1 + 0] === undefined ? ST.corner : (p.i + p.k) % 2 ? ST.corner : '#b8b2a6'); if (lv === 4 && (outX || outZ) && (p.i + p.k) % 2) return stoneMat(ST.win, 'window'); return stoneMat(Math.floor(lv / 2) % 2 ? ST.band : ST.wall[0]); }
  if (outX && outZ) return stoneMat(ST.corner);                                   // corner stones
  if (lv % 3 === 2) return stoneMat(ST.band);                                      // a band course every third layer
  if ((outX || outZ) && lv % 3 === 1 && (p.i + p.k) % 2 === 0) return stoneMat(ST.win, 'window'); // a row of windows on the outside
  return stoneMat(ST.wall[(p.i * 7 + p.k * 3 + lv) % ST.wall.length]);
}
const lampMat = new THREE.MeshStandardMaterial({ color: '#fff3c4', emissive: '#ffc94d', emissiveIntensity: 1.6, roughness: .3 });
const tFlags = [], poleGeo = new THREE.CylinderGeometry(.035, .035, 1.6, 6), poleM = new THREE.MeshStandardMaterial({ color: '#e8ecf0', metalness: .7, roughness: .3 });
const pennantGeo = (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, -.42, 0, .75, -.21, 0], 3)); g.computeVertexNormals(); return g; })();
function addFlag(mesh, color, sx, sz, center) {
  const g = new THREE.Group(); g.position.set(center ? 0 : sx * B * .38, B / 2 + .8, center ? 0 : sz * B * .38);
  g.add(new THREE.Mesh(poleGeo, poleM));
  const f = new THREE.Mesh(pennantGeo, new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: .6 })); f.position.y = .78; f.castShadow = true; g.add(f);
  g.userData.f = f; g.userData.ph = rand(0, 6); mesh.add(g); tFlags.push(g);
}
function waveFlags(t) { for (const g of tFlags) { const f = g.userData.f; f.rotation.y = Math.atan2(-.8, .3) + Math.sin(t * 3 + g.userData.ph) * .35; f.scale.x = .9 + Math.sin(t * 5 + g.userData.ph) * .1; } }
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function buildTower(forceKey, seed) {
  for (const b of blocks) { world.removeBody(b.body); scene.remove(b.mesh); freeMesh(b.mesh); }
  blocks = []; tops = [];
  let key = forceKey || S.testTower || SET.tower;
  if (!TOWERS[key]) { const pool = TOWER_KEYS.filter(k => k !== lastTower); key = pool[Math.floor(Math.random() * pool.length)]; }
  lastTower = key; S.towerName = TOWERS[key].name;
  // built from a seed so online players get exactly the same tower as the host
  S.towerKey = key; S.towerSeed = seed == null ? Math.floor(Math.random() * 2 ** 31) : seed;
  const mathRandom = Math.random; Math.random = mulberry(S.towerSeed);
  const L = TOWERS[key], bl = makeBuilder(L.W, L.D); L.build(bl);
  const ST = STYLES[L.style] || STYLES.sand;
  for (const f of tFlags) f.parent && f.parent.remove(f); tFlags.length = 0;
  const x0 = -(L.W - 1) / 2 * B, z0 = CFG.towerZ + B / 2, topCells = bl.top();
  for (const p of bl.pieces) {
    const cx = x0 + (p.i + (p.sx - 1) / 2) * B, cz = z0 + (p.k + (p.sz - 1) / 2) * B, cy = (p.base + p.sy / 2) * B;
    const vol = p.sx * p.sy * p.sz, mass = BLOCK[p.kind].density * (vol <= 1 ? vol : Math.pow(vol, .7)); // big pieces are lighter per cell so mass ratios stay sane
    const body = new CANNON.Body({ mass, material: mBlock, shape: pieceShape(p.sx, p.sy, p.sz), linearDamping: .05, angularDamping: .4, sleepSpeedLimit: .5, sleepTimeLimit: .3 }); // quick to sleep: a settled tower costs almost nothing
    body.position.set(cx, cy, cz); body.aabbNeedsUpdate = true; // bounds must follow the move, or a sleeping block keeps colliding at the origin
    world.addBody(body); body.sleep();
    const isTop = p.sx === 1 && p.sz === 1 && p.look === null && p.base + p.sy >= bl.H[p.i][p.k] - .01;
    const mat = pieceMat(p, bl, ST, isTop);
    const mesh = new THREE.Mesh(pieceGeo(p.sx, p.sy, p.sz), mat); mesh.castShadow = mesh.receiveShadow = true;
    mesh.position.copy(body.position); scene.add(mesh);
    // points on the top face where someone can stand (one per cell), in the piece's local frame
    const stand = []; for (let a = 0; a < p.sx; a++) for (let c = 0; c < p.sz; c++) stand.push(new CANNON.Vec3((a - (p.sx - 1) / 2) * B, p.sy * B / 2, (c - (p.sz - 1) / 2) * B));
    body.__block = true; blocks.push({ body, mesh, kind: p.kind, hy: p.sy * B / 2, stand });
    // pennants on the outer corners of the top, riding on their block so they fall with it
    if (isTop && p.kind === 'stone' && ((p.i === 0 || p.i === L.W - 1) && (p.k === 0 || p.k === L.D - 1) || p.look === 'lamp')) addFlag(mesh, p.look === 'lamp' ? '#ffd23f' : ST.flag, p.i === 0 ? -1 : 1, p.k === 0 ? -1 : 1, p.look === 'lamp');
  }
  for (let i = 0; i < L.W; i++) for (let k = 0; k < L.D; k++) if (bl.H[i][k] > 0) tops.push({ x: x0 + i * B, z: z0 + k * B, y: bl.H[i][k] * B });
  Math.random = mathRandom; blocks.forEach((b, i) => b.id = i);
  S.towerTop = topCells * B; S.towerHalfW = L.W * B / 2;
  TOWER_C.set(0, S.towerTop / 2, z0 + (L.D - 1) / 2 * B);
}
// Blocks fall asleep quickly to keep physics cheap, but a sleeping block doesn't notice when what held it up
// slides away, so it could hang in mid-air. A few times a second, look under some sleeping blocks and wake any
// with nothing below them (a block that is really resting just falls back asleep).
const supRay = new CANNON.RaycastResult(), supA = new CANNON.Vec3(), supB = new CANNON.Vec3();
let supI = 0, supT = 0;
function supported(bl) {
  const a = bl.body.aabb, y = a.lowerBound.y, hx = (a.upperBound.x - a.lowerBound.x) * .3, hz = (a.upperBound.z - a.lowerBound.z) * .3, x = bl.body.position.x, z = bl.body.position.z;
  for (const [dx, dz] of [[0, 0], [hx, hz], [-hx, hz], [hx, -hz], [-hx, -hz]]) {
    supA.set(x + dx, y - .01, z + dz); supB.set(x + dx, y - .35, z + dz); supRay.reset();
    world.raycastClosest(supA, supB, { skipBackfaces: true }, supRay);
    if (supRay.hasHit && supRay.body !== bl.body) return true;
  }
  return false;
}
function tickSupport(dt) {
  if ((supT -= dt) > 0 || !blocks.length) return; supT = .2;
  for (let n = Math.min(40, blocks.length); n > 0; n--) {
    const bl = blocks[supI = (supI + 1) % blocks.length];
    if (bl.body.sleepState === CANNON.Body.SLEEPING && !supported(bl)) bl.body.wakeUp();
  }
}
// ---------- players ----------
const capGeo = new THREE.CapsuleGeometry(.41, .5, 8, 18), armGeo = new THREE.CapsuleGeometry(.078, .2, 4, 10), foreGeo = new THREE.CapsuleGeometry(.07, .17, 4, 10), thighGeo = new THREE.CapsuleGeometry(.1, .19, 4, 10), shinGeo = new THREE.CapsuleGeometry(.088, .2, 4, 10), cuffGeo = new THREE.TorusGeometry(.075, .025, 6, 14).rotateX(Math.PI / 2), beltGeo = new THREE.TorusGeometry(.4, .045, 8, 28).rotateX(Math.PI / 2), jointGeo = new THREE.SphereGeometry(.085, 10, 8), eyeWGeo = new THREE.SphereGeometry(.12, 14, 10), pupilGeo = new THREE.SphereGeometry(.065, 10, 8);
const eyeWM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .2 }), pupilM = new THREE.MeshStandardMaterial({ color: 0x1a1020, roughness: .2 });
const footGeo = roundedBox(.24, .16, .36, .07), handGeo = new THREE.SphereGeometry(.115, 12, 8), coneGeo = new THREE.ConeGeometry(.28, .5, 16);
const byBody = new Map();
const hlGeo = new THREE.SphereGeometry(.03, 8, 6), hlM = new THREE.MeshBasicMaterial({ color: 0xffffff });
const browGeo = roundedBox(.15, .04, .04, .018), smileGeo = new THREE.TorusGeometry(.085, .022, 6, 14, Math.PI), ohGeo = new THREE.TorusGeometry(.05, .022, 6, 14);
const cheekGeo = new THREE.SphereGeometry(.07, 10, 8), cheekM = new THREE.MeshStandardMaterial({ color: 0xff7a9a, roughness: .7, transparent: true, opacity: .55 });
const soleGeo = roundedBox(.26, .06, .38, .03), soleM = new THREE.MeshStandardMaterial({ color: 0xfff4e0, roughness: .6 });
const whiteM = new THREE.MeshStandardMaterial({ color: 0xfff4e0, roughness: .55 }), goldM = new THREE.MeshStandardMaterial({ color: 0xffc83d, metalness: .7, roughness: .3, emissive: 0x553300, emissiveIntensity: .3 });
const HATS = ['beanie', 'cap', 'phones', 'bow', 'antenna', 'tuft', 'shades', 'none'];
function makeAvatar(color, human, idx = 0, hat = null) {
  const g = new THREE.Group(), rig = new THREE.Group(); rig.name = 'rig'; rig.position.y = .28; g.add(rig);
  const add = (geo, mat, x, y, z, par = rig) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); par.add(m); return m; };
  const skin = new THREE.MeshStandardMaterial({ color, roughness: .38 }), dark = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(.45), roughness: .6 });
  const accent = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).offsetHSL(.5, 0, 0), roughness: .5 });
  add(capGeo, skin, 0, .42, 0);
  add(beltGeo, dark, 0, .06, 0).scale.set(1, 1, .98); add(roundedBox(.16, .11, .05, .02), new THREE.MeshStandardMaterial({ color: 0xffd23f, metalness: .6, roughness: .3 }), 0, .06, .42); // belt and buckle
  const belly = add(new THREE.SphereGeometry(.3, 16, 12), new THREE.MeshStandardMaterial({ color: new THREE.Color(color).lerp(new THREE.Color('#fff4e0'), .45), roughness: .5 }), 0, .3, .27);
  belly.scale.set(1, 1.05, .45);
  const face = new THREE.Group(); face.name = 'face'; rig.add(face);
  for (const s of [-1, 1]) {
    const eye = new THREE.Group(); eye.position.set(s * .15, .74, .33); eye.name = s < 0 ? 'eyeL' : 'eyeR'; face.add(eye);
    add(eyeWGeo, eyeWM, 0, 0, 0, eye).scale.z = .7;
    add(pupilGeo, pupilM, 0, 0, .09, eye); add(hlGeo, hlM, .03, .035, .15, eye);
    const br = add(browGeo, dark, s * .15, .9, .37, face); br.rotation.z = s * -.12; br.name = s < 0 ? 'browL' : 'browR';
    add(cheekGeo, cheekM, s * .25, .6, .3, face).scale.set(1, .6, .4);
    // arms: shoulder -> upper arm -> elbow -> forearm -> hand; each joint is a group the animation bends
    const sh = new THREE.Group(); sh.position.set(s * .39, .52, 0); sh.rotation.z = s * .25; sh.name = s < 0 ? 'shL' : 'shR'; rig.add(sh);
    add(jointGeo, skin, 0, 0, 0, sh); add(armGeo, skin, 0, -.15, 0, sh);
    const el = new THREE.Group(); el.position.y = -.3; el.rotation.x = -.25; el.name = s < 0 ? 'elL' : 'elR'; sh.add(el);
    add(jointGeo, skin, 0, 0, 0, el).scale.setScalar(.85); add(foreGeo, skin, 0, -.13, 0, el); add(cuffGeo, accent, 0, -.23, 0, el);
    const hnd = add(handGeo, skin, 0, -.3, .02, el); hnd.name = s < 0 ? 'handL' : 'handR'; hnd.scale.set(1, 1.1, .9);
    const thumb = add(new THREE.SphereGeometry(.05, 8, 6), skin, s * -.07, -.27, .08, el); thumb.scale.set(1, 1.3, 1);
    // legs: hip -> thigh -> knee -> shin -> shoe (long legs lift the body; the feet stay where the physics body ends)
    const hip = new THREE.Group(); hip.position.set(s * .17, .2, .02); hip.name = s < 0 ? 'hipL' : 'hipR'; g.add(hip);
    add(thighGeo, dark, 0, -.145, 0, hip);
    const kn = new THREE.Group(); kn.position.y = -.29; kn.name = s < 0 ? 'knL' : 'knR'; hip.add(kn);
    add(jointGeo, dark, 0, 0, .01, kn); add(shinGeo, dark, 0, -.145, 0, kn);
    const f = new THREE.Group(); f.position.set(0, -.29, .04); f.name = s < 0 ? 'footL' : 'footR'; kn.add(f);
    add(footGeo, dark, 0, .02, 0, f); add(soleGeo, soleM, 0, -.07, 0, f);
  }
  const smile = add(smileGeo, pupilM, 0, .6, .405, face); smile.rotation.z = Math.PI; smile.name = 'smile';
  const oh = add(ohGeo, pupilM, 0, .57, .4, face); oh.visible = false; oh.name = 'oh';
  // a little personality: humans get a party hat, bots one of several accessories
  const style = hat || (human ? 'hat' : HATS[idx % HATS.length]);
  if (style === 'hat') { const h = add(new THREE.ConeGeometry(.2, .42, 16), new THREE.MeshStandardMaterial({ map: candyTex, roughness: .5 }), .06, 1.2, 0); h.rotation.z = -.2; add(new THREE.SphereGeometry(.07, 10, 8), whiteM, .1, 1.41, 0).scale.setScalar(1); }
  if (style === 'crown') { const pc = new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: .6 }); add(new THREE.CylinderGeometry(.24, .24, .16, 14, 1, true), pc, 0, 1.12, 0).material.side = THREE.DoubleSide; for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; add(new THREE.ConeGeometry(.06, .16, 4), pc, Math.cos(a) * .22, 1.27, Math.sin(a) * .22); } }
  // hats you unlock with banked stars (see 15-progress.js)
  if (style === 'tophat') { const tm = new THREE.MeshStandardMaterial({ color: 0x1d1a24, roughness: .45 }); add(new THREE.CylinderGeometry(.34, .34, .03, 22), tm, 0, 1.04, 0); add(new THREE.CylinderGeometry(.21, .22, .38, 20), tm, 0, 1.24, 0); add(new THREE.CylinderGeometry(.225, .225, .07, 20), accent, 0, 1.09, 0); }
  if (style === 'chef') { const cw = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .7 }); add(new THREE.CylinderGeometry(.27, .29, .22, 18), cw, 0, 1.1, 0); for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; add(new THREE.SphereGeometry(.16, 12, 10), cw, Math.cos(a) * .14, 1.3, Math.sin(a) * .14); } add(new THREE.SphereGeometry(.18, 12, 10), cw, 0, 1.36, 0); }
  if (style === 'viking') { const vm = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: .7, roughness: .3 }), hm = new THREE.MeshStandardMaterial({ color: 0xf3ead8, roughness: .5 }); add(new THREE.SphereGeometry(.42, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), vm, 0, .9, 0).scale.y = .72; add(new THREE.TorusGeometry(.41, .04, 8, 24).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xc9962e, metalness: .6, roughness: .35 }), 0, .92, 0); for (const s of [-1, 1]) { const h = add(new THREE.ConeGeometry(.07, .34, 10), hm, s * .42, 1.12, 0); h.rotation.z = -s * .85; } }
  if (style === 'wizard') { const wm = new THREE.MeshStandardMaterial({ color: 0x5b3fb0, roughness: .6 }); add(new THREE.CylinderGeometry(.47, .47, .03, 24), wm, 0, 1.0, 0); const c = add(new THREE.ConeGeometry(.33, .78, 20), wm, 0, 1.4, 0); c.rotation.z = -.12; add(new THREE.SphereGeometry(.05, 8, 6), new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0xffa000, emissiveIntensity: .5 }), .09, 1.78, 0); add(new THREE.CylinderGeometry(.3, .3, .06, 20), new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: .5 }), 0, 1.06, 0); }
  if (style === 'halo') { const t = add(new THREE.TorusGeometry(.24, .035, 10, 32), new THREE.MeshStandardMaterial({ color: 0xffe07a, emissive: 0xffc23f, emissiveIntensity: 1, roughness: .3 }), 0, 1.42, 0); t.rotation.x = Math.PI / 2; }
  if (style === 'beanie') { add(new THREE.SphereGeometry(.4, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), accent, 0, .9, 0).scale.y = .8; add(new THREE.TorusGeometry(.4, .06, 8, 24), whiteM, 0, .92, 0).rotation.x = Math.PI / 2; add(new THREE.SphereGeometry(.11, 10, 8), whiteM, 0, 1.24, 0); }
  if (style === 'cap') { add(new THREE.SphereGeometry(.41, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), accent, 0, .92, 0).scale.y = .6; const bill = add(roundedBox(.5, .04, .3, .02), accent, 0, .94, .42); bill.rotation.x = .12; add(new THREE.SphereGeometry(.04, 8, 6), whiteM, 0, 1.17, 0); }
  if (style === 'phones') { add(new THREE.TorusGeometry(.44, .035, 8, 24, Math.PI), dark, 0, .76, 0); for (const s of [-1, 1]) add(new THREE.CylinderGeometry(.13, .13, .1, 14).rotateZ(Math.PI / 2), accent, s * .44, .74, 0); }
  if (style === 'bow') { for (const s of [-1, 1]) { const w = add(new THREE.ConeGeometry(.1, .2, 10), accent, s * .1, 1.08, .05); w.rotation.z = s * Math.PI / 2; } add(new THREE.SphereGeometry(.05, 8, 6), accent, 0, 1.08, .05); }
  if (style === 'antenna') { add(new THREE.CylinderGeometry(.02, .02, .35, 6), dark, 0, 1.2, 0); add(new THREE.SphereGeometry(.07, 10, 8), new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0xffa000, emissiveIntensity: .6 }), 0, 1.4, 0); }
  if (style === 'tuft') for (let i = 0; i < 3; i++) { const t = add(new THREE.ConeGeometry(.06, .22, 8), dark, (i - 1) * .08, 1.12, 0); t.rotation.z = (i - 1) * -.4; }
  if (style === 'shades') { const sm = new THREE.MeshStandardMaterial({ color: 0x15131c, metalness: .5, roughness: .15 }); for (const s of [-1, 1]) add(roundedBox(.2, .12, .05, .03), sm, s * .15, .76, .43, face); add(new THREE.BoxGeometry(.12, .025, .03), sm, 0, .79, .43, face); }
  // a scarf for some bots, in the accent colour
  if (!human && idx % 3 === 1) { add(new THREE.TorusGeometry(.36, .07, 8, 24), accent, 0, .5, 0).rotation.x = Math.PI / 2; const tail = add(roundedBox(.12, .3, .06, .03), accent, .2, .36, .3); tail.rotation.z = .3; }
  // the crown sits on whoever leads the match
  const crown = new THREE.Group(); crown.name = 'crown'; crown.visible = false; crown.position.set(-.08, 1.12, 0); crown.rotation.z = .15; rig.add(crown);
  add(new THREE.CylinderGeometry(.2, .2, .12, 12), goldM, 0, 0, 0, crown);
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; add(new THREE.ConeGeometry(.05, .14, 6), goldM, Math.cos(a) * .17, .12, Math.sin(a) * .17, crown); }
  const glow = new THREE.Mesh(new THREE.SphereGeometry(.9, 16, 12), new THREE.MeshBasicMaterial({ color: 0x9ff3ff, transparent: true, opacity: .18, depthWrite: false })); glow.position.y = .45; glow.name = 'glow'; glow.visible = false; g.add(glow);
  if (human) { const c = new THREE.Mesh(coneGeo, new THREE.MeshBasicMaterial({ color })); c.rotation.x = Math.PI; c.position.y = 2.25; c.name = 'marker'; g.add(c); }
  g.traverse(o => { if (o.isMesh && o !== glow) o.castShadow = true; });
  g.userData.walk = 0; g.userData.blink = rand(1, 4); scene.add(g); return g;
}
function makeSurvivor(name, color, kind, hat) {
  const body = new CANNON.Body({ mass: 3, material: mPlayer, fixedRotation: true, linearDamping: .05 });
  body.addShape(new CANNON.Sphere(.45)); body.addShape(new CANNON.Sphere(.4), new CANNON.Vec3(0, .6, 0));
  body.allowSleep = false; body.updateMassProperties();
  body.sleepSpeedLimit = 4.6; // sleeping tower blocks only wake when a player hits them hard (cannon wakes on speed > limit * sqrt 2)
  const p = { name, color, kind, local: kind === 'human', role: 'Survivor', body, mesh: makeAvatar(color, kind !== 'bot', COLORS.indexOf(color), hat), hat, alive: true, score: 0, roundPts: 0, stars: 0, pw: {},
    grounded: false, hitGround: false, shoveCd: 0, face: Math.PI, ai: { t: 0, tx: 0, tz: 0, ty: 0, aggr: rand(.05, .25) } };
  byBody.set(body.id, p); return p;
}
function makeLauncher(name, color, kind, i, hat) {
  const mesh = makeAvatar(color, kind !== 'bot', COLORS.indexOf(color) + 3, hat); mesh.position.set(-4 + i * 8, ty + .5, tz - 3.5);
  return { name, color, kind, hat, local: kind === 'human', role: 'Launcher', mesh, cd: 2.5 + i * 2, aimX: 0, type: 0, power: 0, charging: false, chT: 0, score: 0, roundPts: 0, stars: 0, pw: {}, active: null };
}

// ---------- projectiles ----------
const projs = [];
const rockVariants = [0, 1, 2].map(() => rockGeo(1.05, 2, .2)), boulderM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, flatShading: true });
const crateGeo = roundedBox(.9, .9, .9, .05), crateM = new THREE.MeshStandardMaterial({ map: crateTex, roughness: .8 });
const tyreM = new THREE.MeshStandardMaterial({ color: 0x1d1a1f, roughness: .9 }), rimM = new THREE.MeshStandardMaterial({ color: 0xe8ecf0, metalness: .85, roughness: .25 });
const glassM = new THREE.MeshStandardMaterial({ color: 0x1b2440, metalness: .6, roughness: .08 });
const tyreGeo = new THREE.CylinderGeometry(.42, .42, .32, 20).rotateZ(Math.PI / 2), rimGeo = new THREE.CylinderGeometry(.25, .25, .34, 12).rotateZ(Math.PI / 2), hubGeo = new THREE.CylinderGeometry(.08, .08, .36, 8).rotateZ(Math.PI / 2);
const plateTex = hazardTex.clone(); plateTex.needsUpdate = true; plateTex.repeat.set(2, 1);
function makeCar(color) {
  const g = new THREE.Group(), paint = new THREE.MeshStandardMaterial({ color, metalness: .35, roughness: .3 });
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  add(roundedBox(1.8, .5, 3, .16), paint, 0, .02, 0);                                   // body
  add(roundedBox(1.86, .2, 3.06, .08), tyreM, 0, -.22, 0);                             // skirt
  add(roundedBox(1.42, .5, 1.35, .14), glassM, 0, .48, -.35);                           // cabin glass
  add(roundedBox(1.46, .1, 1.15, .05), paint, 0, .76, -.38);                            // roof
  add(roundedBox(1.5, .08, .35, .04), paint, 0, .62, -1.42).rotation.x = -.2;          // spoiler
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(.06, .22, .06), tyreM, s * .55, .48, -1.38);
  const plate = add(roundedBox(2.05, .62, .22, .06), new THREE.MeshStandardMaterial({ map: plateTex, metalness: .4, roughness: .45 }), 0, -.02, 1.6); plate.rotation.x = .15; // the ram
  for (const s of [-1, 1]) {
    add(new THREE.CylinderGeometry(.11, .11, .06, 12).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xfff0b0, emissiveIntensity: 1.2 }), s * .62, .12, 1.48);
    add(roundedBox(.3, .1, .05, .02), new THREE.MeshStandardMaterial({ color: 0xff3040, emissive: 0xff2030, emissiveIntensity: .9 }), s * .6, .1, -1.5);
    add(new THREE.CylinderGeometry(.06, .07, .3, 8).rotateX(Math.PI / 2), rimM, s * .4, -.18, -1.6);
  }
  const wheels = [];
  for (const [x, z] of [[-.95, 1], [.95, 1], [-.95, -1], [.95, -1]]) {
    const w = new THREE.Group(); w.position.set(x, -.3, z);
    w.add(new THREE.Mesh(tyreGeo, tyreM), new THREE.Mesh(rimGeo, rimM), new THREE.Mesh(hubGeo, tyreM)); g.add(w); wheels.push(w);
  }
  g.userData.wheels = wheels; g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}
let lastThump = 0, lastCrash = 0, actx = null, master = null, noiseBuf = null;
function ensureAudio() {
  if (!actx) try {
    actx = new AudioContext(); master = actx.createGain(); master.connect(actx.destination);
    noiseBuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch (e) { actx = null; }
  if (actx) { master.gain.value = SET.vol; if (actx.state === 'suspended') actx.resume(); }
}
function tone(f0, f1, dur, vol, type = 'sine', delay = 0) {
  if (!actx) return; const t = actx.currentTime + delay, o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + .02);
}
function noise(dur, vol, type, f0, f1, q = 1) {
  if (!actx) return; const t = actx.currentTime, src = actx.createBufferSource(), fl = actx.createBiquadFilter(), g = actx.createGain();
  src.buffer = noiseBuf; fl.type = type; fl.Q.value = q; fl.frequency.setValueAtTime(f0, t); fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(.001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(.03, dur / 4)); g.gain.exponentialRampToValueAtTime(.001, t + dur);
  src.connect(fl).connect(g).connect(master); src.start(t, Math.random() * .5); src.stop(t + dur + .02);
}
function thump(v) {
  if (!actx || actx.currentTime - lastThump < .06) return; lastThump = actx.currentTime;
  tone(rand(90, 150), 38, .3, Math.min(.45, v * .03));
  if (v > 9 && actx.currentTime - lastCrash > .15) { lastCrash = actx.currentTime; noise(.35 + v * .01, Math.min(.35, v * .015), 'lowpass', 2400, 300); }
}
const sfx = {
  launch: p => noise(.7, .18 + p * .12, 'bandpass', 300, 1400 + p * 1200, 2),
  kick: () => { noise(.25, .25, 'highpass', 1200, 4000); tone(220, 90, .25, .2, 'triangle'); },
  beep: hi => tone(hi ? 880 : 520, hi ? 880 : 520, hi ? .35 : .15, .22, 'square'),
  out: () => { tone(520, 140, .5, .18, 'sawtooth'); },
  shove: () => noise(.12, .2, 'bandpass', 700, 300, 3),
  boot: () => { noise(.1, .3, 'lowpass', 1600, 200, 2); tone(140, 60, .18, .25, 'triangle'); },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, .35, .16, 'triangle', i * .12)),
  rumble: () => noise(.5, .2, 'lowpass', 200, 60),
  revive: () => [392, 523, 659, 880].forEach((f, i) => tone(f, f * 1.01, .25, .14, 'sine', i * .06)),
  boom: () => { noise(.9, .45, 'lowpass', 900, 60); tone(90, 30, .6, .35, 'sine'); },
  splash: () => { noise(.6, .22, 'lowpass', 1800, 250); noise(.25, .1, 'highpass', 2500, 5000); },
};

// ---------- particles ----------
const PMAX = 400, partGeo = new THREE.BoxGeometry(.18, .18, .18);
const partMesh = new THREE.InstancedMesh(partGeo, new THREE.MeshStandardMaterial({ roughness: 1 }), PMAX);
partMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); partMesh.frustumCulled = false; partMesh.count = 0; scene.add(partMesh);
const fx = [], pDummy = new THREE.Object3D(), pCol = new THREE.Color();
function burst(pos, color, n, sp = 5, up = 3, life = 1.1) {
  for (let i = 0; i < n; i++) {
    if (fx.length >= PMAX) fx.shift();
    const a = rand(0, Math.PI * 2), s = rand(.3, 1) * sp;
    fx.push({ x: pos.x, y: pos.y, z: pos.z, vx: Math.cos(a) * s, vy: rand(.4, 1) * up + rand(0, sp * .5), vz: Math.sin(a) * s, life: rand(.6, 1) * life, max: life, c: new THREE.Color(color).offsetHSL(0, 0, rand(-.08, .08)), r: rand(0, 6) });
  }
}
const puffs = [], puffM = new THREE.SpriteMaterial({ map: softTex, color: 0xe8c39a, transparent: true, depthWrite: false, opacity: .8 });
function puff(pos, n = 6, size = 1.5, color = 0xe8c39a) {
  for (let i = 0; i < n; i++) {
    if (puffs.length > 90) { const o = puffs.shift(); scene.remove(o.s); o.s.material.dispose(); }
    const s = new THREE.Sprite(puffM.clone()); s.material.color.set(color); s.position.set(pos.x + rand(-.5, .5), pos.y + rand(0, .5), pos.z + rand(-.5, .5)); scene.add(s);
    const life = rand(.8, 1.5); puffs.push({ s, vx: rand(-1.5, 1.5), vy: rand(.4, 2), vz: rand(-1.5, 1.5), life, max: life, size: size * rand(.7, 1.3) });
  }
}
function updatePuffs(dt) {
  for (let i = puffs.length - 1; i >= 0; i--) {
    const o = puffs[i]; o.life -= dt; if (o.life <= 0) { scene.remove(o.s); o.s.material.dispose(); puffs.splice(i, 1); continue; }
    o.s.position.x += o.vx * dt; o.s.position.y += o.vy * dt; o.s.position.z += o.vz * dt; o.vx *= .97; o.vz *= .97;
    const k = 1 - o.life / o.max; o.s.scale.setScalar(o.size * (1 + k * 1.6)); o.s.material.opacity = .75 * (1 - k);
  }
}
function updateParts(dt) {
  updatePuffs(dt);
  let n = 0;
  for (let i = fx.length - 1; i >= 0; i--) {
    const q = fx[i]; q.life -= dt; if (q.life <= 0) { fx.splice(i, 1); continue; }
    q.vy += CFG.gravity * .6 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.r += dt * 6;
    const fl = onLand(q.x, q.z) ? .1 : SEA + .1; if (q.y < fl) { q.y = fl; q.vy *= -.3; q.vx *= .6; q.vz *= .6; }
    pDummy.position.set(q.x, q.y, q.z); pDummy.rotation.set(q.r, q.r * .7, 0); pDummy.scale.setScalar(Math.min(1, q.life / q.max * 2));
    pDummy.updateMatrix(); partMesh.setMatrixAt(n, pDummy.matrix); partMesh.setColorAt(n, q.c); n++;
  }
  partMesh.count = n; partMesh.instanceMatrix.needsUpdate = true; if (partMesh.instanceColor) partMesh.instanceColor.needsUpdate = true;
}
function addProjBody(shape, mass, mat, pos, vel, mesh, offsets) {
  const body = new CANNON.Body({ mass, material: mat, angularDamping: .2 });
  if (offsets) offsets.forEach(([s, o]) => body.addShape(s, o)); else body.addShape(shape);
  body.allowSleep = false; body.position.copy(pos); body.velocity.copy(vel); body.aabbNeedsUpdate = true; world.addBody(body);
  body.addEventListener('collide', e => {
    const v = Math.abs(e.contact.getImpactVelocityAlongNormal()); if (v <= 4) return;
    thump(v); S.shake = Math.max(S.shake, Math.min(.5, v * .02));
    if (v > 7 && body.position.z > -6) { burst(body.position, e.body.mass === 4 ? '#e2cfa9' : e.body.mass === 6 ? '#9aa3ad' : '#d9a06a', Math.min(14, v | 0), v * .35, 2.5); if (v > 10) puff(body.position, 3, 1.4); }
  });
  mesh.castShadow = true; scene.add(mesh); return { body, mesh };
}
let projSeq = 0;
const lipFan = () => Math.max(1, (S.towerHalfW - .6) / 3.4);
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), aimPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0), aimHit = new THREE.Vector3();
// where the mouse points on the front face of the tower, in the ramp player's view
function mouseAimPoint() {
  const W = innerWidth, H = innerHeight, vs = S.mode === 'versus', x0 = vs ? W / 2 : 0, vw = vs ? W / 2 : W;
  if (vs && mouse.x < x0) return null;
  ndc.set(((mouse.x - x0) / vw) * 2 - 1, -(mouse.y / H) * 2 + 1); ray.setFromCamera(ndc, camB);
  aimPlane.constant = CFG.towerZ; if (!ray.ray.intersectPlane(aimPlane, aimHit)) return null;
  return { x: clamp(aimHit.x, -S.towerHalfW, S.towerHalfW), y: clamp(aimHit.y, 1.2, Math.max(3, S.curTop) + .5) };
}
// the aim preview: a ring where the shot will hit and a dotted arc from the lip
const PREV_N = 22, prevDots = new THREE.InstancedMesh(new THREE.SphereGeometry(.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .75, depthWrite: false }), PREV_N);
const prevRing = new THREE.Mesh(new THREE.TorusGeometry(.9, .09, 8, 32), new THREE.MeshBasicMaterial({ color: 0xffd23f, depthTest: false, transparent: true }));
prevRing.add(new THREE.Mesh(new THREE.CircleGeometry(.12, 16), prevRing.material)); prevRing.renderOrder = 5;
scene.add(prevDots, prevRing); prevDots.visible = prevRing.visible = false;
const pd = new THREE.Object3D();
function updateAimPreview() {
  const L = S.launchers.find(l => l.local);
  const show = L && !L.flung && (S.state === 'play' || S.state === 'countdown') && !(L.active && L.active.type === 2 && L.active.t < 3.5 && !L.active.parts[0].kicked);
  prevDots.visible = prevRing.visible = !!show; if (!show) return;
  const x0 = L.aimX, z0 = CFG.lip[0], y0 = CFG.lip[1] + 1, xHit = x0 * lipFan(), h = 1.6 + L.power * (Math.max(3, S.curTop) - 1), zHit = CFG.towerZ;
  const t = (zHit - z0) / CFG.kickV, vy = (h - y0 - .5 * CFG.gravity * t * t) / t;
  for (let i = 0; i < PREV_N; i++) { const u = (i + 1) / (PREV_N + 1) * t; pd.position.set(x0 + (xHit - x0) * u / t, y0 + vy * u + .5 * CFG.gravity * u * u, z0 + CFG.kickV * u); pd.updateMatrix(); prevDots.setMatrixAt(i, pd.matrix); }
  prevDots.instanceMatrix.needsUpdate = true;
  prevRing.position.set(xHit, h, zHit - .25); prevRing.material.color.set(L.cd > 0 || S.rampCd > 0 ? 0x9a8fa3 : 0xffd23f);
  prevRing.scale.setScalar(1 + (L.charging ? .15 * Math.sin(S.clock * 12) : 0));
}
function makeWreckingBall() {
  const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ map: metalTex, color: '#59636e', metalness: .8, roughness: .3 });
  g.add(new THREE.Mesh(new THREE.SphereGeometry(.85, 24, 16), m));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(.18, .06, 8, 16), new THREE.MeshStandardMaterial({ color: '#2a2f36', metalness: .8, roughness: .4 })); ring.position.y = .95; g.add(ring);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; }); return g;
}
function makeLog() {
  const g = new THREE.Group(), bark = new THREE.MeshStandardMaterial({ map: woodTex, color: '#8a5a33', roughness: .9 }), end = new THREE.MeshStandardMaterial({ color: '#e0b27a', roughness: .8 });
  const c = new THREE.Mesh(new THREE.CylinderGeometry(.42, .42, 4.2, 14, 1, true).rotateZ(Math.PI / 2), bark); g.add(c);
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.CircleGeometry(.42, 14), end); e.position.x = s * 2.1; e.rotation.y = s * Math.PI / 2; g.add(e); }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; }); return g;
}
function makeBarrel() {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(.5, .5, 1.05, 18), new THREE.MeshStandardMaterial({ color: '#e23b2e', metalness: .4, roughness: .45 })));
  for (const y of [-.32, .32]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(.52, .52, .12, 18), new THREE.MeshStandardMaterial({ map: hazardTex, roughness: .5 })); b.position.y = y; g.add(b); }
  const fuse = new THREE.Mesh(new THREE.SphereGeometry(.08, 8, 6), new THREE.MeshStandardMaterial({ color: '#ffd23f', emissive: '#ff9000', emissiveIntensity: 2 })); fuse.position.y = .6; g.add(fuse);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; }); return g;
}
// a barrel bomb going off: shove blocks and players away from the blast
function explode(q) {
  const c = q.parts[0].body.position.clone(), R = 4.2;
  for (const bl of blocks) { const d = bl.body.position.vsub(c), n = d.length(); if (n < R) { const k = (1 - n / R) * 15 / (n || 1); bl.body.wakeUp(); bl.body.velocity.x += d.x * k; bl.body.velocity.y += d.y * k + 3 * (1 - n / R); bl.body.velocity.z += d.z * k; } }
  for (const p of S.survivors) { if (!p.alive) continue; const d = p.body.position.vsub(c), n = d.length(); if (n < R + 1) { const k = (1 - n / (R + 1)) * 13 / (n || 1); p.body.velocity.x += d.x * k; p.body.velocity.y += 5 * (1 - n / (R + 1)); p.body.velocity.z += d.z * k; } }
  burst(c, '#ff7a2d', 30, 7, 6, 1.1); burst(c, '#ffd23f', 18, 5, 5, .8); puff(c, 8, 2.6, 0x6a5a55); S.shake = .6; S.excite = Math.min(2, S.excite + .8); sfx.boom();
  removeProj(q);
}
function launch(L, visual, cata) {
  const speed = 7 + L.power * 10, dir = new CANNON.Vec3(0, -Math.sin(slopeA), Math.cos(slopeA));
  const z0 = tz + 1.5, x0 = clamp(L.aimX, -3.4, 3.4), vel = dir.scale(speed);
  const parts = [];
  const up = 1 / Math.cos(slopeA); // height above the slope that puts a body's underside on it
  const bg = L.pw.big ? 1.35 : 1;
  if (L.type === 0) { const pr = addProjBody(new CANNON.Sphere(bg), 24 * bg * bg, mProj, new CANNON.Vec3(x0, slopeY(z0) + (bg + .05) * up, z0), vel, new THREE.Mesh(rockVariants[Math.floor(rand(0, 3))], boulderM)); pr.mesh.scale.setScalar(bg); parts.push(pr); }
  else if (L.type === 1) {
    for (let i = 0; i < 4; i++) { const pr = addProjBody(new CANNON.Box(new CANNON.Vec3(.45 * bg, .45 * bg, .45 * bg)), 7 * bg * bg, mCar,
      new CANNON.Vec3(x0 + (i % 2 - .5) * bg, slopeY(z0) + (.5 + (i > 1 ? .95 : 0)) * bg * up, z0 + (i > 1 ? .3 : 0)), vel, new THREE.Mesh(crateGeo, crateM)); pr.mesh.scale.setScalar(bg); parts.push(pr); }
  } else if (L.type === 3) { // wrecking ball: small, very heavy steel
    const pr = addProjBody(new CANNON.Sphere(.85 * bg), 42 * bg * bg, mProj, new CANNON.Vec3(x0, slopeY(z0) + (.9 * bg) * up, z0), vel, makeWreckingBall()); pr.mesh.scale.setScalar(bg); parts.push(pr);
  } else if (L.type === 4) { // log: long and sideways, sweeps across the top
    const pr = addProjBody(new CANNON.Box(new CANNON.Vec3(2.1 * bg, .42, .42)), 22 * bg, mProj, new CANNON.Vec3(x0, slopeY(z0) + .5 * up, z0), vel, makeLog()); pr.mesh.scale.set(bg, 1, 1); parts.push(pr);
  } else if (L.type === 5) { // barrel bomb: blows up when it hits something
    const pr = addProjBody(new CANNON.Sphere(.6), 10, mProj, new CANNON.Vec3(x0, slopeY(z0) + .65 * up, z0), vel, makeBarrel()); parts.push(pr);
  } else if (L.type === 6) { // scatter rocks: six small rocks that fan out
    for (let i = 0; i < 6; i++) { const pr = addProjBody(new CANNON.Sphere(.42 * bg), 5 * bg, mProj, new CANNON.Vec3(clamp(x0 + (i % 3 - 1) * 1.1, -3.6, 3.6), slopeY(z0 + (i > 2 ? .9 : 0)) + .5 * up, z0 + (i > 2 ? .9 : 0)), vel, new THREE.Mesh(rockVariants[i % 3], boulderM)); pr.mesh.scale.setScalar(.42 * bg); parts.push(pr); }
  } else {
    const q = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(1, 0, 0), slopeA);
    const pr = addProjBody(null, 45, mCar, new CANNON.Vec3(x0, slopeY(z0) + .72 * up, z0), vel, makeCar(L.color),
      [[new CANNON.Box(new CANNON.Vec3(.9, .35, 1.5)), new CANNON.Vec3()], [new CANNON.Sphere(.42), new CANNON.Vec3(-.7, -.3, 1)], [new CANNON.Sphere(.42), new CANNON.Vec3(.7, -.3, 1)], [new CANNON.Sphere(.42), new CANNON.Vec3(-.7, -.3, -1)], [new CANNON.Sphere(.42), new CANNON.Vec3(.7, -.3, -1)]]);
    pr.body.quaternion.copy(q); pr.body.aabbNeedsUpdate = true; pr.body.angularDamping = .6; pr.body.material = mCar; parts.push(pr);
  }
  const p = { parts, owner: L, type: L.type, t: 0, steerX: L.botTarget, steer0: L.botTarget, laneShift: 0, power: L.power, target: L.kind === 'bot' ? L.target : null, aimOff: L.aimOff || 0, noise: rand(-1, 1) * DF().spread * .5 };
  for (const r of parts) r.lane = r.body.position.x;
  if (L.pw.load) for (const r of parts) { r.body.mass *= 1.8; r.body.updateMassProperties(); }
  p.id = visual || ++projSeq; projs.push(p); L.active = p; S.lastLaunch = { owner: L, t: S.clock };
  if (visual) return p;
  if (cata) { // into the catapult's bucket and up in a high lob onto the tower top
    const o = parts[0].body.position.clone();
    for (const r of parts) {
      r.body.position.set(CATA_REL.x + (r.body.position.x - o.x), CATA_REL.y + (r.body.position.y - o.y), CATA_REL.z + (r.body.position.z - o.z) * .5);
      r.body.aabbNeedsUpdate = true; r.kicked = true; r.body.collisionResponse = true;
      lobVel(r.body, cata, 2.9); r.body.angularVelocity.set(rand(-2, 2), rand(-1, 1), rand(-1, 1));
      r.lane = r.body.position.x;
    }
    if (L.type === 2) parts[0].body.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -.5);
    p.cata = true; p.target = null; p.kt = -2; // the bomb's fuse starts on landing, not in the air
    swingCatapult();
  }
  while (projs.length > 7) removeProj(projs[0]);
  L.cd = (L.kind === 'bot' ? ((S.collapse ? 1.6 : 3.2) + rand(0, 2.5)) * DF().lcd : 1.8) * (L.pw.reload ? .5 : 1);
  sfx.launch(L.power);
  if (cata) S.cataCd = 6; else S.rampCd = 1.1;
  if (S.tut && L.local && !cata) S.tut.fired = true;
  L.type = L.next; L.next = deal(); // the ramp hands out the next object
}
// ---------- the sea: floating, drifting out, sinking ----------
// Anything over the water and below the waves floats for a while, gets dragged and carried out by the current,
// then loses its buoyancy and sinks. update() clears it away once it is deep.
const SINK_T = 9;
function splash(pos, big) {
  const y = seaY(pos.x, pos.z) + .2, at = { x: pos.x, y, z: pos.z };
  burst(at, '#f4fbff', big ? 18 : 8, big ? 4 : 2.5, big ? 7 : 4, 1.1); puff(at, big ? 5 : 2, big ? 2.4 : 1.4, 0xf2f8ff);
  if (big) sfx.splash();
}
world.addEventListener('preStep', () => {
  const dt = world.dt;
  for (const b of world.bodies) {
    if (b.mass === 0 || b.position.y > SEA + 2.5 || onLand(b.position.x, b.position.z)) continue;
    const sy = seaY(b.position.x, b.position.z), d = sy - b.position.y;
    if (d < -.8) continue;
    if (!b.__wet) { b.__wet = 1e-3; if (b.velocity.y < -3) splash(b.position, b.mass > 2 && b.velocity.y < -6); if (b.__block && !S.seaMsg && S.state === 'play') { S.seaMsg = true; feed('The tower is washing out to sea!'); } }
    b.__wet += dt;
    const frac = clamp(d / 1.4 + .5, 0, 1), fade = clamp(1 - (b.__wet - SINK_T * .6) / (SINK_T * .4), 0, 1);
    b.wakeUp();
    b.force.y += b.mass * -CFG.gravity * frac * (1.35 * fade + .15);
    const k = Math.max(0, 1 - 2.2 * frac * dt); b.velocity.x *= k; b.velocity.z *= k; b.velocity.y *= Math.max(0, 1 - 3 * frac * dt);
    b.angularVelocity.scale(Math.max(0, 1 - 1.5 * frac * dt), b.angularVelocity);
    b.force.z += b.mass * 2.2 * frac; b.force.x += b.mass * Math.sign(b.position.x || 1) * .8 * frac; // the current pulls it out to sea
  }
});
// velocity for a ballistic arc from where a body is now to a point, taking T seconds
function lobVel(body, to, T) {
  const f = body.position, k = 1 + body.linearDamping * T * .6; // a little extra for air drag
  body.velocity.set((to.x - f.x) / T * k, (to.y - f.y - .5 * CFG.gravity * T * T) / T * k, (to.z - f.z) / T * k);
}
// the top of the tower near x (what's left of it): the highest block within reach of that line
function cataTarget(x) {
  let best = null;
  for (const bl of blocks) { const q = bl.body.position; if (Math.abs(q.x - x) < 1.3 && q.z > -2 && q.z < 13 && q.y > 0 && Math.abs(q.x) < 12) { const top = q.y + bl.hy; if (!best || top > best.y + .01 || (Math.abs(top - best.y) < .01 && Math.abs(q.z - TOWER_C.z) < Math.abs(best.z - TOWER_C.z))) best = { x: q.x, y: top, z: q.z }; } }
  return best || { x: clamp(x, -8, 8), y: 1, z: TOWER_C.z };
}
function swingCatapult() { S.cataSwing = 0; netEmit('cata', []); }
function animCatapult(dt) {
  S.cataSwing += dt; const t = S.cataSwing;
  const a = t < .2 ? CATA.rest + (CATA.fire - CATA.rest) * Math.pow(t / .2, 2) : t < .6 ? CATA.fire : t < 2.2 ? CATA.fire + (CATA.rest - CATA.fire) * (1 - Math.cos((t - .6) / 1.6 * Math.PI)) / 2 : CATA.rest;
  cataArm.rotation.x = a; cataBall.visible = S.cataCd <= 0 && t > 2 && (S.state === 'play' || S.state === 'countdown');
}
const cataAim = L => L.kind === 'bot' && L.target && L.target.alive
  ? (() => { const q = L.target.body.position, sp = DF().spread * .9; return { x: q.x + rand(-sp, sp), y: q.y - .4, z: q.z + rand(-sp, sp) }; })()
  : (() => { const t = cataTarget(L.cataX != null ? L.cataX : L.aimX * lipFan()); return { x: t.x, y: t.y + .3, z: t.z }; })();
function cataShot(L) {
  const to = cataAim(L); L.charging = false;
  launch(L, false, to); feed(`${tag(L)} fires the catapult`);
}
// a launcher climbs into the bucket and is flung onto the tower, where they play on as a survivor until the round ends
// one of the highest open spots on the tower, for a catapult landing
function randomTop() {
  const tops = blocks.filter(b => Math.abs(b.body.position.x) < 12 && b.body.position.z > -2 && b.body.position.y > 0 && upY(b.body.quaternion) > .85).sort((a, b) => (b.body.position.y + b.hy) - (a.body.position.y + a.hy)).slice(0, 12);
  const b = tops[Math.floor(Math.random() * tops.length)]; return b ? { x: b.body.position.x, y: b.body.position.y + b.hy, z: b.body.position.z } : cataTarget(0);
}
function flingSelf(L) {
  const t = L.kind === 'bot' ? randomTop() : cataTarget(L.cataX != null ? L.cataX : L.aimX * lipFan());
  const p = makeSurvivor(L.name, L.color, L.kind === 'remote' ? 'remote' : L.kind, L.hat); p.local = L.local; p.owner = L.owner; p.from = L; p.pw = {};
  p.body.position.set(CATA_REL.x, CATA_REL.y + .6, CATA_REL.z); p.body.aabbNeedsUpdate = true; p.body.linearDamping = .01; world.addBody(p.body);
  lobVel(p.body, { x: t.x, y: t.y + 1.1, z: t.z }, 3.1); p.flyTo = t; p.flying = true; p.flyT = 0; p.face = 0; p.ai.aggr = rand(...DF().aggr);
  S.survivors.push(p); L.flung = true; L.mesh.visible = false; L.charging = false; L.active = null;
  S.cataCd = 7; swingCatapult(); sfx.launch(1); netEmit('fling', [S.launchers.indexOf(L)]);
  feed(`${tag(L)} flings themselves at the tower!`); if (L.local) { flash('Hold on!', 900, true); showRoundUI(); }
}
// round over: flung launchers go back to the ramp
function unfling() {
  for (const p of S.survivors.filter(p => p.from)) { world.removeBody(p.body); scene.remove(p.mesh); freeMesh(p.mesh); byBody.delete(p.body.id); }
  S.survivors = S.survivors.filter(p => !p.from);
  for (const L of S.launchers) { L.flung = false; L.mesh.visible = true; }
}
function removeProj(p) { for (const q of p.parts) { world.removeBody(q.body); scene.remove(q.mesh); freeMesh(q.mesh); } projs.splice(projs.indexOf(p), 1); if (p.owner.active === p) p.owner.active = null; }

// ---------- input ----------
const keys = new Set(), tapped = new Set();
addEventListener('keydown', e => {
  const ui = e.target && e.target.closest && e.target.closest('button,select,input');
  if (!ui && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(e.code)) e.preventDefault();
  if (e.code === 'F11' && !window.desktop) { e.preventDefault(); if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); }
  if (!e.repeat) tapped.add(e.code); keys.add(e.code);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
// Mouse: who it belongs to depends on the mode. Hold the tower: left = shove, right = jump, move to look
// (the pointer is captured after the first click; dragging also turns the camera if capture isn't allowed).
// Run the ramp, and P2 in two-player: point at the tower to aim, left = fire, right or wheel = next object.
let camYaw = 0, dragX = null;
const mouse = { x: 0, y: 0, held: new Set(), tap: new Set(), wheel: 0, moved: false, active: false };
const flungMe = () => S.mode !== 'versus' && S.survivors.some(p => p.local && p.from && p.alive);
const mouseRole = () => flungMe() ? 'tower' : S.mode === 'tutorial' ? S.tutRole : S.mode === 'survive' ? 'tower' : S.mode === 'launch' || S.mode === 'versus' ? 'ramp' : S.mode === 'online' ? (S.survivors.some(p => p.local) ? 'tower' : S.launchers.some(l => l.local) ? 'ramp' : null) : null;
const playing = () => (S.state === 'play' || S.state === 'countdown') && !S.paused;
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  canvas.focus(); mouse.held.add(e.button); mouse.tap.add(e.button); mouse.active = true;
  if (mouseRole() === 'tower' && playing() && document.pointerLockElement !== canvas && canvas.requestPointerLock) { try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (_) {} }
  if (document.pointerLockElement !== canvas) dragX = e.clientX;
});
addEventListener('pointerup', e => { mouse.held.delete(e.button); dragX = null; });
addEventListener('blur', () => mouse.held.clear());
addEventListener('pointermove', e => {
  const r = canvas.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; mouse.moved = true; if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) mouse.active = true;
  if (document.pointerLockElement === canvas) { if (mouseRole() === 'tower') camYaw -= e.movementX * .004; return; }
  if (dragX !== null && mouseRole() === 'tower') { camYaw -= (e.clientX - dragX) * .006; dragX = e.clientX; }
});
canvas.addEventListener('wheel', e => { mouse.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && mouseRole() === 'tower' && S.state === 'play' && !S.paused) setPaused(true); }); // Esc while captured
const releaseMouse = () => { if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock(); };
const k = c => keys.has(c) ? 1 : 0;
// gamepads: polled once per frame; edge-detected taps per pad
let pads = [];
const padPrev = new Map();
function pollPads() {
  const list = navigator.getGamepads ? [...navigator.getGamepads()].filter(g => g && g.connected) : [];
  pads = list.map(gp => {
    const cur = gp.buttons.map(b => b.pressed || b.value > .5), prev = padPrev.get(gp.index) || [];
    padPrev.set(gp.index, cur);
    return { gp, held: i => !!cur[i], tap: i => !!cur[i] && !prev[i], ax: i => { const v = gp.axes[i] || 0; return Math.abs(v) > .18 ? v : 0; } };
  });
}
const anyPadTap = i => pads.some(p => p.tap(i));
const anyPadHeld = i => pads.some(p => p.held(i));
// which pad drives which human: tower player gets pad 0 unless the only human is the launcher; in versus a 2nd pad drives P2
const towerPad = () => flungMe() || S.mode === 'tutorial' && S.tutRole === 'tower' ? pads[0] : S.mode === 'launch' || mouseRole() === 'ramp' && S.mode === 'online' ? null : pads[0];
const rampPad = () => S.mode === 'tutorial' ? (S.tutRole === 'ramp' ? pads[0] : null) : S.mode === 'launch' || S.mode === 'online' && mouseRole() === 'ramp' ? pads[0] : S.mode === 'versus' ? pads[1] : null;
function survivorInput() {
  const inp = { mx: k('KeyD') - k('KeyA'), mz: k('KeyW') - k('KeyS'), jump: keys.has('Space'), shove: tapped.has('KeyF') || tapped.has('ShiftLeft'), kick: tapped.has('KeyE') || tapped.has('KeyQ'), use: tapped.has('KeyX') };
  if (mouseRole() === 'tower') { if (mouse.tap.has(0)) inp.shove = true; if (mouse.held.has(2)) inp.jump = true; if (mouse.tap.has(1) || mouse.wheel) inp.kick = true; }
  const p = towerPad();
  if (p) {
    inp.mx += p.ax(0); inp.mz -= p.ax(1); camYaw -= p.ax(2) * .05;
    if (p.held(0)) inp.jump = true; if (p.tap(2)) inp.shove = true; if (p.tap(1)) inp.kick = true; if (p.tap(3)) inp.use = true;
  }
  return inp;
}
function launcherInput() {
  const inp = S.mode === 'versus'
    ? { aim: k('ArrowRight') - k('ArrowLeft'), boost: keys.has('ArrowUp'), charge: keys.has('Enter') || keys.has('NumpadEnter'), cycle: tapped.has('ArrowDown') ? 1 : 0, pick: -1 }
    : { aim: k('KeyD') - k('KeyA'), boost: keys.has('KeyW'), charge: keys.has('Space'), cycle: tapped.has('KeyE') ? 1 : tapped.has('KeyQ') ? -1 : 0, pick: -1 };
  if (S.mode !== 'versus') ['Digit1', 'Digit2', 'Digit3'].forEach((c, i) => { if (tapped.has(c)) inp.pick = i; });
  if (S.mode === 'versus') { if (tapped.has('ArrowDown')) inp.cata = true; } else { if (tapped.has('KeyC')) inp.cata = true; if (tapped.has('KeyG')) inp.fling = true; }
  if (mouseRole() === 'ramp' && mouse.active) {
    if (mouse.tap.has(0)) inp.fire = true; if (mouse.held.has(0)) inp.boost = true; if (mouse.tap.has(2)) inp.cata = true;
    inp.point = mouseAimPoint();
  }
  const p = rampPad();
  if (p) {
    inp.aim = clamp(inp.aim + p.ax(0) + (p.held(15) ? 1 : 0) - (p.held(14) ? 1 : 0), -1, 1);
    if (p.held(0)) inp.charge = true; if (p.held(7) || p.held(3)) inp.boost = true;
    if (p.tap(4)) inp.cata = true; if (p.tap(5) && S.mode !== 'versus') inp.fling = true;
  }
  return inp;
}

// ---------- game state ----------
const S = { towerTop: 8.4, curTop: 8.4, towerHalfW: 6, towerName: '', excite: 0, mode: null, state: 'menu', paused: false, matchOver: false, round: 0, time: 0, clock: 0, survivors: [], launchers: [], rampCd: 0, cataCd: 0, cataSwing: 9, lastLaunch: null, collapse: false, colT: 0, floorY: CFG.outY, endT: 0, shake: 0, cdT: 0 };
function clearActors() {
  for (const p of S.survivors) { world.removeBody(p.body); scene.remove(p.mesh); freeMesh(p.mesh); byBody.delete(p.body.id); }
  for (const L of S.launchers) { scene.remove(L.mesh); freeMesh(L.mesh); }
  S.survivors = []; S.launchers = [];
}
// ---------- power-ups: round winners earn stars to spend on the next round ----------
const PW = {
  heavy: { role: 'Survivor', name: 'Heavy boots', tag: 'HVY', cost: 2, desc: 'Twice as heavy, so hits and shoves move you less' },
  spring: { role: 'Survivor', name: 'Spring legs', tag: 'JMP', cost: 2, desc: 'Jump 30% higher' },
  swift: { role: 'Survivor', name: 'Quick feet', tag: 'SPD', cost: 1, desc: 'Run 25% faster' },
  revive: { role: 'Survivor', name: 'Second wind', tag: '2ND', cost: 4, desc: 'Survive one fall: you pop back up on the tower' },
  load: { role: 'Launcher', name: 'Heavy load', tag: 'HVY', cost: 2, desc: 'Everything you launch weighs 80% more' },
  reload: { role: 'Launcher', name: 'Fast reload', tag: 'RLD', cost: 2, desc: 'Launch again in half the time' },
  big: { role: 'Launcher', name: 'Big shot', tag: 'BIG', cost: 3, desc: 'Bigger, heavier boulders and crates' },
};
const STAR_WIN = 3, STAR_TOP_LAUNCHER = 2;
function botShop(p) {
  const ks = Object.keys(PW).filter(k => PW[k].role === p.role).sort(() => Math.random() - .5);
  for (const k of ks) if (PW[k].cost <= p.stars && Math.random() < .6) { p.stars -= PW[k].cost; p.next[k] = true; }
}
function endRows() {
  if (netClient()) { $('#endRows').innerHTML = NET.endRows || ''; return; }
  const all = S.endAll || [];
  $('#endRows').innerHTML = all.map(p => `<tr><td>${tag(p)}</td><td>${p.role}</td><td class="n">+${p.roundPts}</td><td class="n">${p.score}</td><td class="n">${p.roundStars ? `<span style="color:var(--sun)">+${p.roundStars}</span> ` : ''}★ ${p.stars}</td></tr>`).join('');
}
function renderShop() {
  endRows();
  const humans = [...S.survivors, ...S.launchers].filter(p => p.local);
  const el = $('#shop'); if (S.matchOver) { el.innerHTML = ''; return; }
  if (!humans.some(p => p.stars > 0 || Object.keys(p.next || {}).length)) { el.innerHTML = `<p class="hint">Win a round to earn ★ stars, then spend them here on power-ups for the next round.</p>`; return; }
  el.innerHTML = humans.map((p, hi) => `<h3>${tag(p)} power-ups for next round · <span class="st">★ ${p.stars}</span></h3><div class="items">` +
    Object.entries(PW).filter(([, d]) => d.role === p.role).map(([k, d]) => { const on = p.next[k]; return `<button class="pw ${on ? 'on' : ''}" data-h="${hi}" data-k="${k}" ${!on && d.cost > p.stars ? 'disabled' : ''}><span class="c">★ ${d.cost}</span><b>${d.name}</b>${d.desc}</button>`; }).join('') + '</div>').join('');
  el.querySelectorAll('.pw').forEach(b => b.addEventListener('click', () => {
    const p = humans[+b.dataset.h], k = b.dataset.k, d = PW[k];
    if (netClient()) { netSend({ t: 'buy', k }); return; } // the host keeps the score; the shop redraws when it answers
    if (p.next[k]) { delete p.next[k]; p.stars += d.cost; } else if (p.stars >= d.cost) { p.next[k] = true; p.stars -= d.cost; }
    renderShop(); const nb = $(`#shop .pw[data-h="${b.dataset.h}"][data-k="${k}"]`); if (nb) nb.focus();
  }));
}
// put a survivor back on the highest point of what's left of the tower
function reviveOnTop(p) {
  let best = null; for (const bl of blocks) { const q = bl.body.position; if (Math.abs(q.x) < 9 && q.z > -3 && q.z < 12 && q.y > 0 && (!best || q.y + bl.hy > best.body.position.y + best.hy)) best = bl; }
  const q = best ? best.body.position : { x: 0, y: 0, z: TOWER_C.z }, top = best ? q.y + best.hy : .1;
  p.body.position.set(q.x, top + 1.2, q.z); p.body.velocity.set(0, 2, 0); p.body.aabbNeedsUpdate = true; p.hitGround = false;
  burst(p.body.position, '#9ff3ff', 26, 4, 5, 1.2); puff(p.body.position, 4, 1.4, 0xcff8ff); sfx.revive();
  feed(`${tag(p)} got a second wind`); if (p.local) flash('Second wind!', 1000, true); else if (p.kind === 'remote') netEmit('you', [p.owner, 'Second wind!']);
}
function setupMatch(mode) {
  S.counted = new Set();
  clearActors(); S.mode = mode; S.tut = null; S.tutRole = null;
  // your colour and hat from Customise; bots take the other colours
  const used = mode === 'online' ? NET.lobby.map(pl => pl.color).filter(Boolean) : [SET.me.color];
  const free = COLORS.filter(c => !used.includes(c));
  const bot = () => { const c = free.shift() || COLORS[0]; return [CNAMES[COLORS.indexOf(c)], c, 'bot']; };
  const me = label => [myName(label), SET.me.color, 'human'];
  if (mode === 'survive') {
    S.survivors.push(makeSurvivor(...me('You'), SET.me.hat));
    for (let i = 0; i < SET.bots; i++) S.survivors.push(makeSurvivor(...bot()));
    for (let i = 0; i < 2; i++) S.launchers.push(makeLauncher(...bot(), i));
  } else if (mode === 'launch') {
    for (let i = 0; i < Math.min(6, SET.bots + 1); i++) S.survivors.push(makeSurvivor(...bot()));
    S.launchers.push(makeLauncher(...me('You'), 0, SET.me.hat)); S.launchers.push(makeLauncher(...bot(), 1));
  } else if (mode === 'tutorial') {
    S.survivors.push(makeSurvivor(...me('You'), SET.me.hat));
    const d = makeSurvivor('Dummy', '#c9bfb0', 'bot', 'none'); d.dummy = true; S.survivors.push(d);
    S.launchers.push(makeLauncher(...bot(), 0)); S.launchers.push(makeLauncher(myName('You'), SET.me.color, 'bot', 1, SET.me.hat));
  } else if (mode === 'online') { // the host: lobby players first, then bots fill the empty spots
    const own = pl => pl.id === NET.id ? 'human' : 'remote';
    const pick = pl => pl.color && ALL_COLORS.includes(pl.color) ? pl.color : (free.shift() || COLORS[0]);
    for (const pl of NET.lobby.filter(q => q.role === 'tower').slice(0, 7)) { const p = makeSurvivor(pl.name, pick(pl), own(pl), pl.hat); p.owner = pl.id; S.survivors.push(p); }
    while (S.survivors.length < Math.min(7, Math.max(2, SET.bots + 1))) S.survivors.push(makeSurvivor(...bot()));
    NET.lobby.filter(q => q.role === 'ramp').slice(0, 2).forEach((pl, i) => { const L = makeLauncher(pl.name, pick(pl), own(pl), i, pl.hat); L.owner = pl.id; S.launchers.push(L); });
    while (S.launchers.length < 2) S.launchers.push(makeLauncher(...bot(), S.launchers.length));
    for (const a of [...S.survivors, ...S.launchers]) if (a.kind === 'remote') nameTag(a);
    netSend({ t: 'match', roster: netRoster() });
  } else {
    S.survivors.push(makeSurvivor(...me('P1'), SET.me.hat));
    for (let i = 0; i < Math.max(1, SET.bots - 1); i++) S.survivors.push(makeSurvivor(...bot()));
    const c2 = free.shift(); S.launchers.push(makeLauncher('P2', c2, 'human', 0)); S.launchers.push(makeLauncher(...bot(), 1));
  }
  S.round = 0; S.matchOver = false; S.paused = false; $('#menu').classList.add('hidden'); $('#online').classList.add('hidden'); startRound();
}
function startRound() {
  S.round++; unfling(); buildTower(S.mode === 'tutorial' ? 'block' : undefined); while (projs.length) removeProj(projs[0]);
  // spawn on the highest block tops, spread apart
  const high = tops.filter(t => t.y >= S.towerTop - 2.5 * B).sort(() => Math.random() - .5), rest = tops.slice().sort((a, b) => b.y - a.y), spots = [];
  for (const c of [...high, ...rest]) if (spots.length < S.survivors.length && spots.every(o => Math.hypot(o.x - c.x, o.z - c.z) > 1.1)) spots.push(c);
  while (spots.length < S.survivors.length) spots.push(rest[spots.length % rest.length]);
  const human = S.survivors.find(p => p.kind !== 'bot');
  if (human) { const i = spots.findIndex(s => s.z > TOWER_C.z); if (i > 0) spots.unshift(spots.splice(i, 1)[0]); }
  for (const p of [...S.survivors, ...S.launchers]) if (p.next && typeof p.next === 'object') { p.pw = p.next; p.next = null; } // (a launcher's next is a projectile number mid-round)
  S.survivors.forEach((p, i) => {
    const sp = spots[i % spots.length];
    p.body.position.set(sp.x, sp.y + .55, sp.z); p.body.velocity.set(0, 0, 0); p.body.aabbNeedsUpdate = true;
    if (!p.body.world) world.addBody(p.body); p.body.__wet = 0; p.mesh.visible = true;
    p.body.mass = p.pw.heavy ? 6 : 3; p.body.updateMassProperties();
    p.ai.aggr = rand(...DF().aggr); p.ai.t = 0;
    p.alive = true; p.hitGround = false; p.roundPts = 0; p.mesh.rotation.set(0, Math.PI, 0); p.face = Math.PI;
  });
  S.launchers.forEach((L, i) => { L.cd = 1 + i * 2.2; L.roundPts = 0; L.active = null; L.charging = false; L.power = 0; L.type = deal(); L.next = deal(); });
  S.time = SET.roundTime; S.cataCd = 4; S.cataSwing = 9; S.collapse = false; S.colT = 0; S.floorY = CFG.outY; dust.visible = false; S.rampCd = 0; S.lastLaunch = null; S.seaMsg = false; S.warned = false;
  S.state = 'countdown'; S.cdT = 3; camYaw = 0;
  startRules(); countPlay(); recReset(); resetItems(); S.ev = null; S.evAt = SET.events && S.mode !== 'tutorial' ? SET.roundTime * rand(.3, .65) : -1;
  if (S.mode === 'tutorial') {
    S.time = 1e6; S.cdT = 1; S.tutRole = 'tower'; S.tut = { me: S.survivors[0], dummy: S.survivors[1], i: 0 };
    S.launchers.forEach(L => L.cd = 1e9); tutDummy(); tutStep(0);
  }
  showRoundUI();
  flash('3'); ensureAudio(); sfx.beep(false); feed(`Tower: <b>${S.towerName}</b>`);
  if (netHost()) netRound();
}
// the in-round HUD and help line for whoever is playing on this machine
function showRoundUI() {
  $('#end').classList.add('hidden');
  ['#timer', '#roster', '#hint'].forEach(s => $(s).classList.remove('hidden'));
  $('#split').style.display = S.mode === 'versus' ? 'block' : 'none';
  const humanL = S.launchers.find(L => L.local && !L.flung), online = S.mode === 'online';
  $('#launchp').style.display = humanL ? 'block' : 'none';
  $('#lname').textContent = humanL ? (S.mode === 'versus' ? 'P2 ramp' : 'Your ramp') : '';
  const role = online || flungMe() || S.mode === 'tutorial' ? mouseRole() : null;
  $('#hint').innerHTML = S.mode === 'survive' || role === 'tower' ? `<kbd>WASD</kbd> move · <kbd>LMB</kbd> shove · <kbd>E</kbd> or <kbd>MMB</kbd> kick · <kbd>RMB</kbd> or <kbd>Space</kbd> jump${SET.items ? ' · <kbd>X</kbd> item' : ''} · mouse to look${online || S.mode === 'tutorial' ? '' : ' · <kbd>R</kbd> restart'} · <kbd>Esc</kbd> ${online ? 'menu' : 'pause'}`
    : S.mode === 'launch' || role === 'ramp' ? `Point at the tower · <kbd>LMB</kbd> fire (hold to boost the car) · <kbd>RMB</kbd> or <kbd>C</kbd> catapult · <kbd>G</kbd> fling yourself · keys: <kbd>A</kbd><kbd>D</kbd> aim, hold <kbd>Space</kbd> · <kbd>Esc</kbd> ${online ? 'menu' : 'pause'}`
    : online ? 'Watching. You join in at the next match · <kbd>Esc</kbd> menu'
    : 'P1 <kbd>WASD</kbd> <kbd>Space</kbd> <kbd>F</kbd> · P2 mouse: point, <kbd>LMB</kbd> fire, <kbd>RMB</kbd> catapult (or <kbd>←</kbd><kbd>→</kbd> <kbd>Enter</kbd> <kbd>↑</kbd> <kbd>↓</kbd>)';
  $('#restartBtn').classList.toggle('hidden', online || S.mode === 'tutorial');
  $('#tut').classList.toggle('hidden', S.mode !== 'tutorial');
  $('#pMenuBtn').textContent = !online ? 'Main menu' : NET.mode === 'host' ? 'Back to the lobby' : 'Leave the game';
  $('#resumeBtn').textContent = online ? 'Back to the game (Esc)' : 'Resume (Esc)';
  $('#pause h2').textContent = online ? 'Menu' : 'Paused';
}
let flashT = null;
function flash(t, ms = 900, personal) { if (!personal) netEmit('flash', [t, ms]); const f = $('#flash'); f.textContent = t; f.classList.add('on'); clearTimeout(flashT); flashT = setTimeout(() => f.classList.remove('on'), ms); }
function feed(html) { const d = document.createElement('div'); d.innerHTML = html; $('#feed').prepend(d); setTimeout(() => d.remove(), 4000); while ($('#feed').children.length > 5) $('#feed').lastChild.remove(); }
const tag = p => `<b style="color:${p.color}">${p.name}</b>`;

// ---------- survivor control ----------
const upY = q => 1 - 2 * (q.x * q.x + q.z * q.z);
function botThink(p) {
  const pos = p.body.position, feet = pos.y - .45;
  let maxY = -1; for (const b of blocks) { const t = b.body.position.y + b.hy; if (t > maxY && t > S.floorY) maxY = t; }
  const danger = projs.filter(q => { const b = q.parts[0].body; return b.velocity.z > 2 && b.position.z < CFG.towerZ + 1; }).map(q => q.parts[0].body.position.x);
  let best = null, bs = -1e9;
  const pt = new CANNON.Vec3();
  // standing surfaces by grid cell, so a bot can tell an edge (open air beside it) from the middle of a floor
  const surf = new Map(), cell = (x, z) => Math.round(x / B) * 1000 + Math.round(z / B);
  for (const b of blocks) { if (upY(b.body.quaternion) < .85) continue; for (const o of b.stand) { b.body.quaternion.vmult(o, pt); pt.vadd(b.body.position, pt); const c = cell(pt.x, pt.z); surf.set(c, Math.max(surf.get(c) ?? -1e9, pt.y)); } }
  const open = (x, z, y) => { let n = 0; for (const [dx, dz] of [[B, 0], [-B, 0], [0, B], [0, -B]]) { const t = surf.get(cell(x + dx, z + dz)); if (t == null || Math.abs(t - y) > 1.1) n++; } return n; };
  // can a bot walk there in a straight line? (they don't jump gaps, so a target across open air is a fall)
  const tops = []; for (const b of blocks) { if (upY(b.body.quaternion) < .85) continue; for (const o of b.stand) { b.body.quaternion.vmult(o, pt); pt.vadd(b.body.position, pt); tops.push(pt.x, pt.y, pt.z); } }
  const topAt = (x, z) => { let t = null; for (let i = 0; i < tops.length; i += 3) if (Math.abs(tops[i] - x) < .56 && Math.abs(tops[i + 2] - z) < .56 && tops[i + 1] < feet + 1.6 && (t == null || tops[i + 1] > t)) t = tops[i + 1]; return t; };
  const reach = (x, z) => { const d = Math.hypot(x - pos.x, z - pos.z), n = Math.ceil(d / .35); let y = topAt(pos.x, pos.z) ?? feet;
    for (let k = 1; k <= n; k++) { const t = topAt(pos.x + (x - pos.x) * k / n, pos.z + (z - pos.z) * k / n); if (t == null || t < y - 2.3 || t > y + 1.3) return false; y = t; } return true; };
  const cands = [];
  for (const b of blocks) {
    const bp = b.body.position, bt = bp.y + b.hy;
    if (bp.y < S.floorY || bt < maxY - B * 2.1 || bt - feet > 1.3 || upY(b.body.quaternion) < .85) continue;
    for (const o of b.stand) { // every cell on the piece's top face
      b.body.quaternion.vmult(o, pt); pt.vadd(bp, pt);
      let covered = false;
      for (const c of blocks) { const a = c.body.aabb; if (c !== b && pt.x > a.lowerBound.x && pt.x < a.upperBound.x && pt.z > a.lowerBound.z && pt.z < a.upperBound.z && pt.y + .6 > a.lowerBound.y && pt.y + .6 < a.upperBound.y) { covered = true; break; } }
      if (covered) continue;
      const d = Math.hypot(pt.x - pos.x, pt.z - pos.z);
      let s = -d * .5 + pt.y * (S.time < 12 ? 1.8 : .6) - open(pt.x, pt.z, pt.y) * 1.1 - Math.abs(pt.x - TOWER_C.x) * .06 - Math.abs(pt.z - TOWER_C.z) * .08 + rulesScore(pt.x, pt.y, pt.z) + rand(0, 1);
      for (const dx of danger) if (Math.abs(pt.x - dx) < 2.2) s -= rules() === 'hill' ? 7 : 4;
      cands.push({ s, x: pt.x, y: pt.y, z: pt.z });
    }
  }
  cands.sort((a, b) => b.s - a.s);
  best = cands.slice(0, 14).find(c => reach(c.x, c.z)); if (!best) best = { x: pos.x, y: feet, z: pos.z }; // nowhere safe to walk: stay put
  if (best) { p.ai.tx = best.x; p.ai.tz = best.z; p.ai.ty = best.y; }
  const pk = pickups.filter(q => Math.abs(q.pos.y - .75 - feet) < 1.4 && Math.hypot(q.pos.x - pos.x, q.pos.z - pos.z) < 6)[0];
  if (pk && Math.random() < .6) { p.ai.tx = pk.pos.x; p.ai.tz = pk.pos.z; p.ai.ty = pk.pos.y - .75; }
  p.ai.victim = null;
  if (S.state === 'play' && Math.random() < p.ai.aggr * (S.time > SET.roundTime - 8 ? (rules() === 'hill' ? 0 : .3) : rules() === 'hill' ? .7 : 1)) { // calmer in the first seconds, so rounds don't end in a pile-up
    const o = S.survivors.filter(q => q !== p && q.alive).sort((a, b) => a.body.position.distanceTo(pos) - b.body.position.distanceTo(pos))[0];
    if (o && o.body.position.distanceTo(pos) < 3) { p.ai.victim = o; p.ai.kick = Math.random() < .35; }
  }
  p.ai.t = (danger.length ? rand(.15, .3) : rand(.4, .8)) * DF().think;
}
function controlSurvivor(p, dt) {
  const v = p.body.velocity, pos = p.body.position;
  let mx = 0, mz = 0, jump = false, shove = false, kick = false, use = false, speed = CFG.runSpeed;
  if (p.flying) { // in the air off the catapult: no steering until they land
    p.flyT += dt;
    if (p.flyTo && pos.z > p.flyTo.z - .5) { v.x *= .1; v.z *= .1; p.flyTo = null; } // over the spot: drop straight onto it
    if (p.flyT > .5 && (p.grounded || p.flyT > 6)) { p.flying = false; p.body.linearDamping = .05; }
    else return;
  }
  if (p.local) {
    const inp = survivorInput();
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    mx = fx * inp.mz + rx * inp.mx; mz = fz * inp.mz + rz * inp.mx; jump = inp.jump; shove = inp.shove; kick = inp.kick; use = inp.use;
  } else if (p.kind === 'remote') { // an online player: their machine sends world-space moves
    const n = p.netIn || {}; mx = clamp(n.mx || 0, -1, 1); mz = clamp(n.mz || 0, -1, 1); jump = !!n.jump; shove = !!n.shove; kick = !!n.kick; use = !!n.use; n.shove = n.kick = n.use = false;
  } else if (p.dummy) { // the tutorial's practice dummy just stands there
  } else {
    speed = DF().speed;
    if ((p.ai.t -= dt) <= 0) botThink(p);
    if (!p.grounded && v.y < -2 && pos.y < S.curTop + .5) { if (p.item === 'hook') use = true; jump = true; } // falling: hook back up, or glide
    let tx = p.ai.tx, tz = p.ai.tz;
    if (p.ai.victim && p.ai.victim.alive) { tx = p.ai.victim.body.position.x; tz = p.ai.victim.body.position.z; if (Math.hypot(tx - pos.x, tz - pos.z) < 1.3) { if (p.ai.kick) kick = true; else shove = true; } }
    const dx = tx - pos.x, dz = tz - pos.z, d = Math.hypot(dx, dz);
    if (d > .25) { mx = dx / d * Math.min(1, d); mz = dz / d * Math.min(1, d); }
    if (p.ai.ty - (pos.y - .45) > .35 && d < 1.7) jump = true;
  }
  const len = Math.hypot(mx, mz); if (len > 1) { mx /= len; mz /= len; }
  if (p.pw.swift) speed *= 1.25;
  if (use && p.item === 'hook' && S.state === 'play') useHook(p);
  p.gliding = p.item === 'glider' && p.glideT > 0 && !p.grounded && v.y < -1 && jump;
  if (p.gliding) { v.y = Math.max(v.y, -1.8); if ((p.glideT -= dt) <= 0) p.item = null; }
  const acc = Math.min(1, (p.grounded ? 14 : p.gliding ? 5 : 3) * dt);
  v.x += (mx * speed - v.x) * acc; v.z += (mz * speed - v.z) * acc;
  if (jump && p.grounded && v.y < 1) v.y = CFG.jumpV * (p.pw.spring ? 1.3 : 1);
  if (len > .1) p.face = Math.atan2(mx, mz);
  p.shoveCd -= dt; p.kickCd = (p.kickCd || 0) - dt;
  if (kick && p.kickCd <= 0 && S.state === 'play') kickOut(p);
  else if (shove && p.shoveCd <= 0 && S.state === 'play') {
    p.shoveCd = 1.1; p.mesh.scale.setScalar(1.25); sfx.shove();
    burst({ x: pos.x + Math.sin(p.face) * .7, y: pos.y + .3, z: pos.z + Math.cos(p.face) * .7 }, '#fff4e0', 6, 3, 1, .4);
    const fx = Math.sin(p.face), fz = Math.cos(p.face);
    for (const o of S.survivors) {
      if (o === p || !o.alive) continue;
      const ox = o.body.position.x - pos.x, oz = o.body.position.z - pos.z, od = Math.hypot(ox, oz);
      if (od < 1.6 && (ox * fx + oz * fz) / (od || 1) > .2) { const k = (o.pw.heavy ? .5 : 1) * (o.shieldT > 0 ? .25 : 1); p.lastHit = 'shove'; statHit(p, o); o.body.velocity.x += ox / od * CFG.shoveV * k; o.body.velocity.z += oz / od * CFG.shoveV * k; o.body.velocity.y += 3 * k; thump(6); }
    }
  }
}
// a kick: slower than a shove, but it sends people flying and boots loose blocks off the tower
function kickOut(p) {
  const pos = p.body.position, fx = Math.sin(p.face), fz = Math.cos(p.face), feet = pos.y - .45;
  p.kickCd = 1.5; p.kickT = .4; p.shoveCd = Math.max(p.shoveCd, .5); sfx.boot();
  const foot = { x: pos.x + fx * .8, y: feet + .3, z: pos.z + fz * .8 };
  burst(foot, '#fff4e0', 8, 3.5, 1.5, .45); puff(foot, 2, .9);
  for (const o of S.survivors) {
    if (o === p || !o.alive) continue;
    const ox = o.body.position.x - pos.x, oz = o.body.position.z - pos.z, od = Math.hypot(ox, oz);
    if (od < 1.9 && Math.abs(o.body.position.y - pos.y) < 1.2 && (ox * fx + oz * fz) / (od || 1) > .3) {
      const k = (o.pw.heavy ? .55 : 1) * (o.shieldT > 0 ? .25 : 1); p.lastHit = 'kick'; statHit(p, o); o.body.velocity.x += (ox / od * .5 + fx * .5) * CFG.shoveV * 1.55 * k; o.body.velocity.z += (oz / od * .5 + fz * .5) * CFG.shoveV * 1.55 * k; o.body.velocity.y += 4.5 * k;
      thump(9); S.shake = Math.max(S.shake, .15);
    }
  }
  // the nearest block in front at shin height (a parapet, a loose cube): not the floor you're standing on
  let best = null, bd = 1e9;
  for (const bl of blocks) {
    const q = bl.body.position, top = q.y + bl.hy, d = Math.hypot(q.x - foot.x, q.z - foot.z);
    if (top > feet + .2 && q.y - bl.hy < feet + .9 && d < 1.1 && d < bd) { best = bl; bd = d; }
  }
  if (best) { best.body.wakeUp(); best.body.applyImpulse(new CANNON.Vec3(fx * 20, 6, fz * 20), best.body.position); thump(10); burst(best.body.position, '#d9a06a', 8, 3, 2); }
}
function eliminate(p) {
  p.alive = false; p.outAt = S.clock; S.lastOut = p; S.lastOutT = S.clock; p.mesh.rotation.z = Math.PI / 2;
  sfx.out(); burst(p.body.position, p.color, 22, 5, 5, 1.3); puff(p.body.position, 5, 1.3); S.excite = 2;
  const L = S.lastLaunch && S.clock - S.lastLaunch.t < 10 ? S.lastLaunch.owner : null;
  statOut(p, L && L !== p.from ? L : null);
  if (L && L !== p.from) { L.score++; L.roundPts++; feed(`${tag(L)} knocked out ${tag(p)}`); } else feed(p.flying ? `${tag(p)} missed the tower` : `${tag(p)} fell`);
  if (p.local) flash(rules() === 'hill' && S.time > 4 + RESPAWN ? `You fell! Back in ${RESPAWN} s` : 'You fell!', 1200, true);
}

// ---------- launchers ----------
function updateLaunchers(dt) {
  S.rampCd -= dt; S.cataCd -= dt;
  for (const L of S.launchers) {
    L.cd -= dt;
    if (L.flung) continue; // out on the tower this round
    if (L.active && L.active.t > 7) L.active = null;
    if (L.kind === 'bot') {
      if (L.cd <= 0 && L.roll == null) L.roll = S.mode === 'tutorial' ? 1 : Math.random(); // ramp or catapult this time?
      if (L.roll < .28 && S.cataCd > 1.5) L.roll = 1;
      if (L.cd <= 0 && L.roll < .28 && S.cataCd <= 0 && S.state === 'play') {
        L.roll = null; const alive = S.survivors.filter(p => p.alive); if (!alive.length) continue;
        if (S.time < SET.roundTime * .75 && Math.random() < .18) flingSelf(L); // bot launchers may jump in too
        else { L.target = alive[Math.floor(Math.random() * alive.length)]; cataShot(L); }
      } else if (L.cd <= 0 && L.roll >= .28 && S.rampCd <= 0 && S.state === 'play') {
        L.roll = null;
        const alive = S.survivors.filter(p => p.alive); if (!alive.length) continue;
        const h = alive.find(p => p.kind !== 'bot'), top = alive.reduce((a, b) => b.body.position.y > a.body.position.y ? b : a);
        const t = S.tut ? S.tut.me : h && Math.random() < DF().hunt ? h : Math.random() < .4 ? top : alive[Math.floor(Math.random() * alive.length)]; // go after the highest one often: they win at time-up
        // Bots pick a target and aim the shot's height at where that target is standing right now,
        // either at the block under their feet (knock the floor out) or at their body.
        L.target = t; L.botTarget = clamp(t.body.position.x / lipFan(), -3.4, 3.4); L.aimX = clamp(L.botTarget + rand(-1, 1) * DF().spread * .3 / lipFan(), -3.4, 3.4);
        L.aimOff = Math.random() < .5 ? -.1 : .5;
        L.power = clamp((t.body.position.y - .45 + L.aimOff - 1.6) / Math.max(1, S.curTop - 1), 0, 1); // only for show; the jump re-aims
        launch(L);
      }
      continue;
    }
    if (S.mode === 'tutorial' && S.tutRole !== 'ramp') continue;
    const inp = L.kind === 'remote' ? remoteLauncherInput(L) : launcherInput();
    const driving = L.active && L.active.type === 2 && L.active.t < 3.5 && !L.active.parts[0].kicked;
    if (inp.point) { // the mouse picks the spot on the tower: that sets the lane on the ramp and the power
      L.aimX = clamp(inp.point.x / lipFan(), -3.4, 3.4);
      if (!L.charging) L.power = clamp((inp.point.y - 1.6) / (Math.max(3, S.curTop) - 1), 0, 1);
    }
    if (driving) {
      const b = L.active.parts[0].body;
      const steer = inp.point ? clamp((L.aimX - b.position.x) / 1.2, -1, 1) : inp.aim;
      b.velocity.x += (steer * 7 - b.velocity.x) * Math.min(1, 4 * dt); if (inp.boost) b.velocity.z += 14 * dt;
    } else if (!inp.point) L.aimX = clamp(L.aimX + inp.aim * 5 * dt, -3.4, 3.4);
    if (inp.fire && !driving && S.state === 'play' && L.cd <= 0 && S.rampCd <= 0) { L.charging = false; launch(L); }
    L.cataX = inp.point ? inp.point.x : inp.cataX != null ? inp.cataX : null;
    if ((inp.cata || inp.fling) && S.state === 'play' && S.cataCd <= 0 && (inp.fling || L.cd <= 0)) {
      if (inp.fling && S.mode !== 'versus') { flingSelf(L); continue; } else if (inp.cata) cataShot(L);
    }
    if (inp.charge) { if (!L.charging) { L.charging = true; L.chT = 0; } L.chT += dt; L.power = .5 - .5 * Math.cos(L.chT * 3.2); }
    else if (L.charging) {
      L.charging = false;
      if (S.state === 'play' && L.cd <= 0 && S.rampCd <= 0) launch(L); else L.power = 0;
    }
  }
}
const aimMarkers = new Map();
function syncAimMarkers() {
  for (const L of S.launchers) {
    if (L.kind === 'bot') continue;
    let m = aimMarkers.get(L);
    if (!m) { m = new THREE.Mesh(new THREE.ConeGeometry(.6, 1.6, 3), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .9 })); m.rotation.x = Math.PI / 2; scene.add(m); aimMarkers.set(L, m); }
    const z = CFG.lip[0] - 4; m.position.set(L.aimX, rampY(z) + 1.2, z); m.visible = !L.flung && (S.state === 'play' || S.state === 'countdown');
  }
  for (const [L, m] of aimMarkers) if (!S.launchers.includes(L)) { scene.remove(m); freeMesh(m); aimMarkers.delete(L); }
}

// ---------- HUD ----------
function hud() {
  const t = Math.max(0, Math.ceil(S.time)), el = $('#timer');
  setHtml(el, S.mode === 'tutorial' ? 'Tutorial<small>practice: nobody is out</small>' : (S.collapse ? 'COLLAPSE' : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`) + `<small>Round ${S.round} · ${S.survivors.filter(p => p.alive).length} standing${rulesLine()}</small>`);
  el.classList.toggle('danger', S.collapse || t <= 10);
  const row = p => `<div class="row ${p.role === 'Survivor' && !p.alive ? 'out' : ''}"><span class="dot" style="background:${p.color}"></span><span class="nm">${p.name}${Object.keys(p.pw).filter(k => p.pw[k] && PW[k]).map(k => `<span class="pwt" title="${PW[k].name}">${PW[k].tag}</span>`).join('')}</span>${p.stars ? `<span class="st">★${p.stars}</span>` : ''}${rules() === 'hill' && p.role === 'Survivor' ? `<span class="st hl">${Math.floor(p.hillT || 0)}s</span>` : ''}<span class="sc">${(p.from || p).score}</span></div>`;
  setHtml($('#roster'), `<h3>On the tower</h3>${S.survivors.map(row).join('')}<h3 style="margin-top:8px">On the ramp</h3>${S.launchers.filter(L => !L.flung).map(row).join('')}`);
  const me = S.survivors.find(p => p.local && p.alive);
  const it = me && (me.shieldT > 0 ? `<b style="color:${ITEMS.shield.col}">Shield</b>${Math.ceil(me.shieldT)} s left` : me.item === 'hook' ? `<b style="color:${ITEMS.hook.col}">Grappling hook</b>Press <kbd>X</kbd> (gamepad <kbd>Y</kbd>) to pull yourself up` : me.item === 'glider' ? `<b style="color:${ITEMS.glider.col}">Glider</b>Hold jump while falling · ${Math.ceil(me.glideT)} s of glide` : '');
  $('#itemp').classList.toggle('hidden', !it || S.mode === 'versus'); if (it) setHtml($('#itemp'), it);
  const L = S.launchers.find(l => l.local);
  if (L) {
    $('#ltype').textContent = (L.active && L.active.t < 2.5 ? 'Away: ' + TYPES[L.active.type] : 'Loaded: ' + TYPES[L.type]); $('#lnext').textContent = typeof L.next === 'number' ? 'Next: ' + TYPES[L.next] : '';
    $('#pbar').style.width = (L.power * 100) + '%';
    const drive = L.active && L.active.type === 2 && L.active.t < 3.5 && !L.active.parts[0].kicked;
    const kb = S.mode === 'versus' ? '<kbd>↓</kbd>' : '<kbd>C</kbd>';
    $('#lcata').innerHTML = L.flung ? 'You\'re on the tower this round' : S.cataCd > 0 ? `Catapult reloading… ${Math.ceil(S.cataCd)}` : `Catapult ready: <kbd>RMB</kbd> or ${kb} lobs your object onto the top${S.mode === 'versus' ? '' : ', <kbd>G</kbd> flings you up there'}`;
    $('#lstat').textContent = L.flung ? 'Flung!' : S.state !== 'play' ? 'Get ready…' : drive ? 'Steer the car! Hold to boost' : L.cd > 0 ? 'Reloading…' : S.rampCd > 0 ? 'Ramp busy…' : L.charging ? 'Release to launch!' : mouse.active && mouseRole() === 'ramp' ? 'Point at the tower and click to fire' : 'Hold to charge, release to launch';
  }
}
function endRound(timeUp) {
  releaseMouse();
  S.state = 'end'; S.endT = 1.8;
  const alive = S.survivors.filter(p => p.alive).sort((a, b) => b.body.position.y - a.body.position.y);
  // last one standing wins; if the timer runs out first, whoever is highest up wins
  const hw = hillWinner(); // King of the hill: most time on the hill, not last standing
  const w = hw !== undefined ? hw : alive.length === 1 || (timeUp && alive.length) ? alive[0] : null;
  const W = w && (w.from || w); // a launcher who flung themselves up there wins as themselves
  if (W) { W.score += 3; W.roundPts += 3; }
  for (const p of [...S.survivors, ...S.launchers]) { p.roundStars = 0; p.next = {}; }
  if (W) W.roundStars += STAR_WIN;
  const bestL = Math.max(0, ...S.launchers.map(L => L.roundPts));
  if (bestL > 0) for (const L of S.launchers) if (L.roundPts === bestL) L.roundStars += STAR_TOP_LAUNCHER;
  for (const p of [...S.survivors, ...S.launchers]) { p.stars += p.roundStars; if (p.kind === 'bot') botShop(p); }
  flash(w ? `${w.name === 'You' ? 'You win' : w.name + ' wins'}!` : 'Total collapse!', 1800);
  $('#endTitle').innerHTML = hw ? `${tag(w)} held the hill longest (${Math.round(w.hillT)} s)` : hw === null ? 'Nobody held the hill' : !w ? 'Nobody survived the collapse' : alive.length > 1 ? `Time! ${tag(w)} ${w.name === 'You' ? 'are' : 'is'} the highest` : `${tag(w)} ${w.name === 'You' ? 'are' : 'is'} the last one standing`;
  const all = [...S.survivors.filter(p => !p.from), ...S.launchers].sort((a, b) => b.score - a.score);
  S.endAll = all; endRows();
  const champ = SET.target > 0 && all[0].score >= SET.target && (all.length < 2 || all[0].score > all[1].score) ? all[0] : null;
  S.matchOver = !!champ;
  if (champ) { $('#endTitle').innerHTML = `${tag(champ)} ${champ.name === 'You' ? 'win' : 'wins'} the match!`; flash(champ.kind !== 'bot' ? 'Match won!' : 'Match over', 1800); }
  $('#nextBtn').textContent = champ ? 'New match (Enter)' : 'Next round (Enter)';
  renderShop(); bankRound(); $('#stats').innerHTML = statsHtml();
  if ((w && w.local) || (champ && champ.local)) sfx.win();
  $('#spec').classList.add('hidden');
  S.endByKo = !timeUp && !!S.lastOut && S.clock - (S.lastOutT || 0) < 6;
  if (S.endByKo) playReplay(S.lastOut);
  if (netHost()) netEnd(w, champ);
}
function setPaused(on) {
  if (on) releaseMouse();
  if (S.mode === 'online') { // online the game keeps running: this only opens and closes the menu
    if (on && S.state === 'menu') return;
    $('#pause').classList.toggle('hidden', !on);
    if (!on) { $('#settings').classList.add('hidden'); canvas.focus(); } else { keys.clear(); setTimeout(() => $('#resumeBtn').focus(), 0); }
    return;
  }
  if (on && !(S.state === 'play' || S.state === 'countdown')) return;
  S.paused = on; $('#pause').classList.toggle('hidden', !on);
  if (!on) { $('#settings').classList.add('hidden'); canvas.focus(); }
  else { keys.clear(); for (const L of S.launchers) L.charging = false; setTimeout(() => $('#resumeBtn').focus(), 0); }
  if (actx) on ? actx.suspend() : actx.resume();
}
let settingsFrom = null;
function openSettings(from) {
  settingsFrom = from; $(from).classList.add('hidden'); $('#settings').classList.remove('hidden');
  $('#sVol').value = SET.vol; $('#sQual').value = SET.quality; $('#sDiff').value = SET.diff; $('#sBots').value = String(SET.bots);
  $('#sTime').value = String(SET.roundTime); $('#sTarget').value = String(SET.target); $('#sFps').value = String(SET.fps); $('#sTower').value = SET.tower; $('#sEvents').value = String(SET.events); $('#sItems').value = String(SET.items); $('#sRules').value = SET.rules; $('#sReplay').value = String(SET.replay);
  setTimeout(() => $('#sVol').focus(), 0);
}
function closeSettings() { $('#settings').classList.add('hidden'); if (settingsFrom) $(settingsFrom).classList.remove('hidden'); const f = $(settingsFrom + ' .btn'); if (f) f.focus(); }
function readSettings() {
  SET.vol = +$('#sVol').value; SET.quality = $('#sQual').value; SET.diff = $('#sDiff').value; SET.bots = +$('#sBots').value;
  SET.roundTime = +$('#sTime').value; SET.target = +$('#sTarget').value; SET.fps = +$('#sFps').value; SET.tower = $('#sTower').value || SET.tower; SET.events = +$('#sEvents').value; SET.items = +$('#sItems').value; SET.rules = $('#sRules').value; SET.replay = +$('#sReplay').value;
  saveSet(); applyQuality(); if (master) master.gain.value = SET.vol;
  $('#fps').classList.toggle('hidden', !SET.fps);
}
function applyQuality() {
  const q = SET.quality, dpr = window.devicePixelRatio || 1;
  renderer.setPixelRatio(q === 'high' ? Math.min(dpr, 2) : q === 'medium' ? Math.min(dpr, 1.25) : Math.min(dpr, 1) * .8);
  for (const d of deco) d.visible = q !== 'low';
  const shadows = q !== 'low', size = q === 'high' ? 2048 : 1024;
  if (renderer.shadowMap.enabled !== shadows || sun.shadow.mapSize.x !== size) {
    renderer.shadowMap.enabled = shadows; sun.shadow.mapSize.set(size, size);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.needsUpdate = true); });
  }
  resize();
}
function toMenu() {
  if (S.replay) endReplay();
  releaseMouse(); const backToEditor = S.testTower && S.mode !== 'online'; S.testTower = null;
  S.state = 'menu'; S.paused = false; S.ev = null; S.tut = null; clearPickups(); $('#tut').classList.add('hidden'); $('#itemp').classList.add('hidden'); $('#pause').classList.add('hidden'); $('#spec').classList.add('hidden'); clearActors(); while (projs.length) removeProj(projs[0]); syncAimMarkers(); buildTower();
  ['#timer', '#roster', '#hint', '#end'].forEach(s => $(s).classList.add('hidden'));
  $('#launchp').style.display = 'none'; $('#split').style.display = 'none'; $('#menu').classList.remove('hidden');
  setTimeout(() => document.querySelector('.mode').focus(), 0);
  $('#nextBtn').disabled = false; NET.endT = 0;
  if (NET.mode) { S.mode = null; showOnline('lobby'); } // online: back to the lobby
  else if (backToEditor) openEditor(); // trying out a tower from the editor: straight back to it
}
document.querySelectorAll('.mode[data-mode]').forEach(b => b.addEventListener('click', () => {
  ensureAudio(); setupMatch(b.dataset.mode); canvas.focus();
}));
const nextRound = () => { if (S.matchOver) setupMatch(S.mode); else startRound(); canvas.focus(); };
$('#nextBtn').addEventListener('click', nextRound);
$('#tutBtn').addEventListener('click', () => { ensureAudio(); setupMatch('tutorial'); canvas.focus(); });
const leaveGame = () => S.mode === 'online' ? (NET.mode === 'host' ? hostToLobby() : netLeave()) : toMenu();
$('#menuBtn').addEventListener('click', leaveGame);
$('#resumeBtn').addEventListener('click', () => setPaused(false));
$('#restartBtn').addEventListener('click', () => { setPaused(false); S.round--; startRound(); });
$('#pMenuBtn').addEventListener('click', leaveGame);
$('#setBtn').addEventListener('click', () => openSettings('#menu'));
$('#pSetBtn').addEventListener('click', () => openSettings('#pause'));
$('#setDone').addEventListener('click', closeSettings);
$('#settings').addEventListener('input', readSettings);
$('#fsBtn').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); });
if (window.desktop && window.desktop.quit) for (const id of ['#quitBtn', '#pQuitBtn']) { $(id).classList.remove('hidden'); $(id).addEventListener('click', () => window.desktop.quit()); }
addEventListener('blur', () => { if (S.mode !== 'online' && (S.state === 'play' || S.state === 'countdown')) setPaused(true); });
document.addEventListener('visibilitychange', () => { if (document.hidden && S.mode !== 'online' && (S.state === 'play' || S.state === 'countdown')) setPaused(true); });
// gamepad navigation for the menus: d-pad / stick moves focus, A clicks, B backs out
let navCd = 0;
function padMenus(dt) {
  const ov = ['#settings', '#pause', '#end', '#online', '#custom', '#menu'].map(s => $(s)).find(e => !e.classList.contains('hidden'));
  if (!ov || !pads.length) return;
  const items = [...ov.querySelectorAll('button:not(.hidden),select,input')];
  const i = items.indexOf(document.activeElement);
  if (i < 0) { if (pads.some(p => p.ax(0) || p.ax(1) || p.held(0) || p.held(12) || p.held(13))) { items[0].focus(); navCd = .3; } return; }
  const ay = pads.reduce((a, p) => a + p.ax(1), 0), ax = pads.reduce((a, p) => a + p.ax(0), 0);
  const dy = (anyPadHeld(13) || ay > .5 ? 1 : 0) - (anyPadHeld(12) || ay < -.5 ? 1 : 0), dx = (anyPadHeld(15) || ax > .5 ? 1 : 0) - (anyPadHeld(14) || ax < -.5 ? 1 : 0);
  navCd -= dt; if (!dy && !dx) navCd = 0;
  if ((dy || dx) && navCd <= 0) {
    navCd = .22; const el = items[i];
    if (dx && el && (el.tagName === 'SELECT' || el.type === 'range')) {
      if (el.tagName === 'SELECT') el.selectedIndex = clamp(el.selectedIndex + dx, 0, el.options.length - 1); else el.value = clamp(+el.value + dx * +el.step, +el.min, +el.max);
      readSettings();
    } else items[(i + (dy || dx) + items.length) % items.length].focus();
  }
  if (anyPadTap(0) && i >= 0 && items[i].tagName === 'BUTTON') items[i].click();
  if (anyPadTap(1)) { if (ov.id === 'settings') closeSettings(); else if (ov.id === 'pause') setPaused(false); else if (ov.id === 'end' && S.endT <= 0 && S.mode !== 'online') toMenu(); else if (ov.id === 'online') $('#olBack').click(); else if (ov.id === 'custom') closeCustom(); }
}

// ---------- tower events: one per round, partway through ----------
const EVENTS = {
  quake: { name: 'Earthquake!', dur: 4.5, msg: 'The island is shaking. Hold on!' },
  wind: { name: 'Wind gust!', dur: 7, msg: 'A gale is blowing across the tower' },
  rocks: { name: 'Rockfall!', dur: 6, msg: 'Rocks are raining down on the tower' },
  crumble: { name: 'Crumbling!', dur: 5, msg: 'The top of the tower is breaking up' },
};
function startEvent(k) {
  const E = EVENTS[k]; S.ev = { k, t: 0, dur: E.dur, tick: 0, dir: Math.random() < .5 ? -1 : 1 };
  flash(k === 'wind' ? (S.ev.dir > 0 ? 'Wind from the left!' : 'Wind from the right!') : E.name, 1400); feed(`<b>${E.name}</b> ${E.msg}`); sfx.rumble(); S.excite = Math.min(2, S.excite + .6);
}
function towerSpot() { const x = rand(-S.towerHalfW + .6, S.towerHalfW - .6); const t = cataTarget(x); return t; }
function tickEvent(dt) {
  const e = S.ev; e.t += dt; e.tick -= dt;
  if (e.k === 'quake') {
    S.shake = Math.max(S.shake, .35);
    if (e.tick <= 0) {
      e.tick = .12;
      for (const bl of blocks) if (bl.body.position.y > 1 && Math.random() < .08) { bl.body.wakeUp(); bl.body.velocity.x += rand(-1.2, 1.2); bl.body.velocity.z += rand(-1.2, 1.2); bl.body.velocity.y += rand(.3, 1.2); }
      for (const p of S.survivors) if (p.alive && p.grounded && !p.flying) { p.body.velocity.x += rand(-1.6, 1.6); p.body.velocity.z += rand(-1.6, 1.6); p.body.velocity.y += rand(0, 1.5); }
      if (Math.random() < .3) sfx.rumble();
      const s = towerSpot(); puff({ x: s.x, y: s.y, z: s.z }, 1, 1.6);
    }
  } else if (e.k === 'wind') {
    const gust = 1 + .5 * Math.sin(e.t * 3);
    for (const p of S.survivors) if (p.alive) p.body.velocity.x += e.dir * 9 * gust * dt * (p.pw.heavy || p.shieldT > 0 ? .5 : 1);
    for (const q of projs) for (const r of q.parts) if (r.kicked) r.body.velocity.x += e.dir * 2.5 * dt;
    if (e.tick <= 0) { e.tick = .08; const s = towerSpot(); burst({ x: s.x - e.dir * 6, y: s.y + rand(0, 3), z: s.z + rand(-2, 2) }, '#ffffff', 2, 1, .2, .7); }
  } else if (e.k === 'rocks') {
    if (e.tick <= 0) { e.tick = .75; rockfall(); }
  } else if (e.k === 'crumble') {
    if (e.tick <= 0) {
      e.tick = .45; S.shake = Math.max(S.shake, .25);
      const cand = blocks.filter(b => b.body.position.y + b.hy > S.curTop - 1.4 && Math.abs(b.body.position.x) < 12);
      const b = cand[Math.floor(Math.random() * cand.length)];
      if (b) { burst(b.body.position, '#ff7a4d', 10, 4, 3, .8); puff(b.body.position, 2, 1.6, 0xff9a6a); b.body.wakeUp(); const a = rand(0, Math.PI * 2); b.body.applyImpulse(new CANNON.Vec3(Math.cos(a) * 14, 8, Math.sin(a) * 14), b.body.position); thump(10); }
    }
  }
  if (e.t >= e.dur) S.ev = null;
}
// a boulder from the sky, carried as a projectile so it syncs online like any other
function rockfall() {
  const L = S.launchers[Math.floor(Math.random() * S.launchers.length)]; if (!L) return;
  const keep = { type: L.type, active: L.active, last: S.lastLaunch, big: L.pw.big, load: L.pw.load };
  L.type = 0; L.pw.big = false; L.pw.load = false;
  const q = launch(L, ++projSeq);
  L.type = keep.type; L.active = keep.active; S.lastLaunch = keep.last; L.pw.big = keep.big; L.pw.load = keep.load;
  const s = towerSpot(), b = q.parts[0].body;
  b.position.set(s.x + rand(-.5, .5), S.towerTop + 16, s.z + rand(-.8, .8)); b.velocity.set(0, -6, 0); b.aabbNeedsUpdate = true;
  q.parts[0].kicked = true; q.parts[0].mesh.scale.setScalar(.75); q.hazard = true; q.target = null;
  burst({ x: s.x, y: s.y + .2, z: s.z }, '#ffd23f', 6, 1.5, .5, 1.2); // a warning flicker where it will land
}

// ---------- survivor items: pickups that appear on the tower top ----------
const ITEMS = {
  shield: { name: 'Shield', col: '#9ff3ff', desc: 'Shoves, kicks and hits barely move you for 7 s' },
  hook: { name: 'Grappling hook', col: '#ffd23f', desc: 'Press X (gamepad Y) to pull yourself up to the highest point nearby' },
  glider: { name: 'Glider', col: '#ff7ad9', desc: 'Hold jump while falling to glide back to the tower' },
};
const pickups = []; let pickSeq = 0;
const pickGeo = new THREE.IcosahedronGeometry(.32, 0), pickRing = new THREE.TorusGeometry(.5, .05, 6, 24).rotateX(Math.PI / 2);
pickGeo.userData.keep = pickRing.userData.keep = true;
function pickupMesh(k) {
  const g = new THREE.Group(), c = new THREE.Color(ITEMS[k].col);
  g.add(new THREE.Mesh(pickGeo, new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: .7, roughness: .3, flatShading: true })));
  const r = new THREE.Mesh(pickRing, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .7 })); r.position.y = -.35; g.add(r);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: c, transparent: true, depthWrite: false, opacity: .6 })); glow.scale.setScalar(1.6); g.add(glow);
  scene.add(g); return g;
}
function addPickup(k, bl, id) {
  const p = { id: id || ++pickSeq, k, bl, mesh: pickupMesh(k), pos: new THREE.Vector3() };
  pickups.push(p); placePickup(p); return p;
}
function placePickup(p) { if (p.bl) p.pos.set(p.bl.body.position.x, p.bl.body.position.y + p.bl.hy + .75, p.bl.body.position.z); }
function removePickup(p) { scene.remove(p.mesh); freeMesh(p.mesh); pickups.splice(pickups.indexOf(p), 1); }
function clearPickups() { while (pickups.length) removePickup(pickups[0]); }
function spawnPickup() {
  const tops = blocks.filter(b => Math.abs(b.body.position.x) < 11 && b.body.position.z > -2 && b.body.position.y + b.hy > S.curTop - 2.6 && upY(b.body.quaternion) > .9 && !pickups.some(q => q.bl === b));
  const bl = tops[Math.floor(Math.random() * tops.length)]; if (!bl) return;
  const ks = Object.keys(ITEMS); addPickup(ks[Math.floor(Math.random() * ks.length)], bl);
}
function giveItem(p, k) { stOf(p).items++;
  if (k === 'shield') { p.shieldT = 7; } else { p.item = k; if (k === 'glider') p.glideT = 8; }
  sfx.revive(); burst(p.body.position, ITEMS[k].col, 14, 3, 4, .8);
  feed(`${tag(p)} grabbed a ${ITEMS[k].name.toLowerCase()}`); if (p.local) flash(ITEMS[k].name + '!', 900, true);
}
function tickItems(dt) {
  if (SET.items && S.state === 'play' && S.mode !== 'tutorial' && (S.pickT -= dt) <= 0) { S.pickT = rand(8, 13); if (pickups.length < 2) spawnPickup(); }
  for (const pk of pickups.slice()) {
    placePickup(pk);
    if (!pk.bl || !blocks.includes(pk.bl) || pk.bl.body.position.y < S.floorY || upY(pk.bl.body.quaternion) < .5) { puff(pk.pos, 2, 1); removePickup(pk); continue; }
    const who = S.survivors.find(p => p.alive && !p.flying && p.body.position.distanceTo(pk.pos) < 1.1);
    if (who) { giveItem(who, pk.k); removePickup(pk); }
  }
  for (const p of S.survivors) {
    if (p.shieldT > 0) { p.shieldT -= dt; const m = (p.pw.heavy ? 6 : 3) * (p.shieldT > 0 ? 4 : 1); if (p.body.mass !== m) { p.body.mass = m; p.body.updateMassProperties(); } }
  }
}
// grappling hook: a quick hop up to the highest block top within reach
function useHook(p) {
  const pos = p.body.position; let best = null;
  for (const bl of blocks) {
    const q = bl.body.position, top = q.y + bl.hy, d = Math.hypot(q.x - pos.x, q.z - pos.z);
    if (d < 9 && d > .6 && top > pos.y - 2.5 && upY(bl.body.quaternion) > .85 && (!best || top - d * .15 > best.s) && !blocks.some(o => o !== bl && Math.abs(o.body.position.x - q.x) < .7 && Math.abs(o.body.position.z - q.z) < .7 && o.body.position.y > q.y + .2 && o.body.position.y - o.hy < top + 1.6)) best = { x: q.x, y: top, z: q.z, s: top - d * .15 };
  }
  if (!best) { if (p.local) flash('Nothing to hook onto', 800, true); return; }
  p.item = null; p.flying = true; p.flyT = 0; p.flyTo = null; p.body.linearDamping = .01;
  lobVel(p.body, { x: best.x, y: best.y + 1.2, z: best.z }, .75);
  sfx.launch(.4); burst({ x: best.x, y: best.y + .2, z: best.z }, '#ffd23f', 10, 2, 2, .6);
  rope(p, best);
}
const hookRopeM = new THREE.LineBasicMaterial({ color: 0x3a2a20 });
function rope(p, to) {
  const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), line = new THREE.Line(geo, hookRopeM); scene.add(line);
  const end = new THREE.Vector3(to.x, to.y + .1, to.z); let t = 0;
  const step = () => { t += 1 / 60; const a = p.body.position; geo.attributes.position.setXYZ(0, a.x, a.y + .4, a.z); geo.attributes.position.setXYZ(1, end.x, end.y, end.z); geo.attributes.position.needsUpdate = true; if (t < .8) requestAnimationFrame(step); else { scene.remove(line); geo.dispose(); } };
  step();
}
function resetItems() { clearPickups(); S.pickT = rand(5, 8); for (const p of S.survivors) { p.item = null; p.shieldT = 0; p.glideT = 0; p.gliding = false; } }
// a little wing above the head while gliding
const wingGeo = new THREE.ConeGeometry(1.1, .5, 3).rotateX(Math.PI / 2).scale(1.4, .2, .9);
function wingFor(p) { const ud = p.mesh.userData; if (!ud.wing) { ud.wing = new THREE.Mesh(wingGeo, new THREE.MeshStandardMaterial({ color: ITEMS.glider.col, roughness: .5, side: THREE.DoubleSide })); ud.wing.position.y = 1.95; ud.wing.rotation.y = Math.PI; p.mesh.add(ud.wing); } return ud.wing; }

// ---------- character customisation ----------
const HAT_CHOICES = [['hat', 'Party hat'], ['cap', 'Cap'], ['beanie', 'Beanie'], ['phones', 'Headphones'], ['bow', 'Bow'], ['antenna', 'Antenna'], ['tuft', 'Tuft'], ['shades', 'Shades'], ['crown', 'Paper crown'], ['none', 'Nothing'], ['tophat', 'Top hat'], ['chef', 'Chef hat'], ['viking', 'Viking helmet'], ['wizard', 'Wizard hat'], ['halo', 'Halo']];
SET.me = Object.assign({ name: '', color: COLORS[0], hat: 'hat' }, SET.me || {});
if (!ALL_COLORS.includes(SET.me.color)) SET.me.color = COLORS[0];
const myName = fallback => (SET.me.name || '').trim() || fallback;
let preview = null;
function openCustom() {
  $('#menu').classList.add('hidden'); $('#custom').classList.remove('hidden');
  $('#cName').value = SET.me.name || '';
  renderCustom();
  S.freeCam = true; showPreview(); setTimeout(() => $('#cName').focus(), 0);
}
// colours and hats with a price are locked until you buy them with banked stars
function renderCustom() {
  const lock = k => !owns(k) ? `<span class="price">★ ${UNLOCKS[k].cost}</span>` : '';
  $('#cBank').innerHTML = `★ ${SET.me.bank} in your star bank`;
  $('#cColors').innerHTML = ALL_COLORS.map(c => `<button class="sw ${c === SET.me.color ? 'on' : ''} ${owns(c) ? '' : 'locked'}" data-c="${c}" style="background:${c}" title="${colorName(c)}${owns(c) ? '' : ` · ★ ${UNLOCKS[c].cost} to unlock`}" aria-label="${colorName(c)}">${owns(c) ? '' : '🔒'}</button>`).join('');
  $('#cHats').innerHTML = HAT_CHOICES.map(([k, n]) => `<button class="btn alt hatb ${k === SET.me.hat ? 'on' : ''} ${owns(k) ? '' : 'locked'}" data-h="${k}">${n}${lock(k)}</button>`).join('');
  const pick = (k, set) => { if (!owns(k)) { if (SET.me.bank >= UNLOCKS[k].cost && renderCustom.armed !== k) { renderCustom.armed = k; flashCustom(`Click again to unlock it for ★ ${UNLOCKS[k].cost}.`); return; } renderCustom.armed = null; if (!buyUnlock(k)) { flashCustom(`You need ★ ${UNLOCKS[k].cost}. Earn stars by playing rounds.`); return; } flashCustom(`Unlocked! ★ ${SET.me.bank} left.`); sfx.revive(); } set(); saveSet(); renderCustom(); showPreview(); };
  $('#cColors').querySelectorAll('.sw').forEach(b => b.addEventListener('click', () => pick(b.dataset.c, () => { SET.me.color = b.dataset.c; })));
  $('#cHats').querySelectorAll('.hatb').forEach(b => b.addEventListener('click', () => pick(b.dataset.h, () => { SET.me.hat = b.dataset.h; })));
}
const flashCustom = t => { $('#cMsg').textContent = t; clearTimeout(flashCustom.t); flashCustom.t = setTimeout(() => { $('#cMsg').textContent = ''; }, 2600); };
function showPreview() {
  if (preview) { scene.remove(preview); freeMesh(preview); }
  preview = makeAvatar(SET.me.color, true, 0, SET.me.hat); preview.position.set(0, ty + .45, tz - 2.5); const mk = preview.getObjectByName('marker'); if (mk) mk.visible = false;
  camA.position.set(-1.6, ty + 1.7, tz + 2.2); camA.lookAt(-1.1, ty + .95, tz - 2.5);
}
function closeCustom() {
  SET.me.name = ($('#cName').value || '').trim().slice(0, 12); saveSet();
  if (preview) { scene.remove(preview); freeMesh(preview); preview = null; }
  S.freeCam = false; $('#custom').classList.add('hidden'); $('#menu').classList.remove('hidden'); setTimeout(() => $('#custBtn').focus(), 0);
}
$('#custBtn').addEventListener('click', openCustom);
$('#cDone').addEventListener('click', closeCustom);
$('#cName').addEventListener('keydown', e => { if (e.key === 'Enter') closeCustom(); });

// ---------- tutorial ----------
const TUT = [
  { text: 'Walk to the glowing ring with <kbd>WASD</kbd>. Move the mouse to look around.', start() { tutRing(); }, done: () => tutNear(S.tut.ring, 1.1) },
  { text: 'Jump with <kbd>Space</kbd> or right click.', done: () => S.tut.me.body.velocity.y > 3 },
  { text: 'Walk up to the dummy and shove it with left click (or <kbd>F</kbd>).', start() { tutDummy(); }, done: () => S.tut.me.lastHit === 'shove' },
  { text: 'Now kick it with <kbd>E</kbd> (or middle click). A kick hits harder, and knocks loose blocks away.', start() { S.tut.me.lastHit = null; tutDummy(); }, done: () => S.tut.me.lastHit === 'kick' },
  { text: 'Grab the glowing pickup. Items show up on the tower during rounds: a shield, a grappling hook or a glider.', start() { const p = S.tut.me.body.position, b = blocks.filter(b => b.body.position.y + b.hy > S.curTop - .3).sort((a, b) => a.body.position.distanceTo(p) - b.body.position.distanceTo(p))[4]; if (b) addPickup('shield', b); }, done: () => S.tut.me.shieldT > 0 },
  { text: 'You have a grappling hook. Press <kbd>X</kbd> to pull yourself to the highest point nearby.', start() { S.tut.me.item = 'hook'; }, done: () => !S.tut.me.item },
  { text: 'A launcher is aiming at you. Keep your footing for 10 seconds! (If you fall, you pop back up.)', start() { const L = S.launchers[0]; L.cd = 1; S.tut.t = 10; }, tick(dt) { const L = S.launchers[0]; if (L.cd > 3) L.cd = 3; S.tut.t -= dt; $('#tutSub').textContent = Math.max(0, Math.ceil(S.tut.t)) + ' s'; }, done: () => S.tut.t <= 0 },
  { text: 'Your turn on the ramp. Point at the tower and left click to fire.', start() { tutToRamp(); }, done: () => S.tut.fired },
  { text: 'Right click (or <kbd>C</kbd>) fires the catapult: it lobs your object onto the top of the tower.', start() { S.cataCd = 0; S.launchers[1].cd = 0; S.tut.cata = false; }, tick() { if (S.cataCd > 1 && !S.tut.cata) S.tut.cata = true; }, done: () => S.tut.cata },
  { text: 'Press <kbd>G</kbd> to fling yourself onto the tower. You play on up there as a survivor.', start() { S.cataCd = 0; }, tick() { if (S.cataCd > 0 && !S.survivors.some(p => p.from)) S.cataCd = Math.min(S.cataCd, .5); }, done: () => S.survivors.some(p => p.from && p.local && !p.flying) },
  { text: 'That\'s everything! Keep practising, or press <kbd>Esc</kbd> and pick Main menu to play for real.', start() { const f = S.survivors.find(p => p.from && p.local); if (f) S.tut.me = f; S.launchers[0].cd = 3; }, done: () => false },
];
const tutNear = (r, d) => r && Math.hypot(S.tut.me.body.position.x - r.position.x, S.tut.me.body.position.z - r.position.z) < d;
function tutRing() {
  const p = S.tut.me.body.position, feet = p.y - .45;
  const c = blocks.filter(b => { const q = b.body.position, d = Math.hypot(q.x - p.x, q.z - p.z); return Math.abs(q.y + b.hy - feet) < .4 && d > 2.5 && d < 5; });
  const b = c[Math.floor(Math.random() * c.length)] || blocks[0], q = b.body.position;
  const g = new THREE.Group(); g.position.set(q.x, q.y + b.hy + .08, q.z);
  g.add(new THREE.Mesh(new THREE.TorusGeometry(.6, .09, 8, 28).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd23f })));
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(.55, .55, 4, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: .22, side: THREE.DoubleSide, depthWrite: false })); beam.position.y = 2; g.add(beam);
  scene.add(g); S.tut.ring = g;
}
function cataTargetZ(x, z) { let best = 0; for (const bl of blocks) { const q = bl.body.position; if (Math.abs(q.x - x) < .65 && Math.abs(q.z - z) < .65) best = Math.max(best, q.y + bl.hy); } return best; }
function tutDummy() {
  const d = S.tut.dummy, me = S.tut.me.body.position;
  const x = clamp(me.x + (me.x > 0 ? -2.4 : 2.4), -S.towerHalfW + 1, S.towerHalfW - 1), y = cataTargetZ(x, me.z);
  d.body.position.set(x, y + .6, me.z); d.body.velocity.set(0, 0, 0); d.body.aabbNeedsUpdate = true; d.alive = true; d.mesh.visible = true; d.mesh.rotation.z = 0;
}
function tutToRamp() {
  const me = S.tut.me; world.removeBody(me.body); scene.remove(me.mesh); freeMesh(me.mesh); byBody.delete(me.body.id); S.survivors.splice(S.survivors.indexOf(me), 1);
  const L = S.launchers[1]; L.kind = 'human'; L.local = true; L.cd = 0; S.rampCd = 0; S.launchers[0].cd = 1e9; S.tutRole = 'ramp'; S.tut.fired = false; showRoundUI();
}
function tutStep(i) {
  const T = S.tut; if (T.ring) { scene.remove(T.ring); freeMesh(T.ring); T.ring = null; }
  T.i = i; $('#tutText').innerHTML = TUT[i].text; $('#tutSub').textContent = ''; $('#tutN').textContent = `Step ${i + 1} of ${TUT.length}`;
  if (TUT[i].start) TUT[i].start(); if (i) { sfx.revive(); flash(i === TUT.length - 1 ? 'Done!' : 'Nice!', 700); }
}
function tickTutorial(dt) {
  const T = S.tut; if (!T || S.state !== 'play') return;
  const st = TUT[T.i]; if (st.tick) st.tick(dt);
  if (tapped.has('Enter') && T.i < TUT.length - 1) { tutStep(T.i + 1); return; } // skip a step
  if (T.i < TUT.length - 1 && st.done()) { if ((T.wait = (T.wait || 0) + dt) > .5) { T.wait = 0; tutStep(T.i + 1); } }
  if (T.ring) T.ring.rotation.y += dt * 2;
}
// ---------- online play ----------
// One player hosts: their game runs the whole simulation (physics, bots, scoring) and sends snapshots
// 20 times a second. Everyone else sends their inputs and draws what the host sends.
// Messages go through relay.js (the desktop app starts it when you host).
const NET = { mode: null, id: 0, lobby: [], snapT: 0, inT: 0, evq: [], sent: new Map(), bmap: new Map(), endT: 0, endRows: '', shove: false, fire: false, send: null, close: null, gen: 0, ips: [], port: 7777, sig: '' };
const netHost = () => NET.mode === 'host' && S.mode === 'online';
const netClient = () => NET.mode === 'client' && S.mode === 'online';
const r3 = v => Math.round(v * 1000) / 1000;
const jsonR = (k, v) => typeof v === 'number' ? Math.round(v * 1000) / 1000 : v;
function netSend(m, to) { if (NET.send) NET.send(JSON.stringify(to ? Object.assign({}, m, { to }) : m, jsonR)); }
function netEmit(t, a) { if (netHost() && NET.evq.length < 120) NET.evq.push([t, a]); }
// the host mirrors sounds, particles and messages to everyone else
{
  const wrap = (name, fn) => (...a) => { netEmit(name, a); return fn(...a); };
  burst = wrap('burst', burst); puff = wrap('puff', puff); feed = wrap('feed', feed);
  const th = thump; let lastTh = 0;
  thump = v => { if (S.clock - lastTh > .08) { lastTh = S.clock; netEmit('thump', [v]); } th(v); };
  for (const k of Object.keys(sfx)) if (k !== 'win') { const f = sfx[k]; sfx[k] = (...a) => { netEmit('sfx', [k, ...a]); return f(...a); }; }
}
const pwKeys = o => Object.keys(o || {}).filter(k => o[k]).join(',');
const pwObj = s => { const o = {}; if (s) for (const k of s.split(',')) o[k] = true; return o; };
const actorOf = id => [...S.survivors, ...S.launchers].find(a => a.owner === id);
const status = t => { $('#olStatus').innerHTML = t || ''; };

// ---- transport: the desktop app's main process holds the socket; a plain browser (tests) uses WebSocket ----
function netOpen(url, onOpen) {
  const gen = ++NET.gen, D = window.desktop && window.desktop.net;
  const drop = msg => { if (gen === NET.gen) netDrop(msg); };
  if (D) {
    D.onMessage(t => { if (gen === NET.gen) netRecv(t); });
    D.onStatus(s => { if (gen !== NET.gen) return; if (s.s === 'open') onOpen(); else drop(s.msg); });
    NET.send = t => D.send(t); NET.close = () => D.close(); D.connect(url); return;
  }
  let ws; try { ws = new WebSocket(url); } catch (e) { return drop('That address doesn\'t look right.'); }
  ws.onopen = () => { if (gen === NET.gen) onOpen(); };
  ws.onmessage = e => { if (gen === NET.gen) netRecv(e.data); };
  ws.onerror = () => drop(); ws.onclose = () => drop();
  NET.send = t => { if (ws.readyState === 1) ws.send(t); }; NET.close = () => { try { ws.close(); } catch (e) {} };
}
// over the internet: the room-code server, reached with plain HTTP requests (long polling)
const SERVER = () => (SET.server || 'https://collapse.cadicarp.com').replace(/\/+$/, '');
function netOpenHttp(first) {
  const gen = ++NET.gen, base = SERVER(); let token = null, out = [], flushing = false, closed = false, sendFails = 0, pollFails = 0;
  const drop = msg => { if (gen === NET.gen && !closed) { closed = true; netDrop(msg); } };
  const post = (p, o) => fetch(base + p, { method: 'POST', body: JSON.stringify(o), headers: { 'content-type': 'text/plain' } }).then(r => r.json());
  const flush = () => {
    if (flushing || !out.length || !token || closed) return;
    flushing = true; const msgs = out; out = [];
    post('/api/send', { token, msgs }).then(r => { flushing = false; sendFails = 0; if (r.error) drop(); else if (out.length) flush(); })
      .catch(() => { // a blip on the line: try again a couple of times before giving up on the game
        flushing = false; if (++sendFails > 3) return drop('Lost the connection to the game server.');
        out = msgs.concat(out); setTimeout(flush, 400 * sendFails);
      });
  };
  const poll = () => {
    if (closed || gen !== NET.gen) return;
    fetch(`${base}/api/poll?token=${encodeURIComponent(token)}`, { cache: 'no-store' }).then(r => r.json()).then(r => {
      if (gen !== NET.gen) return;
      pollFails = 0; for (const t of r.msgs || []) netRecv(t);
      if (r.error || r.closed) return drop(); poll();
    }).catch(() => { if (++pollFails > 3) drop('Lost the connection to the game server.'); else setTimeout(poll, 500 * pollFails); });
  };
  NET.send = t => { if (closed) return; out.push(t); if (out.length === 1) setTimeout(flush, 15); };
  NET.close = () => { if (token && !closed) { closed = true; post('/api/close', { token }).catch(() => {}); } closed = true; };
  post('/api/open', first).then(r => {
    if (gen !== NET.gen) return;
    token = r.token; for (const t of r.msgs || []) netRecv(t);
    if (NET.mode || (r.msgs || []).length) poll(); else drop();
  }).catch(() => drop('Couldn\'t reach the game server. Check your internet connection.'));
}
// a JSON call to the online server: GET without a body, POST with one
const serverApi = (path, body) => fetch(SERVER() + path, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify(body) }).then(r => r.json());
function hostCode() { ensureAudio(); NET.myName = readName(); NET.code = true; NET.open = $('#olOpen').checked; SET.netOpen = NET.open; saveSet(); status('Getting a room code…'); netOpenHttp({ t: 'host', room: '*', open: NET.open, name: NET.myName }); }
// ---- open games: rooms whose host listed them on the server ----
function roomInfo() { if (NET.mode === 'host' && NET.code) netSend({ t: 'roominfo', playing: S.mode === 'online', rules: (RULES[SET.rules] || '').replace(' (changes each round)', '') }); }
let roomsT = 0;
async function listRooms() {
  clearTimeout(roomsT); const box = $('#olRooms');
  if ($('#online').classList.contains('hidden') || $('#olSetup').classList.contains('hidden')) return;
  try {
    const list = (await serverApi('/api/rooms')).rooms || [];
    box.innerHTML = list.length ? list.map(g => `<div class="galrow"><span><b>${esc(g.name)}'s game</b><small>${g.players} player${g.players === 1 ? '' : 's'}${g.rules ? ' · ' + esc(g.rules) : ''} · ${g.playing ? 'playing, you watch until the next match' : 'in the lobby'}</small></span><button class="btn alt" data-room="${esc(g.room)}">Join</button></div>`).join('')
      : '<p class="note">No open games right now. Host one and tick <b>List it under Open games</b>.</p>';
    box.querySelectorAll('button[data-room]').forEach(b => b.onclick = () => { $('#olCode').value = b.dataset.room; joinCode(); });
  } catch (_) { box.innerHTML = '<p class="note">Couldn\'t reach the game server to list open games.</p>'; }
  roomsT = setTimeout(listRooms, 6000);
}
function joinCode() {
  ensureAudio(); const name = readName(), code = ($('#olCode').value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 4) return status('Type the 4-letter room code from the host.');
  NET.code = true; status('Joining…'); netOpenHttp({ t: 'join', room: code, name });
}
function netDrop(msg) {
  const was = NET.mode;
  if (!msg && !was && NET.hosting && !(window.desktop && window.desktop.net)) msg = 'No game server is running on this computer. The Linux desktop app starts one when you host; from here, run <code>node relay.js</code> from the game\'s folder first. Joining a game works from here.';
  netLeave(msg || (was === 'client' ? 'Lost the connection to the host.' : was === 'host' ? 'The game server stopped.' : 'Couldn\'t reach a game at that address. Check the address and that the host is in their lobby.'));
}
function netLeave(msg) {
  const wasHost = NET.mode === 'host' || NET.hosting;
  NET.gen++; if (NET.close) NET.close(); NET.send = NET.close = null;
  if (wasHost && window.desktop && window.desktop.net) window.desktop.net.stop();
  NET.mode = null; NET.hosting = false; NET.code = false; NET.room = null; NET.lobby = []; NET.sent.clear(); NET.bmap.clear();
  if (S.mode === 'online' || S.state !== 'menu') toMenu();
  if (msg !== undefined) { showOnline('setup'); status(msg); } else { $('#online').classList.add('hidden'); $('#menu').classList.remove('hidden'); }
}

// ---- lobby ----
function showOnline(view) {
  $('#menu').classList.add('hidden'); $('#online').classList.remove('hidden');
  $('#olSetup').classList.toggle('hidden', view !== 'setup'); $('#olLobby').classList.toggle('hidden', view !== 'lobby');
  $('#olBack').textContent = view === 'lobby' ? 'Leave' : 'Back';
  if (view === 'setup') { $('#olName').value = SET.netName || SET.me.name || ''; $('#olAddr').value = SET.netAddr || ''; $('#olPort').value = SET.netPort || 7777; $('#olOpen').checked = !!SET.netOpen; status(''); listRooms(); }
  else renderLobby();
}
function renderLobby() {
  const host = NET.mode === 'host';
  $('#olPlayers').innerHTML = NET.lobby.map(p => `<tr class="${p.id === NET.id ? 'you' : ''}"><td>${p.color ? `<span class="dot" style="display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;background:${p.color}"></span>` : ''}${esc(p.name)}${p.id === 0 ? ' <small>(host)</small>' : ''}${p.id === NET.id ? ' <small>(you)</small>' : ''}</td><td>${p.role === 'ramp' ? 'Runs the ramp' : 'Holds the tower'}</td></tr>`).join('');
  $('#olInfo').innerHTML = host && NET.code && NET.room
    ? `<span class="roomcode">${esc(NET.room)}</span> Your room code. Friends pick <b>Online</b>, type it under <b>Join with a code</b> and press Join.`
    : host
    ? `You're hosting. Friends join with ${NET.ips.length ? NET.ips.map(ip => `<b>${ip}:${NET.port}</b>`).join(' or ') : `your address and port <b>${NET.port}</b>`}${NET.ips.length > 1 ? ' (use the one on your shared network)' : ''}.`
    : 'You\'re in. Waiting for the host to start the match…';
  $('#olStart').classList.toggle('hidden', !host);
  const me = NET.lobby.find(p => p.id === NET.id);
  $('#olTower').classList.toggle('on', !!me && me.role === 'tower'); $('#olRamp').classList.toggle('on', !!me && me.role === 'ramp');
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function lobbyChanged() { renderLobby(); netSend({ t: 'lobby', players: NET.lobby }); roomInfo(); }
function setRole(p, role) {
  if (!p || (role !== 'tower' && role !== 'ramp') || p.role === role) return;
  if (NET.lobby.filter(q => q.role === role).length >= (role === 'ramp' ? 2 : 7)) return;
  p.role = role; lobbyChanged();
}
function readName() { const n = ($('#olName').value || '').trim().slice(0, 12); SET.netName = n; saveSet(); return n || 'Player'; }
const canNet = () => !!(window.desktop && window.desktop.net) || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
async function hostGame() {
  ensureAudio();
  if (!canNet()) return status('Online play needs the desktop app (Cadieux Creations launcher or the Linux build).');
  const name = readName(), port = Math.max(1024, Math.min(65535, parseInt($('#olPort').value, 10) || 7777));
  SET.netPort = port; saveSet(); status('Starting the server…');
  const D = window.desktop && window.desktop.net;
  NET.ips = []; NET.port = port;
  if (D) { const r = await D.host(port); if (!r.ok) return status(esc(r.msg)); NET.ips = r.ips || []; }
  NET.hosting = true; NET.myName = name;
  netOpen(`ws://127.0.0.1:${port}`, () => NET.send(JSON.stringify({ t: 'host', room: 'lan' })));
}
function joinGame() {
  ensureAudio();
  if (!canNet()) return status('Online play needs the desktop app (Cadieux Creations launcher or the Linux build).');
  const name = readName();
  let a = ($('#olAddr').value || '').trim().replace(/^wss?:\/\//, '').replace(/\/.*$/, '');
  if (!a) return status('Type the host\'s address first, like 192.168.1.20:7777.');
  SET.netAddr = a; saveSet();
  if (!/:\d+$/.test(a)) a += ':7777';
  status('Connecting…');
  netOpen(`ws://${a}`, () => NET.send(JSON.stringify({ t: 'join', room: 'lan', name })));
}

// ---- messages ----
function netRecv(text) {
  let m; try { m = JSON.parse(text); } catch (e) { return; }
  if (m.t === 'error') return netLeave(esc(m.msg || 'Something went wrong.'));
  if (m.t === 'hosted') { NET.mode = 'host'; NET.id = 0; NET.room = m.room; NET.lobby = [{ id: 0, name: NET.myName || 'Host', role: 'tower', color: SET.me.color, hat: SET.me.hat }]; status(''); showOnline('lobby'); roomInfo(); return; }
  if (m.t === 'joined') { NET.mode = 'client'; NET.id = m.id; status(''); showOnline('lobby'); netSend({ t: 'me', color: SET.me.color, hat: SET.me.hat }); return; }
  if (NET.mode === 'host') hostRecv(m); else if (NET.mode === 'client') clientRecv(m);
}
function hostRecv(m) {
  if (m.t === 'peer') {
    if (NET.lobby.length >= 8) return netSend({ t: 'error', msg: 'That game is full (8 players).' }, m.id);
    let name = esc(String(m.name || 'Player').slice(0, 12)); if (NET.lobby.some(p => p.name === name)) name += ' ' + m.id;
    NET.lobby.push({ id: m.id, name, role: 'tower' }); lobbyChanged();
    if (S.mode === 'online' && S.state !== 'menu') { // mid-match: they watch until the next match
      netSend({ t: 'match', roster: netRoster() }, m.id);
      netSend({ t: 'round', key: S.towerKey, seed: S.towerSeed, ct: myTowerDef(), round: S.round, full: [...NET.sent].map(([id, a]) => [id, ...a]) }, m.id);
      feed(`<b>${name}</b> joined and is watching until the next match`);
    } else feed(`<b>${name}</b> joined`);
    return;
  }
  const pl = NET.lobby.find(p => p.id === m.from);
  if (m.t === 'left') {
    const i = NET.lobby.findIndex(p => p.id === m.id); if (i < 0) return;
    const nm = NET.lobby[i].name; NET.lobby.splice(i, 1); lobbyChanged();
    const a = actorOf(m.id); if (a) { a.kind = 'bot'; a.owner = null; a.netIn = null; }
    feed(`<b>${nm}</b> left${a ? '. A bot takes over' : ''}`);
    return;
  }
  if (!pl) return;
  if (m.t === 'role') { if (S.mode !== 'online') setRole(pl, m.role); return; }
  if (m.t === 'me') { // their look from Customise; a colour someone already has goes to the next free one
    pl.hat = HAT_CHOICES.some(h => h[0] === m.hat) ? m.hat : 'hat';
    const taken = NET.lobby.filter(q => q !== pl).map(q => q.color);
    pl.color = ALL_COLORS.includes(m.color) && !taken.includes(m.color) ? m.color : COLORS.find(c => !taken.includes(c));
    lobbyChanged(); return;
  }
  const a = actorOf(m.from); if (!a) return;
  if (m.t === 'in') { const n = a.netIn || (a.netIn = {}), sh = n.shove, fi = n.fire, ca = n.cata, fl = n.fling, ki = n.kick, us = n.use; Object.assign(n, m); n.shove = !!(sh || m.shove); n.fire = !!(fi || m.fire); n.cata = !!(ca || m.cata); n.fling = !!(fl || m.fling); n.kick = !!(ki || m.kick); n.use = !!(us || m.use); }
  else if (m.t === 'buy' && S.state === 'end' && !S.matchOver && PW[m.k] && PW[m.k].role === a.role) {
    const d = PW[m.k]; a.next = a.next || {};
    if (a.next[m.k]) { delete a.next[m.k]; a.stars += d.cost; } else if (a.stars >= d.cost) { a.next[m.k] = true; a.stars -= d.cost; }
    endRows(); netSend({ t: 'rows', rows: $('#endRows').innerHTML });
  }
}
// a name over the heads of the other people in an online game
function nameTag(a) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
  g.font = '700 34px Rubik, sans-serif'; const w = Math.min(248, g.measureText(a.name).width + 28);
  g.fillStyle = 'rgba(20,16,40,.7)'; g.beginPath(); g.roundRect((256 - w) / 2, 8, w, 48, 24); g.fill();
  g.fillStyle = a.color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(a.name, 128, 33);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); sp.scale.set(2.4, .6, 1); sp.position.y = 2.85; sp.renderOrder = 4; a.mesh.add(sp);
}
const netRoster = () => [...S.survivors.filter(p => !p.from).map(p => ({ n: p.name, c: p.color, h: p.hat, r: 's', o: p.owner ?? null })), ...S.launchers.map(L => ({ n: L.name, c: L.color, h: L.hat, r: 'l', o: L.owner ?? null }))];
// called at the end of startRound on the host
function netRound() {
  NET.sent.clear();
  for (const bl of blocks) { const p = bl.body.position, q = bl.body.quaternion; NET.sent.set(bl.id, [r3(p.x), r3(p.y), r3(p.z), r3(q.x), r3(q.y), r3(q.z), r3(q.w)]); }
  NET.evq.length = 0; NET.snapT = 0;
  netSend({ t: 'round', key: S.towerKey, seed: S.towerSeed, ct: myTowerDef(), round: S.round });
}
function netHostTick(dt) {
  if ((NET.snapT -= dt) > 0) return; NET.snapT = .05;
  const b = [], live = new Set();
  for (const bl of blocks) {
    live.add(bl.id); const p = bl.body.position, q = bl.body.quaternion, o = NET.sent.get(bl.id);
    const c = [r3(p.x), r3(p.y), r3(p.z), r3(q.x), r3(q.y), r3(q.z), r3(q.w)];
    if (!o || Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) + Math.abs(o[2] - c[2]) > .01 || Math.abs(o[3] - c[3]) + Math.abs(o[4] - c[4]) + Math.abs(o[5] - c[5]) + Math.abs(o[6] - c[6]) > .006) { NET.sent.set(bl.id, c); b.push([bl.id, ...c]); }
  }
  const br = []; for (const id of NET.sent.keys()) if (!live.has(id)) { br.push(id); NET.sent.delete(id); }
  if (NET.lobby.length < 2) { NET.evq.length = 0; return; }
  const v = x => x.body.velocity, P = x => x.body.position;
  netSend({ t: 'snap', s: [S.state, S.time, S.round, S.cdT, S.curTop, S.towerTop, S.towerHalfW, S.excite, S.shake, S.matchOver ? 1 : 0, S.rampCd, S.cataCd, rules(), S.hill ? S.hill.x : null, S.hill ? S.hill.y : null, S.hill ? S.hill.z : null, S.lavaY], b, br,
    p: S.survivors.map(p => [P(p).x, P(p).y, P(p).z, v(p).x, v(p).y, v(p).z, p.face, p.alive ? 1 : 0, p.grounded ? 1 : 0, p.shoveCd > .8 ? 1 : 0, p.mesh.visible ? 1 : 0, p.score, p.roundPts, p.stars, pwKeys(p.pw), pwKeys(p.next), p.kickT > .25 ? 1 : 0, p.item || '', p.shieldT > 0 ? p.shieldT : 0, p.gliding ? 1 : 0, p.glideT || 0, p.hillT || 0]),
    l: S.launchers.map(L => [L.aimX, L.power, L.charging ? 1 : 0, L.type, typeof L.next === 'number' ? L.next : -1, L.cd, L.score, L.roundPts, L.stars, pwKeys(L.pw), pwKeys(L.next), L.active ? L.active.id : 0, L.flung ? 1 : 0]),
    q: projs.map(q => [q.id, q.type, S.launchers.indexOf(q.owner), q.t, q.parts[0].kicked ? 1 : 0, q.parts.flatMap(r => { const p = r.body.position, o = r.body.quaternion; return [p.x, p.y, p.z, o.x, o.y, o.z, o.w]; })]),
    k: pickups.map(pk => [pk.id, pk.k, pk.pos.x, pk.pos.y, pk.pos.z]),
    e: NET.evq });
  NET.evq = [];
}
function netEnd(w, champ) {
  const bank = {}; for (const p of [...S.survivors.filter(p => !p.from), ...S.launchers]) if (p.kind === 'remote' && p.owner != null) bank[p.owner] = 1 + (p.roundStars || 0);
  netSend({ t: 'end', ko: S.endByKo, title: $('#endTitle').innerHTML, rows: $('#endRows').innerHTML, stats: $('#stats').innerHTML, bank, matchOver: S.matchOver, win: w ? w.owner ?? null : null, champ: champ ? champ.owner ?? null : null });
}
function hostToLobby() { netSend({ t: 'lobbyback' }); toMenu(); roomInfo(); }

// ---- client side ----
function clientRecv(m) {
  if (m.t === 'lobby') { NET.lobby = m.players; renderLobby(); return; }
  if (m.t === 'hostgone') return netLeave('The host left the game.');
  if (m.t === 'lobbyback') { if (S.mode === 'online') toMenu(); return; }
  if (m.t === 'match') {
    clearActors(); while (projs.length) removeProj(projs[0]);
    S.mode = 'online'; S.matchOver = false; S.paused = false; let li = 0;
    for (const a of m.roster) {
      const kind = a.o === NET.id ? 'human' : a.o != null ? 'remote' : 'bot';
      if (a.r === 's') { const p = makeSurvivor(a.n, a.c, kind, a.h); p.owner = a.o; S.survivors.push(p); }
      else { const L = makeLauncher(a.n, a.c, kind, li++, a.h); L.owner = a.o; S.launchers.push(L); }
    }
    for (const a of [...S.survivors, ...S.launchers]) if (a.kind === 'remote') nameTag(a);
    $('#menu').classList.add('hidden'); $('#online').classList.add('hidden'); ensureAudio();
    return;
  }
  if (!netClient()) return;
  if (m.t === 'round') {
    S.round = m.round; unfling(); clearPickups(); if (m.ct && Array.isArray(m.ct.ops)) (m.ct.gid ? registerGalTower(m.ct) : registerMyTower(m.ct)); buildTower(m.key, m.seed); while (projs.length) removeProj(projs[0]);
    NET.bmap.clear(); for (const bl of blocks) NET.bmap.set(bl.id, bl);
    if (m.full) {
      const keep = new Set(m.full.map(a => a[0]));
      for (const bl of blocks.slice()) if (!keep.has(bl.id)) dropBlock(bl);
      for (const a of m.full) { const bl = NET.bmap.get(a[0]); if (bl) { bl.body.position.set(a[1], a[2], a[3]); bl.body.quaternion.set(a[4], a[5], a[6], a[7]); } }
    }
    for (const p of S.survivors) { p.alive = true; p.mesh.visible = true; p.mesh.rotation.set(0, Math.PI, 0); p.tgt = null; }
    for (const L of S.launchers) { L.active = null; L.charging = false; L.power = 0; }
    S.state = 'countdown'; S.endAll = null; NET.endT = 0; camYaw = 0; recReset();
    $('#pause').classList.add('hidden'); showRoundUI();
    return;
  }
  if (m.t === 'snap') return applySnap(m);
  if (m.t === 'rows') { NET.endRows = m.rows; if (S.state === 'end') endRows(); return; }
  if (m.t === 'end') {
    S.state = 'end'; NET.endT = 1.8; S.matchOver = m.matchOver; releaseMouse();
    $('#endTitle').innerHTML = m.title; NET.endRows = m.rows; $('#stats').innerHTML = m.stats || ''; $('#bankNote').innerHTML = ''; if (m.bank) bankStars(m.bank[NET.id]);
    $('#nextBtn').textContent = 'Waiting for the host…'; $('#nextBtn').disabled = true;
    renderShop(); if (m.win === NET.id || m.champ === NET.id) sfx.win();
    if (m.ko) playReplay(S.lastOut);
  }
}
function clientFling(L) {
  const p = makeSurvivor(L.name, L.color, L.kind, L.hat); p.local = L.local; p.owner = L.owner; p.from = L; p.pw = {};
  S.survivors.push(p); L.flung = true; L.mesh.visible = false; L.active = null;
  if (L.kind === 'remote') nameTag(p);
  if (L.local) showRoundUI();
}
function dropBlock(bl) { world.removeBody(bl.body); scene.remove(bl.mesh); freeMesh(bl.mesh); const i = blocks.indexOf(bl); if (i >= 0) blocks.splice(i, 1); NET.bmap.delete(bl.id); }
function applySnap(m) {
  const s = m.s;
  if (S.state !== 'end' || s[0] !== 'end') S.state = s[0];
  S.time = s[1]; S.round = s[2]; S.cdT = s[3]; S.curTop = s[4]; S.towerTop = s[5]; S.towerHalfW = s[6]; S.excite = Math.max(S.excite, s[7]); S.shake = Math.max(S.shake, s[8]); S.matchOver = !!s[9]; S.rampCd = s[10]; S.cataCd = s[11] || 0;
  S.netRules = s[12] || 'classic'; S.hill = s[13] != null ? { x: s[13], y: s[14], z: s[15] } : null; S.lavaY = s[16] ?? null;
  for (const [t, a] of m.e || []) if (t === 'fling') { const L = S.launchers[a[0]]; if (L && !L.flung) clientFling(L); } // new survivors first, so the player list lines up
  for (const a of m.b) { const bl = NET.bmap.get(a[0]); if (bl) bl.tgt = a; }
  for (const id of m.br) { const bl = NET.bmap.get(id); if (bl) dropBlock(bl); }
  m.p.forEach((a, i) => {
    const p = S.survivors[i]; if (!p) return;
    if (!p.tgt) p.body.position.set(a[0], a[1], a[2]);
    p.tgt = a; p.body.velocity.set(a[3], a[4], a[5]); p.face = a[6];
    const alive = !!a[7];
    if (p.alive && !alive) { S.lastOut = p; p.mesh.rotation.z = Math.PI / 2; if (p.local) flash('You fell!', 1200, true); }
    else if (!p.alive && alive) p.mesh.rotation.z = 0;
    p.alive = alive; p.grounded = !!a[8]; if (a[9] && !p._sh) p.mesh.scale.setScalar(1.25); p._sh = a[9]; p.shoveCd = a[9] ? 1 : 0;
    if (a[16] && !p._kk) p.kickT = .38; p._kk = a[16];
    p.item = a[17] || null; p.shieldT = a[18] || 0; p.gliding = !!a[19]; p.glideT = a[20] || 0; p.hillT = a[21] || 0;
    p.mesh.visible = !!a[10]; p.score = a[11]; p.roundPts = a[12]; p.stars = a[13]; p.pw = pwObj(a[14]); p.next = pwObj(a[15]);
  });
  m.l.forEach((a, i) => {
    const L = S.launchers[i]; if (!L) return;
    if (!L.local) { L.aimX = a[0]; L.power = a[1]; L.charging = !!a[2]; }
    L.type = a[3]; L.next = a[4] >= 0 ? a[4] : pwObj(a[10]); L.cd = a[5]; L.score = a[6]; L.roundPts = a[7]; L.stars = a[8]; L.pw = pwObj(a[9]); L.activeId = a[11];
  });
  const kseen = new Set();
  for (const [id, k, x, y, z] of m.k || []) { kseen.add(id); let pk = pickups.find(q => q.id === id); if (!pk) pk = addPickup(k, null, id); pk.pos.set(x, y, z); }
  for (const pk of pickups.slice()) if (!kseen.has(pk.id)) removePickup(pk);
  const seen = new Set();
  for (const a of m.q) {
    const [id, type, oi, t, kicked, flat] = a; seen.add(id);
    let q = projs.find(x => x.id === id);
    if (!q) {
      const L = S.launchers[oi]; if (!L) continue;
      const t0 = L.type; L.type = type; q = launch(L, id); L.type = t0;
      q.parts.forEach((r, j) => { r.body.position.set(flat[j * 7], flat[j * 7 + 1], flat[j * 7 + 2]); r.body.quaternion.set(flat[j * 7 + 3], flat[j * 7 + 4], flat[j * 7 + 5], flat[j * 7 + 6]); });
    }
    q.t = t; q.parts[0].kicked = !!kicked; q.tgt = flat;
  }
  for (const q of projs.slice()) if (!seen.has(q.id)) removeProj(q);
  for (const L of S.launchers) L.active = projs.find(q => q.id === L.activeId) || null;
  for (const [t, a] of m.e || []) {
    if (t === 'sfx') { const f = sfx[a[0]]; if (f) f(...a.slice(1)); }
    else if (t === 'flash') flash(a[0], a[1]);
    else if (t === 'you') { if (a[0] === NET.id) flash(a[1], 1000, true); }
    else if (t === 'cata') swingCatapult();
    else if (t === 'burst') burst(...a); else if (t === 'puff') puff(...a); else if (t === 'feed') feed(...a); else if (t === 'thump') thump(a[0]);
  }
  // the shop follows what the host has: re-draw it when my stars or picks change
  const me = [...S.survivors, ...S.launchers].find(p => p.local);
  if (me) { const sig = me.stars + '|' + pwKeys(me.next); if (sig !== NET.sig) { NET.sig = sig; if (S.state === 'end') renderShop(); } }
}
const tmpQ = new CANNON.Quaternion();
function lerpBody(body, a, o, k) {
  const p = body.position, d = Math.abs(a[o] - p.x) + Math.abs(a[o + 1] - p.y) + Math.abs(a[o + 2] - p.z), kk = d > 4 ? 1 : k;
  p.x += (a[o] - p.x) * kk; p.y += (a[o + 1] - p.y) * kk; p.z += (a[o + 2] - p.z) * kk;
  if (a.length > o + 6) { tmpQ.set(a[o + 3], a[o + 4], a[o + 5], a[o + 6]); body.quaternion.slerp(tmpQ, kk, body.quaternion); }
}
function clientUpdate(dt) {
  S.clock += dt; seaU.uTime.value = S.clock;
  if (tapped.has('Escape') || anyPadTap(9)) { if (!$('#settings').classList.contains('hidden')) closeSettings(); else setPaused($('#pause').classList.contains('hidden')); }
  if (S.state === 'end' && NET.endT > 0 && (NET.endT -= dt) <= 0) $('#end').classList.remove('hidden');
  if (S.state === 'countdown') { S.cdT -= dt; }
  const menuUp = !$('#pause').classList.contains('hidden') || !$('#settings').classList.contains('hidden');
  const me = S.survivors.find(p => p.local), L = S.launchers.find(l => l.local), out = { t: 'in' };
  if (me && me.alive && S.state !== 'end') {
    const inp = menuUp ? { mx: 0, mz: 0, jump: false, shove: false } : survivorInput();
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    out.mx = fx * inp.mz + rx * inp.mx; out.mz = fz * inp.mz + rz * inp.mx; out.jump = inp.jump; if (inp.shove) NET.shove = true; if (inp.kick) NET.kick = true; if (inp.use) NET.use = true;
  }
  if (L && !L.flung && S.state !== 'end') {
    const inp = menuUp ? { aim: 0, boost: false, charge: false } : launcherInput();
    const driving = L.active && L.active.type === 2 && L.active.t < 3.5 && !L.active.parts[0].kicked;
    let steer = 0;
    if (inp.point) { L.aimX = clamp(inp.point.x / lipFan(), -3.4, 3.4); if (!L.charging) L.power = clamp((inp.point.y - 1.6) / (Math.max(3, S.curTop) - 1), 0, 1); }
    if (driving) { const b = L.active.parts[0].body; steer = inp.point ? clamp((L.aimX - b.position.x) / 1.2, -1, 1) : inp.aim; }
    else if (!inp.point) L.aimX = clamp(L.aimX + inp.aim * 5 * dt, -3.4, 3.4);
    if (inp.fire && !driving) NET.fire = true;
    if (inp.charge) { if (!L.charging) { L.charging = true; L.chT = 0; } L.chT += dt; L.power = .5 - .5 * Math.cos(L.chT * 3.2); }
    else if (L.charging) { L.charging = false; NET.fire = true; }
    if (inp.cata) NET.cata = true; if (inp.fling) NET.fling = true;
    Object.assign(out, { aimX: L.aimX, power: L.power, charging: L.charging, steer, boost: !!inp.boost, cataX: inp.point ? inp.point.x : L.aimX * lipFan() });
  }
  if ((NET.inT -= dt) <= 0 || NET.shove || NET.kick || NET.use || NET.fire || NET.cata || NET.fling) { NET.inT = 1 / 30; out.kick = NET.kick; NET.kick = false; out.use = NET.use; NET.use = false; out.shove = NET.shove; out.fire = NET.fire; out.cata = NET.cata; out.fling = NET.fling; NET.shove = NET.fire = NET.cata = NET.fling = false; netSend(out); }
  // ease everything toward the host's latest snapshot
  const k = Math.min(1, dt * 14);
  for (const bl of blocks) if (bl.tgt) lerpBody(bl.body, bl.tgt, 1, k);
  for (const p of S.survivors) if (p.tgt) lerpBody(p.body, p.tgt, 0, k);
  for (const q of projs) if (q.tgt) q.parts.forEach((r, j) => lerpBody(r.body, q.tgt, j * 7, Math.min(1, dt * 18)));
}
function remoteLauncherInput(L) {
  const n = L.netIn || {};
  if (typeof n.aimX === 'number') L.aimX = clamp(n.aimX, -3.4, 3.4);
  if (typeof n.power === 'number') L.power = clamp(n.power, 0, 1);
  L.charging = !!n.charging; const cata = !!n.cata, fling = !!n.fling; n.cata = n.fling = false;
  if (n.fire) { n.fire = false; n.fireUntil = S.clock + .4; } // a click that lands just before the ramp is free still counts
  const fire = S.clock < (n.fireUntil || 0); if (fire && L.cd <= 0 && S.rampCd <= 0 && S.state === 'play') n.fireUntil = 0;
  return { aim: clamp(+n.steer || 0, -1, 1), boost: !!n.boost, charge: false, fire, cata, fling, point: null, cataX: typeof n.cataX === 'number' ? n.cataX : null };
}
$('#onlineBtn').addEventListener('click', () => showOnline('setup'));
$('#olHost').addEventListener('click', hostGame);
$('#olHostCode').addEventListener('click', hostCode);
$('#olJoinCode').addEventListener('click', joinCode);
$('#olRoomsBtn').addEventListener('click', listRooms);
$('#olCode').addEventListener('keydown', e => { if (e.key === 'Enter') joinCode(); });
$('#olJoin').addEventListener('click', joinGame);
$('#olAddr').addEventListener('keydown', e => { if (e.key === 'Enter') joinGame(); });
$('#olBack').addEventListener('click', () => { if (NET.mode || NET.hosting) netLeave(); else { $('#online').classList.add('hidden'); $('#menu').classList.remove('hidden'); setTimeout(() => $('#onlineBtn').focus(), 0); } });
for (const [id, role] of [['#olTower', 'tower'], ['#olRamp', 'ramp']]) $(id).addEventListener('click', () => {
  if (NET.mode === 'host') setRole(NET.lobby.find(p => p.id === 0), role); else if (NET.mode === 'client') netSend({ t: 'role', role });
});
$('#olStart').addEventListener('click', () => { if (NET.mode === 'host') { ensureAudio(); setupMatch('online'); roomInfo(); canvas.focus(); } });
if (!canNet()) $('#onlineBtn em').textContent = 'Needs the desktop app (Cadieux Creations launcher or Linux build)';

// ---------- progress: the star bank, unlocks and match stats ----------
// Every round you play banks ★ 1 plus whatever stars you won that round. The bank is kept on this
// computer (in settings) and spent in Customise on locked colours and hats.
const UNLOCKS = {
  '#f4f1ea': { cost: 8 }, '#3a3f6b': { cost: 8 }, '#8b5a3c': { cost: 8 }, '#e0a526': { cost: 15 },
  tophat: { cost: 10 }, chef: { cost: 10 }, viking: { cost: 15 }, wizard: { cost: 20 }, halo: { cost: 30 },
};
SET.me.bank = SET.me.bank | 0; SET.me.owned = Array.isArray(SET.me.owned) ? SET.me.owned : [];
if (!owns(SET.me.hat)) SET.me.hat = 'hat';
if (!owns(SET.me.color)) SET.me.color = COLORS[0];
function owns(k) { return !UNLOCKS[k] || SET.me.owned.includes(k); }
function buyUnlock(k) {
  if (owns(k)) return true;
  if (SET.me.bank < UNLOCKS[k].cost) return false;
  SET.me.bank -= UNLOCKS[k].cost; SET.me.owned.push(k); saveSet(); return true;
}
function bankStars(n) {
  if (!(n > 0)) return;
  SET.me.bank += n; saveSet();
  $('#bankNote').innerHTML = `★ ${n} banked · ${SET.me.bank} in your star bank${nextUnlockNote()}`;
}
function nextUnlockNote() {
  const next = Object.entries(UNLOCKS).filter(([k]) => !owns(k)).sort((a, b) => a[1].cost - b[1].cost)[0];
  if (!next) return '';
  const [k, u] = next, name = HAT_CHOICES.find(h => h[0] === k)?.[1] || colorName(k) + ' colour';
  return SET.me.bank >= u.cost ? ` · you can unlock the ${name} in Customise` : ` · ${u.cost - SET.me.bank} more for the ${name}`;
}
// called by endRound: each human playing on this computer banks what they earned (two-player mode banks the better one)
function bankRound() {
  $('#bankNote').innerHTML = '';
  if (S.mode === 'tutorial') return;
  const mine = [...S.survivors.filter(p => !p.from), ...S.launchers].filter(p => p.local);
  if (mine.length) bankStars(1 + Math.max(...mine.map(p => p.roundStars || 0)));
}

// match stats: kept on each player for the whole match (players are made fresh for every match)
const stOf = p => { const a = p.from || p; return a.st || (a.st = { ko: 0, push: 0, hits: 0, items: 0, fall: 0, time: 0 }); };
function statHit(p, o) { stOf(p).hits++; o.pushedBy = p; o.pushedT = S.clock; }
function statOut(p, launcher) {
  if (launcher) stOf(launcher).ko++;
  else if (p.pushedBy && p.pushedBy !== p && S.clock - p.pushedT < 5) stOf(p.pushedBy).push++;
  statFall(p);
}
function statFall(p) { const d = (p.fallTop ?? p.body.position.y) - p.body.position.y; if (d > stOf(p).fall) stOf(p).fall = d; }
function tickStats(dt) {
  if (S.state !== 'play' || S.mode === 'tutorial') return;
  for (const p of S.survivors) {
    if (!p.alive || p.flying) { p.fallTop = null; continue; }
    const y = p.body.position.y; stOf(p).time += dt;
    if (p.grounded) { if (p.fallTop != null && p.fallTop - y > 2) statFall(p); p.fallTop = y; }
    else p.fallTop = Math.max(p.fallTop ?? y, y);
  }
}
const AWARDS = [
  ['ko', 'Most knockouts', v => v], ['push', 'Most push-offs', v => v], ['hits', 'Most shoves and kicks landed', v => v],
  ['items', 'Most items grabbed', v => v], ['fall', 'Longest fall', v => v.toFixed(1) + ' m'], ['time', 'Longest on the tower', v => Math.round(v) + ' s'],
];
function statsHtml() {
  const all = [...S.survivors.filter(p => !p.from), ...S.launchers];
  const rows = AWARDS.map(([k, label, fmt]) => {
    const best = all.reduce((b, p) => (stOf(p)[k] > (b ? stOf(b)[k] : 0) ? p : b), null);
    return best && stOf(best)[k] >= (k === 'fall' ? 2 : k === 'time' ? 1 : 1) ? `<div class="aw"><span>${label}</span><b>${tag(best)}</b><em>${fmt(stOf(best)[k])}</em></div>` : '';
  }).join('');
  return rows ? `<h3>${S.matchOver ? 'Match awards' : 'Match so far'}</h3><div class="awards">${rows}</div>` : '';
}
// ---------- tower editor: build your own tower from the same pieces as the built-in ones ----------
// A tower is a list of placements [i, k, tool, kind, turned]. Replaying them through makeBuilder drops
// each piece onto whatever is under it, so removing a piece lets the ones above it settle.
// Saved towers live in settings (SET.myTowers) and become TOWERS entries keyed 'my<id>'.
const ED_W = 17, ED_D = 8, ED_MAXH = 22, ED_MAXP = 700;
const ED_TOOLS = {
  cube: { name: 'Block', put: (b, i, k, kind) => b.put(i, k, 1, 1, 1, kind) },
  pillar: { name: 'Pillar (3 tall)', put: (b, i, k, kind) => b.put(i, k, 1, 3, 1, kind, 'pillar') },
  plank: { name: 'Plank (half height)', put: (b, i, k, kind) => b.put(i, k, 1, .5, 1, kind, 'deck') },
  bridge: { name: 'Bridge (3 long)', put: (b, i, k, kind, r) => r ? b.put(i, k, 1, .5, 3, kind, 'beam') : b.put(i, k, 3, .5, 1, kind, 'beam') },
};
const ED_KINDS = [['stone', 'Stone'], ['wood', 'Wood (light)'], ['steel', 'Steel (heavy)']];
SET.myTowers = Array.isArray(SET.myTowers) ? SET.myTowers : [];
function replayTower(b, ops) {
  ops.forEach(([i, k, t, kind, r], n) => { const p = ED_TOOLS[t] && ED_TOOLS[t].put(b, i, k, kind, r); if (p) p.op = n; });
}
function registerMyTower(t) {
  TOWERS['my' + t.id] = { name: t.name || 'My tower', style: t.style || 'sand', W: ED_W, D: ED_D, mine: true, build(b) { replayTower(b, t.ops); } };
}
SET.myTowers.forEach(registerMyTower);
// towers from the online gallery, kept from the last visit so the list works offline too
SET.galTowers = Array.isArray(SET.galTowers) ? SET.galTowers : [];
function registerGalTower(t) {
  if (!t.ops) { const d = readTowerCode(t.code); if (!d) return; t.ops = d.ops; t.style = d.style; }
  TOWERS['g' + t.gid] = { name: t.name || 'A tower', by: t.by, style: t.style || 'sand', W: ED_W, D: ED_D, mine: true, gallery: true, build(b) { replayTower(b, t.ops); } };
}
function towerOptions() { // the Settings tower list: built-in towers, then yours, then the gallery's
  const sel = $('#sTower'); sel.querySelectorAll('optgroup').forEach(g => g.remove());
  const group = (label, list) => { if (!list.length) return; const g = document.createElement('optgroup'); g.label = label; for (const [v, t] of list) { const o = document.createElement('option'); o.value = v; o.textContent = t; g.appendChild(o); } sel.appendChild(g); };
  group('Your towers', SET.myTowers.map(t => ['my' + t.id, t.name || 'My tower']));
  group('Online gallery', SET.galTowers.filter(t => TOWERS['g' + t.gid]).map(t => ['g' + t.gid, `${t.name} by ${t.by}${t.plays ? ` · ${t.plays} play${t.plays === 1 ? '' : 's'}` : ''}`]));
  if (SET.tower && [...sel.options].some(o => o.value === SET.tower)) sel.value = SET.tower;
}
async function fetchGallery() {
  try {
    const r = await serverApi('/api/towers'); if (!Array.isArray(r.towers)) return null;
    SET.galTowers = r.towers.slice().sort((a, b) => (b.plays || 0) - (a.plays || 0) || b.at - a.at).slice(0, 40).map(t => ({ gid: t.id, name: String(t.name).slice(0, 24), by: String(t.by).slice(0, 16), plays: t.plays || 0, code: t.code }));
    SET.galTowers.forEach(registerGalTower); saveSet(); towerOptions(); return r.towers;
  } catch (_) { return null; }
}
// a gallery tower being played counts once per match on the server
function countPlay() {
  const k = S.towerKey; if (!k || k[0] !== 'g' || !TOWERS[k] || netClient() || S.mode === 'tutorial') return;
  S.counted = S.counted || new Set(); if (S.counted.has(k)) return; S.counted.add(k);
  serverApi('/api/towers/play', { id: k.slice(1) }).catch(() => {});
}
const playable = ops => { const b = makeBuilder(ED_W, ED_D); replayTower(b, ops); let n = 0; for (const r of b.H) for (const v of r) if (v > 0) n++; return n >= 5; };

const ED = { ops: [], name: '', style: 'sand', id: null, tool: 'cube', kind: 'stone', turned: false, yaw: .5, pitch: .6, dist: 23, group: null, ghost: null, hit: null, b: null, drag: null };
try { const d = JSON.parse(localStorage.getItem('collapse.editDraft') || 'null'); if (d && Array.isArray(d.ops)) Object.assign(ED, { ops: d.ops, name: d.name || '', style: d.style || 'sand', id: d.id ?? null }); } catch (_) {}
const edX0 = -(ED_W - 1) / 2 * B, edZ0 = CFG.towerZ + B / 2;
const edCenter = new THREE.Vector3(0, 3, edZ0 + (ED_D - 1) / 2 * B);
const edGrid = (() => {
  const pts = [];
  for (let i = 0; i <= ED_W; i++) { const x = edX0 + (i - .5) * B; pts.push(x, .02, edZ0 - B / 2, x, .02, edZ0 + (ED_D - .5) * B); }
  for (let k = 0; k <= ED_D; k++) { const z = edZ0 + (k - .5) * B; pts.push(edX0 - B / 2, .02, z, edX0 + (ED_W - .5) * B, .02, z); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: .35 })); m.visible = false; scene.add(m); return m;
})();
const ghostM = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: .45, depthWrite: false });
const ghostX = new THREE.MeshBasicMaterial({ color: 0xff4d6d, transparent: true, opacity: .5, depthWrite: false });
ghostM.userData.keep = ghostX.userData.keep = true;
function edSave() { localStorage.setItem('collapse.editDraft', JSON.stringify({ ops: ED.ops, name: ED.name, style: ED.style, id: ED.id })); }
function edRebuild() {
  ED.rev = (ED.rev || 0) + 1;
  if (ED.group) { scene.remove(ED.group); freeMesh(ED.group); }
  const g = new THREE.Group(), b = makeBuilder(ED_W, ED_D); replayTower(b, ED.ops); ED.b = b;
  const ST = STYLES[ED.style] || STYLES.sand;
  b.pieces.forEach((p, n) => {
    const isTop = p.sx === 1 && p.sz === 1 && p.look === null && p.base + p.sy >= b.H[p.i][p.k] - .01;
    const m = new THREE.Mesh(pieceGeo(p.sx, p.sy, p.sz), pieceMat(p, b, ST, isTop)); m.castShadow = m.receiveShadow = true;
    m.position.set(edX0 + (p.i + (p.sx - 1) / 2) * B, (p.base + p.sy / 2) * B, edZ0 + (p.k + (p.sz - 1) / 2) * B);
    m.userData.op = p.op; g.add(m);
  });
  scene.add(g); ED.group = g;
  let top = 0; for (const r of b.H) for (const v of r) top = Math.max(top, v);
  edCenter.y = Math.max(2, top * B * .45);
  $('#edCount').textContent = `${ED.ops.length} pieces${playable(ED.ops) ? '' : ' · needs at least 5 columns to play'}`;
  edSave();
}
function openEditor() {
  ensureAudio(); $('#menu').classList.add('hidden'); $('#editor').classList.remove('hidden');
  for (const bl of blocks) { world.removeBody(bl.body); scene.remove(bl.mesh); freeMesh(bl.mesh); } blocks = []; tops = [];
  for (const f of tFlags) f.parent && f.parent.remove(f); tFlags.length = 0;
  S.state = 'edit'; S.freeCam = true; edGrid.visible = true;
  $('#edName').value = ED.name; $('#edStyle').value = ED.style;
  edTools(); edList(); edRebuild();
}
function closeEditor() {
  ED.name = $('#edName').value.trim().slice(0, 24); edSave();
  if (ED.group) { scene.remove(ED.group); freeMesh(ED.group); ED.group = null; } if (ED.ghost) { scene.remove(ED.ghost); freeMesh(ED.ghost); ED.ghost = null; }
  edGrid.visible = false; S.freeCam = false; $('#editor').classList.add('hidden');
  S.state = 'menu'; buildTower(); $('#menu').classList.remove('hidden'); setTimeout(() => $('#editBtn').focus(), 0);
}
function edTools() {
  $('#edTools').innerHTML = Object.entries(ED_TOOLS).map(([k, t]) => `<button class="btn alt ${k === ED.tool ? 'on' : ''}" data-t="${k}">${t.name}</button>`).join('');
  $('#edKinds').innerHTML = ED_KINDS.map(([k, n]) => `<button class="btn alt ${k === ED.kind ? 'on' : ''}" data-k="${k}">${n}</button>`).join('');
  $('#edTools').querySelectorAll('button').forEach(b => b.onclick = () => { ED.tool = b.dataset.t; edTools(); });
  $('#edKinds').querySelectorAll('button').forEach(b => b.onclick = () => { ED.kind = b.dataset.k; edTools(); });
}
function edList() {
  $('#edLoad').innerHTML = '<option value="">Open a saved tower…</option>' + SET.myTowers.map(t => `<option value="${t.id}">${esc(t.name || 'My tower')}</option>`).join('');
  $('#edDel').disabled = ED.id == null || !SET.myTowers.some(t => t.id === ED.id);
}
function edStore() { // save into the list of your towers; returns its key, or null if it can't be played yet
  ED.name = $('#edName').value.trim().slice(0, 24) || 'My tower'; $('#edName').value = ED.name;
  if (!playable(ED.ops)) { edMsg('Put pieces on at least 5 columns first, so everyone has somewhere to stand.'); return null; }
  if (ED.id == null || !SET.myTowers.some(t => t.id === ED.id)) ED.id = Date.now() % 1e9;
  const t = { id: ED.id, name: ED.name, style: ED.style, ops: ED.ops.slice() }, i = SET.myTowers.findIndex(o => o.id === ED.id);
  if (i >= 0) SET.myTowers[i] = t; else SET.myTowers.push(t);
  registerMyTower(t); saveSet(); towerOptions(); edList(); edSave(); return 'my' + t.id;
}
const edMsg = t => { $('#edMsg').textContent = t; clearTimeout(edMsg.t); edMsg.t = setTimeout(() => { $('#edMsg').textContent = ''; }, 3500); };
// where the pointer is: a cell, and (on right click) which piece is under it
const edRay = new THREE.Raycaster(), edNdc = new THREE.Vector2(), edPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), edP = new THREE.Vector3();
function edPick() {
  edNdc.set(mouse.x / innerWidth * 2 - 1, -(mouse.y / innerHeight) * 2 + 1); edRay.setFromCamera(edNdc, camA);
  const h = ED.group && edRay.intersectObjects(ED.group.children, false)[0];
  let x, z;
  if (h) { const n = h.face.normal; x = h.point.x + n.x * .3; z = h.point.z + n.z * .3; if (n.y > .5) { x = h.point.x - n.x * .3; z = h.point.z - n.z * .3; } }
  else if (edRay.ray.intersectPlane(edPlane, edP)) { x = edP.x; z = edP.z; } else return { op: null };
  const i = Math.round((x - edX0) / B), k = Math.round((z - edZ0) / B);
  return { i, k, ok: i >= 0 && k >= 0 && i < ED_W && k < ED_D, op: h ? h.object.userData.op : null, mesh: h ? h.object : null };
}
function edGhost(pk) {
  const sig = pk && pk.ok && !mouse.held.has(1) ? [pk.i, pk.k, ED.tool, ED.kind, ED.turned, ED.ops.length, ED.rev].join() : '';
  if (sig === ED.ghostSig) return; ED.ghostSig = sig;
  if (ED.ghost) { scene.remove(ED.ghost); freeMesh(ED.ghost); ED.ghost = null; }
  if (!sig) return;
  const b = makeBuilder(ED_W, ED_D); replayTower(b, ED.ops);
  const p = ED_TOOLS[ED.tool].put(b, pk.i, pk.k, ED.kind, ED.turned); if (!p) return;
  const bad = p.base + p.sy > ED_MAXH;
  const m = new THREE.Mesh(pieceGeo(p.sx, p.sy, p.sz), bad ? ghostX : ghostM);
  m.position.set(edX0 + (p.i + (p.sx - 1) / 2) * B, (p.base + p.sy / 2) * B, edZ0 + (p.k + (p.sz - 1) / 2) * B); m.scale.setScalar(1.02);
  scene.add(m); ED.ghost = m; ED.ghost.userData.bad = bad;
}
function tickEditor(dt) {
  if (tapped.has('Escape')) { closeEditor(); return; }
  const typing = document.activeElement && /INPUT|SELECT/.test(document.activeElement.tagName);
  if (!typing) {
    ED.yaw += (k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft')) * dt * 1.6;
    ED.pitch = clamp(ED.pitch + (k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown')) * dt, .15, 1.35);
    if (tapped.has('KeyR')) { ED.turned = !ED.turned; edMsg(ED.turned ? 'Bridges run front to back' : 'Bridges run side to side'); }
    if (tapped.has('KeyZ') && (keys.has('ControlLeft') || keys.has('ControlRight'))) edUndo();
    for (const [n, t] of [['Digit1', 'cube'], ['Digit2', 'pillar'], ['Digit3', 'plank'], ['Digit4', 'bridge']]) if (tapped.has(n)) { ED.tool = t; edTools(); }
  }
  if (mouse.held.has(1)) { if (ED.drag) { ED.yaw -= (mouse.x - ED.drag.x) * .008; ED.pitch = clamp(ED.pitch + (mouse.y - ED.drag.y) * .006, .15, 1.35); } ED.drag = { x: mouse.x, y: mouse.y }; } else ED.drag = null;
  ED.dist = clamp(ED.dist + mouse.wheel * 2, 12, 60);
  const c = Math.cos(ED.pitch);
  camA.position.set(edCenter.x + Math.sin(ED.yaw) * ED.dist * c, edCenter.y + Math.sin(ED.pitch) * ED.dist, edCenter.z - Math.cos(ED.yaw) * ED.dist * c);
  camA.lookAt(edCenter);
  // gamepad: left stick moves a cursor over the grid, right stick turns and tilts, triggers zoom,
  // A places, X removes the top piece under the cursor, LB/RB change piece, Y material, Back undo, Start plays, B leaves
  if (pads.length) {
    const ax = pads.reduce((a, p) => a + p.ax(0), 0), ay = pads.reduce((a, p) => a + p.ax(1), 0);
    const rx = pads.reduce((a, p) => a + p.ax(2), 0), ry = pads.reduce((a, p) => a + p.ax(3), 0);
    const zoom = pads.reduce((a, p) => a + (p.held(7) ? 1 : 0) - (p.held(6) ? 1 : 0), 0);
    if (Math.abs(ax) + Math.abs(ay) + Math.abs(rx) + Math.abs(ry) > .3 || pads.some(p => [0, 1, 2, 3, 4, 5, 8, 9].some(i => p.tap(i)))) ED.pad = true;
    if (ED.pad) {
      ED.yaw += rx * dt * 1.8; ED.pitch = clamp(ED.pitch - ry * dt * 1.2, .15, 1.35); ED.dist = clamp(ED.dist + zoom * dt * 18, 12, 60);
      ED.padCd = (ED.padCd || 0) - dt;
      if ((Math.abs(ax) > .5 || Math.abs(ay) > .5) && ED.padCd <= 0) {
        ED.padCd = .16; const c = ED.cur || (ED.cur = { i: 8, k: 3 });
        // stick directions follow the camera, so "up" moves away from you
        const fx = -Math.sin(ED.yaw), fz = Math.cos(ED.yaw), up = -ay, rt = ax;
        const wx = rt * fz + up * fx, wz = -rt * fx + up * fz;
        if (Math.abs(wx) > Math.abs(wz)) c.i = clamp(c.i + Math.sign(wx), 0, ED_W - 1); else c.k = clamp(c.k + Math.sign(wz), 0, ED_D - 1);
      }
      if (anyPadTap(4) || anyPadTap(5)) { const ks = Object.keys(ED_TOOLS), j = ks.indexOf(ED.tool); ED.tool = ks[(j + (anyPadTap(5) ? 1 : ks.length - 1)) % ks.length]; edTools(); }
      if (anyPadTap(3)) { const j = ED_KINDS.findIndex(x => x[0] === ED.kind); ED.kind = ED_KINDS[(j + 1) % ED_KINDS.length][0]; edTools(); }
      if (anyPadTap(8)) edUndo();
      if (anyPadTap(1)) { closeEditor(); return; }
      if (anyPadTap(9)) { $('#edPlay').click(); return; }
      if (anyPadTap(10) || anyPadTap(11)) { ED.turned = !ED.turned; edMsg(ED.turned ? 'Bridges run front to back' : 'Bridges run side to side'); }
    }
  }
  if (ED.mx !== mouse.x || ED.my !== mouse.y) { if (ED.mx != null) ED.pad = false; ED.mx = mouse.x; ED.my = mouse.y; }
  const pk = ED.pad ? edPadPick() : edPick(); edGhost(pk);
  if (ED.pad && anyPadTap(0)) mouse.tap.add(0);
  if (ED.pad && anyPadTap(2) && pk.op != null) mouse.tap.add(2);
  if (mouse.tap.has(0) && pk.ok) {
    if (ED.ghost && ED.ghost.userData.bad) edMsg(`That's as tall as towers go (${ED_MAXH} blocks).`);
    else if (ED.ops.length >= ED_MAXP) edMsg(`That's the most pieces a tower can have (${ED_MAXP}).`);
    else if (ED.ghost) { edKeep(); ED.ops.push([pk.i, pk.k, ED.tool, ED.kind, ED.turned ? 1 : 0]); sfx.beep(false); edRebuild(); }
  }
  if (mouse.tap.has(2) && pk.op != null) { edKeep(); ED.ops.splice(pk.op, 1); thump(4); edRebuild(); }
}
// undo steps back through every change (placing, removing, clearing), up to 200 of them
const edHist = [];
function edKeep() { edHist.push(ED.ops.slice()); if (edHist.length > 200) edHist.shift(); }
function edPadPick() {
  const c = ED.cur || (ED.cur = { i: 8, k: 3 }); let op = null, top = -1;
  if (ED.b) for (const p of ED.b.pieces) if (c.i >= p.i && c.i < p.i + p.sx && c.k >= p.k && c.k < p.k + p.sz && p.base >= top) { top = p.base; op = p.op; }
  return { i: c.i, k: c.k, ok: true, op };
}
function edUndo() { if (edHist.length) { ED.ops = edHist.pop(); edRebuild(); } else edMsg('Nothing to undo.'); }
$('#editBtn').addEventListener('click', openEditor);
$('#edBack').addEventListener('click', closeEditor);
$('#edUndo').addEventListener('click', edUndo);
$('#edClear').addEventListener('click', () => { if (ED.ops.length && confirmClear()) { edKeep(); ED.ops = []; edRebuild(); } });
const confirmClear = () => { if (confirmClear.armed) { confirmClear.armed = false; $('#edClear').textContent = 'Clear'; return true; } confirmClear.armed = true; $('#edClear').textContent = 'Click again to clear'; setTimeout(() => { confirmClear.armed = false; $('#edClear').textContent = 'Clear'; }, 2500); return false; };
$('#edNew').addEventListener('click', () => { edHist.length = 0; Object.assign(ED, { ops: [], name: '', id: null }); $('#edName').value = ''; edList(); edRebuild(); });
$('#edSaveBtn').addEventListener('click', () => { if (edStore()) { edMsg(`Saved. Pick "${ED.name}" under Tower in Settings, or press Play it.`); sfx.revive(); } });
$('#edPlay').addEventListener('click', () => { const key = edStore(); if (!key) return; closeEditor(); S.testTower = key; setupMatch('survive'); canvas.focus(); });
$('#edStyle').addEventListener('change', () => { ED.style = $('#edStyle').value; edRebuild(); });
$('#edLoad').addEventListener('change', () => { const t = SET.myTowers.find(o => String(o.id) === $('#edLoad').value); if (t) { edHist.length = 0; Object.assign(ED, { ops: t.ops.slice(), name: t.name, style: t.style, id: t.id }); $('#edName').value = t.name; $('#edStyle').value = t.style; edList(); edRebuild(); } $('#edLoad').value = ''; });
$('#edDel').addEventListener('click', () => {
  const i = SET.myTowers.findIndex(t => t.id === ED.id); if (i < 0) return;
  const [t] = SET.myTowers.splice(i, 1); delete TOWERS['my' + t.id]; if (SET.tower === 'my' + t.id) SET.tower = 'random';
  saveSet(); towerOptions(); ED.id = null; edList(); edMsg(`Deleted "${t.name}". What's on screen is still here until you start a new one.`); edSave();
});
$('#edStyle').innerHTML = Object.keys(STYLES).map(k => `<option value="${k}">${k[0].toUpperCase() + k.slice(1)}</option>`).join('');
const myTowerDef = () => { // sent to online players, who may not have the tower (yours, or a gallery one)
  const g = S.towerKey && S.towerKey[0] === 'g' && SET.galTowers.find(t => 'g' + t.gid === S.towerKey);
  if (g) return { gid: g.gid, name: g.name, by: g.by, style: g.style, ops: g.ops };
  return SET.myTowers.find(t => 'my' + t.id === S.towerKey) || null;
};
// ---- share codes: a whole tower as one line of text, "CT1." + base64url ----
// bytes: version, style, name length, name (UTF-8), then 2 bytes per piece: i(5) k(3) tool(2) kind(2) turned(1)
const ED_TOOL_KEYS = Object.keys(ED_TOOLS), ED_KIND_KEYS = ED_KINDS.map(k => k[0]), ED_STYLE_KEYS = Object.keys(STYLES);
function towerCode(t) {
  const name = new TextEncoder().encode((t.name || '').slice(0, 24)).slice(0, 60), ops = t.ops.slice(0, ED_MAXP);
  const b = new Uint8Array(3 + name.length + ops.length * 2);
  b[0] = 1; b[1] = Math.max(0, ED_STYLE_KEYS.indexOf(t.style)); b[2] = name.length; b.set(name, 3);
  ops.forEach(([i, k, tool, kind, r], n) => { const v = (i & 31) << 11 | (k & 7) << 8 | (ED_TOOL_KEYS.indexOf(tool) & 3) << 6 | (Math.max(0, ED_KIND_KEYS.indexOf(kind)) & 3) << 4 | (r ? 1 : 0) << 3; b[3 + name.length + n * 2] = v >> 8; b[4 + name.length + n * 2] = v & 255; });
  let s = ''; for (const x of b) s += String.fromCharCode(x);
  return 'CT1.' + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function readTowerCode(code) {
  const m = String(code || '').trim().match(/^CT1\.([A-Za-z0-9_-]+)$/); if (!m) return null;
  let s; try { s = atob(m[1].replace(/-/g, '+').replace(/_/g, '/')); } catch (_) { return null; }
  const b = Uint8Array.from(s, c => c.charCodeAt(0)); if (b[0] !== 1 || b.length < 3) return null;
  const nl = b[2], name = new TextDecoder().decode(b.slice(3, 3 + nl)), ops = [];
  for (let o = 3 + nl; o + 1 < b.length && ops.length < ED_MAXP; o += 2) {
    const v = b[o] << 8 | b[o + 1], i = v >> 11, k = v >> 8 & 7, tool = ED_TOOL_KEYS[v >> 6 & 3], kind = ED_KIND_KEYS[v >> 4 & 3] || 'stone';
    if (i < ED_W && k < ED_D && tool) ops.push([i, k, tool, kind, v >> 3 & 1]);
  }
  return { name: name.slice(0, 24), style: ED_STYLE_KEYS[b[1]] || 'sand', ops };
}
function edLoadDef(t, from) {
  edKeep(); Object.assign(ED, { ops: t.ops.slice(), name: t.name, style: t.style, id: null });
  $('#edName').value = t.name; $('#edStyle').value = t.style; edList(); edRebuild();
  edMsg(`Loaded "${t.name || 'a tower'}"${from ? ' ' + from : ''}. Save it to keep it.`);
}
$('#edCopy').addEventListener('click', async () => {
  if (!ED.ops.length) return edMsg('Build something first.');
  const code = towerCode({ name: $('#edName').value.trim() || 'My tower', style: ED.style, ops: ED.ops });
  $('#edCodeIn').value = code; $('#edCodeRow').classList.remove('hidden');
  try { await navigator.clipboard.writeText(code); edMsg('Share code copied. Anyone can paste it into Load a code.'); } catch (_) { $('#edCodeIn').select(); edMsg('Here is the share code: copy it from the box.'); }
});
$('#edPaste').addEventListener('click', () => { $('#edCodeRow').classList.remove('hidden'); $('#edCodeIn').value = ''; $('#edCodeIn').focus(); });
$('#edCodeGo').addEventListener('click', () => { const t = readTowerCode($('#edCodeIn').value); if (!t) return edMsg('That doesn\'t look like a tower code (they start with CT1.).'); edLoadDef(t, 'from the code'); $('#edCodeRow').classList.add('hidden'); });
$('#edCodeIn').addEventListener('keydown', e => { if (e.key === 'Enter') $('#edCodeGo').click(); e.stopPropagation(); });
// ---- the online gallery (on the room-code server) ----
async function edGallery() {
  const box = $('#edGal'); box.classList.remove('hidden'); box.innerHTML = '<p class="note">Loading towers…</p>';
  try {
    const list = await fetchGallery(); if (!list) throw new Error('offline');
    box.innerHTML = list.length ? list.map((t, n) => `<div class="galrow"><span><b>${esc(t.name)}</b><small>by ${esc(t.by)} · ${t.pieces} pieces${t.plays ? ` · ${t.plays} play${t.plays === 1 ? '' : 's'}` : ''}</small></span><button class="btn alt" data-n="${n}">Load</button></div>`).join('') : '<p class="note">No towers shared yet. Be the first: build one and press Share online.</p>';
    box.querySelectorAll('button[data-n]').forEach(b => b.onclick = () => { const t = readTowerCode(list[+b.dataset.n].code); if (t) { edLoadDef(t, 'from the gallery'); box.classList.add('hidden'); } });
  } catch (_) { box.innerHTML = '<p class="note">Couldn\'t reach the tower gallery. Check your internet connection.</p>'; }
}
$('#edGalBtn').addEventListener('click', () => $('#edGal').classList.contains('hidden') ? edGallery() : $('#edGal').classList.add('hidden'));
$('#edPublish').addEventListener('click', async () => {
  if (!playable(ED.ops)) return edMsg('Put pieces on at least 5 columns first.');
  const name = $('#edName').value.trim() || 'My tower', code = towerCode({ name, style: ED.style, ops: ED.ops });
  edMsg('Sharing…');
  try {
    const r = await serverApi('/api/towers', { name, by: myName('Someone'), pieces: ED.ops.length, code });
    edMsg(r.error ? r.error : `"${name}" is in the online gallery. Anyone can load it from Gallery.`);
  } catch (_) { edMsg('Couldn\'t reach the tower gallery. Check your internet connection.'); }
});

SET.galTowers.forEach(registerGalTower); towerOptions(); setTimeout(fetchGallery, 1500); // refresh the gallery list in the background
// ---------- rules: Classic, King of the hill, Floor is lava ----------
// Picked in Settings (SET.rules) and used in every mode except the tutorial. Online, the host's rules apply.
//  hill: a glowing ring sits on the tower top and moves every 15 s. Standing in it earns hill seconds;
//        when the time is up the most hill seconds wins. Anyone knocked off is catapulted back in after 5 s.
//  lava: after a few seconds lava fills the island and keeps rising; touching it knocks you out.
const RULES = { classic: 'Classic', hill: 'King of the hill', lava: 'Floor is lava', mixed: 'Mixed (changes each round)' };
const RESPAWN = 5; // King of the hill: seconds before a knocked-out player is catapulted back
const rules = () => S.mode === 'tutorial' ? 'classic' : (S.mode === 'online' && netClient() ? S.netRules : SET.rules === 'mixed' ? S.mixRule : SET.rules) || 'classic';
// Mixed: each round takes the next rule in a shuffled cycle, so all three come up
const MIX = ['classic', 'hill', 'lava']; let mixBag = [];
function pickMixRule() {
  if (!mixBag.length) { mixBag = MIX.slice().sort(() => Math.random() - .5); if (mixBag[0] === S.mixRule) mixBag.push(mixBag.shift()); }
  S.mixRule = mixBag.shift();
}
const hillM = new THREE.MeshBasicMaterial({ color: 0x7dff6a, transparent: true, opacity: .28, side: THREE.DoubleSide, depthWrite: false });
const hill = new THREE.Group();
hill.add(new THREE.Mesh(new THREE.TorusGeometry(1.5, .1, 8, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x7dff6a })));
{ const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 6, 32, 1, true), hillM); beam.position.y = 3; hill.add(beam); }
hill.visible = false; scene.add(hill);
const lavaTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#c2280f'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 90; i++) { g.fillStyle = ['#ff7a1a', '#ffb02e', '#8f1a08', '#ff4d1a'][i % 4]; g.globalAlpha = .55; g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 6 + Math.random() * 26, 4 + Math.random() * 14, Math.random() * 3, 0, 7); g.fill(); }
  g.globalAlpha = 1;
});
lavaTex.wrapS = lavaTex.wrapT = THREE.RepeatWrapping; lavaTex.repeat.set(4, 3);
const lava = new THREE.Mesh(new THREE.BoxGeometry(HEAD.x * 2 + 1, 1, HEAD.z1 - HEAD.z0 + 1), new THREE.MeshStandardMaterial({ map: lavaTex, emissive: '#ff5a1a', emissiveMap: lavaTex, emissiveIntensity: 1.1, roughness: .6 }));
lava.visible = false; scene.add(lava);
function placeLava(y) { const bot = SEA; lava.scale.y = Math.max(.01, y - bot); lava.position.set(0, (y + bot) / 2, (HEAD.z0 + HEAD.z1) / 2); }
function moveHill() {
  // an open top near the highest level, not the same spot again
  const free = b => !blocks.some(o => o !== b && Math.abs(o.body.position.x - b.body.position.x) < .7 && Math.abs(o.body.position.z - b.body.position.z) < .7 && o.body.position.y > b.body.position.y + .2);
  const c = blocks.filter(b => Math.abs(b.body.position.x) < 11 && b.body.position.z > -2 && upY(b.body.quaternion) > .9 && b.body.position.y + b.hy > S.curTop - 1.4 && b !== S.hillB && (!S.hill || Math.hypot(b.body.position.x - S.hill.x, b.body.position.z - S.hill.z) > 3) && free(b));
  const b = c[Math.floor(Math.random() * c.length)]; if (!b) return;
  S.hillB = b; S.hill = { x: b.body.position.x, y: b.body.position.y + b.hy, z: b.body.position.z }; S.hillT = 15;
  if (S.state === 'play') { feed('The hill moved!'); sfx.beep(false); }
}
function startRules() {
  if (SET.rules === 'mixed' && !netClient()) { pickMixRule(); if (S.mode !== 'tutorial') feed(`This round: ${RULES[S.mixRule]}`); }
  S.hill = null; S.lavaY = null; hill.visible = false; lava.visible = false;
  for (const p of S.survivors) p.hillT = 0; S.hillB = null;
  if (rules() === 'hill') { S.curTop = S.towerTop; moveHill(); }
  if (rules() === 'lava') { S.lavaY = -1.5; lava.visible = true; placeLava(S.lavaY); }
}
function tickRules(dt) {
  const r = rules();
  if (r === 'hill' && S.hill) {
    // the ring rides its block; when that block is knocked away or drops, the hill moves on
    const hb = S.hillB, gone = !hb || !blocks.includes(hb) || upY(hb.body.quaternion) < .8 || hb.body.position.y + hb.hy < S.curTop - 2.6;
    if ((S.hillT -= dt) <= 0 || gone) moveHill();
    const h = S.hill; if (S.hillB && blocks.includes(S.hillB)) { const q = S.hillB.body.position; h.x = q.x; h.y = q.y + S.hillB.hy; h.z = q.z; }
    if (S.state === 'play' && S.time > 4) for (const p of S.survivors) if (!p.alive && S.clock - (p.outAt || 0) > RESPAWN) respawn(p);
    for (const p of S.survivors) if (p.alive && !p.flying && Math.hypot(p.body.position.x - h.x, p.body.position.z - h.z) < 1.5 && Math.abs(p.body.position.y - .45 - h.y) < 1.2) p.hillT = (p.hillT || 0) + dt;
  }
  if (r === 'lava' && S.lavaY != null && S.state === 'play') {
    const el = SET.roundTime - S.time, rise = el < 6 ? 0 : (S.towerTop * .55 + 1.5) / Math.max(10, SET.roundTime - 6);
    S.lavaY += rise * dt; S.floorY = Math.max(CFG.outY, S.lavaY - .2);
  }
}
function syncRules(t) {
  const r = rules();
  hill.visible = r === 'hill' && !!S.hill && S.state !== 'menu' && S.state !== 'edit';
  if (hill.visible) { hill.position.set(S.hill.x, S.hill.y + .05, S.hill.z); hill.rotation.y = t; hillM.opacity = .22 + Math.sin(t * 4) * .08; }
  lava.visible = r === 'lava' && S.lavaY != null && S.state !== 'menu' && S.state !== 'edit';
  if (lava.visible) { placeLava(S.lavaY); lavaTex.offset.set(t * .02, t * .013); }
}
// King of the hill: the most hill seconds wins; ties go to someone still standing
function hillWinner() {
  if (rules() !== 'hill') return undefined;
  const best = S.survivors.filter(p => (p.hillT || 0) >= 1).sort((a, b) => (b.hillT - a.hillT) || (b.alive - a.alive))[0];
  return best || null;
}
// King of the hill: nobody is out for good, so the round only ends when the time runs out
function hillChase() { return rules() === 'hill' && S.state === 'play'; }
// back into the round by catapult, onto one of the highest spots
function respawn(p) {
  const t = randomTop();
  p.alive = true; p.hitGround = false; p.mesh.rotation.set(0, 0, 0); p.mesh.visible = true; p.pw = {}; p.item = null; p.shieldT = 0;
  if (!p.body.world) world.addBody(p.body);
  p.body.position.set(CATA_REL.x, CATA_REL.y + .6, CATA_REL.z); p.body.velocity.set(0, 0, 0); p.body.angularVelocity.set(0, 0, 0); p.body.aabbNeedsUpdate = true; p.body.linearDamping = .01;
  lobVel(p.body, { x: t.x, y: t.y + 1.1, z: t.z }, 3.1); p.flyTo = t; p.flying = true; p.flyT = 0; p.face = 0;
  swingCatapult(); sfx.launch(1); feed(`${tag(p)} is catapulted back in!`); if (p.local) flash('Back in!', 900, true);
}
// bots: walk to the hill, and keep clear of rising lava
function rulesScore(x, y, z) {
  let s = 0;
  if (S.hill && rules() === 'hill') { const d = Math.hypot(x - S.hill.x, z - S.hill.z); s -= d * 1.1 - (d < 1.3 && Math.abs(y - S.hill.y) < .8 ? 4 : 0); }
  if (S.lavaY != null && rules() === 'lava' && y < S.lavaY + 2) s -= 6;
  return s;
}
const rulesLine = () => rules() === 'hill' ? ' · King of the hill' : rules() === 'lava' ? ' · Floor is lava' : SET.rules === 'mixed' && S.mode !== 'tutorial' ? ' · Classic' : '';
// ---------- replay: the moment the round was decided, again in slow motion ----------
// While a round is played the meshes' poses are recorded 30 times a second (the last 5 s are kept).
// When the round ends on a knockout, the last 4.5 s play back at 40% speed around the player who fell,
// then the results come up. Enter, Space, a click or gamepad A skips it. Settings can turn it off.
const REC = { frames: [], last: 0 };
const REC_HZ = 30, REC_KEEP = 150;
function recReset() { REC.frames.length = 0; REC.last = -1; S.lastOut = null; }
function recFrame() {
  if (!SET.replay || S.mode === 'tutorial' || S.state !== 'play' || S.clock - REC.last < 1 / REC_HZ) return;
  REC.last = S.clock;
  const refs = [];
  for (const p of S.survivors) refs.push(p.mesh);
  for (const bl of blocks) refs.push(bl.mesh);
  for (const q of projs) for (const r of q.parts) refs.push(r.mesh);
  const d = new Float32Array(refs.length * 8);
  refs.forEach((m, i) => { const o = i * 8; d[o] = m.position.x; d[o + 1] = m.position.y; d[o + 2] = m.position.z; d[o + 3] = m.quaternion.x; d[o + 4] = m.quaternion.y; d[o + 5] = m.quaternion.z; d[o + 6] = m.quaternion.w; d[o + 7] = m.visible ? 1 : 0; });
  REC.frames.push({ refs, d });
  if (REC.frames.length > REC_KEEP) REC.frames.shift();
}
function playReplay(focus) {
  if (!SET.replay || S.mode === 'tutorial' || REC.frames.length < 20 || !focus) return false;
  const f = REC.frames.slice(-135), all = new Set(); for (const fr of f) for (const m of fr.refs) all.add(m);
  S.replay = { f, t: 0, focus: focus.mesh, all, yaw: camYaw + .6 };
  releaseMouse(); $('#replay').classList.remove('hidden'); $('#timer').style.visibility = $('#hint').style.visibility = $('#launchp').style.visibility = $('#split').style.visibility = 'hidden';
  return true;
}
function tickReplay(dt) {
  const R = S.replay; R.t += dt * .4;
  const n = Math.min(R.f.length - 1, Math.floor(R.t * REC_HZ)), fr = R.f[n];
  const seen = new Set();
  fr.refs.forEach((m, i) => { const o = i * 8, d = fr.d; m.position.set(d[o], d[o + 1], d[o + 2]); m.quaternion.set(d[o + 3], d[o + 4], d[o + 5], d[o + 6]); m.visible = d[o + 7] > 0; seen.add(m); });
  for (const m of R.all) if (!seen.has(m)) m.visible = false; // not in the scene at this moment (a shot not fired yet)
  // circle slowly around the player who went out, looking at them
  const fp = R.focus.position; R.yaw += dt * .35;
  camA.position.set(fp.x + Math.sin(R.yaw) * 8, Math.max(fp.y, SEA + 2) + 3.5, fp.z + Math.cos(R.yaw) * 8); camA.lookAt(fp.x, fp.y + .6, fp.z);
  const skip = tapped.has('Enter') || tapped.has('Space') || tapped.has('Escape') || mouse.tap.size || anyPadTap(0);
  if (skip || n >= R.f.length - 1 && R.t * REC_HZ > R.f.length + 12) endReplay();
}
function endReplay() {
  const R = S.replay; S.replay = null; $('#replay').classList.add('hidden'); $('#timer').style.visibility = $('#hint').style.visibility = $('#launchp').style.visibility = $('#split').style.visibility = '';
  for (const m of R.all) m.visible = true;
  for (const p of S.survivors) p.mesh.visible = !!p.body.world || p.alive; // fallen players who sank stay hidden
  for (const q of projs) for (const r of q.parts) r.mesh.visible = true;
  S.endT = Math.min(S.endT, .4); NET.endT = Math.min(NET.endT, .4);
}
// ---------- main loop ----------
world.addEventListener('postStep', () => {
  for (const p of S.survivors) p._g = false;
  for (const c of world.contacts) {
    const a = byBody.get(c.bi.id), b = byBody.get(c.bj.id);
    if (a) { if (c.ni.y < -.5) a._g = true; if (groundSet.has(c.bj)) a.hitGround = true; }
    if (b) { if (c.ni.y > .5) b._g = true; if (groundSet.has(c.bi)) b.hitGround = true; }
  }
  for (const p of S.survivors) p.grounded = p._g;
});
function update(dt) {
  S.clock += dt;
  if (S.state === 'edit') { tickEditor(dt); return; }
  if (S.state === 'menu') {
    if ((tapped.has('Escape') || anyPadTap(1)) && !$('#settings').classList.contains('hidden')) closeSettings();
    world.step(1 / 60, dt, 3); return;
  }
  if (tapped.has('Escape') || anyPadTap(9)) {
    if (!$('#settings').classList.contains('hidden')) closeSettings();
    else if (S.mode === 'online') setPaused($('#pause').classList.contains('hidden'));
    else if (S.state === 'end') { toMenu(); return; }
    else setPaused(!S.paused);
  }
  if (S.paused) return;
  if (S.state === 'end') {
    if ((S.endT -= dt) <= 0 && $('#end').classList.contains('hidden')) { $('#end').classList.remove('hidden'); $('#nextBtn').focus({ preventScroll: true }); }
    if (S.endT <= 0 && tapped.has('Enter') && $('#pause').classList.contains('hidden') && !document.activeElement?.closest?.('#end button')) { nextRound(); return; }
  }
  if (tapped.has('KeyR') && S.state !== 'end' && S.mode !== 'online' && S.mode !== 'tutorial') { S.round--; startRound(); return; }
  if (S.state === 'countdown') {
    const before = Math.ceil(S.cdT); S.cdT -= dt; const now = Math.ceil(S.cdT);
    if (now !== before) { flash(now > 0 ? String(now) : 'Go!'); sfx.beep(now <= 0); }
    if (S.cdT <= 0) S.state = 'play';
  }
  // current height of what's left of the tower (blocks still near the pad)
  let ct = 0; for (const bl of blocks) { const p = bl.body.position; if (Math.abs(p.x) < 10 && p.z > -3 && p.z < 14 && p.y + bl.hy > ct) ct = p.y + bl.hy; }
  S.curTop = ct;
  if (S.state === 'play') {
    S.time -= dt;
    if (S.evAt > 0 && S.time <= S.evAt) { S.evAt = -1; const ks = Object.keys(EVENTS); startEvent(ks[Math.floor(Math.random() * ks.length)]); }
    if (S.ev) tickEvent(dt);
    if (S.mode === 'tutorial') tickTutorial(dt);
    tickStats(dt); tickRules(dt);
    if (S.time <= 10 && !S.warned) { S.warned = true; feed(rules() === 'hill' ? '10 seconds left. Most time on the hill wins!' : '10 seconds left. Highest one standing wins!'); }
    if (S.time <= 0) { endRound(true); return; }
    if (S.collapse) { S.floorY = Math.min(S.towerTop, S.floorY + dt * .3); dust.position.y = S.floorY - .45; }
    if (S.collapse && (S.colT -= dt) <= 0) {
      S.colT = .45; S.shake = .35;
      const cand = blocks.filter(b => b.body.position.y > 1.5);
      const b = cand[Math.floor(Math.random() * cand.length)];
      if (b) { burst(b.body.position, '#ff7a4d', 8, 4, 3, .8); puff(b.body.position, 2, 1.8, 0xff9a6a); if (Math.random() < .4) sfx.rumble(); b.body.wakeUp(); const a = rand(0, Math.PI * 2); b.body.applyImpulse(new CANNON.Vec3(Math.cos(a) * 16, 6, Math.sin(a) * 16), b.body.position); }
    }
  }
  const me = S.mode === 'survive' && S.survivors.find(p => p.kind !== 'bot');
  $('#spec').classList.toggle('hidden', !(me && !me.alive && S.state === 'play'));
  for (const p of S.survivors) if (p.alive && S.state !== 'end') controlSurvivor(p, dt);
  if (S.state !== 'end') { updateLaunchers(dt); tickItems(dt); }
  for (const q of projs.slice()) {
    q.t += dt; const b = q.parts[0].body;
    if (q.target && q.target.alive && !q.parts[0].kicked) { q.steerX = clamp(q.target.body.position.x / lipFan(), -3.4, 3.4); q.laneShift = q.steerX - q.steer0; } // bots follow their target's lane while still on the ramp // bot cars steer on the ramp toward the lip spot that reaches their target
    if (q.type === 2 && q.owner.kind === 'bot' && !q.parts[0].kicked) b.velocity.x += ((q.steerX - b.position.x) * 2 - b.velocity.x) * Math.min(1, 3 * dt);
    for (const r of q.parts) {
      const v = r.body.velocity, pos = r.body.position, z = pos.z;
      if (r.kicked || z < tz) continue;
      if (z < CFG.lip[0] - .4) {
        const sl = rampDY(z), inv = 1 / Math.hypot(1, sl), tY = sl * inv, tZ = inv; // unit tangent of the ramp surface
        const along = v.y * tY + v.z * tZ;
        if (q.type === 2) {
          // The ram car rides the surface until the jump: wheels down, nose along the ramp.
          // Free physics let it clip the ramp, flip onto its roof and wedge in the curve.
          const spd = Math.min(30, Math.max(along, 6) + 9 * dt), ang = Math.atan(sl);
          v.y = tY * spd; v.z = tZ * spd;
          pos.y = rampY(z) + .72 / Math.cos(ang); pos.x = clamp(pos.x, -3.4, 3.4);
          r.body.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -ang); r.body.angularVelocity.set(0, 0, 0);
          r.body.collisionResponse = false; // the script holds it on the surface; contact with the ramp only bled off speed
        } else {
          v.x += ((r.lane + (q.laneShift || 0) - pos.x) * 4 - v.x) * Math.min(1, 6 * dt); // boulders and crates roll in their lane: where they cross the lip decides where they go
        }
        if (q.type === 2) {} else if (along < 3) { v.y += tY * 14 * dt + 2 * dt; v.z += tZ * 14 * dt; } // nudge along (and slightly up) so nothing parks on the ramp
        else if (along < 30) v.scale(1 + 9 * dt / v.length(), v);
      }
      else { // the lip: a launch tuned so power picks the impact height on the tower
        r.kicked = true; r.body.collisionResponse = true;
        // Bot shots re-aim at the jump: hit the target's current height at their depth in the tower.
        // Human shots: power picks the height, scaled to how tall the tower is right now.
        const tg = q.target && q.target.alive ? q.target.body.position : null;
        const zHit = tg ? Math.max(CFG.towerZ + .6, tg.z) : CFG.towerZ;
        const h = tg ? Math.max(1.2, tg.y - .45 + q.aimOff + q.noise) : 1.6 + q.power * (Math.max(3, S.curTop) - 1);
        const t = (zHit - z) / CFG.kickV;
        // fan shots out so the narrow ramp can reach the whole width of a wide tower
        // sideways direction comes only from where the object crosses the lip (the lip fans shots out across the tower);
        // nothing changes it once it has left the ramp
        const xHit = pos.x * lipFan();
        v.x = (xHit - pos.x) / Math.max(.2, t);
        v.z = CFG.kickV; v.y = (h - pos.y - .5 * CFG.gravity * t * t) / t;
        if (q.type === 2) r.body.angularVelocity.set(rand(-.6, .6), rand(-.4, .4), rand(-.4, .4)); else r.body.angularVelocity.set(rand(-3, 3), rand(-2, 2), rand(-2, 2));
        thump(8);
        if (r === q.parts[0]) { sfx.kick(); burst(pos, '#ffd23f', 10, 4, 2, .6); puff(pos, 4, 1.2, 0xffe0a8); S.excite = Math.min(1.5, S.excite + .3); }
      }
    }
    // anything that comes to rest (after the jump, or stalled for long) is cleared away so the ramp and arena stay clear
    const sp = b.velocity.length();
    const wet = !!b.__wet;
    q.still = !wet && (q.parts[0].kicked || q.t > 5) && sp < .6 ? (q.still || 0) + dt : 0;
    if (q.still > 2.5) { puff(b.position, 6, 1.6); removeProj(q); continue; }
    if (q.type === 5 && q.parts[0].kicked) { // the bomb goes off on a hard hit, or after a few seconds in the air
      q.kt = (q.kt || 0) + dt; const drop = (q.ps || sp) - sp; q.ps = sp;
      if (drop > 5 || q.kt > 3.5 || wet) { explode(q); continue; }
    }
    if ((q.t > 14 && !wet) || q.t > 40 || b.position.y < SEA - 6) removeProj(q);
  }
  world.step(1 / 60, dt, 4); tickSupport(dt);
  seaU.uTime.value = S.clock;
  for (let i = blocks.length - 1; i >= 0; i--) { const b = blocks[i]; if (b.body.position.y < SEA - 6) { world.removeBody(b.body); scene.remove(b.mesh); freeMesh(b.mesh); blocks.splice(i, 1); } }
  for (const p of S.survivors) if (!p.alive && p.body.world && p.body.position.y < SEA - 4) { world.removeBody(p.body); p.mesh.visible = false; }
  for (const p of S.survivors) {
    if (p.alive && S.state !== 'end' && (p.hitGround || p.body.position.y < S.floorY || Math.abs(p.body.position.x) > 40)) {
      if (S.mode === 'tutorial') { reviveOnTop(p); p.body.velocity.set(0, 0, 0); }
      else if (p.pw.revive && S.state === 'play') { p.pw.revive = false; reviveOnTop(p); } else eliminate(p);
    }
  }
  const left = S.survivors.filter(p => p.alive);
  if (S.mode !== 'tutorial' && (S.state === 'play' || S.state === 'countdown') && left.length <= 1 && !hillChase()) endRound();
}
function syncMeshes(dt) {
  syncRules(S.clock);
  waveFlags(S.clock);
  for (const b of blocks) { b.mesh.position.copy(b.body.position); b.mesh.quaternion.copy(b.body.quaternion); }
  for (const q of projs) for (const r of q.parts) {
    r.mesh.position.copy(r.body.position); r.mesh.quaternion.copy(r.body.quaternion);
    const wh = r.mesh.userData.wheels; // spin the car's wheels with its forward speed
    if (wh) { const v = r.body.velocity, f = new THREE.Vector3(0, 0, 1).applyQuaternion(r.mesh.quaternion), w = (v.x * f.x + v.y * f.y + v.z * f.z) * dt / .42; for (const x of wh) x.rotation.x += w; }
  }
  for (const p of S.survivors) {
    p.mesh.position.copy(p.body.position);
    if (p.alive) { let d = p.face - p.mesh.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); p.mesh.rotation.y += d * Math.min(1, dt * 12); }
    p.mesh.scale.lerp(new THREE.Vector3(1, 1, 1), Math.min(1, dt * 8));
    const ud = p.mesh.userData;
    if (!ud.rig) { const o = n => p.mesh.getObjectByName(n); ud.rig = o('rig'); ud.mk = o('marker'); }
    // walk cycle, bob, and squash and stretch on jumps and landings
    const v = p.body.velocity, hv = p.alive ? Math.hypot(v.x, v.z) : 0, amt = Math.min(1, hv / 3);
    ud.walk += hv * dt * 2.4; const sw = Math.sin(ud.walk) * amt;
    poseLimbs(p, dt, sw, amt);
    ud.rig.position.y = .28 + Math.abs(Math.sin(ud.walk)) * .06 * amt;
    if (p.grounded && !ud.wasG && ud.airT > .25) ud.rig.scale.set(1.18, .8, 1.18);
    ud.airT = p.grounded ? 0 : (ud.airT || 0) + dt; ud.wasG = p.grounded;
    const tgt = !p.grounded && p.alive ? (v.y > 0 ? [.9, 1.14, .9] : [1.04, .96, 1.04]) : [1, 1, 1];
    ud.rig.scale.lerp(new THREE.Vector3(...tgt), Math.min(1, dt * 10));
    if (ud.mk) { ud.mk.visible = p.alive; ud.mk.position.y = 2.25 + Math.sin(S.clock * 4) * .1; }
    faceAnim(p, dt, !p.grounded && p.alive && ud.airT > .2, p.shoveCd > .8);
    if (ud.gl) { ud.gl.visible = !!((p.pw.revive || p.shieldT > 0) && p.alive); ud.gl.material.color.set(p.shieldT > 0 ? 0x7fe0ff : 0x9ff3ff); ud.gl.material.opacity = (p.shieldT > 0 ? .3 : .14) + Math.sin(S.clock * 5) * .05; }
    if (p.gliding || ud.wing) wingFor(p).visible = !!p.gliding;
  }
  for (const L of S.launchers) { faceAnim(L, dt, L.charging && L.power > .7, false); poseLimbs(L, dt); }
  // crown on the match leader (a clear lead only)
  const all = [...S.survivors, ...S.launchers].sort((a, b) => b.score - a.score);
  for (const p of all) { const c = p.mesh.userData.cr || (p.mesh.userData.cr = p.mesh.getObjectByName('crown')); c.visible = p === all[0] && p.score > 0 && (!all[1] || p.score > all[1].score); }
  S.excite = Math.max(0, S.excite - dt * .6); updateCrowd(S.clock, S.excite);
  for (const L of S.launchers) { L.mesh.position.y = ty + .45; L.mesh.position.x += ((L.kind === 'bot' ? -4 + S.launchers.indexOf(L) * 8 : L.aimX) - L.mesh.position.x) * Math.min(1, dt * 6); L.mesh.rotation.y = 0; }
  animCatapult(dt); syncAimMarkers(); updateAimPreview();
  for (const pk of pickups) { pk.mesh.position.set(pk.pos.x, pk.pos.y + Math.sin(S.clock * 3 + pk.id) * .12, pk.pos.z); pk.mesh.children[0].rotation.y += dt * 2; pk.mesh.children[0].rotation.x += dt * .7; }
}
// arms and legs: walking swing, arms out in the air, both arms forward for a shove, a leg out for a kick,
// arms up while a launcher charges, sprawled when knocked out. Joints ease toward the pose.
function poseLimbs(p, dt, sw = 0, amt = 0) {
  const ud = p.mesh.userData;
  if (!ud.limbs) { const o = n => p.mesh.getObjectByName(n); ud.limbs = { sh: [o('shL'), o('shR')], el: [o('elL'), o('elR')], hip: [o('hipL'), o('hipR')], kn: [o('knL'), o('knR')] }; }
  if (p.kickT > 0) p.kickT -= dt;
  const L = ud.limbs, k = Math.min(1, dt * 16), surv = p.role === 'Survivor', out = surv && !p.alive;
  const air = surv && p.alive && !p.grounded && (ud.airT || 0) > .15, shove = surv && p.shoveCd > .75, kick = (p.kickT || 0) > 0;
  const kc = kick ? Math.sin(Math.min(1, 1 - p.kickT / .4) * Math.PI) : 0; // 0 -> 1 -> 0 over the kick
  const charge = !surv && p.charging;
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1, ph = i ? -1 : 1;
    let sx = ph * sw * .7, sz = s * .25, ex = -.25, hx = -ph * sw * .65, kx = Math.max(0, ph * sw) * .9;
    if (air) { sx = -.4; sz = s * 1.15; ex = -.6; hx = -.5 * (i ? 1 : .6); kx = 1.1; }
    if (shove) { sx = -1.45; sz = s * .1; ex = -.1; }
    if (charge) { sx = -2.6; sz = s * .35; ex = -.4; }
    if (kick) { if (i) { hx = -1.5 * kc; kx = .2 * (1 - kc); } else { hx = .25 * kc; kx = .3 * kc; } sx = .5 * kc * ph; sz = s * (.25 + .7 * kc); }
    if (out) { sx = -.3; sz = s * 1.4; ex = 0; hx = -.3; kx = .2; }
    L.sh[i].rotation.x += (sx - L.sh[i].rotation.x) * k; L.sh[i].rotation.z += (sz - L.sh[i].rotation.z) * k; L.el[i].rotation.x += (ex - L.el[i].rotation.x) * k;
    L.hip[i].rotation.x += (hx - L.hip[i].rotation.x) * k; L.kn[i].rotation.x += (kx - L.kn[i].rotation.x) * k;
  }
}
const tmpV = new THREE.Vector3(), lookV = new THREE.Vector3();
// blinking, eyebrows and mouth: worried "oh" in the air, a scowl when shoving, eyes shut when knocked out
function faceAnim(p, dt, scared, angry) {
  const ud = p.mesh.userData;
  if (!ud.eyes) { const o = n => p.mesh.getObjectByName(n); ud.eyes = [o('eyeL'), o('eyeR')]; ud.brows = [o('browL'), o('browR')]; ud.sm = o('smile'); ud.oh = o('oh'); ud.gl = o('glow'); }
  ud.blink -= dt; if (ud.blink < -.12) ud.blink = rand(1.5, 4.5);
  const out = p.role === 'Survivor' && !p.alive, ey = out ? .12 : ud.blink < 0 ? .1 : 1;
  for (const e of ud.eyes) e.scale.y += (ey - e.scale.y) * Math.min(1, dt * 25);
  const lift = scared ? .05 : angry ? -.03 : 0, tilt = scared ? .35 : angry ? -.45 : -.12;
  ud.brows.forEach((b, i) => { const s = i ? 1 : -1; b.position.y += (.9 + lift - b.position.y) * Math.min(1, dt * 12); b.rotation.z += (s * tilt - b.rotation.z) * Math.min(1, dt * 12); });
  ud.sm.visible = !(scared || out); ud.oh.visible = scared || out;
}
// keep the tower camera out of walls: if blocks stand between the player and the camera, pull it in front of them
const camRay = new THREE.Raycaster(), camHead = new THREE.Vector3(), camDir = new THREE.Vector3();
function camBlock(p, want) {
  camHead.set(p.x, p.y + 1, p.z);
  const near = []; for (const bl of blocks) { const q = bl.mesh.position; if (Math.abs(q.x - p.x) < 13 && Math.abs(q.z - p.z) < 13) near.push(bl.mesh); }
  const hitAt = w => { camDir.subVectors(w, camHead); const full = camDir.length(); camDir.divideScalar(full); camRay.set(camHead, camDir); camRay.far = full; const h = camRay.intersectObjects(near, false)[0]; return h ? h.distance : null; };
  // first try looking down from higher up (walls around you), then pull the camera in
  const base = want.clone();
  for (const up of [0, 3.5, 7]) { want.copy(base); want.y += up; if (hitAt(want) == null) return; }
  want.set(p.x + Math.sin(camYaw) * 2.5, p.y + 10, p.z + Math.cos(camYaw) * 2.5); if (hitAt(want) == null) return; // in a pit: look down from above
  want.copy(base); want.y += 7; const d = hitAt(want);
  if (d != null) want.copy(camHead).addScaledVector(camDir, Math.max(1.5, d - .5));
}
function moveCam(cam, pos, look, dt, rate = 5) { cam.position.lerp(pos, Math.min(1, dt * rate)); cam.userData.look = (cam.userData.look || look.clone()).lerp(look, Math.min(1, dt * rate)); cam.lookAt(cam.userData.look); }
function updateCams(dt) {
  if (S.freeCam) return; // debug: a test is placing the camera
  const shake = () => (Math.random() - .5) * S.shake;
  S.shake = Math.max(0, S.shake - dt * 1.2);
  const h = S.survivors.find(p => p.local);
  if (h && h.alive && S.state !== 'menu') {
    const p = h.body.position;
    tmpV.set(p.x + Math.sin(camYaw) * 9, p.y + 5.5, p.z + Math.cos(camYaw) * 9);
    lookV.set(p.x - Math.sin(camYaw) * 5, p.y + .3, p.z - Math.cos(camYaw) * 5);
    camBlock(p, tmpV);
    moveCam(camA, tmpV, lookV, dt, 6);
  } else {
    const a = S.clock * .12 + .6;
    moveCam(camA, tmpV.set(Math.sin(a) * 28, 16 + S.towerTop * .3, TOWER_C.z + Math.cos(a) * 28), lookV.set(0, TOWER_C.y, TOWER_C.z - 4), dt, 2);
  }
  camA.position.x += shake(); camA.position.y += shake();
  const L = S.launchers.find(l => l.local);
  if (L && L.active && L.active.t < 5) {
    const b = L.active.parts[0].body.position;
    moveCam(camB, tmpV.set(b.x * .7, b.y + 4.5, b.z - 9), lookV.set(b.x * .5, b.y, b.z + 8), dt, 5);
  } else moveCam(camB, tmpV.set((L ? L.aimX : 0) * .6, 22, -35), lookV.set(0, Math.max(4, S.towerTop * .4), 2), dt, 3);
  camB.position.x += shake(); camB.position.y += shake();
}
function render() {
  const W = innerWidth, H = innerHeight;
  if (S.mode === 'versus' && S.state !== 'menu' && !S.replay) { // a replay fills the screen with its own camera
    renderer.setScissorTest(true);
    for (const [cam, x] of [[camA, 0], [camB, W / 2]]) { cam.aspect = (W / 2) / H; cam.updateProjectionMatrix(); renderer.setViewport(x, 0, W / 2, H); renderer.setScissor(x, 0, W / 2, H); renderer.render(scene, cam); }
  } else {
    renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H);
    const cam = (S.mode === 'launch' || S.mode === 'online' || S.mode === 'tutorial') && mouseRole() === 'ramp' && S.state !== 'menu' && !S.replay ? camB : camA;
    cam.aspect = W / H; cam.updateProjectionMatrix(); renderer.render(scene, cam);
  }
}
function resize() { renderer.setSize(innerWidth, innerHeight, false); }
addEventListener('resize', resize); applyQuality();
$('#fps').classList.toggle('hidden', !SET.fps);
buildTower(); keepAll(scene); // everything built so far is the permanent world
let last = performance.now();
let fpsN = 0, fpsT = 0;
function frame(now) {
  const raw = (now - last) / 1000, dt = Math.min(1 / 30, raw); last = now;
  pollPads(); padMenus(dt);
  if (S.replay) tickReplay(dt);
  else if (netClient()) clientUpdate(dt); else update(dt);
  if (netHost()) netHostTick(raw);
  tapped.clear(); mouse.tap.clear(); mouse.wheel = 0;
  // spectating after you fall: hold Enter / A to fast-forward the rest of the round
  const me = S.mode === 'survive' && S.survivors.find(p => p.kind !== 'bot');
  if (me && !me.alive && S.state === 'play' && !S.paused && (keys.has('Enter') || anyPadHeld(0))) { update(dt); update(dt); }
  if (!S.paused && !S.replay) { syncMeshes(dt); updateParts(dt); recFrame(); }
  if (!S.replay) updateCams(S.paused ? 0 : dt);
  if (S.state !== 'menu' && S.state !== 'edit') hud();
  if (SET.fps && (fpsN++, fpsT += raw) > .5) { $('#fps').textContent = Math.round(fpsN / fpsT) + ' fps'; fpsN = 0; fpsT = 0; }
  render(); requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__game = { renderer, scene, NET, S, REC, rules, endRound, ED, openEditor, toMenu, statsHtml, kickOut, startEvent, spawnPickup, pickups, giveItem, useHook, tutStep, TUT, openCustom, cataShot, flingSelf, mouseRole, get blocks() { return blocks; }, projs, world, setupMatch, launch, CFG, update, removeProj, buildTowerFor: k => buildTower(k), SETref: SET, CANNON, camA, prevRing };
}
