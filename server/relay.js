// The Collapse online relay: a tiny WebSocket server with no dependencies.
// The desktop app starts one when you host a game; it can also run on its own on a server:
//   node relay.js [port]
// Each room has one host. Messages from joiners go to the host, tagged with the joiner's id.
// Messages from the host go to one joiner (when they carry "to") or to every joiner.
// Players reach it over WebSocket (the desktop app's own server on your network) or over plain HTTP
// (the room-code server on the internet: some web hosts don't let WebSockets in):
//   POST /api/open  {first message}      -> { token, msgs }   first message: {t:'host'} or {t:'join', room, name}
//   POST /api/send  { token, msgs: [] }  -> { ok }
//   GET  /api/poll?token=...             -> { msgs }          waits up to 20 s for something to arrive
// Hosting with no room (or room '*') gets a fresh 4-letter room code.
// It also keeps a small gallery of towers people built in the editor:
//   GET /api/towers -> { towers: [{ id, name, by, pieces, code, at, plays }] }    POST /api/towers { name, by, code }
//   POST /api/towers/play { id } counts a play.   GET /api/rooms lists the games hosted with "open" (anyone can join).
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MSG = 4 * 1024 * 1024;

function frame(str) {
  const p = Buffer.from(str), n = p.length;
  const h = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0x81, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; })()]);
  return Buffer.concat([h, p]);
}

function start(port = 7777, { host = '0.0.0.0', log = () => {} } = {}) {
  const rooms = new Map(); // room -> { host: conn, peers: Map<id, conn> }
  let nextId = 1;
  const send = (c, msg) => { if (!c.dead) c.push(typeof msg === 'string' ? msg : JSON.stringify(msg)); };
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O: they look like 1 and 0
  const newCode = () => { for (let n = 0; n < 200; n++) { let c = ''; for (let i = 0; i < 4; i++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]; if (!rooms.has(c)) return c; } return crypto.randomBytes(4).toString('hex').toUpperCase(); };

  function leave(c) {
    if (c.dead) return; c.dead = true; c.close();
    const r = rooms.get(c.room); if (!r) return;
    if (c.isHost) { for (const p of r.peers.values()) { send(p, { t: 'hostgone' }); p.end(); } rooms.delete(c.room); log(`room ${c.room} closed`); }
    else { r.peers.delete(c.id); send(r.host, { t: 'left', id: c.id }); }
  }

  function handle(c, text) {
    let m; try { m = JSON.parse(text); } catch (e) { return; }
    if (!c.room) { // the first message says whether this connection hosts or joins
      let room = String(m.room || (c.http ? '*' : 'lan')).slice(0, 32).toUpperCase();
      if (m.t === 'host') {
        if (room === '*') room = newCode();
        if (rooms.has(room)) { send(c, { t: 'error', msg: 'That room is already being hosted.' }); return c.end(); }
        rooms.set(room, { host: c, peers: new Map(), open: !!m.open && c.http, name: String(m.name || 'Someone').replace(/[\u0000-\u001f<>]/g, '').slice(0, 16), playing: false, rules: '', at: Date.now() }); c.room = room; c.isHost = true; send(c, { t: 'hosted', room }); log(`room ${room} hosted`);
      } else if (m.t === 'join') {
        const r = rooms.get(room);
        if (!r) { send(c, { t: 'error', msg: c.http ? 'No game has that room code. Check it with the host.' : 'No game is being hosted there.' }); return c.end(); }
        if (r.peers.size >= 11) { send(c, { t: 'error', msg: 'That game is full.' }); return c.end(); }
        c.room = room; r.peers.set(c.id, c); send(c, { t: 'joined', id: c.id }); send(r.host, { t: 'peer', id: c.id, name: String(m.name || 'Player').slice(0, 16) });
      }
      return;
    }
    const r = rooms.get(c.room); if (!r) return;
    if (c.isHost && m.t === 'roominfo') { // the host keeps its listing up to date; not passed on to players
      if (m.open != null) r.open = !!m.open && !!c.http; r.playing = !!m.playing; r.rules = String(m.rules || '').slice(0, 30); return;
    }
    if (c.isHost) { if (m.to) { const p = r.peers.get(m.to); if (p) send(p, text); } else for (const p of r.peers.values()) send(p, text); }
    else { m.from = c.id; send(r.host, m); }
  }

  function parse(c) {
    for (;;) {
      const b = c.buf; if (b.length < 2) return;
      const fin = b[0] & 0x80, op = b[0] & 15, masked = b[1] & 0x80; let len = b[1] & 127, o = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); o = 4; }
      else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); o = 10; }
      if (len > MAX_MSG) return leave(c);
      const mo = o; if (masked) o += 4; if (b.length < o + len) return;
      const data = Buffer.from(b.subarray(o, o + len));
      if (masked) for (let i = 0; i < len; i++) data[i] ^= b[mo + (i & 3)];
      c.buf = b.subarray(o + len);
      if (op === 8) return leave(c);
      if (op === 9) { c.sock.write(Buffer.concat([Buffer.from([0x8a, data.length]), data])); continue; }
      if (op === 1 || op === 0) { c.frag.push(data); if (fin) { const t = Buffer.concat(c.frag).toString('utf8'); c.frag = []; handle(c, t); } }
    }
  }

  // ---- HTTP players: each has a token, an outbox and at most one waiting poll ----
  const hconns = new Map();
  function httpConn() {
    const c = { id: nextId++, http: true, token: crypto.randomBytes(18).toString('base64url'), room: null, isHost: false, dead: false, box: [], wait: null, seen: Date.now(),
      push: t => { c.box.push(t); if (c.box.length > 4000) c.box.splice(0, c.box.length - 4000); flush(c); },
      end: () => { c.ending = true; flush(c); setTimeout(() => leave(c), 3000); },
      close: () => { hconns.delete(c.token); flush(c); } };
    hconns.set(c.token, c); return c;
  }
  function flush(c) { if (c.wait && (c.box.length || c.dead || c.ending)) { const w = c.wait; c.wait = null; clearTimeout(w.timer); reply(w.res, 200, { msgs: c.box.splice(0), closed: c.dead || c.ending || undefined }); } }
  const sweeper = setInterval(() => { const now = Date.now(); for (const c of hconns.values()) if (!c.wait && now - c.seen > 30000) leave(c); for (const [ip, t] of posts) if (now - t[t.length - 1] > 3600e3) posts.delete(ip); for (const [k, t] of played) if (now - t > 3600e3) played.delete(k); }, 5000);
  const reply = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };
  const body = (req, max) => new Promise((ok, no) => { let n = 0; const parts = []; req.on('data', d => { n += d.length; if (n > max) { no(new Error('too big')); req.destroy(); } else parts.push(d); }); req.on('end', () => { try { ok(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}')); } catch (e) { no(e); } }); req.on('error', no); });

  // ---- the tower gallery ----
  const dataDir = process.env.COLLAPSE_DATA || path.join(__dirname, 'data'), galleryFile = path.join(dataDir, 'towers.json');
  let gallery = []; try { gallery = JSON.parse(fs.readFileSync(galleryFile, 'utf8')); } catch (_) {}
  const saveGallery = () => { try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(galleryFile + '.tmp', JSON.stringify(gallery)); fs.renameSync(galleryFile + '.tmp', galleryFile); } catch (e) { log('gallery not saved: ' + e.message); } };
  const posts = new Map(); // ip -> recent post times, so one person can't flood the gallery
  const played = new Map(); // "ip id" -> when that player last counted a play of that tower
  let saveT = null; const saveSoon = () => { if (!saveT) saveT = setTimeout(() => { saveT = null; saveGallery(); }, 5000); };
  const clean = (t, n) => String(t || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);

  async function api(req, res, url) {
    if (req.method === 'OPTIONS') return reply(res, 204, {});
    try {
      if (url.pathname === '/api/open' && req.method === 'POST') {
        const m = await body(req, 4096), c = httpConn(); handle(c, JSON.stringify(m));
        return reply(res, 200, { token: c.token, msgs: c.box.splice(0) });
      }
      if (url.pathname === '/api/send' && req.method === 'POST') {
        const m = await body(req, MAX_MSG), c = hconns.get(m.token); if (!c || c.dead) return reply(res, 410, { error: 'gone' });
        c.seen = Date.now(); for (const t of Array.isArray(m.msgs) ? m.msgs : []) if (typeof t === 'string') handle(c, t);
        return reply(res, 200, { ok: true });
      }
      if (url.pathname === '/api/poll' && req.method === 'GET') {
        const c = hconns.get(url.searchParams.get('token') || ''); if (!c || c.dead) return reply(res, 410, { error: 'gone', msgs: [] });
        c.seen = Date.now();
        if (c.wait) { const w = c.wait; c.wait = null; clearTimeout(w.timer); reply(w.res, 200, { msgs: [] }); }
        if (c.box.length || c.ending) return reply(res, 200, { msgs: c.box.splice(0), closed: c.ending || undefined });
        c.wait = { res, timer: setTimeout(() => { if (c.wait && c.wait.res === res) { c.wait = null; c.seen = Date.now(); reply(res, 200, { msgs: [] }); } }, 20000) };
        req.on('close', () => { if (c.wait && c.wait.res === res) { clearTimeout(c.wait.timer); c.wait = null; c.seen = Date.now(); } });
        return;
      }
      if (url.pathname === '/api/close' && req.method === 'POST') { const m = await body(req, 4096), c = hconns.get(m.token); if (c) leave(c); return reply(res, 200, { ok: true }); }
      if (url.pathname === '/api/rooms' && req.method === 'GET') {
        const list = [...rooms.entries()].filter(([, r]) => r.open && !r.host.dead && r.peers.size < 11).map(([room, r]) => ({ room, name: r.name, players: r.peers.size + 1, playing: r.playing, rules: r.rules }))
          .sort((a, b) => a.playing - b.playing || b.players - a.players).slice(0, 20);
        return reply(res, 200, { rooms: list });
      }
      if (url.pathname === '/api/towers/play' && req.method === 'POST') { // a gallery tower was played: count it (once an hour per player per tower)
        const m = await body(req, 1024), t = gallery.find(g => g.id === String(m.id || '')); if (!t) return reply(res, 404, { error: 'no such tower' });
        const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(), key = ip + ' ' + t.id, now = Date.now();
        if (!(now - (played.get(key) || 0) < 3600e3)) { played.set(key, now); t.plays = (t.plays || 0) + 1; saveSoon(); }
        return reply(res, 200, { ok: true, plays: t.plays || 0 });
      }
      if (url.pathname === '/api/towers' && req.method === 'GET') { // the newest 40 and the 20 most played
        const list = gallery.slice(-40).reverse(); for (const t of gallery.slice().sort((a, b) => (b.plays || 0) - (a.plays || 0))) { if (list.length >= 60) break; if (!list.includes(t)) list.push(t); }
        return reply(res, 200, { towers: list });
      }
      if (url.pathname === '/api/towers' && req.method === 'POST') {
        const m = await body(req, 16384), code = String(m.code || '');
        if (!/^CT1\.[A-Za-z0-9_-]{8,12000}$/.test(code)) return reply(res, 400, { error: 'That isn\'t a tower code.' });
        const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(), now = Date.now();
        const recent = (posts.get(ip) || []).filter(t => now - t < 3600e3); if (recent.length >= 10) return reply(res, 429, { error: 'That\'s a lot of towers! Try again in a while.' });
        recent.push(now); posts.set(ip, recent);
        if (gallery.some(t => t.code === code)) return reply(res, 200, { ok: true, dup: true });
        const t = { id: crypto.randomBytes(5).toString('hex'), name: clean(m.name, 24) || 'A tower', by: clean(m.by, 16) || 'Someone', pieces: Math.max(0, Math.min(999, m.pieces | 0)), code, at: now, plays: 0 };
        gallery.push(t); if (gallery.length > 500) gallery.splice(0, gallery.length - 500); saveGallery(); log(`tower "${t.name}" by ${t.by}`);
        return reply(res, 200, { ok: true, id: t.id });
      }
      reply(res, 404, { error: 'not found' });
    } catch (e) { reply(res, 400, { error: 'bad request' }); }
  }

  const srv = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) return api(req, res, url);
    res.writeHead(200, { 'content-type': 'text/plain', 'access-control-allow-origin': '*' }); res.end(`The Collapse server · ${rooms.size} game${rooms.size === 1 ? '' : 's'} running\n`);
  });
  srv.on('upgrade', (req, sock) => {
    const key = req.headers['sec-websocket-key']; if (!key) return sock.destroy();
    const acc = crypto.createHash('sha1').update(key + GUID).digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acc}\r\n\r\n`);
    sock.setNoDelay(true);
    sock.setTimeout(45000, () => leave(c)); // nothing heard for 45 s (not even a pong): the connection is gone
    const c = { id: nextId++, sock, room: null, isHost: false, buf: Buffer.alloc(0), frag: [], dead: false,
      push: t => sock.write(frame(t)), end: () => sock.end(), close: () => sock.destroy() };
    conns.add(c); sock.on('close', () => conns.delete(c));
    sock.on('data', d => { c.buf = c.buf.length ? Buffer.concat([c.buf, d]) : d; parse(c); });
    sock.on('end', () => leave(c)); // http servers allow half-open sockets, so a peer that goes away only sends 'end'
    sock.on('close', () => leave(c)); sock.on('error', () => leave(c));
  });
  const conns = new Set();
  const pinger = setInterval(() => { for (const c of conns) if (!c.dead) c.sock.write(Buffer.from([0x89, 0])); }, 15000);
  srv.on('close', () => { clearInterval(pinger); clearInterval(sweeper); if (saveT) { clearTimeout(saveT); saveGallery(); } });
  srv.listen(port, host);
  return srv;
}

module.exports = { start };
if (require.main === module) {
  const port = +process.argv[2] || +process.env.PORT || 7777;
  start(port, { log: m => console.log(new Date().toISOString(), m) }).on('listening', () => console.log(`The Collapse relay listening on port ${port}`));
}
