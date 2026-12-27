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
