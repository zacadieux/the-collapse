// ---------- tower editor: build your own tower from the same pieces as the built-in ones ----------
// A tower is a list of placements [i, k, tool, kind, turned]. Replaying them through makeBuilder drops
// each piece onto whatever is under it, so removing a piece lets the ones above it settle.
// Saved towers live in settings (SET.myTowers) and become TOWERS entries keyed 'my<id>'.
const ED_W = 17, ED_D = 8, ED_MAXH = 22, ED_MAXP = 700;
const ED_TOOLS = {
  cube: { name: 'Block', put: (b, i, k, kind) => b.put(i, k, 1, 1, 1, kind) },
  pillar: { name: 'Pillar (3 tall)', put: (b, i, k, kind) => b.put(i, k, 1, 3, 1, kind, 'pillar') },
  plank: { name: 'Plank (half height)', put: (b, i, k, kind) => b.put(i, k, 1, .5, 1, kind, 'deck') },
  bridge: { name: 'Bridge (3 long)', put: (b, i, k, kind, r) => r ? b.put(i, k, 1, .5, 3, kind, 'beam') : b.put(i, k, 3, .5, 1, kind, 'beam') },
};
const ED_KINDS = [['stone', 'Stone'], ['wood', 'Wood (light)'], ['steel', 'Steel (heavy)']];
SET.myTowers = Array.isArray(SET.myTowers) ? SET.myTowers : [];
function replayTower(b, ops) {
  ops.forEach(([i, k, t, kind, r], n) => { const p = ED_TOOLS[t] && ED_TOOLS[t].put(b, i, k, kind, r); if (p) p.op = n; });
}
function registerMyTower(t) {
  TOWERS['my' + t.id] = { name: t.name || 'My tower', style: t.style || 'sand', W: ED_W, D: ED_D, mine: true, build(b) { replayTower(b, t.ops); } };
}
SET.myTowers.forEach(registerMyTower);
// towers from the online gallery, kept from the last visit so the list works offline too
SET.galTowers = Array.isArray(SET.galTowers) ? SET.galTowers : [];
function registerGalTower(t) {
  if (!t.ops) { const d = readTowerCode(t.code); if (!d) return; t.ops = d.ops; t.style = d.style; }
  TOWERS['g' + t.gid] = { name: t.name || 'A tower', by: t.by, style: t.style || 'sand', W: ED_W, D: ED_D, mine: true, gallery: true, build(b) { replayTower(b, t.ops); } };
}
function towerOptions() { // the Settings tower list: built-in towers, then yours, then the gallery's
  const sel = $('#sTower'); sel.querySelectorAll('optgroup').forEach(g => g.remove());
  const group = (label, list) => { if (!list.length) return; const g = document.createElement('optgroup'); g.label = label; for (const [v, t] of list) { const o = document.createElement('option'); o.value = v; o.textContent = t; g.appendChild(o); } sel.appendChild(g); };
  group('Your towers', SET.myTowers.map(t => ['my' + t.id, t.name || 'My tower']));
  group('Online gallery', SET.galTowers.filter(t => TOWERS['g' + t.gid]).map(t => ['g' + t.gid, `${t.name} by ${t.by}${t.plays ? ` · ${t.plays} play${t.plays === 1 ? '' : 's'}` : ''}`]));
  if (SET.tower && [...sel.options].some(o => o.value === SET.tower)) sel.value = SET.tower;
}
async function fetchGallery() {
  try {
    const r = await (await fetch(SERVER() + '/api/towers', { cache: 'no-store' })).json(); if (!Array.isArray(r.towers)) return null;
    SET.galTowers = r.towers.slice().sort((a, b) => (b.plays || 0) - (a.plays || 0) || b.at - a.at).slice(0, 40).map(t => ({ gid: t.id, name: String(t.name).slice(0, 24), by: String(t.by).slice(0, 16), plays: t.plays || 0, code: t.code }));
    SET.galTowers.forEach(registerGalTower); saveSet(); towerOptions(); return r.towers;
  } catch (_) { return null; }
}
// a gallery tower being played counts once per match on the server
function countPlay() {
  const k = S.towerKey; if (!k || k[0] !== 'g' || !TOWERS[k] || netClient() || S.mode === 'tutorial') return;
  S.counted = S.counted || new Set(); if (S.counted.has(k)) return; S.counted.add(k);
  fetch(SERVER() + '/api/towers/play', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ id: k.slice(1) }) }).catch(() => {});
}
const playable = ops => { const b = makeBuilder(ED_W, ED_D); replayTower(b, ops); let n = 0; for (const r of b.H) for (const v of r) if (v > 0) n++; return n >= 5; };

const ED = { ops: [], name: '', style: 'sand', id: null, tool: 'cube', kind: 'stone', turned: false, yaw: .5, pitch: .6, dist: 23, group: null, ghost: null, hit: null, b: null, drag: null };
try { const d = JSON.parse(localStorage.getItem('collapse.editDraft') || 'null'); if (d && Array.isArray(d.ops)) Object.assign(ED, { ops: d.ops, name: d.name || '', style: d.style || 'sand', id: d.id ?? null }); } catch (_) {}
const edX0 = -(ED_W - 1) / 2 * B, edZ0 = CFG.towerZ + B / 2;
const edCenter = new THREE.Vector3(0, 3, edZ0 + (ED_D - 1) / 2 * B);
const edGrid = (() => {
  const pts = [];
  for (let i = 0; i <= ED_W; i++) { const x = edX0 + (i - .5) * B; pts.push(x, .02, edZ0 - B / 2, x, .02, edZ0 + (ED_D - .5) * B); }
  for (let k = 0; k <= ED_D; k++) { const z = edZ0 + (k - .5) * B; pts.push(edX0 - B / 2, .02, z, edX0 + (ED_W - .5) * B, .02, z); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: .35 })); m.visible = false; scene.add(m); return m;
})();
const ghostM = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: .45, depthWrite: false });
const ghostX = new THREE.MeshBasicMaterial({ color: 0xff4d6d, transparent: true, opacity: .5, depthWrite: false });
function edSave() { localStorage.setItem('collapse.editDraft', JSON.stringify({ ops: ED.ops, name: ED.name, style: ED.style, id: ED.id })); }
function edRebuild() {
  ED.rev = (ED.rev || 0) + 1;
  if (ED.group) scene.remove(ED.group);
  const g = new THREE.Group(), b = makeBuilder(ED_W, ED_D); replayTower(b, ED.ops); ED.b = b;
  const ST = STYLES[ED.style] || STYLES.sand;
  b.pieces.forEach((p, n) => {
    const isTop = p.sx === 1 && p.sz === 1 && p.look === null && p.base + p.sy >= b.H[p.i][p.k] - .01;
    const m = new THREE.Mesh(pieceGeo(p.sx, p.sy, p.sz), pieceMat(p, b, ST, isTop)); m.castShadow = m.receiveShadow = true;
    m.position.set(edX0 + (p.i + (p.sx - 1) / 2) * B, (p.base + p.sy / 2) * B, edZ0 + (p.k + (p.sz - 1) / 2) * B);
    m.userData.op = p.op; g.add(m);
  });
  scene.add(g); ED.group = g;
  let top = 0; for (const r of b.H) for (const v of r) top = Math.max(top, v);
  edCenter.y = Math.max(2, top * B * .45);
  $('#edCount').textContent = `${ED.ops.length} pieces${playable(ED.ops) ? '' : ' · needs at least 5 columns to play'}`;
  edSave();
}
function openEditor() {
  ensureAudio(); $('#menu').classList.add('hidden'); $('#editor').classList.remove('hidden');
  for (const bl of blocks) { world.removeBody(bl.body); scene.remove(bl.mesh); } blocks = []; tops = [];
  for (const f of tFlags) f.parent && f.parent.remove(f); tFlags.length = 0;
  S.state = 'edit'; S.freeCam = true; edGrid.visible = true;
  $('#edName').value = ED.name; $('#edStyle').value = ED.style;
  edTools(); edList(); edRebuild();
}
function closeEditor() {
  ED.name = $('#edName').value.trim().slice(0, 24); edSave();
  if (ED.group) { scene.remove(ED.group); ED.group = null; } if (ED.ghost) { scene.remove(ED.ghost); ED.ghost = null; }
  edGrid.visible = false; S.freeCam = false; $('#editor').classList.add('hidden');
  S.state = 'menu'; buildTower(); $('#menu').classList.remove('hidden'); setTimeout(() => $('#editBtn').focus(), 0);
}
function edTools() {
  $('#edTools').innerHTML = Object.entries(ED_TOOLS).map(([k, t]) => `<button class="btn alt ${k === ED.tool ? 'on' : ''}" data-t="${k}">${t.name}</button>`).join('');
  $('#edKinds').innerHTML = ED_KINDS.map(([k, n]) => `<button class="btn alt ${k === ED.kind ? 'on' : ''}" data-k="${k}">${n}</button>`).join('');
  $('#edTools').querySelectorAll('button').forEach(b => b.onclick = () => { ED.tool = b.dataset.t; edTools(); });
  $('#edKinds').querySelectorAll('button').forEach(b => b.onclick = () => { ED.kind = b.dataset.k; edTools(); });
}
function edList() {
  $('#edLoad').innerHTML = '<option value="">Open a saved tower…</option>' + SET.myTowers.map(t => `<option value="${t.id}">${esc(t.name || 'My tower')}</option>`).join('');
  $('#edDel').disabled = ED.id == null || !SET.myTowers.some(t => t.id === ED.id);
}
function edStore() { // save into the list of your towers; returns its key, or null if it can't be played yet
  ED.name = $('#edName').value.trim().slice(0, 24) || 'My tower'; $('#edName').value = ED.name;
  if (!playable(ED.ops)) { edMsg('Put pieces on at least 5 columns first, so everyone has somewhere to stand.'); return null; }
  if (ED.id == null || !SET.myTowers.some(t => t.id === ED.id)) ED.id = Date.now() % 1e9;
  const t = { id: ED.id, name: ED.name, style: ED.style, ops: ED.ops.slice() }, i = SET.myTowers.findIndex(o => o.id === ED.id);
  if (i >= 0) SET.myTowers[i] = t; else SET.myTowers.push(t);
  registerMyTower(t); saveSet(); towerOptions(); edList(); edSave(); return 'my' + t.id;
}
const edMsg = t => { $('#edMsg').textContent = t; clearTimeout(edMsg.t); edMsg.t = setTimeout(() => { $('#edMsg').textContent = ''; }, 3500); };
// where the pointer is: a cell, and (on right click) which piece is under it
const edRay = new THREE.Raycaster(), edNdc = new THREE.Vector2(), edPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), edP = new THREE.Vector3();
function edPick() {
  edNdc.set(mouse.x / innerWidth * 2 - 1, -(mouse.y / innerHeight) * 2 + 1); edRay.setFromCamera(edNdc, camA);
  const h = ED.group && edRay.intersectObjects(ED.group.children, false)[0];
  let x, z;
  if (h) { const n = h.face.normal; x = h.point.x + n.x * .3; z = h.point.z + n.z * .3; if (n.y > .5) { x = h.point.x - n.x * .3; z = h.point.z - n.z * .3; } }
  else if (edRay.ray.intersectPlane(edPlane, edP)) { x = edP.x; z = edP.z; } else return { op: null };
  const i = Math.round((x - edX0) / B), k = Math.round((z - edZ0) / B);
  return { i, k, ok: i >= 0 && k >= 0 && i < ED_W && k < ED_D, op: h ? h.object.userData.op : null, mesh: h ? h.object : null };
}
function edGhost(pk) {
  const sig = pk && pk.ok && !mouse.held.has(1) ? [pk.i, pk.k, ED.tool, ED.kind, ED.turned, ED.ops.length, ED.rev].join() : '';
  if (sig === ED.ghostSig) return; ED.ghostSig = sig;
  if (ED.ghost) { scene.remove(ED.ghost); ED.ghost = null; }
  if (!sig) return;
  const b = makeBuilder(ED_W, ED_D); replayTower(b, ED.ops);
  const p = ED_TOOLS[ED.tool].put(b, pk.i, pk.k, ED.kind, ED.turned); if (!p) return;
  const bad = p.base + p.sy > ED_MAXH;
  const m = new THREE.Mesh(pieceGeo(p.sx, p.sy, p.sz), bad ? ghostX : ghostM);
  m.position.set(edX0 + (p.i + (p.sx - 1) / 2) * B, (p.base + p.sy / 2) * B, edZ0 + (p.k + (p.sz - 1) / 2) * B); m.scale.setScalar(1.02);
  scene.add(m); ED.ghost = m; ED.ghost.userData.bad = bad;
}
function tickEditor(dt) {
  if (tapped.has('Escape')) { closeEditor(); return; }
  const typing = document.activeElement && /INPUT|SELECT/.test(document.activeElement.tagName);
  if (!typing) {
    ED.yaw += (k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft')) * dt * 1.6;
    ED.pitch = clamp(ED.pitch + (k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown')) * dt, .15, 1.35);
    if (tapped.has('KeyR')) { ED.turned = !ED.turned; edMsg(ED.turned ? 'Bridges run front to back' : 'Bridges run side to side'); }
    if (tapped.has('KeyZ') && (keys.has('ControlLeft') || keys.has('ControlRight'))) edUndo();
    for (const [n, t] of [['Digit1', 'cube'], ['Digit2', 'pillar'], ['Digit3', 'plank'], ['Digit4', 'bridge']]) if (tapped.has(n)) { ED.tool = t; edTools(); }
  }
  if (mouse.held.has(1)) { if (ED.drag) { ED.yaw -= (mouse.x - ED.drag.x) * .008; ED.pitch = clamp(ED.pitch + (mouse.y - ED.drag.y) * .006, .15, 1.35); } ED.drag = { x: mouse.x, y: mouse.y }; } else ED.drag = null;
  ED.dist = clamp(ED.dist + mouse.wheel * 2, 12, 60);
  const c = Math.cos(ED.pitch);
  camA.position.set(edCenter.x + Math.sin(ED.yaw) * ED.dist * c, edCenter.y + Math.sin(ED.pitch) * ED.dist, edCenter.z - Math.cos(ED.yaw) * ED.dist * c);
  camA.lookAt(edCenter);
  // gamepad: left stick moves a cursor over the grid, right stick turns and tilts, triggers zoom,
  // A places, X removes the top piece under the cursor, LB/RB change piece, Y material, Back undo, Start plays, B leaves
  if (pads.length) {
    const ax = pads.reduce((a, p) => a + p.ax(0), 0), ay = pads.reduce((a, p) => a + p.ax(1), 0);
    const rx = pads.reduce((a, p) => a + p.ax(2), 0), ry = pads.reduce((a, p) => a + p.ax(3), 0);
    const zoom = pads.reduce((a, p) => a + (p.held(7) ? 1 : 0) - (p.held(6) ? 1 : 0), 0);
    if (Math.abs(ax) + Math.abs(ay) + Math.abs(rx) + Math.abs(ry) > .3 || pads.some(p => [0, 1, 2, 3, 4, 5, 8, 9].some(i => p.tap(i)))) ED.pad = true;
    if (ED.pad) {
      ED.yaw += rx * dt * 1.8; ED.pitch = clamp(ED.pitch - ry * dt * 1.2, .15, 1.35); ED.dist = clamp(ED.dist + zoom * dt * 18, 12, 60);
      ED.padCd = (ED.padCd || 0) - dt;
      if ((Math.abs(ax) > .5 || Math.abs(ay) > .5) && ED.padCd <= 0) {
        ED.padCd = .16; const c = ED.cur || (ED.cur = { i: 8, k: 3 });
        // stick directions follow the camera, so "up" moves away from you
        const fx = -Math.sin(ED.yaw), fz = Math.cos(ED.yaw), up = -ay, rt = ax;
        const wx = rt * fz + up * fx, wz = -rt * fx + up * fz;
        if (Math.abs(wx) > Math.abs(wz)) c.i = clamp(c.i + Math.sign(wx), 0, ED_W - 1); else c.k = clamp(c.k + Math.sign(wz), 0, ED_D - 1);
      }
      if (anyPadTap(4) || anyPadTap(5)) { const ks = Object.keys(ED_TOOLS), j = ks.indexOf(ED.tool); ED.tool = ks[(j + (anyPadTap(5) ? 1 : ks.length - 1)) % ks.length]; edTools(); }
      if (anyPadTap(3)) { const j = ED_KINDS.findIndex(x => x[0] === ED.kind); ED.kind = ED_KINDS[(j + 1) % ED_KINDS.length][0]; edTools(); }
      if (anyPadTap(8)) edUndo();
      if (anyPadTap(1)) { closeEditor(); return; }
      if (anyPadTap(9)) { $('#edPlay').click(); return; }
      if (anyPadTap(10) || anyPadTap(11)) { ED.turned = !ED.turned; edMsg(ED.turned ? 'Bridges run front to back' : 'Bridges run side to side'); }
    }
  }
  if (ED.mx !== mouse.x || ED.my !== mouse.y) { if (ED.mx != null) ED.pad = false; ED.mx = mouse.x; ED.my = mouse.y; }
  const pk = ED.pad ? edPadPick() : edPick(); edGhost(pk);
  if (ED.pad && anyPadTap(0)) mouse.tap.add(0);
  if (ED.pad && anyPadTap(2) && pk.op != null) mouse.tap.add(2);
  if (mouse.tap.has(0) && pk.ok) {
    if (ED.ghost && ED.ghost.userData.bad) edMsg(`That's as tall as towers go (${ED_MAXH} blocks).`);
    else if (ED.ops.length >= ED_MAXP) edMsg(`That's the most pieces a tower can have (${ED_MAXP}).`);
    else if (ED.ghost) { edKeep(); ED.ops.push([pk.i, pk.k, ED.tool, ED.kind, ED.turned ? 1 : 0]); sfx.beep(false); edRebuild(); }
  }
  if (mouse.tap.has(2) && pk.op != null) { edKeep(); ED.ops.splice(pk.op, 1); thump(4); edRebuild(); }
}
// undo steps back through every change (placing, removing, clearing), up to 200 of them
const edHist = [];
function edKeep() { edHist.push(ED.ops.slice()); if (edHist.length > 200) edHist.shift(); }
function edPadPick() {
  const c = ED.cur || (ED.cur = { i: 8, k: 3 }); let op = null, top = -1;
  if (ED.b) for (const p of ED.b.pieces) if (c.i >= p.i && c.i < p.i + p.sx && c.k >= p.k && c.k < p.k + p.sz && p.base >= top) { top = p.base; op = p.op; }
  return { i: c.i, k: c.k, ok: true, op };
}
function edUndo() { if (edHist.length) { ED.ops = edHist.pop(); edRebuild(); } else edMsg('Nothing to undo.'); }
$('#editBtn').addEventListener('click', openEditor);
$('#edBack').addEventListener('click', closeEditor);
$('#edUndo').addEventListener('click', edUndo);
$('#edClear').addEventListener('click', () => { if (ED.ops.length && confirmClear()) { edKeep(); ED.ops = []; edRebuild(); } });
const confirmClear = () => { if (confirmClear.armed) { confirmClear.armed = false; $('#edClear').textContent = 'Clear'; return true; } confirmClear.armed = true; $('#edClear').textContent = 'Click again to clear'; setTimeout(() => { confirmClear.armed = false; $('#edClear').textContent = 'Clear'; }, 2500); return false; };
$('#edNew').addEventListener('click', () => { edHist.length = 0; Object.assign(ED, { ops: [], name: '', id: null }); $('#edName').value = ''; edList(); edRebuild(); });
$('#edSaveBtn').addEventListener('click', () => { if (edStore()) { edMsg(`Saved. Pick "${ED.name}" under Tower in Settings, or press Play it.`); sfx.revive(); } });
$('#edPlay').addEventListener('click', () => { const key = edStore(); if (!key) return; closeEditor(); S.testTower = key; setupMatch('survive'); canvas.focus(); });
$('#edStyle').addEventListener('change', () => { ED.style = $('#edStyle').value; edRebuild(); });
$('#edLoad').addEventListener('change', () => { const t = SET.myTowers.find(o => String(o.id) === $('#edLoad').value); if (t) { edHist.length = 0; Object.assign(ED, { ops: t.ops.slice(), name: t.name, style: t.style, id: t.id }); $('#edName').value = t.name; $('#edStyle').value = t.style; edList(); edRebuild(); } $('#edLoad').value = ''; });
$('#edDel').addEventListener('click', () => {
  const i = SET.myTowers.findIndex(t => t.id === ED.id); if (i < 0) return;
  const [t] = SET.myTowers.splice(i, 1); delete TOWERS['my' + t.id]; if (SET.tower === 'my' + t.id) SET.tower = 'random';
  saveSet(); towerOptions(); ED.id = null; edList(); edMsg(`Deleted "${t.name}". What's on screen is still here until you start a new one.`); edSave();
});
$('#edStyle').innerHTML = Object.keys(STYLES).map(k => `<option value="${k}">${k[0].toUpperCase() + k.slice(1)}</option>`).join('');
const myTowerDef = () => { // sent to online players, who may not have the tower (yours, or a gallery one)
  const g = S.towerKey && S.towerKey[0] === 'g' && SET.galTowers.find(t => 'g' + t.gid === S.towerKey);
  if (g) return { gid: g.gid, name: g.name, by: g.by, style: g.style, ops: g.ops };
  return SET.myTowers.find(t => 'my' + t.id === S.towerKey) || null;
};
// ---- share codes: a whole tower as one line of text, "CT1." + base64url ----
// bytes: version, style, name length, name (UTF-8), then 2 bytes per piece: i(5) k(3) tool(2) kind(2) turned(1)
const ED_TOOL_KEYS = Object.keys(ED_TOOLS), ED_KIND_KEYS = ED_KINDS.map(k => k[0]), ED_STYLE_KEYS = Object.keys(STYLES);
function towerCode(t) {
  const name = new TextEncoder().encode((t.name || '').slice(0, 24)).slice(0, 60), ops = t.ops.slice(0, ED_MAXP);
  const b = new Uint8Array(3 + name.length + ops.length * 2);
  b[0] = 1; b[1] = Math.max(0, ED_STYLE_KEYS.indexOf(t.style)); b[2] = name.length; b.set(name, 3);
  ops.forEach(([i, k, tool, kind, r], n) => { const v = (i & 31) << 11 | (k & 7) << 8 | (ED_TOOL_KEYS.indexOf(tool) & 3) << 6 | (Math.max(0, ED_KIND_KEYS.indexOf(kind)) & 3) << 4 | (r ? 1 : 0) << 3; b[3 + name.length + n * 2] = v >> 8; b[4 + name.length + n * 2] = v & 255; });
  let s = ''; for (const x of b) s += String.fromCharCode(x);
  return 'CT1.' + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function readTowerCode(code) {
  const m = String(code || '').trim().match(/^CT1\.([A-Za-z0-9_-]+)$/); if (!m) return null;
  let s; try { s = atob(m[1].replace(/-/g, '+').replace(/_/g, '/')); } catch (_) { return null; }
  const b = Uint8Array.from(s, c => c.charCodeAt(0)); if (b[0] !== 1 || b.length < 3) return null;
  const nl = b[2], name = new TextDecoder().decode(b.slice(3, 3 + nl)), ops = [];
  for (let o = 3 + nl; o + 1 < b.length && ops.length < ED_MAXP; o += 2) {
    const v = b[o] << 8 | b[o + 1], i = v >> 11, k = v >> 8 & 7, tool = ED_TOOL_KEYS[v >> 6 & 3], kind = ED_KIND_KEYS[v >> 4 & 3] || 'stone';
    if (i < ED_W && k < ED_D && tool) ops.push([i, k, tool, kind, v >> 3 & 1]);
  }
  return { name: name.slice(0, 24), style: ED_STYLE_KEYS[b[1]] || 'sand', ops };
}
function edLoadDef(t, from) {
  edKeep(); Object.assign(ED, { ops: t.ops.slice(), name: t.name, style: t.style, id: null });
  $('#edName').value = t.name; $('#edStyle').value = t.style; edList(); edRebuild();
  edMsg(`Loaded "${t.name || 'a tower'}"${from ? ' ' + from : ''}. Save it to keep it.`);
}
$('#edCopy').addEventListener('click', async () => {
  if (!ED.ops.length) return edMsg('Build something first.');
  const code = towerCode({ name: $('#edName').value.trim() || 'My tower', style: ED.style, ops: ED.ops });
  $('#edCodeIn').value = code; $('#edCodeRow').classList.remove('hidden');
  try { await navigator.clipboard.writeText(code); edMsg('Share code copied. Anyone can paste it into Load a code.'); } catch (_) { $('#edCodeIn').select(); edMsg('Here is the share code: copy it from the box.'); }
});
$('#edPaste').addEventListener('click', () => { $('#edCodeRow').classList.remove('hidden'); $('#edCodeIn').value = ''; $('#edCodeIn').focus(); });
$('#edCodeGo').addEventListener('click', () => { const t = readTowerCode($('#edCodeIn').value); if (!t) return edMsg('That doesn\'t look like a tower code (they start with CT1.).'); edLoadDef(t, 'from the code'); $('#edCodeRow').classList.add('hidden'); });
$('#edCodeIn').addEventListener('keydown', e => { if (e.key === 'Enter') $('#edCodeGo').click(); e.stopPropagation(); });
// ---- the online gallery (on the room-code server) ----
async function edGallery() {
  const box = $('#edGal'); box.classList.remove('hidden'); box.innerHTML = '<p class="note">Loading towers…</p>';
  try {
    const list = await fetchGallery(); if (!list) throw new Error('offline');
    box.innerHTML = list.length ? list.map((t, n) => `<div class="galrow"><span><b>${esc(t.name)}</b><small>by ${esc(t.by)} · ${t.pieces} pieces${t.plays ? ` · ${t.plays} play${t.plays === 1 ? '' : 's'}` : ''}</small></span><button class="btn alt" data-n="${n}">Load</button></div>`).join('') : '<p class="note">No towers shared yet. Be the first: build one and press Share online.</p>';
    box.querySelectorAll('button[data-n]').forEach(b => b.onclick = () => { const t = readTowerCode(list[+b.dataset.n].code); if (t) { edLoadDef(t, 'from the gallery'); box.classList.add('hidden'); } });
  } catch (_) { box.innerHTML = '<p class="note">Couldn\'t reach the tower gallery. Check your internet connection.</p>'; }
}
$('#edGalBtn').addEventListener('click', () => $('#edGal').classList.contains('hidden') ? edGallery() : $('#edGal').classList.add('hidden'));
$('#edPublish').addEventListener('click', async () => {
  if (!playable(ED.ops)) return edMsg('Put pieces on at least 5 columns first.');
  const name = $('#edName').value.trim() || 'My tower', code = towerCode({ name, style: ED.style, ops: ED.ops });
  edMsg('Sharing…');
  try {
    const r = await (await fetch(SERVER() + '/api/towers', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ name, by: myName('Someone'), pieces: ED.ops.length, code }) })).json();
    edMsg(r.error ? r.error : `"${name}" is in the online gallery. Anyone can load it from Gallery.`);
  } catch (_) { edMsg('Couldn\'t reach the tower gallery. Check your internet connection.'); }
});

SET.galTowers.forEach(registerGalTower); towerOptions(); setTimeout(fetchGallery, 1500); // refresh the gallery list in the background
