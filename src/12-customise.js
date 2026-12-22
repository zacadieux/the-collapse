// ---------- character customisation ----------
const HAT_CHOICES = [['hat', 'Party hat'], ['cap', 'Cap'], ['beanie', 'Beanie'], ['phones', 'Headphones'], ['bow', 'Bow'], ['antenna', 'Antenna'], ['tuft', 'Tuft'], ['shades', 'Shades'], ['crown', 'Paper crown'], ['none', 'Nothing']];
SET.me = Object.assign({ name: '', color: COLORS[0], hat: 'hat' }, SET.me || {});
if (!COLORS.includes(SET.me.color)) SET.me.color = COLORS[0];
const myName = fallback => (SET.me.name || '').trim() || fallback;
let preview = null;
function openCustom() {
  $('#menu').classList.add('hidden'); $('#custom').classList.remove('hidden');
  $('#cName').value = SET.me.name || '';
  $('#cColors').innerHTML = COLORS.map(c => `<button class="sw ${c === SET.me.color ? 'on' : ''}" data-c="${c}" style="background:${c}" aria-label="${CNAMES[COLORS.indexOf(c)]}"></button>`).join('');
  $('#cHats').innerHTML = HAT_CHOICES.map(([k, n]) => `<button class="btn alt hatb ${k === SET.me.hat ? 'on' : ''}" data-h="${k}">${n}</button>`).join('');
  $('#cColors').querySelectorAll('.sw').forEach(b => b.addEventListener('click', () => { SET.me.color = b.dataset.c; saveSet(); openCustomRefresh(); }));
  $('#cHats').querySelectorAll('.hatb').forEach(b => b.addEventListener('click', () => { SET.me.hat = b.dataset.h; saveSet(); openCustomRefresh(); }));
  S.freeCam = true; showPreview(); setTimeout(() => $('#cName').focus(), 0);
}
function openCustomRefresh() {
  $('#cColors').querySelectorAll('.sw').forEach(b => b.classList.toggle('on', b.dataset.c === SET.me.color));
  $('#cHats').querySelectorAll('.hatb').forEach(b => b.classList.toggle('on', b.dataset.h === SET.me.hat));
  showPreview();
}
function showPreview() {
  if (preview) scene.remove(preview);
  preview = makeAvatar(SET.me.color, true, 0, SET.me.hat); preview.position.set(0, ty + .45, tz - 2.5); const mk = preview.getObjectByName('marker'); if (mk) mk.visible = false;
  camA.position.set(-1.6, ty + 1.7, tz + 2.2); camA.lookAt(-1.1, ty + .95, tz - 2.5);
}
function closeCustom() {
  SET.me.name = ($('#cName').value || '').trim().slice(0, 12); saveSet();
  if (preview) { scene.remove(preview); preview = null; }
  S.freeCam = false; $('#custom').classList.add('hidden'); $('#menu').classList.remove('hidden'); setTimeout(() => $('#custBtn').focus(), 0);
}
$('#custBtn').addEventListener('click', openCustom);
$('#cDone').addEventListener('click', closeCustom);
$('#cName').addEventListener('keydown', e => { if (e.key === 'Enter') closeCustom(); });

