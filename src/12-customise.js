// ---------- character customisation ----------
const HAT_CHOICES = [['hat', 'Party hat'], ['cap', 'Cap'], ['beanie', 'Beanie'], ['phones', 'Headphones'], ['bow', 'Bow'], ['antenna', 'Antenna'], ['tuft', 'Tuft'], ['shades', 'Shades'], ['crown', 'Paper crown'], ['none', 'Nothing'], ['tophat', 'Top hat'], ['chef', 'Chef hat'], ['viking', 'Viking helmet'], ['wizard', 'Wizard hat'], ['halo', 'Halo']];
SET.me = Object.assign({ name: '', color: COLORS[0], hat: 'hat' }, SET.me || {});
if (!ALL_COLORS.includes(SET.me.color)) SET.me.color = COLORS[0];
const myName = fallback => (SET.me.name || '').trim() || fallback;
let preview = null;
function openCustom() {
  $('#menu').classList.add('hidden'); $('#custom').classList.remove('hidden');
  $('#cName').value = SET.me.name || '';
  renderCustom();
  S.freeCam = true; showPreview(); setTimeout(() => $('#cName').focus(), 0);
}
// colours and hats with a price are locked until you buy them with banked stars
function renderCustom() {
  const lock = k => !owns(k) ? `<span class="price">★ ${UNLOCKS[k].cost}</span>` : '';
  $('#cBank').innerHTML = `★ ${SET.me.bank} in your star bank`;
  $('#cColors').innerHTML = ALL_COLORS.map(c => `<button class="sw ${c === SET.me.color ? 'on' : ''} ${owns(c) ? '' : 'locked'}" data-c="${c}" style="background:${c}" title="${colorName(c)}${owns(c) ? '' : ` · ★ ${UNLOCKS[c].cost} to unlock`}" aria-label="${colorName(c)}">${owns(c) ? '' : '🔒'}</button>`).join('');
  $('#cHats').innerHTML = HAT_CHOICES.map(([k, n]) => `<button class="btn alt hatb ${k === SET.me.hat ? 'on' : ''} ${owns(k) ? '' : 'locked'}" data-h="${k}">${n}${lock(k)}</button>`).join('');
  const pick = (k, set) => { if (!owns(k)) { if (SET.me.bank >= UNLOCKS[k].cost && renderCustom.armed !== k) { renderCustom.armed = k; flashCustom(`Click again to unlock it for ★ ${UNLOCKS[k].cost}.`); return; } renderCustom.armed = null; if (!buyUnlock(k)) { flashCustom(`You need ★ ${UNLOCKS[k].cost}. Earn stars by playing rounds.`); return; } flashCustom(`Unlocked! ★ ${SET.me.bank} left.`); sfx.revive(); } set(); saveSet(); renderCustom(); showPreview(); };
  $('#cColors').querySelectorAll('.sw').forEach(b => b.addEventListener('click', () => pick(b.dataset.c, () => { SET.me.color = b.dataset.c; })));
  $('#cHats').querySelectorAll('.hatb').forEach(b => b.addEventListener('click', () => pick(b.dataset.h, () => { SET.me.hat = b.dataset.h; })));
}
const flashCustom = t => { $('#cMsg').textContent = t; clearTimeout(flashCustom.t); flashCustom.t = setTimeout(() => { $('#cMsg').textContent = ''; }, 2600); };
function showPreview() {
  if (preview) { scene.remove(preview); freeMesh(preview); }
  preview = makeAvatar(SET.me.color, true, 0, SET.me.hat); preview.position.set(0, ty + .45, tz - 2.5); const mk = preview.getObjectByName('marker'); if (mk) mk.visible = false;
  camA.position.set(-1.6, ty + 1.7, tz + 2.2); camA.lookAt(-1.1, ty + .95, tz - 2.5);
}
function closeCustom() {
  SET.me.name = ($('#cName').value || '').trim().slice(0, 12); saveSet();
  if (preview) { scene.remove(preview); freeMesh(preview); preview = null; }
  S.freeCam = false; $('#custom').classList.add('hidden'); $('#menu').classList.remove('hidden'); setTimeout(() => $('#custBtn').focus(), 0);
}
$('#custBtn').addEventListener('click', openCustom);
$('#cDone').addEventListener('click', closeCustom);
$('#cName').addEventListener('keydown', e => { if (e.key === 'Enter') closeCustom(); });

