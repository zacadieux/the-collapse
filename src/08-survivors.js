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

