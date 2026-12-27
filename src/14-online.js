// ---------- online play ----------
// One player hosts: their game runs the whole simulation (physics, bots, scoring) and sends snapshots
// 20 times a second. Everyone else sends their inputs and draws what the host sends.
// Messages go through relay.js (the desktop app starts it when you host).
const NET = { mode: null, id: 0, lobby: [], snapT: 0, inT: 0, evq: [], sent: new Map(), bmap: new Map(), endT: 0, endRows: '', shove: false, fire: false, send: null, close: null, gen: 0, ips: [], port: 7777, sig: '' };
const netHost = () => NET.mode === 'host' && S.mode === 'online';
const netClient = () => NET.mode === 'client' && S.mode === 'online';
const r3 = v => Math.round(v * 1000) / 1000;
const jsonR = (k, v) => typeof v === 'number' ? Math.round(v * 1000) / 1000 : v;
function netSend(m, to) { if (NET.send) NET.send(JSON.stringify(to ? Object.assign({}, m, { to }) : m, jsonR)); }
function netEmit(t, a) { if (netHost() && NET.evq.length < 120) NET.evq.push([t, a]); }
// the host mirrors sounds, particles and messages to everyone else
{
  const wrap = (name, fn) => (...a) => { netEmit(name, a); return fn(...a); };
  burst = wrap('burst', burst); puff = wrap('puff', puff); feed = wrap('feed', feed);
  const th = thump; let lastTh = 0;
  thump = v => { if (S.clock - lastTh > .08) { lastTh = S.clock; netEmit('thump', [v]); } th(v); };
  for (const k of Object.keys(sfx)) if (k !== 'win') { const f = sfx[k]; sfx[k] = (...a) => { netEmit('sfx', [k, ...a]); return f(...a); }; }
}
const pwKeys = o => Object.keys(o || {}).filter(k => o[k]).join(',');
const pwObj = s => { const o = {}; if (s) for (const k of s.split(',')) o[k] = true; return o; };
const actorOf = id => [...S.survivors, ...S.launchers].find(a => a.owner === id);
const status = t => { $('#olStatus').innerHTML = t || ''; };

// ---- transport: the desktop app's main process holds the socket; a plain browser (tests) uses WebSocket ----
function netOpen(url, onOpen) {
  const gen = ++NET.gen, D = window.desktop && window.desktop.net;
  const drop = msg => { if (gen === NET.gen) netDrop(msg); };
  if (D) {
    D.onMessage(t => { if (gen === NET.gen) netRecv(t); });
    D.onStatus(s => { if (gen !== NET.gen) return; if (s.s === 'open') onOpen(); else drop(s.msg); });
    NET.send = t => D.send(t); NET.close = () => D.close(); D.connect(url); return;
  }
  let ws; try { ws = new WebSocket(url); } catch (e) { return drop('That address doesn\'t look right.'); }
  ws.onopen = () => { if (gen === NET.gen) onOpen(); };
  ws.onmessage = e => { if (gen === NET.gen) netRecv(e.data); };
  ws.onerror = () => drop(); ws.onclose = () => drop();
  NET.send = t => { if (ws.readyState === 1) ws.send(t); }; NET.close = () => { try { ws.close(); } catch (e) {} };
}
// over the internet: the room-code server, reached with plain HTTP requests (long polling)
const SERVER = () => (SET.server || 'https://collapse.cadicarp.com').replace(/\/+$/, '');
function netOpenHttp(first) {
  const gen = ++NET.gen, base = SERVER(); let token = null, out = [], flushing = false, closed = false, sendFails = 0, pollFails = 0;
  const drop = msg => { if (gen === NET.gen && !closed) { closed = true; netDrop(msg); } };
  const post = (p, o) => fetch(base + p, { method: 'POST', body: JSON.stringify(o), headers: { 'content-type': 'text/plain' } }).then(r => r.json());
  const flush = () => {
    if (flushing || !out.length || !token || closed) return;
    flushing = true; const msgs = out; out = [];
    post('/api/send', { token, msgs }).then(r => { flushing = false; sendFails = 0; if (r.error) drop(); else if (out.length) flush(); })
      .catch(() => { // a blip on the line: try again a couple of times before giving up on the game
        flushing = false; if (++sendFails > 3) return drop('Lost the connection to the game server.');
        out = msgs.concat(out); setTimeout(flush, 400 * sendFails);
      });
  };
  const poll = () => {
    if (closed || gen !== NET.gen) return;
    fetch(`${base}/api/poll?token=${encodeURIComponent(token)}`, { cache: 'no-store' }).then(r => r.json()).then(r => {
      if (gen !== NET.gen) return;
      pollFails = 0; for (const t of r.msgs || []) netRecv(t);
      if (r.error || r.closed) return drop(); poll();
    }).catch(() => { if (++pollFails > 3) drop('Lost the connection to the game server.'); else setTimeout(poll, 500 * pollFails); });
  };
  NET.send = t => { if (closed) return; out.push(t); if (out.length === 1) setTimeout(flush, 15); };
  NET.close = () => { if (token && !closed) { closed = true; post('/api/close', { token }).catch(() => {}); } closed = true; };
  post('/api/open', first).then(r => {
    if (gen !== NET.gen) return;
    token = r.token; for (const t of r.msgs || []) netRecv(t);
    if (NET.mode || (r.msgs || []).length) poll(); else drop();
  }).catch(() => drop('Couldn\'t reach the game server. Check your internet connection.'));
}
// a JSON call to the online server: GET without a body, POST with one
const serverApi = (path, body) => fetch(SERVER() + path, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify(body) }).then(r => r.json());
function hostCode() { ensureAudio(); NET.myName = readName(); NET.code = true; NET.open = $('#olOpen').checked; SET.netOpen = NET.open; saveSet(); status('Getting a room code…'); netOpenHttp({ t: 'host', room: '*', open: NET.open, name: NET.myName }); }
// ---- open games: rooms whose host listed them on the server ----
function roomInfo() { if (NET.mode === 'host' && NET.code) netSend({ t: 'roominfo', playing: S.mode === 'online', rules: (RULES[SET.rules] || '').replace(' (changes each round)', '') }); }
let roomsT = 0;
async function listRooms() {
  clearTimeout(roomsT); const box = $('#olRooms');
  if ($('#online').classList.contains('hidden') || $('#olSetup').classList.contains('hidden')) return;
  try {
    const list = (await serverApi('/api/rooms')).rooms || [];
    box.innerHTML = list.length ? list.map(g => `<div class="galrow"><span><b>${esc(g.name)}'s game</b><small>${g.players} player${g.players === 1 ? '' : 's'}${g.rules ? ' · ' + esc(g.rules) : ''} · ${g.playing ? 'playing, you watch until the next match' : 'in the lobby'}</small></span><button class="btn alt" data-room="${esc(g.room)}">Join</button></div>`).join('')
      : '<p class="note">No open games right now. Host one and tick <b>List it under Open games</b>.</p>';
    box.querySelectorAll('button[data-room]').forEach(b => b.onclick = () => { $('#olCode').value = b.dataset.room; joinCode(); });
  } catch (_) { box.innerHTML = '<p class="note">Couldn\'t reach the game server to list open games.</p>'; }
  roomsT = setTimeout(listRooms, 6000);
}
function joinCode() {
  ensureAudio(); const name = readName(), code = ($('#olCode').value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 4) return status('Type the 4-letter room code from the host.');
  NET.code = true; status('Joining…'); netOpenHttp({ t: 'join', room: code, name });
}
function netDrop(msg) {
  const was = NET.mode;
  if (!msg && !was && NET.hosting && !(window.desktop && window.desktop.net)) msg = 'No game server is running on this computer. The Linux desktop app starts one when you host; from here, run <code>node relay.js</code> from the game\'s folder first. Joining a game works from here.';
  netLeave(msg || (was === 'client' ? 'Lost the connection to the host.' : was === 'host' ? 'The game server stopped.' : 'Couldn\'t reach a game at that address. Check the address and that the host is in their lobby.'));
}
function netLeave(msg) {
  const wasHost = NET.mode === 'host' || NET.hosting;
  NET.gen++; if (NET.close) NET.close(); NET.send = NET.close = null;
  if (wasHost && window.desktop && window.desktop.net) window.desktop.net.stop();
  NET.mode = null; NET.hosting = false; NET.code = false; NET.room = null; NET.lobby = []; NET.sent.clear(); NET.bmap.clear();
  if (S.mode === 'online' || S.state !== 'menu') toMenu();
  if (msg !== undefined) { showOnline('setup'); status(msg); } else { $('#online').classList.add('hidden'); $('#menu').classList.remove('hidden'); }
}

// ---- lobby ----
function showOnline(view) {
  $('#menu').classList.add('hidden'); $('#online').classList.remove('hidden');
  $('#olSetup').classList.toggle('hidden', view !== 'setup'); $('#olLobby').classList.toggle('hidden', view !== 'lobby');
  $('#olBack').textContent = view === 'lobby' ? 'Leave' : 'Back';
  if (view === 'setup') { $('#olName').value = SET.netName || SET.me.name || ''; $('#olAddr').value = SET.netAddr || ''; $('#olPort').value = SET.netPort || 7777; $('#olOpen').checked = !!SET.netOpen; status(''); listRooms(); }
  else renderLobby();
}
function renderLobby() {
  const host = NET.mode === 'host';
  $('#olPlayers').innerHTML = NET.lobby.map(p => `<tr class="${p.id === NET.id ? 'you' : ''}"><td>${p.color ? `<span class="dot" style="display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;background:${p.color}"></span>` : ''}${esc(p.name)}${p.id === 0 ? ' <small>(host)</small>' : ''}${p.id === NET.id ? ' <small>(you)</small>' : ''}</td><td>${p.role === 'ramp' ? 'Runs the ramp' : 'Holds the tower'}</td></tr>`).join('');
  $('#olInfo').innerHTML = host && NET.code && NET.room
    ? `<span class="roomcode">${esc(NET.room)}</span> Your room code. Friends pick <b>Online</b>, type it under <b>Join with a code</b> and press Join.`
    : host
    ? `You're hosting. Friends join with ${NET.ips.length ? NET.ips.map(ip => `<b>${ip}:${NET.port}</b>`).join(' or ') : `your address and port <b>${NET.port}</b>`}${NET.ips.length > 1 ? ' (use the one on your shared network)' : ''}.`
    : 'You\'re in. Waiting for the host to start the match…';
  $('#olStart').classList.toggle('hidden', !host);
  const me = NET.lobby.find(p => p.id === NET.id);
  $('#olTower').classList.toggle('on', !!me && me.role === 'tower'); $('#olRamp').classList.toggle('on', !!me && me.role === 'ramp');
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function lobbyChanged() { renderLobby(); netSend({ t: 'lobby', players: NET.lobby }); roomInfo(); }
function setRole(p, role) {
  if (!p || (role !== 'tower' && role !== 'ramp') || p.role === role) return;
  if (NET.lobby.filter(q => q.role === role).length >= (role === 'ramp' ? 2 : 7)) return;
  p.role = role; lobbyChanged();
}
function readName() { const n = ($('#olName').value || '').trim().slice(0, 12); SET.netName = n; saveSet(); return n || 'Player'; }
const canNet = () => !!(window.desktop && window.desktop.net) || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
async function hostGame() {
  ensureAudio();
  if (!canNet()) return status('Online play needs the desktop app (Cadieux Creations launcher or the Linux build).');
  const name = readName(), port = Math.max(1024, Math.min(65535, parseInt($('#olPort').value, 10) || 7777));
  SET.netPort = port; saveSet(); status('Starting the server…');
  const D = window.desktop && window.desktop.net;
  NET.ips = []; NET.port = port;
  if (D) { const r = await D.host(port); if (!r.ok) return status(esc(r.msg)); NET.ips = r.ips || []; }
  NET.hosting = true; NET.myName = name;
  netOpen(`ws://127.0.0.1:${port}`, () => NET.send(JSON.stringify({ t: 'host', room: 'lan' })));
}
function joinGame() {
  ensureAudio();
  if (!canNet()) return status('Online play needs the desktop app (Cadieux Creations launcher or the Linux build).');
  const name = readName();
  let a = ($('#olAddr').value || '').trim().replace(/^wss?:\/\//, '').replace(/\/.*$/, '');
  if (!a) return status('Type the host\'s address first, like 192.168.1.20:7777.');
  SET.netAddr = a; saveSet();
  if (!/:\d+$/.test(a)) a += ':7777';
  status('Connecting…');
  netOpen(`ws://${a}`, () => NET.send(JSON.stringify({ t: 'join', room: 'lan', name })));
}

// ---- messages ----
function netRecv(text) {
  let m; try { m = JSON.parse(text); } catch (e) { return; }
  if (m.t === 'error') return netLeave(esc(m.msg || 'Something went wrong.'));
  if (m.t === 'hosted') { NET.mode = 'host'; NET.id = 0; NET.room = m.room; NET.lobby = [{ id: 0, name: NET.myName || 'Host', role: 'tower', color: SET.me.color, hat: SET.me.hat }]; status(''); showOnline('lobby'); roomInfo(); return; }
  if (m.t === 'joined') { NET.mode = 'client'; NET.id = m.id; status(''); showOnline('lobby'); netSend({ t: 'me', color: SET.me.color, hat: SET.me.hat }); return; }
  if (NET.mode === 'host') hostRecv(m); else if (NET.mode === 'client') clientRecv(m);
}
function hostRecv(m) {
  if (m.t === 'peer') {
    if (NET.lobby.length >= 8) return netSend({ t: 'error', msg: 'That game is full (8 players).' }, m.id);
    let name = esc(String(m.name || 'Player').slice(0, 12)); if (NET.lobby.some(p => p.name === name)) name += ' ' + m.id;
    NET.lobby.push({ id: m.id, name, role: 'tower' }); lobbyChanged();
    if (S.mode === 'online' && S.state !== 'menu') { // mid-match: they watch until the next match
      netSend({ t: 'match', roster: netRoster() }, m.id);
      netSend({ t: 'round', key: S.towerKey, seed: S.towerSeed, ct: myTowerDef(), round: S.round, full: [...NET.sent].map(([id, a]) => [id, ...a]) }, m.id);
      feed(`<b>${name}</b> joined and is watching until the next match`);
    } else feed(`<b>${name}</b> joined`);
    return;
  }
  const pl = NET.lobby.find(p => p.id === m.from);
  if (m.t === 'left') {
    const i = NET.lobby.findIndex(p => p.id === m.id); if (i < 0) return;
    const nm = NET.lobby[i].name; NET.lobby.splice(i, 1); lobbyChanged();
    const a = actorOf(m.id); if (a) { a.kind = 'bot'; a.owner = null; a.netIn = null; }
    feed(`<b>${nm}</b> left${a ? '. A bot takes over' : ''}`);
    return;
  }
  if (!pl) return;
  if (m.t === 'role') { if (S.mode !== 'online') setRole(pl, m.role); return; }
  if (m.t === 'me') { // their look from Customise; a colour someone already has goes to the next free one
    pl.hat = HAT_CHOICES.some(h => h[0] === m.hat) ? m.hat : 'hat';
    const taken = NET.lobby.filter(q => q !== pl).map(q => q.color);
    pl.color = ALL_COLORS.includes(m.color) && !taken.includes(m.color) ? m.color : COLORS.find(c => !taken.includes(c));
    lobbyChanged(); return;
  }
  const a = actorOf(m.from); if (!a) return;
  if (m.t === 'in') { const n = a.netIn || (a.netIn = {}), sh = n.shove, fi = n.fire, ca = n.cata, fl = n.fling, ki = n.kick, us = n.use; Object.assign(n, m); n.shove = !!(sh || m.shove); n.fire = !!(fi || m.fire); n.cata = !!(ca || m.cata); n.fling = !!(fl || m.fling); n.kick = !!(ki || m.kick); n.use = !!(us || m.use); }
  else if (m.t === 'buy' && S.state === 'end' && !S.matchOver && PW[m.k] && PW[m.k].role === a.role) {
    const d = PW[m.k]; a.next = a.next || {};
    if (a.next[m.k]) { delete a.next[m.k]; a.stars += d.cost; } else if (a.stars >= d.cost) { a.next[m.k] = true; a.stars -= d.cost; }
    endRows(); netSend({ t: 'rows', rows: $('#endRows').innerHTML });
  }
}
// a name over the heads of the other people in an online game
function nameTag(a) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
  g.font = '700 34px Rubik, sans-serif'; const w = Math.min(248, g.measureText(a.name).width + 28);
  g.fillStyle = 'rgba(20,16,40,.7)'; g.beginPath(); g.roundRect((256 - w) / 2, 8, w, 48, 24); g.fill();
  g.fillStyle = a.color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(a.name, 128, 33);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); sp.scale.set(2.4, .6, 1); sp.position.y = 2.85; sp.renderOrder = 4; a.mesh.add(sp);
}
const netRoster = () => [...S.survivors.filter(p => !p.from).map(p => ({ n: p.name, c: p.color, h: p.hat, r: 's', o: p.owner ?? null })), ...S.launchers.map(L => ({ n: L.name, c: L.color, h: L.hat, r: 'l', o: L.owner ?? null }))];
// called at the end of startRound on the host
function netRound() {
  NET.sent.clear();
  for (const bl of blocks) { const p = bl.body.position, q = bl.body.quaternion; NET.sent.set(bl.id, [r3(p.x), r3(p.y), r3(p.z), r3(q.x), r3(q.y), r3(q.z), r3(q.w)]); }
  NET.evq.length = 0; NET.snapT = 0;
  netSend({ t: 'round', key: S.towerKey, seed: S.towerSeed, ct: myTowerDef(), round: S.round });
}
function netHostTick(dt) {
  if ((NET.snapT -= dt) > 0) return; NET.snapT = .05;
  const b = [], live = new Set();
  for (const bl of blocks) {
    live.add(bl.id); const p = bl.body.position, q = bl.body.quaternion, o = NET.sent.get(bl.id);
    const c = [r3(p.x), r3(p.y), r3(p.z), r3(q.x), r3(q.y), r3(q.z), r3(q.w)];
    if (!o || Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) + Math.abs(o[2] - c[2]) > .01 || Math.abs(o[3] - c[3]) + Math.abs(o[4] - c[4]) + Math.abs(o[5] - c[5]) + Math.abs(o[6] - c[6]) > .006) { NET.sent.set(bl.id, c); b.push([bl.id, ...c]); }
  }
  const br = []; for (const id of NET.sent.keys()) if (!live.has(id)) { br.push(id); NET.sent.delete(id); }
  if (NET.lobby.length < 2) { NET.evq.length = 0; return; }
  const v = x => x.body.velocity, P = x => x.body.position;
  netSend({ t: 'snap', s: [S.state, S.time, S.round, S.cdT, S.curTop, S.towerTop, S.towerHalfW, S.excite, S.shake, S.matchOver ? 1 : 0, S.rampCd, S.cataCd, rules(), S.hill ? S.hill.x : null, S.hill ? S.hill.y : null, S.hill ? S.hill.z : null, S.lavaY], b, br,
    p: S.survivors.map(p => [P(p).x, P(p).y, P(p).z, v(p).x, v(p).y, v(p).z, p.face, p.alive ? 1 : 0, p.grounded ? 1 : 0, p.shoveCd > .8 ? 1 : 0, p.mesh.visible ? 1 : 0, p.score, p.roundPts, p.stars, pwKeys(p.pw), pwKeys(p.next), p.kickT > .25 ? 1 : 0, p.item || '', p.shieldT > 0 ? p.shieldT : 0, p.gliding ? 1 : 0, p.glideT || 0, p.hillT || 0]),
    l: S.launchers.map(L => [L.aimX, L.power, L.charging ? 1 : 0, L.type, typeof L.next === 'number' ? L.next : -1, L.cd, L.score, L.roundPts, L.stars, pwKeys(L.pw), pwKeys(L.next), L.active ? L.active.id : 0, L.flung ? 1 : 0]),
    q: projs.map(q => [q.id, q.type, S.launchers.indexOf(q.owner), q.t, q.parts[0].kicked ? 1 : 0, q.parts.flatMap(r => { const p = r.body.position, o = r.body.quaternion; return [p.x, p.y, p.z, o.x, o.y, o.z, o.w]; })]),
    k: pickups.map(pk => [pk.id, pk.k, pk.pos.x, pk.pos.y, pk.pos.z]),
    e: NET.evq });
  NET.evq = [];
}
function netEnd(w, champ) {
  const bank = {}; for (const p of [...S.survivors.filter(p => !p.from), ...S.launchers]) if (p.kind === 'remote' && p.owner != null) bank[p.owner] = 1 + (p.roundStars || 0);
  netSend({ t: 'end', ko: S.endByKo, title: $('#endTitle').innerHTML, rows: $('#endRows').innerHTML, stats: $('#stats').innerHTML, bank, matchOver: S.matchOver, win: w ? w.owner ?? null : null, champ: champ ? champ.owner ?? null : null });
}
function hostToLobby() { netSend({ t: 'lobbyback' }); toMenu(); roomInfo(); }

// ---- client side ----
function clientRecv(m) {
  if (m.t === 'lobby') { NET.lobby = m.players; renderLobby(); return; }
  if (m.t === 'hostgone') return netLeave('The host left the game.');
  if (m.t === 'lobbyback') { if (S.mode === 'online') toMenu(); return; }
  if (m.t === 'match') {
    clearActors(); while (projs.length) removeProj(projs[0]);
    S.mode = 'online'; S.matchOver = false; S.paused = false; let li = 0;
    for (const a of m.roster) {
      const kind = a.o === NET.id ? 'human' : a.o != null ? 'remote' : 'bot';
      if (a.r === 's') { const p = makeSurvivor(a.n, a.c, kind, a.h); p.owner = a.o; S.survivors.push(p); }
      else { const L = makeLauncher(a.n, a.c, kind, li++, a.h); L.owner = a.o; S.launchers.push(L); }
    }
    for (const a of [...S.survivors, ...S.launchers]) if (a.kind === 'remote') nameTag(a);
    $('#menu').classList.add('hidden'); $('#online').classList.add('hidden'); ensureAudio();
    return;
  }
  if (!netClient()) return;
  if (m.t === 'round') {
    S.round = m.round; unfling(); clearPickups(); if (m.ct && Array.isArray(m.ct.ops)) (m.ct.gid ? registerGalTower(m.ct) : registerMyTower(m.ct)); buildTower(m.key, m.seed); while (projs.length) removeProj(projs[0]);
    NET.bmap.clear(); for (const bl of blocks) NET.bmap.set(bl.id, bl);
    if (m.full) {
      const keep = new Set(m.full.map(a => a[0]));
      for (const bl of blocks.slice()) if (!keep.has(bl.id)) dropBlock(bl);
      for (const a of m.full) { const bl = NET.bmap.get(a[0]); if (bl) { bl.body.position.set(a[1], a[2], a[3]); bl.body.quaternion.set(a[4], a[5], a[6], a[7]); } }
    }
    for (const p of S.survivors) { p.alive = true; p.mesh.visible = true; p.mesh.rotation.set(0, Math.PI, 0); p.tgt = null; }
    for (const L of S.launchers) { L.active = null; L.charging = false; L.power = 0; }
    S.state = 'countdown'; S.endAll = null; NET.endT = 0; camYaw = 0; recReset();
    $('#pause').classList.add('hidden'); showRoundUI();
    return;
  }
  if (m.t === 'snap') return applySnap(m);
  if (m.t === 'rows') { NET.endRows = m.rows; if (S.state === 'end') endRows(); return; }
  if (m.t === 'end') {
    S.state = 'end'; NET.endT = 1.8; S.matchOver = m.matchOver; releaseMouse();
    $('#endTitle').innerHTML = m.title; NET.endRows = m.rows; $('#stats').innerHTML = m.stats || ''; $('#bankNote').innerHTML = ''; if (m.bank) bankStars(m.bank[NET.id]);
    $('#nextBtn').textContent = 'Waiting for the host…'; $('#nextBtn').disabled = true;
    renderShop(); if (m.win === NET.id || m.champ === NET.id) sfx.win();
    if (m.ko) playReplay(S.lastOut);
  }
}
function clientFling(L) {
  const p = makeSurvivor(L.name, L.color, L.kind, L.hat); p.local = L.local; p.owner = L.owner; p.from = L; p.pw = {};
  S.survivors.push(p); L.flung = true; L.mesh.visible = false; L.active = null;
  if (L.kind === 'remote') nameTag(p);
  if (L.local) showRoundUI();
}
function dropBlock(bl) { world.removeBody(bl.body); scene.remove(bl.mesh); freeMesh(bl.mesh); const i = blocks.indexOf(bl); if (i >= 0) blocks.splice(i, 1); NET.bmap.delete(bl.id); }
function applySnap(m) {
  const s = m.s;
  if (S.state !== 'end' || s[0] !== 'end') S.state = s[0];
  S.time = s[1]; S.round = s[2]; S.cdT = s[3]; S.curTop = s[4]; S.towerTop = s[5]; S.towerHalfW = s[6]; S.excite = Math.max(S.excite, s[7]); S.shake = Math.max(S.shake, s[8]); S.matchOver = !!s[9]; S.rampCd = s[10]; S.cataCd = s[11] || 0;
  S.netRules = s[12] || 'classic'; S.hill = s[13] != null ? { x: s[13], y: s[14], z: s[15] } : null; S.lavaY = s[16] ?? null;
  for (const [t, a] of m.e || []) if (t === 'fling') { const L = S.launchers[a[0]]; if (L && !L.flung) clientFling(L); } // new survivors first, so the player list lines up
  for (const a of m.b) { const bl = NET.bmap.get(a[0]); if (bl) bl.tgt = a; }
  for (const id of m.br) { const bl = NET.bmap.get(id); if (bl) dropBlock(bl); }
  m.p.forEach((a, i) => {
    const p = S.survivors[i]; if (!p) return;
    if (!p.tgt) p.body.position.set(a[0], a[1], a[2]);
    p.tgt = a; p.body.velocity.set(a[3], a[4], a[5]); p.face = a[6];
    const alive = !!a[7];
    if (p.alive && !alive) { S.lastOut = p; p.mesh.rotation.z = Math.PI / 2; if (p.local) flash('You fell!', 1200, true); }
    else if (!p.alive && alive) p.mesh.rotation.z = 0;
    p.alive = alive; p.grounded = !!a[8]; if (a[9] && !p._sh) p.mesh.scale.setScalar(1.25); p._sh = a[9]; p.shoveCd = a[9] ? 1 : 0;
    if (a[16] && !p._kk) p.kickT = .38; p._kk = a[16];
    p.item = a[17] || null; p.shieldT = a[18] || 0; p.gliding = !!a[19]; p.glideT = a[20] || 0; p.hillT = a[21] || 0;
    p.mesh.visible = !!a[10]; p.score = a[11]; p.roundPts = a[12]; p.stars = a[13]; p.pw = pwObj(a[14]); p.next = pwObj(a[15]);
  });
  m.l.forEach((a, i) => {
    const L = S.launchers[i]; if (!L) return;
    if (!L.local) { L.aimX = a[0]; L.power = a[1]; L.charging = !!a[2]; }
    L.type = a[3]; L.next = a[4] >= 0 ? a[4] : pwObj(a[10]); L.cd = a[5]; L.score = a[6]; L.roundPts = a[7]; L.stars = a[8]; L.pw = pwObj(a[9]); L.activeId = a[11];
  });
  const kseen = new Set();
  for (const [id, k, x, y, z] of m.k || []) { kseen.add(id); let pk = pickups.find(q => q.id === id); if (!pk) pk = addPickup(k, null, id); pk.pos.set(x, y, z); }
  for (const pk of pickups.slice()) if (!kseen.has(pk.id)) removePickup(pk);
  const seen = new Set();
  for (const a of m.q) {
    const [id, type, oi, t, kicked, flat] = a; seen.add(id);
    let q = projs.find(x => x.id === id);
    if (!q) {
      const L = S.launchers[oi]; if (!L) continue;
      const t0 = L.type; L.type = type; q = launch(L, id); L.type = t0;
      q.parts.forEach((r, j) => { r.body.position.set(flat[j * 7], flat[j * 7 + 1], flat[j * 7 + 2]); r.body.quaternion.set(flat[j * 7 + 3], flat[j * 7 + 4], flat[j * 7 + 5], flat[j * 7 + 6]); });
    }
    q.t = t; q.parts[0].kicked = !!kicked; q.tgt = flat;
  }
  for (const q of projs.slice()) if (!seen.has(q.id)) removeProj(q);
  for (const L of S.launchers) L.active = projs.find(q => q.id === L.activeId) || null;
  for (const [t, a] of m.e || []) {
    if (t === 'sfx') { const f = sfx[a[0]]; if (f) f(...a.slice(1)); }
    else if (t === 'flash') flash(a[0], a[1]);
    else if (t === 'you') { if (a[0] === NET.id) flash(a[1], 1000, true); }
    else if (t === 'cata') swingCatapult();
    else if (t === 'burst') burst(...a); else if (t === 'puff') puff(...a); else if (t === 'feed') feed(...a); else if (t === 'thump') thump(a[0]);
  }
  // the shop follows what the host has: re-draw it when my stars or picks change
  const me = [...S.survivors, ...S.launchers].find(p => p.local);
  if (me) { const sig = me.stars + '|' + pwKeys(me.next); if (sig !== NET.sig) { NET.sig = sig; if (S.state === 'end') renderShop(); } }
}
const tmpQ = new CANNON.Quaternion();
function lerpBody(body, a, o, k) {
  const p = body.position, d = Math.abs(a[o] - p.x) + Math.abs(a[o + 1] - p.y) + Math.abs(a[o + 2] - p.z), kk = d > 4 ? 1 : k;
  p.x += (a[o] - p.x) * kk; p.y += (a[o + 1] - p.y) * kk; p.z += (a[o + 2] - p.z) * kk;
  if (a.length > o + 6) { tmpQ.set(a[o + 3], a[o + 4], a[o + 5], a[o + 6]); body.quaternion.slerp(tmpQ, kk, body.quaternion); }
}
function clientUpdate(dt) {
  S.clock += dt; seaU.uTime.value = S.clock;
  if (tapped.has('Escape') || anyPadTap(9)) { if (!$('#settings').classList.contains('hidden')) closeSettings(); else setPaused($('#pause').classList.contains('hidden')); }
  if (S.state === 'end' && NET.endT > 0 && (NET.endT -= dt) <= 0) $('#end').classList.remove('hidden');
  if (S.state === 'countdown') { S.cdT -= dt; }
  const menuUp = !$('#pause').classList.contains('hidden') || !$('#settings').classList.contains('hidden');
  const me = S.survivors.find(p => p.local), L = S.launchers.find(l => l.local), out = { t: 'in' };
  if (me && me.alive && S.state !== 'end') {
    const inp = menuUp ? { mx: 0, mz: 0, jump: false, shove: false } : survivorInput();
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    out.mx = fx * inp.mz + rx * inp.mx; out.mz = fz * inp.mz + rz * inp.mx; out.jump = inp.jump; if (inp.shove) NET.shove = true; if (inp.kick) NET.kick = true; if (inp.use) NET.use = true;
  }
  if (L && !L.flung && S.state !== 'end') {
    const inp = menuUp ? { aim: 0, boost: false, charge: false } : launcherInput();
    const driving = L.active && L.active.type === 2 && L.active.t < 3.5 && !L.active.parts[0].kicked;
    let steer = 0;
    if (inp.point) { L.aimX = clamp(inp.point.x / lipFan(), -3.4, 3.4); if (!L.charging) L.power = clamp((inp.point.y - 1.6) / (Math.max(3, S.curTop) - 1), 0, 1); }
    if (driving) { const b = L.active.parts[0].body; steer = inp.point ? clamp((L.aimX - b.position.x) / 1.2, -1, 1) : inp.aim; }
    else if (!inp.point) L.aimX = clamp(L.aimX + inp.aim * 5 * dt, -3.4, 3.4);
    if (inp.fire && !driving) NET.fire = true;
    if (inp.charge) { if (!L.charging) { L.charging = true; L.chT = 0; } L.chT += dt; L.power = .5 - .5 * Math.cos(L.chT * 3.2); }
    else if (L.charging) { L.charging = false; NET.fire = true; }
    if (inp.cata) NET.cata = true; if (inp.fling) NET.fling = true;
    Object.assign(out, { aimX: L.aimX, power: L.power, charging: L.charging, steer, boost: !!inp.boost, cataX: inp.point ? inp.point.x : L.aimX * lipFan() });
  }
  if ((NET.inT -= dt) <= 0 || NET.shove || NET.kick || NET.use || NET.fire || NET.cata || NET.fling) { NET.inT = 1 / 30; out.kick = NET.kick; NET.kick = false; out.use = NET.use; NET.use = false; out.shove = NET.shove; out.fire = NET.fire; out.cata = NET.cata; out.fling = NET.fling; NET.shove = NET.fire = NET.cata = NET.fling = false; netSend(out); }
  // ease everything toward the host's latest snapshot
  const k = Math.min(1, dt * 14);
  for (const bl of blocks) if (bl.tgt) lerpBody(bl.body, bl.tgt, 1, k);
  for (const p of S.survivors) if (p.tgt) lerpBody(p.body, p.tgt, 0, k);
  for (const q of projs) if (q.tgt) q.parts.forEach((r, j) => lerpBody(r.body, q.tgt, j * 7, Math.min(1, dt * 18)));
}
function remoteLauncherInput(L) {
  const n = L.netIn || {};
  if (typeof n.aimX === 'number') L.aimX = clamp(n.aimX, -3.4, 3.4);
  if (typeof n.power === 'number') L.power = clamp(n.power, 0, 1);
  L.charging = !!n.charging; const cata = !!n.cata, fling = !!n.fling; n.cata = n.fling = false;
  if (n.fire) { n.fire = false; n.fireUntil = S.clock + .4; } // a click that lands just before the ramp is free still counts
  const fire = S.clock < (n.fireUntil || 0); if (fire && L.cd <= 0 && S.rampCd <= 0 && S.state === 'play') n.fireUntil = 0;
  return { aim: clamp(+n.steer || 0, -1, 1), boost: !!n.boost, charge: false, fire, cata, fling, point: null, cataX: typeof n.cataX === 'number' ? n.cataX : null };
}
$('#onlineBtn').addEventListener('click', () => showOnline('setup'));
$('#olHost').addEventListener('click', hostGame);
$('#olHostCode').addEventListener('click', hostCode);
$('#olJoinCode').addEventListener('click', joinCode);
$('#olRoomsBtn').addEventListener('click', listRooms);
$('#olCode').addEventListener('keydown', e => { if (e.key === 'Enter') joinCode(); });
$('#olJoin').addEventListener('click', joinGame);
$('#olAddr').addEventListener('keydown', e => { if (e.key === 'Enter') joinGame(); });
$('#olBack').addEventListener('click', () => { if (NET.mode || NET.hosting) netLeave(); else { $('#online').classList.add('hidden'); $('#menu').classList.remove('hidden'); setTimeout(() => $('#onlineBtn').focus(), 0); } });
for (const [id, role] of [['#olTower', 'tower'], ['#olRamp', 'ramp']]) $(id).addEventListener('click', () => {
  if (NET.mode === 'host') setRole(NET.lobby.find(p => p.id === 0), role); else if (NET.mode === 'client') netSend({ t: 'role', role });
});
$('#olStart').addEventListener('click', () => { if (NET.mode === 'host') { ensureAudio(); setupMatch('online'); roomInfo(); canvas.focus(); } });
if (!canNet()) $('#onlineBtn em').textContent = 'Needs the desktop app (Cadieux Creations launcher or Linux build)';

