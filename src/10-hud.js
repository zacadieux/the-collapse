// ---------- HUD ----------
function hud() {
  const t = Math.max(0, Math.ceil(S.time)), el = $('#timer');
  if (S.mode === 'tutorial') el.innerHTML = 'Tutorial<small>practice: nobody is out</small>'; else el.innerHTML = (S.collapse ? 'COLLAPSE' : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`) + `<small>Round ${S.round} · ${S.survivors.filter(p => p.alive).length} standing${rulesLine()}</small>`;
  el.classList.toggle('danger', S.collapse || t <= 10);
  const row = p => `<div class="row ${p.role === 'Survivor' && !p.alive ? 'out' : ''}"><span class="dot" style="background:${p.color}"></span><span class="nm">${p.name}${Object.keys(p.pw).filter(k => p.pw[k] && PW[k]).map(k => `<span class="pwt" title="${PW[k].name}">${PW[k].tag}</span>`).join('')}</span>${p.stars ? `<span class="st">★${p.stars}</span>` : ''}${rules() === 'hill' && p.role === 'Survivor' ? `<span class="st hl">${Math.floor(p.hillT || 0)}s</span>` : ''}<span class="sc">${(p.from || p).score}</span></div>`;
  $('#roster').innerHTML = `<h3>On the tower</h3>${S.survivors.map(row).join('')}<h3 style="margin-top:8px">On the ramp</h3>${S.launchers.filter(L => !L.flung).map(row).join('')}`;
  const me = S.survivors.find(p => p.local && p.alive);
  const it = me && (me.shieldT > 0 ? `<b style="color:${ITEMS.shield.col}">Shield</b>${Math.ceil(me.shieldT)} s left` : me.item === 'hook' ? `<b style="color:${ITEMS.hook.col}">Grappling hook</b>Press <kbd>X</kbd> (gamepad <kbd>Y</kbd>) to pull yourself up` : me.item === 'glider' ? `<b style="color:${ITEMS.glider.col}">Glider</b>Hold jump while falling · ${Math.ceil(me.glideT)} s of glide` : '');
  $('#itemp').classList.toggle('hidden', !it || S.mode === 'versus'); if (it && $('#itemp').innerHTML !== it) $('#itemp').innerHTML = it;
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

