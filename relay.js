// The Collapse online relay: a tiny WebSocket server with no dependencies.
// The desktop app starts one when you host a game; it can also run on its own on a server:
//   node relay.js [port]
// Each room has one host. Messages from joiners go to the host, tagged with the joiner's id.
// Messages from the host go to one joiner (when they carry "to") or to every joiner.
const http = require('http');
const crypto = require('crypto');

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
  const send = (c, msg) => { if (!c.dead) c.sock.write(frame(typeof msg === 'string' ? msg : JSON.stringify(msg))); };

  function leave(c) {
    if (c.dead) return; c.dead = true; c.sock.destroy();
    const r = rooms.get(c.room); if (!r) return;
    if (c.isHost) { for (const p of r.peers.values()) { send(p, { t: 'hostgone' }); p.sock.end(); } rooms.delete(c.room); log(`room ${c.room} closed`); }
    else { r.peers.delete(c.id); send(r.host, { t: 'left', id: c.id }); }
  }

  function handle(c, text) {
    let m; try { m = JSON.parse(text); } catch (e) { return; }
    if (!c.room) { // the first message says whether this connection hosts or joins
      const room = String(m.room || 'lan').slice(0, 32);
      if (m.t === 'host') {
        if (rooms.has(room)) { send(c, { t: 'error', msg: 'That room is already being hosted.' }); return c.sock.end(); }
        rooms.set(room, { host: c, peers: new Map() }); c.room = room; c.isHost = true; send(c, { t: 'hosted', room }); log(`room ${room} hosted`);
      } else if (m.t === 'join') {
        const r = rooms.get(room);
        if (!r) { send(c, { t: 'error', msg: 'No game is being hosted there.' }); return c.sock.end(); }
        c.room = room; r.peers.set(c.id, c); send(c, { t: 'joined', id: c.id }); send(r.host, { t: 'peer', id: c.id, name: String(m.name || 'Player').slice(0, 16) });
      }
      return;
    }
    const r = rooms.get(c.room); if (!r) return;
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

  const srv = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('The Collapse relay\n'); });
  srv.on('upgrade', (req, sock) => {
    const key = req.headers['sec-websocket-key']; if (!key) return sock.destroy();
    const acc = crypto.createHash('sha1').update(key + GUID).digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acc}\r\n\r\n`);
    sock.setNoDelay(true);
    sock.setTimeout(45000, () => leave(c)); // nothing heard for 45 s (not even a pong): the connection is gone
    const c = { id: nextId++, sock, room: null, isHost: false, buf: Buffer.alloc(0), frag: [], dead: false };
    conns.add(c); sock.on('close', () => conns.delete(c));
    sock.on('data', d => { c.buf = c.buf.length ? Buffer.concat([c.buf, d]) : d; parse(c); });
    sock.on('end', () => leave(c)); // http servers allow half-open sockets, so a peer that goes away only sends 'end'
    sock.on('close', () => leave(c)); sock.on('error', () => leave(c));
  });
  const conns = new Set();
  const pinger = setInterval(() => { for (const c of conns) if (!c.dead) c.sock.write(Buffer.from([0x89, 0])); }, 15000);
  srv.on('close', () => clearInterval(pinger));
  srv.listen(port, host);
  return srv;
}

module.exports = { start };
if (require.main === module) {
  const port = +process.argv[2] || 7777;
  start(port, { log: m => console.log(new Date().toISOString(), m) }).on('listening', () => console.log(`The Collapse relay listening on port ${port}`));
}
