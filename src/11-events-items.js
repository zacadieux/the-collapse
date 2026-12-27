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

