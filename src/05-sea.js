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

