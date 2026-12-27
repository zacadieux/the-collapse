// ---------- tower ----------
// Each round picks a layout. Blocks come in three kinds: sandstone (normal), wood (light, easy to knock off) and steel (heavy anchors).
const woodBlockMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: .8 });
const steelMat = new THREE.MeshStandardMaterial({ map: metalTex, metalness: .65, roughness: .35 });
// window blocks: an arched window with a lit pane (the glow map lights only the glass)
const winDraw = glow => (g, w, h) => {
  g.fillStyle = glow ? '#000' : '#ffffff'; g.fillRect(0, 0, w, h);
  if (!glow) { speckle(g, w, h, 700, ['#d8d0c4', '#efe8dc', '#c9bfb0'], .3, .8, 1, 3); g.strokeStyle = 'rgba(120,90,60,.35)'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6); }
  const arch = (pad, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(40 + pad, 108 - pad); g.lineTo(40 + pad, 56); g.arc(64, 56, 24 - pad, Math.PI, 0); g.lineTo(88 - pad, 108 - pad); g.closePath(); g.fill(); };
  if (!glow) arch(-6, 'rgba(90,60,40,.55)');
  arch(0, glow ? '#ffffff' : '#2a1d3a');
  g.fillStyle = glow ? '#000' : '#3b2a4a'; g.fillRect(62, 34, 4, 74); g.fillRect(40, 70, 48, 4); // mullions
  if (!glow) { g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(46, 50, 8, 16); }
};
const winTex = canvasTex(128, 128, winDraw(false)), winGlow = canvasTex(128, 128, winDraw(true));
const matCache = new Map();
function stoneMat(color, kind = 'plain') {
  const key = color + kind; if (matCache.has(key)) return matCache.get(key);
  const m = kind === 'window' ? new THREE.MeshStandardMaterial({ color, map: winTex, emissive: '#ffb347', emissiveMap: winGlow, emissiveIntensity: .9, roughness: .8 })
    : new THREE.MeshStandardMaterial({ color, map: stoneTex, roughness: kind === 'top' ? .55 : .85 });
  m.userData.keep = true; matCache.set(key, m); return m;
}
// each tower has its own palette: wall stones, the band course every third layer, corner stones and the top
const STYLES = {
  sand: { wall: ['#efe0c2', '#e2cfa9', '#f6ead3', '#d9c29a'], band: '#ff4d6d', corner: '#c9a77a', top: '#ffd23f', win: '#f3e3c6', flag: '#ff4d6d' },
  terracotta: { wall: ['#df8f5f', '#cf7a4d', '#e7a271', '#d38455'], band: '#2fd3c6', corner: '#a85a37', top: '#ffd23f', win: '#e9a576', flag: '#2fd3c6' },
  granite: { wall: ['#cfc9be', '#bdb6aa', '#dbd5cb', '#c4bdb1'], band: '#3f6fb5', corner: '#948c80', top: '#ebe5da', win: '#d3cdc2', flag: '#3f6fb5' },
  marble: { wall: ['#f6f1e8', '#ece5d8', '#fbf8f2'], band: '#2fd3c6', corner: '#d6cdbd', top: '#ff4d6d', win: '#f1ebe0', flag: '#ff4d6d' },
  moss: { wall: ['#bdb893', '#aca77f', '#c9c5a0', '#b3ae88'], band: '#7a9a62', corner: '#8f8a6c', top: '#8fc46a', win: '#c2bd98', flag: '#7a9a62' },
  navy: { wall: ['#eadbc3', '#dccaaa', '#f2e6d2'], band: '#2a4a8a', corner: '#b89a73', top: '#ffd23f', win: '#ecdcc4', flag: '#2a4a8a' },
  lighthouse: { wall: ['#fbf7ef', '#f2ece0'], band: '#e23b4e', corner: '#a9a397', top: '#c4beb2', win: '#fbf7ef', flag: '#e23b4e', stripes: true },
};
const BLOCK = { stone: { density: 4 }, wood: { density: 2.8 }, steel: { density: 6 } }; // kept within ~2x of each other so tall mixed stacks stay stable
// Towers are built from pieces on a grid of B-sized cells: cubes, pillars (1x1, several cells tall),
// beams (long and half a cell thick: lintels over arches, deck planks for platforms) and slabs.
// Each piece drops onto whatever is already in its footprint, so arches and platforms stack themselves.
const geoCache = new Map();
function pieceGeo(sx, sy, sz) {
  const key = `${sx},${sy},${sz}`; if (geoCache.has(key)) return geoCache.get(key);
  const w = sx * B * .98, h = sy * B * .98, d = sz * B * .98, g = roundedBox(w, h, d, .07, 2), uv = g.attributes.uv, n = uv.count / 6;
  const sc = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]]; // texture repeats once per cell on every face
  for (let f = 0; f < 6; f++) for (let i = f * n; i < (f + 1) * n; i++) uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(sc[f][0])), uv.getY(i) * Math.max(1, Math.round(sc[f][1] * 2) / 2));
  g.userData.keep = true; geoCache.set(key, g); return g;
}
const shapeCache = new Map();
function pieceShape(sx, sy, sz) {
  const key = `${sx},${sy},${sz}`; if (!shapeCache.has(key)) shapeCache.set(key, new CANNON.Box(new CANNON.Vec3(sx * B * .49, sy * B / 2, sz * B * .49))); // a hair narrower than the grid so neighbours don't grind
  return shapeCache.get(key);
}
const tealMat = new THREE.MeshStandardMaterial({ color: '#2fd3c6', map: stoneTex, roughness: .6 });
function makeBuilder(W, D) {
  const H = Array.from({ length: W }, () => new Array(D).fill(0)); // current top (in cells) of every column
  const pieces = [];
  const api = {
    W, D, H, pieces,
    // put a piece covering cells i..i+sx-1, k..k+sz-1, sy cells tall, on top of whatever is there
    put(i, k, sx, sy, sz, kind = 'stone', look = null, atLeast = 0) {
      if (i < 0 || k < 0 || i + sx > W || k + sz > D) return null;
      let base = atLeast; for (let a = i; a < i + sx; a++) for (let c = k; c < k + sz; c++) base = Math.max(base, H[a][c]);
      for (let a = i; a < i + sx; a++) for (let c = k; c < k + sz; c++) H[a][c] = base + sy;
      const p = { i, k, sx, sy, sz, base, kind, look }; pieces.push(p); return p;
    },
    cube(i, k, kind, look) { return api.put(i, k, 1, 1, 1, kind, look); },
    stack(i, k, n, pick) { for (let j = 0; j < n; j++) api.cube(i, k, pick(H[i][k])); },
    pillar(i, k, h, kind = 'stone') { return api.put(i, k, 1, h, 1, kind, 'pillar'); },
    // an arch: two pillars with a lintel beam across the gap between them
    arch(i, k, span, h, sz = 1) { for (let c = k; c < k + sz; c++) { api.pillar(i, c, h); api.pillar(i + span + 1, c, h); } api.put(i, k, span + 2, .5, sz, 'stone', 'beam'); },
    level(i, k, sx, sz) { let m = 0; for (let a = i; a < i + sx; a++) for (let c = k; c < k + sz; c++) m = Math.max(m, H[a][c]); return m; },
    // a platform: planks running front to back across the whole rectangle, all at one level
    deck(i, k, sx, sz, kind = 'wood') { const lv = api.level(i, k, sx, sz); for (let a = i; a < i + sx; a++) api.put(a, k, 1, .5, sz, kind, 'deck', lv); },
    // short steel legs under one tower of a group: pillars at the corners (and midpoints of long sides), beams, a deck
    foot(x0, z0, w, d, h = 2) {
      const xs = w >= 5 ? [x0, x0 + Math.floor((w - 1) / 2), x0 + w - 1] : [x0, x0 + w - 1];
      for (const i of xs) for (const k of [z0, z0 + d - 1]) api.pillar(i, k, h, 'steel');
      for (const k of [z0, z0 + d - 1]) api.put(x0, k, w, .5, 1, 'stone', 'beam', h);
      api.deck(x0, z0, w, d);
    },
    // grow every column of a rectangle by n cubes
    block(x0, z0, w, d, n) { for (let i = x0; i < x0 + w; i++) for (let k = z0; k < z0 + d; k++) api.stack(i, k, n, pickKind); },
    // a walkway from one tower to another: beams laid side by side, resting on the towers at each end
    span(i, k, sx, sz, alongZ) { if (alongZ) for (let a = i; a < i + sx; a++) api.put(a, k, 1, .5, sz, 'stone', 'beam'); else for (let c = k; c < k + sz; c++) api.put(i, c, sx, .5, 1, 'stone', 'beam'); },
    top() { let m = 0; for (const r of H) for (const v of r) m = Math.max(m, v); return m; },
    // raise the tower on legs: 1x1 pillars set in from the edges, beams across them, then a deck the tower sits on.
    // The footprint on the ground is much smaller than the tower, and shots can go under it.
    // inset: how many columns the top overhangs the legs on each side, so the top is wider than the base
    legs(x0 = 0, w = W, h = 2, inset = 1) {
      const a0 = x0 + inset, a1 = x0 + w - 1 - inset;
      const xs = []; for (let i = a0; i < a1; i += 3) xs.push(i); if (xs[xs.length - 1] !== a1) xs.push(a1);
      const ks = D >= 6 ? [0, Math.floor((D - 1) / 2), D - 1] : [0, D - 1]; // beams under the front and back rows, so no plank end carries a column unsupported
      for (const i of xs) for (const k of ks) { api.pillar(i, k, h, 'steel'); }
      for (const k of ks) api.put(x0, k, w, .5, 1, 'stone', 'beam', h);
      api.deck(x0, 0, w, D);
    },
  };
  return api;
}
const pickKind = y => { const r = Math.random(); return y < 1 ? (r < .25 ? 'steel' : 'stone') : r < .09 ? 'wood' : r < .13 ? 'steel' : 'stone'; };
const TOWERS = {
  block: { name: 'The Block', style: 'sand', W: 15, D: 5, build(b) { b.legs(0, b.W, 2, 3); for (let i = 0; i < b.W; i++) for (let k = 0; k < b.D; k++) b.stack(i, k, 8, pickKind); } },
  ziggurat: { name: 'Ziggurat', style: 'terracotta', W: 14, D: 6, build(b) { b.legs(0, b.W, 2, 3); for (let i = 0; i < b.W; i++) for (let k = 0; k < b.D; k++) b.stack(i, k, 2 + 3 * Math.min(i, b.W - 1 - i, k, b.D - 1 - k), pickKind); } },
  castle: { name: 'Castle', style: 'granite', W: 13, D: 7, build(b) {
    b.legs(0, b.W, 2, 3);
    for (let i = 0; i < b.W; i++) for (let k = 0; k < b.D; k++) {
      const corner = (i < 2 || i > b.W - 3) && (k < 2 || k > b.D - 3), wall = i === 0 || i === b.W - 1 || k === 0 || k === b.D - 1;
      b.stack(i, k, corner ? 10 : wall ? 7 + ((i + k) % 2) : 4, pickKind);
    }
  } },
  stairs: { name: 'Staircase', style: 'marble', W: 12, D: 5, build(b) { b.legs(0, b.W, 2, 1); for (let i = 0; i < b.W; i++) for (let k = 0; k < b.D; k++) b.stack(i, k, 2 + Math.round(Math.min(i, b.W - 3) * .8), pickKind); } }, // steps up to a three-wide landing
  ruins: { name: 'Ruins', style: 'moss', W: 14, D: 6, build(b) { b.legs(0, b.W, 2, 3); const s = rand(0, 10); for (let i = 0; i < b.W; i++) for (let k = 0; k < b.D; k++) b.stack(i, k, Math.max(2, Math.round(6 + 2.2 * Math.sin(i * .9 + s) + 1.4 * Math.cos(k * 1.3 + s * 2) + rand(-.6, .6))), pickKind); } },
  arcade: { name: 'Arcade', style: 'sand', W: 13, D: 5, build(b) {
    // three storeys of arches facing the ramp, a solid floor, then a crenellated top
    for (let n = 0; n < 3; n++) for (let i = 0; i + 3 <= b.W; i += 3) b.arch(i, 0, 1, 2, b.D);
    for (let k = 0; k < b.D; k++) for (let i = 0; i < b.W; i++) if (b.H[i][k] < 9) b.stack(i, k, Math.ceil(9 - b.H[i][k]), pickKind);
    for (let i = 0; i < b.W; i++) for (let k = 0; k < b.D; k++) b.stack(i, k, (i % 2 === 0 && (k === 0 || k === b.D - 1)) ? 2 : 1, pickKind);
  } },
  stilts: { name: 'Stilts', style: 'terracotta', W: 12, D: 6, build(b) {
    // a block house on a wide platform held up by six 2x2 legs
    for (const i of [0, 5, 10]) for (const k of [0, 4]) for (let a = 0; a < 2; a++) for (let c = 0; c < 2; c++) { b.pillar(i + a, k + c, 2, 'steel'); b.pillar(i + a, k + c, 2); }
    for (const k of [0, 1, 4, 5]) for (const i of [0, 4, 8]) b.put(i, k, 4, .5, 1, 'stone', 'beam', 4); // joists from leg to leg
    b.deck(0, 0, b.W, b.D);
    for (let i = 2; i < b.W - 2; i++) for (let k = 1; k < b.D - 1; k++) b.stack(i, k, (i === 2 || i === b.W - 3 || k === 1 || k === b.D - 2) ? 6 : 5, pickKind);
  } },
  bridge: { name: 'Twin Towers', style: 'navy', W: 13, D: 5, build(b) {
    // two towers joined halfway up by a bridge you can stand on, with open air under it
    const towerCols = [0, 1, 2, 3, 4, 8, 9, 10, 11, 12];
    b.legs(0, 5); b.legs(8, 5);
    for (const i of towerCols) for (let k = 0; k < b.D; k++) b.stack(i, k, 4, pickKind);
    for (let k = 0; k < b.D; k++) b.put(4, k, 5, .5, 1, 'stone', 'beam');
    for (const i of towerCols) for (let k = 0; k < b.D; k++) b.stack(i, k, 4, pickKind);
    for (let i = 5; i < 8; i++) for (const k of [0, b.D - 1]) b.cube(i, k, 'wood'); // railings
  } },
  triple: { name: 'Three Towers', style: 'terracotta', W: 17, D: 5, build(b) {
    // three towers on legs, the middle one tallest, joined by railed bridges to the outer two
    for (const [x, w] of [[0, 4], [6, 5], [13, 4]]) b.foot(x, 0, w, b.D);
    for (const [x, w] of [[0, 4], [6, 5], [13, 4]]) b.block(x, 0, w, b.D, 4);
    b.span(3, 1, 4, 3); b.span(10, 1, 4, 3);
    for (const i of [4, 5, 11, 12]) for (const k of [1, 3]) b.cube(i, k, 'wood'); // railings
    b.block(0, 0, 4, b.D, 3); b.block(13, 0, 4, b.D, 3); b.block(6, 0, 5, b.D, 7);
  } },
  ring: { name: 'Sky Ring', style: 'marble', W: 15, D: 10, build(b) {
    // four corner towers joined into a ring by bridges, an open courtyard in the middle;
    // the back pair rise higher and have a second bridge across the top
    const T = [[0, 0], [11, 0], [0, 6], [11, 6]];
    for (const [x, z] of T) b.foot(x, z, 4, 4);
    for (const [x, z] of T) b.block(x, z, 4, 4, 4);
    b.span(3, 1, 9, 2); b.span(3, 7, 9, 2); // front and back
    b.span(1, 3, 2, 4, true); b.span(12, 3, 2, 4, true); // left and right
    for (const [x, z] of T.slice(2)) b.block(x, z, 4, 4, 3);
    b.span(3, 7, 9, 2); // the high bridge between the back towers
    for (const [x, z] of T.slice(0, 2)) for (const [i, k] of [[x, z], [x + 3, z], [x, z + 3], [x + 3, z + 3]]) b.cube(i, k, 'stone'); // battlements on the front towers
  } },
  steps: { name: 'Stepping Towers', style: 'navy', W: 19, D: 5, build(b) {
    // four towers, each taller than the last, with a bridge from each one's roof to the next
    // (four wide: three-wide ones this tall toppled at the first hit)
    const xs = [0, 5, 10, 15], add = [3, 2, 2, 2];
    for (const x of xs) b.foot(x, 0, 4, b.D);
    for (let j = 0; j < 4; j++) {
      for (const x of xs.slice(j)) b.block(x, 0, 4, b.D, add[j]);
      if (j < 3) b.span(xs[j] + 3, 1, 3, 3);
    }
    b.block(15, 0, 4, b.D, 1);
  } },
  lighthouse: { name: 'Lighthouse', style: 'lighthouse', W: 11, D: 10, build(b) {
    // a round stone podium, a striped tower, and a lantern room with a lamp on top
    const cx = (b.W - 1) / 2, cz = (b.D - 1) / 2, dist = (i, k) => Math.hypot(i - cx, (k - cz) * 1.05);
    for (let i = 0; i < b.W; i++) for (let k = 0; k < b.D; k++) { const d = dist(i, k); if (d <= 5.2) b.stack(i, k, d <= 4.2 ? 2 : 1, () => 'stone'); }
    for (let i = 0; i < b.W; i++) for (let k = 0; k < b.D; k++) if (dist(i, k) <= 2.9) b.stack(i, k, 9, () => 'stone');
    const i0 = Math.round(cx) - 1, k0 = Math.round(cz) - 1;
    b.put(i0, k0, 3, 1, 3, 'stone', 'lamp'); // the lantern room: one glowing block, so it doesn't wobble
    b.put(i0, k0, 3, .5, 3, 'stone', 'beam');
  } },
  pagoda: { name: 'Pagoda', style: 'granite', W: 12, D: 7, build(b) {
    // tiers of colonnades and decks, each smaller than the one below
    let x0 = 0, z0 = 0, w = b.W, d = b.D;
    while (w >= 4 && d >= 3) {
      const lv = b.level(x0, z0, w, d);
      for (let i = x0; i < x0 + w; i++) for (const k of [z0, z0 + d - 1]) b.put(i, k, 1, 3, 1, 'stone', 'pillar', lv);
      b.deck(x0, z0, w, d, 'wood');
      x0 += 2; z0 += 1; w -= 4; d -= 2;
    }
    for (let i = x0 - 1; i < x0 + 3; i++) for (let k = z0 - 1; k < z0 + 2; k++) if (i >= 0 && k >= 0 && i < b.W && k < b.D) b.stack(i, k, 3, pickKind);
  } },
  skyscraper: { name: 'Skyscraper', style: 'navy', W: 9, D: 6, build(b) {
    // five open floors: columns round the edge, a floor deck on each, a parapet on the roof
    for (let f = 0; f < 5; f++) {
      const lv = b.level(0, 0, b.W, b.D);
      for (let i = 0; i < b.W; i++) for (const k of [0, b.D - 1]) b.put(i, k, 1, 2, 1, i % 2 ? 'stone' : 'steel', i % 2 ? 'pillar' : null, lv);
      for (const i of [0, b.W - 1]) for (let k = 2; k < b.D - 2; k++) b.put(i, k, 1, 2, 1, 'stone', 'pillar', lv);
      b.deck(0, 0, b.W, b.D, f % 2 ? 'wood' : 'stone');
    }
    for (let i = 0; i < b.W; i += 2) for (const k of [0, b.D - 1]) b.cube(i, k, 'stone');
  } },
  aqueduct: { name: 'Aqueduct', style: 'terracotta', W: 15, D: 4, build(b) {
    // three tiers of arches, the bottom one tall, with a walkway and parapet on top
    for (const h of [4, 2, 2]) for (let i = 0; i + 3 <= b.W; i += 3) b.arch(i, 0, 1, h, b.D);
    for (let i = 0; i < b.W; i++) for (const k of [0, b.D - 1]) if (i % 3 !== 1) b.cube(i, k, pickKind(9));
  } },
  keep: { name: 'Keep', style: 'granite', W: 13, D: 7, build(b) {
    // a walled courtyard on a solid plinth, four corner turrets, and a tall keep in the middle
    for (let i = 1; i < b.W - 1; i++) for (let k = 1; k < b.D - 1; k++) b.stack(i, k, 2, () => 'stone');
    for (let i = 0; i < b.W; i++) for (let k = 0; k < b.D; k++) {
      const turret = (i < 2 || i > b.W - 3) && (k < 2 || k > b.D - 3), keep = i >= 4 && i <= 8 && k >= 2 && k <= 4, wall = i === 0 || i === b.W - 1 || k === 0 || k === b.D - 1;
      b.stack(i, k, keep ? 9 : turret ? 7 : wall ? 5 + (i % 2) : 3, pickKind);
    }
  } },
};
const TOWER_KEYS = Object.keys(TOWERS);
let blocks = [], tops = [], lastTower = null;
// the look of a piece: wood and steel keep their textures, stone follows the tower's palette
function pieceMat(p, bl, ST, isTop) {
  if (p.kind === 'wood') return woodBlockMat; if (p.kind === 'steel') return steelMat;
  if (p.look === 'lamp') return lampMat;
  if (p.look === 'beam') return stoneMat(ST.band); if (p.look === 'pillar') return stoneMat(ST.corner); if (p.look === 'deck') return tealMat;
  if (isTop) return stoneMat(ST.top, 'top');
  const lv = Math.round(p.base), H = bl.H, W = bl.W, D = bl.D;
  const hAt = (i, k) => i < 0 || k < 0 || i >= W || k >= D ? -1 : H[i][k];
  const outX = hAt(p.i - 1, p.k) <= p.base || hAt(p.i + 1, p.k) <= p.base, outZ = hAt(p.i, p.k - 1) <= p.base || hAt(p.i, p.k + 1) <= p.base;
  if (ST.stripes) { if (lv < 2) return stoneMat(ST.wall[1 + 0] === undefined ? ST.corner : (p.i + p.k) % 2 ? ST.corner : '#b8b2a6'); if (lv === 4 && (outX || outZ) && (p.i + p.k) % 2) return stoneMat(ST.win, 'window'); return stoneMat(Math.floor(lv / 2) % 2 ? ST.band : ST.wall[0]); }
  if (outX && outZ) return stoneMat(ST.corner);                                   // corner stones
  if (lv % 3 === 2) return stoneMat(ST.band);                                      // a band course every third layer
  if ((outX || outZ) && lv % 3 === 1 && (p.i + p.k) % 2 === 0) return stoneMat(ST.win, 'window'); // a row of windows on the outside
  return stoneMat(ST.wall[(p.i * 7 + p.k * 3 + lv) % ST.wall.length]);
}
const lampMat = new THREE.MeshStandardMaterial({ color: '#fff3c4', emissive: '#ffc94d', emissiveIntensity: 1.6, roughness: .3 });
const tFlags = [], poleGeo = new THREE.CylinderGeometry(.035, .035, 1.6, 6), poleM = new THREE.MeshStandardMaterial({ color: '#e8ecf0', metalness: .7, roughness: .3 });
const pennantGeo = (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, -.42, 0, .75, -.21, 0], 3)); g.computeVertexNormals(); return g; })();
function addFlag(mesh, color, sx, sz, center) {
  const g = new THREE.Group(); g.position.set(center ? 0 : sx * B * .38, B / 2 + .8, center ? 0 : sz * B * .38);
  g.add(new THREE.Mesh(poleGeo, poleM));
  const f = new THREE.Mesh(pennantGeo, new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: .6 })); f.position.y = .78; f.castShadow = true; g.add(f);
  g.userData.f = f; g.userData.ph = rand(0, 6); mesh.add(g); tFlags.push(g);
}
function waveFlags(t) { for (const g of tFlags) { const f = g.userData.f; f.rotation.y = Math.atan2(-.8, .3) + Math.sin(t * 3 + g.userData.ph) * .35; f.scale.x = .9 + Math.sin(t * 5 + g.userData.ph) * .1; } }
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function buildTower(forceKey, seed) {
  for (const b of blocks) { world.removeBody(b.body); scene.remove(b.mesh); freeMesh(b.mesh); }
  blocks = []; tops = [];
  let key = forceKey || S.testTower || SET.tower;
  if (!TOWERS[key]) { const pool = TOWER_KEYS.filter(k => k !== lastTower); key = pool[Math.floor(Math.random() * pool.length)]; }
  lastTower = key; S.towerName = TOWERS[key].name;
  // built from a seed so online players get exactly the same tower as the host
  S.towerKey = key; S.towerSeed = seed == null ? Math.floor(Math.random() * 2 ** 31) : seed;
  const mathRandom = Math.random; Math.random = mulberry(S.towerSeed);
  const L = TOWERS[key], bl = makeBuilder(L.W, L.D); L.build(bl);
  const ST = STYLES[L.style] || STYLES.sand;
  for (const f of tFlags) f.parent && f.parent.remove(f); tFlags.length = 0;
  const x0 = -(L.W - 1) / 2 * B, z0 = CFG.towerZ + B / 2, topCells = bl.top();
  for (const p of bl.pieces) {
    const cx = x0 + (p.i + (p.sx - 1) / 2) * B, cz = z0 + (p.k + (p.sz - 1) / 2) * B, cy = (p.base + p.sy / 2) * B;
    const vol = p.sx * p.sy * p.sz, mass = BLOCK[p.kind].density * (vol <= 1 ? vol : Math.pow(vol, .7)); // big pieces are lighter per cell so mass ratios stay sane
    const body = new CANNON.Body({ mass, material: mBlock, shape: pieceShape(p.sx, p.sy, p.sz), linearDamping: .05, angularDamping: .4, sleepSpeedLimit: .5, sleepTimeLimit: .3 }); // quick to sleep: a settled tower costs almost nothing
    body.position.set(cx, cy, cz); body.aabbNeedsUpdate = true; // bounds must follow the move, or a sleeping block keeps colliding at the origin
    world.addBody(body); body.sleep();
    const isTop = p.sx === 1 && p.sz === 1 && p.look === null && p.base + p.sy >= bl.H[p.i][p.k] - .01;
    const mat = pieceMat(p, bl, ST, isTop);
    const mesh = new THREE.Mesh(pieceGeo(p.sx, p.sy, p.sz), mat); mesh.castShadow = mesh.receiveShadow = true;
    mesh.position.copy(body.position); scene.add(mesh);
    // points on the top face where someone can stand (one per cell), in the piece's local frame
    const stand = []; for (let a = 0; a < p.sx; a++) for (let c = 0; c < p.sz; c++) stand.push(new CANNON.Vec3((a - (p.sx - 1) / 2) * B, p.sy * B / 2, (c - (p.sz - 1) / 2) * B));
    body.__block = true; blocks.push({ body, mesh, kind: p.kind, hy: p.sy * B / 2, stand });
    // pennants on the outer corners of the top, riding on their block so they fall with it
    if (isTop && p.kind === 'stone' && ((p.i === 0 || p.i === L.W - 1) && (p.k === 0 || p.k === L.D - 1) || p.look === 'lamp')) addFlag(mesh, p.look === 'lamp' ? '#ffd23f' : ST.flag, p.i === 0 ? -1 : 1, p.k === 0 ? -1 : 1, p.look === 'lamp');
  }
  for (let i = 0; i < L.W; i++) for (let k = 0; k < L.D; k++) if (bl.H[i][k] > 0) tops.push({ x: x0 + i * B, z: z0 + k * B, y: bl.H[i][k] * B });
  Math.random = mathRandom; blocks.forEach((b, i) => b.id = i);
  S.towerTop = topCells * B; S.towerHalfW = L.W * B / 2;
  TOWER_C.set(0, S.towerTop / 2, z0 + (L.D - 1) / 2 * B);
}
// Blocks fall asleep quickly to keep physics cheap, but a sleeping block doesn't notice when what held it up
// slides away, so it could hang in mid-air. A few times a second, look under some sleeping blocks and wake any
// with nothing below them (a block that is really resting just falls back asleep).
const supRay = new CANNON.RaycastResult(), supA = new CANNON.Vec3(), supB = new CANNON.Vec3();
let supI = 0, supT = 0;
function supported(bl) {
  const a = bl.body.aabb, y = a.lowerBound.y, hx = (a.upperBound.x - a.lowerBound.x) * .3, hz = (a.upperBound.z - a.lowerBound.z) * .3, x = bl.body.position.x, z = bl.body.position.z;
  for (const [dx, dz] of [[0, 0], [hx, hz], [-hx, hz], [hx, -hz], [-hx, -hz]]) {
    supA.set(x + dx, y - .01, z + dz); supB.set(x + dx, y - .35, z + dz); supRay.reset();
    world.raycastClosest(supA, supB, { skipBackfaces: true }, supRay);
    if (supRay.hasHit && supRay.body !== bl.body) return true;
  }
  return false;
}
function tickSupport(dt) {
  if ((supT -= dt) > 0 || !blocks.length) return; supT = .2;
  for (let n = Math.min(40, blocks.length); n > 0; n--) {
    const bl = blocks[supI = (supI + 1) % blocks.length];
    if (bl.body.sleepState === CANNON.Body.SLEEPING && !supported(bl)) bl.body.wakeUp();
  }
}
