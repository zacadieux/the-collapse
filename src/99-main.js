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
