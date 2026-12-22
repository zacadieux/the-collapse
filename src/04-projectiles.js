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
