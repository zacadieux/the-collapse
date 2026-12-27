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

