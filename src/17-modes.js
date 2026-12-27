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
