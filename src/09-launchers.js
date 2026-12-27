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

