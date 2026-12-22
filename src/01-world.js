// ---------- physics ----------
const world = new CANNON.World({ gravity: new CANNON.Vec3(0, CFG.gravity, 0) });
// cannon-es's sweep-and-prune sorts bodies by AABB but stops scanning using bounding spheres, so with
// big towers it skipped real contacts and players fell straight through blocks. Use the AABB for both.
CANNON.SAPBroadphase.checkBounds = (bi, bj, axis) => { const k = axis === 0 ? 'x' : axis === 1 ? 'y' : 'z'; return bj.aabb.lowerBound[k] < bi.aabb.upperBound[k]; };
world.broadphase = new CANNON.SAPBroadphase(world);
world.allowSleep = true; world.solver.iterations = 16;
const mBlock = new CANNON.Material('block'), mGround = new CANNON.Material('ground'), mPlayer = new CANNON.Material('player'),
  mProj = new CANNON.Material('proj'), mCar = new CANNON.Material('car');
const cm = (a, b, f, r) => world.addContactMaterial(new CANNON.ContactMaterial(a, b, { friction: f, restitution: r }));
cm(mBlock, mBlock, .6, .02); cm(mBlock, mGround, .7, .02); cm(mPlayer, mBlock, 0, 0); cm(mPlayer, mGround, .3, 0);
cm(mPlayer, mPlayer, 0, .3); cm(mProj, mGround, .5, .1); cm(mProj, mBlock, .3, .1); cm(mProj, mPlayer, .1, .3);
cm(mCar, mGround, .02, 0); cm(mCar, mBlock, .3, .05); cm(mCar, mPlayer, .1, .3); cm(mProj, mProj, .3, .1);


// ---------- static arena ----------
const deco = []; // decorations hidden on Low graphics
const ARENA_Z = 3;
const rockM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, flatShading: true });
// ---------- coastline: mainland, the tower's island, ocean ----------
// The ramp and the crowd are on the mainland (z < -9.5). The tower stands on its own cliff-sided island
// (|x| < 12, z -1.5..13), 14 m above the water, across a channel from the end of the ramp.
// Anything knocked off goes over the cliff into the sea, and shots that fall short drop into the channel.
const SEA = -14, MAIN_Z = -9.5, HEAD = { x: 12, z0: -1.5, z1: 13 };
const onLand = (x, z) => z < MAIN_Z || (Math.abs(x) < HEAD.x && z > HEAD.z0 && z < HEAD.z1);
const groundSet = new Set();
function landBox(x0, x1, z0, z1) {
  const body = new CANNON.Body({ mass: 0, material: mGround, shape: new CANNON.Box(new CANNON.Vec3((x1 - x0) / 2, 20, (z1 - z0) / 2)) });
  body.position.set((x0 + x1) / 2, -20, (z0 + z1) / 2); body.aabbNeedsUpdate = true; world.addBody(body); groundSet.add(body); return body;
}
const groundBody = landBox(-400, 400, -400, MAIN_Z); landBox(-HEAD.x, HEAD.x, HEAD.z0, HEAD.z1);
// smooth pseudo-noise, the same for the same point every time (so shared vertices move together)
const n3 = (x, y, z) => Math.sin(x * .31 + z * .17) * .5 + Math.sin(z * .43 - y * .29 + 1.3) * .35 + Math.sin(x * .9 + y * .7 + z * .5) * .2 + Math.sin(x * 2.1 - z * 1.7 + y * 1.3) * .08;
{
  // outlines of the land (x, z): the mainland edge, and the island walked round with rounded corners
  const jag = (x, z, amt) => [x + n3(x, 0, z) * amt, z + n3(z, 3, x) * amt];
  const seg = (pts, x0, z0, x1, z1, amt = .9) => { const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 1.6)); for (let i = 0; i < n; i++) { const t = i / n; pts.push(jag(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, amt)); } };
  const main = []; seg(main, -400, -400, -400, MAIN_Z, 0); seg(main, -400, MAIN_Z, 400, MAIN_Z); seg(main, 400, MAIN_Z, 400, -400, 0);
  const isle = [], r = 3.5, X = HEAD.x + .2, Z0 = HEAD.z0 - .2, Z1 = HEAD.z1 + .2;
  const corner = (cx, cz, a0) => { for (let a = 0; a <= 8; a++) { const t = a0 + a / 8 * Math.PI / 2; isle.push(jag(cx + Math.cos(t) * r, cz + Math.sin(t) * r, .5)); } };
  corner(-X + r, Z0 + r, Math.PI); seg(isle, -X + r, Z0, X - r, Z0); corner(X - r, Z0 + r, Math.PI * 1.5); seg(isle, X, Z0 + r, X, Z1 - r);
  corner(X - r, Z1 - r, 0); seg(isle, X - r, Z1, -X + r, Z1); corner(-X + r, Z1 - r, Math.PI / 2); seg(isle, -X, Z1 - r, -X, Z0 + r);
  for (const pts of [main, isle]) {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 26, steps: 10, bevelEnabled: false, curveSegments: 1 });
    geo.rotateX(Math.PI / 2); // shape (x, z) lies flat; the extrusion now runs from y = 0 down to y = -26
    const p = geo.attributes.position, cols = [], strata = ['#c98b5a', '#b4603f', '#d9a36d', '#a4513a', '#c27a4e', '#8f4a35'];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (y < -.3) { const k = Math.min(1, -y / 3); p.setX(i, x + n3(x, y, z) * 1.6 * k); p.setZ(i, z + n3(z, y * 1.3, x) * 1.6 * k); } // rough rock faces below the rim
      const c = new THREE.Color(strata[Math.floor((-y + n3(x, 0, z) * 1.5) / 2.2 + 60) % strata.length]).offsetHSL(0, 0, n3(x * 3, y * 3, z * 3) * .05); cols.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); geo.computeVertexNormals();
    const topTex = sandTex.clone(); topTex.needsUpdate = true; topTex.repeat.set(.12, .12);
    const land = new THREE.Mesh(geo, [new THREE.MeshStandardMaterial({ map: topTex, roughness: 1 }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, flatShading: true })]);
    land.receiveShadow = true; land.castShadow = true; scene.add(land);
  }
}
// a worn dirt patch under the tower
const pad = new THREE.Mesh(new THREE.PlaneGeometry(HEAD.x * 2 - 3, HEAD.z1 - HEAD.z0 - 3), new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 1, transparent: true, opacity: .85 }));
pad.rotation.x = -Math.PI / 2; pad.position.set(0, .02, (HEAD.z1 + HEAD.z0) / 2); pad.receiveShadow = true; scene.add(pad);

// the ocean: waves moved on the GPU, fresnel sky reflection, sun glints and foam where it meets the cliffs
const seaU = { uTime: { value: 0 }, deep: { value: new THREE.Color('#0b4f6c') }, shallow: { value: new THREE.Color('#1fa3a8') }, skyC: { value: SKY.hor }, sunDir: { value: sunDir }, sunCol: { value: SKY.sunCol },
  foamCol: { value: new THREE.Color('#f4fbff') }, fogC: { value: new THREE.Color(0xf6b48e) }, fogNear: { value: 80 }, fogFar: { value: 260 } };
const WAVES = `
  const int NW = 4; vec3 W[4]; // dir.x, dir.y, freq ; amp in A
  float wv(vec2 p, out vec2 grad) {
    vec2 d[4]; d[0] = normalize(vec2(.25, 1.)); d[1] = normalize(vec2(-.7, .6)); d[2] = normalize(vec2(.9, .25)); d[3] = normalize(vec2(-.2, -1.));
    float f[4]; f[0] = .12; f[1] = .23; f[2] = .41; f[3] = .7; float a[4]; a[0] = .55; a[1] = .28; a[2] = .14; a[3] = .06; float s[4]; s[0] = 1.1; s[1] = 1.6; s[2] = 2.2; s[3] = 3.1;
    float h = 0.; grad = vec2(0.);
    for (int i = 0; i < 4; i++) { float ph = dot(p, d[i]) * f[i] + uTime * s[i]; h += a[i] * sin(ph); grad += a[i] * f[i] * cos(ph) * d[i]; }
    return h;
  }`;
const seaMat = new THREE.ShaderMaterial({
  uniforms: seaU,
  vertexShader: `uniform float uTime; varying vec3 vW; varying vec2 vG; ${WAVES}
    void main() { vec4 w = modelMatrix * vec4(position, 1.0); vec2 g; w.y += wv(w.xz, g); vG = g; vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform float uTime; uniform vec3 deep, shallow, skyC, sunDir, sunCol, foamCol, fogC; uniform float fogNear, fogFar; varying vec3 vW; varying vec2 vG;
    float sdBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
    void main() {
      vec2 rip = vec2(sin(vW.x * 1.7 + uTime * 2.3) + sin(vW.z * 2.3 - uTime * 1.9), cos(vW.z * 1.9 + uTime * 2.1) + cos(vW.x * 1.3 - uTime * 2.6)) * .06;
      vec3 N = normalize(vec3(-vG.x - rip.x, 1.0, -vG.y - rip.y)), V = normalize(cameraPosition - vW);
      float fres = pow(1. - max(dot(N, V), 0.), 3.);
      float dist = min(sdBox(vW.xz - vec2(0., ${((HEAD.z0 + HEAD.z1) / 2).toFixed(1)}), vec2(${HEAD.x.toFixed(1)}, ${((HEAD.z1 - HEAD.z0) / 2).toFixed(1)}), 3.5), vW.z - (${MAIN_Z.toFixed(1)}));
      vec3 col = mix(shallow, deep, smoothstep(2., 40., dist));
      col = mix(col, skyC, fres * .55);
      col += sunCol * pow(max(dot(reflect(-normalize(sunDir), N), V), 0.), 180.) * 2.5;
      float foamN = sin(vW.x * 3.1 + uTime * 1.3) * sin(vW.z * 2.7 - uTime * 1.1) * .5 + .5;
      float foam = smoothstep(3.2, 0., dist + foamN * 1.5 - .6 * sin(uTime * 1.2 + vW.x * .3 + vW.z * .2)) + smoothstep(.75, .95, vW.y - (${SEA.toFixed(1)})) * .35;
      col = mix(col, foamCol, clamp(foam, 0., 1.) * .85);
      float d = length(cameraPosition - vW); col = mix(col, fogC, smoothstep(fogNear, fogFar, d));
      gl_FragColor = vec4(col, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
const sea = new THREE.Mesh(new THREE.PlaneGeometry(900, 900, 300, 300).rotateX(-Math.PI / 2), seaMat); sea.position.set(0, SEA, 150); scene.add(sea);
seaU.fogC.value.copy(scene.fog.color);
// height of the water surface at a point (same waves as the shader)
const WD = [[.25, 1], [-.7, .6], [.9, .25], [-.2, -1]].map(([x, z]) => { const l = Math.hypot(x, z); return [x / l, z / l]; }), WF = [.12, .23, .41, .7], WA = [.55, .28, .14, .06], WS = [1.1, 1.6, 2.2, 3.1];
const seaY = (x, z) => { let h = SEA; for (let i = 0; i < 4; i++) h += WA[i] * Math.sin((x * WD[i][0] + z * WD[i][1]) * WF[i] + seaU.uTime.value * WS[i]); return h; };
// sea stacks out in the water
for (let i = 0; i < 12; i++) {
  const a = rand(-.2, Math.PI + .2), d = rand(48, 150), x = Math.cos(a) * d, z = Math.sin(a) * d + 10;
  if (onLand(x, z) || Math.abs(x) < 16 && z < 30) continue;
  const h = rand(8, 30), g = rockGeo(1, 2, .25), s = new THREE.Mesh(g, rockM); s.scale.set(rand(3, 7), h, rand(3, 7)); s.position.set(x, SEA + h * .45, z); s.castShadow = true; scene.add(s); deco.push(s);
}

// mesas with banded rock strata, far inland
for (let i = 0; i < 22; i++) {
  const a = Math.PI + (i + .5) / 22 * Math.PI + rand(-.05, .05), d = rand(110, 200), h = rand(16, 46), r = rand(10, 26);
  if (Math.sin(a) * d - 15 > -60) continue;
  const g = new THREE.CylinderGeometry(r * rand(.7, .85), r, h, 9, 6), p = g.attributes.position, cols = [];
  const strata = ['#b4603f', '#c9774c', '#a4513a', '#d48a5a', '#9c4a33'];
  for (let k = 0; k < p.count; k++) {
    const y = p.getY(k), x = p.getX(k), z = p.getZ(k), rr = Math.hypot(x, z);
    if (rr > .01) { const j = 1 + rand(-.07, .07); p.setX(k, x * j); p.setZ(k, z * j); }
    const c = new THREE.Color(strata[Math.floor((y / h + .5) * 5 + .3) % 5]); cols.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
  m.position.set(Math.cos(a) * d, h / 2, Math.sin(a) * d - 15); m.rotation.y = rand(0, 6); scene.add(m);
}
// scattered rocks and cacti
const cactusM = new THREE.MeshStandardMaterial({ color: 0x4f9a5a, roughness: .8 });
for (let i = 0; i < 70; i++) {
  const x = rand(-90, 90), z = rand(-100, -18);
  if (Math.abs(x) < 10 && z > -60) continue; // keep the ramp clear
  if (Math.abs(x) > 7 && Math.abs(x) < 28 && z > -28) continue; // stands
  if (i % 3) { const r = new THREE.Mesh(rockGeo(rand(.5, 1.8), 1, .3), rockM); r.position.set(x, rand(.1, .4), z); r.rotation.set(rand(0, 3), rand(0, 3), 0); r.castShadow = r.receiveShadow = true; scene.add(r); deco.push(r); }
  else {
    const c = new THREE.Group(), hgt = rand(2.2, 4.5);
    const trunk = new THREE.Mesh(new THREE.CapsuleGeometry(.32, hgt, 4, 10), cactusM); trunk.position.y = hgt / 2 + .3; c.add(trunk);
    for (const s of [-1, 1]) if (Math.random() < .8) {
      const ah = rand(.6, 1.3), arm = new THREE.Group(); arm.position.set(s * .32, rand(1, hgt * .7), 0);
      const h1 = new THREE.Mesh(new THREE.CapsuleGeometry(.2, .5, 4, 8), cactusM); h1.rotation.z = Math.PI / 2; h1.position.x = s * .35; arm.add(h1);
      const v1 = new THREE.Mesh(new THREE.CapsuleGeometry(.2, ah, 4, 8), cactusM); v1.position.set(s * .65, ah / 2, 0); arm.add(v1); c.add(arm);
    }
    c.traverse(o => o.castShadow = true); c.position.set(x, 0, z); c.rotation.y = rand(0, 6); scene.add(c); deco.push(c);
  }
}
// grandstands with a bouncing crowd on both sides and behind the tower
const standM = new THREE.MeshStandardMaterial({ color: 0x8a5a3a, roughness: .85, map: woodTex });
const crowdCols = ['#ff4d6d', '#3fa7ff', '#ffd23f', '#5bd17a', '#b07cff', '#ff8c3a', '#2fd3c6', '#fff4e0', '#ff7ad9'];
const crowdGeo = new THREE.CapsuleGeometry(.28, .45, 3, 8), crowd = new THREE.InstancedMesh(crowdGeo, new THREE.MeshStandardMaterial({ roughness: .6 }), 420);
const crowdData = []; let crowdN = 0; const cm4 = new THREE.Matrix4();
function stand(cx, cz, rotY, len) {
  const g = new THREE.Group(); g.position.set(cx, 0, cz); g.rotation.y = rotY;
  for (let t = 0; t < 4; t++) { const step = new THREE.Mesh(roundedBox(len, .7 + t * .9, 1.6, .06), standM); step.position.set(0, (.7 + t * .9) / 2, t * 1.6); step.castShadow = step.receiveShadow = true; g.add(step); }
  const rt = candyTex.clone(); rt.needsUpdate = true; rt.repeat.set(len / 2, 1);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(len + .6, .15, 7.2), new THREE.MeshStandardMaterial({ map: rt, roughness: .6 })); roof.position.set(0, 6.4, 2.8); roof.rotation.x = -.12; roof.castShadow = true; g.add(roof);
  for (const s of [-1, 1]) for (const zz of [-.6, 6]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(.12, .12, 6.4, 8), railMetal); post.position.set(s * len / 2, 3.2, zz); g.add(post); }
  scene.add(g); g.updateMatrixWorld(true); deco.push(g);
  for (let t = 0; t < 4; t++) for (let x = -len / 2 + .6; x < len / 2 - .4 && crowdN < 420; x += rand(.65, .95)) {
    if (Math.random() < .15) continue;
    const p = new THREE.Vector3(x, .7 + t * .9 + .5, t * 1.6 + rand(-.2, .2)).applyMatrix4(g.matrixWorld);
    crowd.setColorAt(crowdN, new THREE.Color(crowdCols[Math.floor(rand(0, crowdCols.length))]));
    crowdData.push({ p, ph: rand(0, 6), sp: rand(5, 9) }); crowdN++;
  }
}
const railMetal = new THREE.MeshStandardMaterial({ color: 0xd8dde3, metalness: .8, roughness: .3 });
stand(-17, -16.5, Math.PI + .3, 16); stand(17, -16.5, Math.PI - .3, 16);
crowd.count = crowdN; crowd.castShadow = true; scene.add(crowd); deco.push(crowd);
function updateCrowd(t, excite) {
  if (!crowd.visible) return;
  for (let i = 0; i < crowdN; i++) { const c = crowdData[i], hop = Math.max(0, Math.sin(t * c.sp + c.ph)) * (.08 + excite * .35); cm4.makeTranslation(c.p.x, c.p.y + hop, c.p.z); crowd.setMatrixAt(i, cm4); }
  crowd.instanceMatrix.needsUpdate = true;
}
// rope fence along the cliff edges
const fenceM = new THREE.MeshStandardMaterial({ color: 0x6b3b2a, roughness: .9, map: woodTex }), ropeM = new THREE.MeshStandardMaterial({ color: 0xfff4e0 });
function fenceLine(x0, z0, x1, z1) {
  const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 2.6));
  for (let i = 0; i <= n; i++) {
    const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n;
    const p = new THREE.Mesh(new THREE.CylinderGeometry(.13, .16, 1.4, 8), fenceM); p.position.set(x, .7, z); p.castShadow = true; scene.add(p); deco.push(p);
  }
  const len = Math.hypot(x1 - x0, z1 - z0);
  for (const y of [.65, 1.2]) { const r = new THREE.Mesh(new THREE.CylinderGeometry(.035, .035, len, 5), ropeM); r.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); r.lookAt(x1, y, z1); r.rotateX(Math.PI / 2); scene.add(r); deco.push(r); }
}
for (const s of [-1, 1]) { fenceLine(s * 6, MAIN_Z - 1.2, s * 45, MAIN_Z - 1.2); fenceLine(s * (HEAD.x - .9), HEAD.z0 + 1.5, s * (HEAD.x - .9), HEAD.z1 - 4); }
// floodlight towers
for (const [x, z] of [[-11, -18], [11, -18], [-10.8, 11], [10.8, 11]]) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(.18, .28, 16, 8), railMetal); pole.position.y = 8; g.add(pole);
  const head = new THREE.Mesh(roundedBox(3, 1.4, .5, .1), new THREE.MeshStandardMaterial({ color: 0x2a1633, roughness: .5 })); head.position.y = 16.4; g.add(head);
  for (let k = 0; k < 6; k++) { const l = new THREE.Mesh(new THREE.CircleGeometry(.28, 16), new THREE.MeshBasicMaterial({ color: 0xfff6d8 })); l.position.set(-1 + (k % 3), 16.1 + Math.floor(k / 3) * .6, .26); g.add(l); }
  g.lookAt(0, 0, ARENA_Z); g.traverse(o => o.castShadow = true); scene.add(g); deco.push(g);
}
// drifting clouds
const clouds = new THREE.Group(), cloudM = new THREE.MeshStandardMaterial({ color: 0xfff1ea, roughness: 1, flatShading: true, fog: false });
for (let i = 0; i < 14; i++) {
  const c = new THREE.Group(); for (let k = 0; k < 5; k++) { const s = new THREE.Mesh(new THREE.IcosahedronGeometry(rand(5, 9), 1), cloudM); s.position.set(k * 6 - 12 + rand(-2, 2), rand(-1, 2), rand(-3, 3)); s.scale.y = .55; c.add(s); }
  const a = rand(0, Math.PI * 2), d = rand(180, 330); c.position.set(Math.cos(a) * d, rand(70, 120), Math.sin(a) * d); c.lookAt(0, c.position.y, 0); clouds.add(c);
}
scene.add(clouds); deco.push(clouds);

// ---------- ramp ----------
const rampM = new THREE.MeshStandardMaterial({ map: rampTex, roughness: .65 });
const railM = new THREE.MeshStandardMaterial({ map: candyTex, roughness: .45 });
const woodM = new THREE.MeshStandardMaterial({ color: 0x8a5a3a, roughness: .9, map: woodTex });
function staticBox(w, h, d, pos, quat, mat, solid = true, geo = null) {
  if (solid) {
    const body = new CANNON.Body({ mass: 0, material: mGround, shape: new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)) });
    body.position.set(pos.x, pos.y, pos.z); body.quaternion.set(quat.x, quat.y, quat.z, quat.w); body.aabbNeedsUpdate = true; world.addBody(body);
  }
  const mesh = new THREE.Mesh(geo || new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.copy(pos); mesh.quaternion.copy(quat); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh); return mesh;
}
const D2R = Math.PI / 180, TH = CFG.slopeAngle * D2R, PH = CFG.lipAngle * D2R, R = CFG.arcR;
const LOW = [CFG.lip[0] - R * Math.sin(PH), CFG.lip[1] - R * (1 - Math.cos(PH))];
const ARC0 = [LOW[0] - R * Math.sin(TH), LOW[1] + R * (1 - Math.cos(TH))];
const tz = CFG.rampTopZ, ty = ARC0[1] + (ARC0[0] - tz) * Math.tan(TH);
const slopeY = z => ty - (z - tz) * Math.tan(TH);
const rampY = z => z < ARC0[0] ? slopeY(z) : LOW[1] + R - Math.sqrt(Math.max(0, R * R - (z - LOW[0]) ** 2));
const rampDY = z => (rampY(z + .05) - rampY(z - .05)) / .1; // surface slope dy/dz
let rampV = 0; // running texture coordinate so the planks line up from slab to slab
function slab(z1, y1, z2, y2, w, rails) {
  const dz = z2 - z1, dy = y2 - y1, L = Math.hypot(dz, dy), a = Math.atan2(-dy, dz), T = .6;
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a);
  const n = new THREE.Vector3(0, Math.cos(a), Math.sin(a)), mid = new THREE.Vector3(0, (y1 + y2) / 2, (z1 + z2) / 2);
  const geo = new THREE.BoxGeometry(w, T, L + .08), uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i), -(rampV + (1 - uv.getY(i)) * L) / 8); // top face: v runs along the ramp
  rampV += L;
  staticBox(w, T, L + .08, mid.clone().addScaledVector(n, -T / 2), q, rampM, true, geo);
  if (rails) for (const s of [-1, 1]) {
    const p = mid.clone().addScaledVector(n, .45); p.x = s * (w / 2 + .2);
    staticBox(.4, .9, L, p, q, railM, true, roundedBox(.4, .9, L + .02, .12));
  }
  return a;
}
const slopeA = slab(tz, ty, ARC0[0], ARC0[1], CFG.rampW, true);
for (let i = 1, prev = ARC0; i <= 10; i++) {
  const a = -TH + (TH + PH) * i / 10, pt = [LOW[0] + R * Math.sin(a), LOW[1] + R * (1 - Math.cos(a))];
  slab(prev[0], prev[1], pt[0], pt[1], CFG.rampW, true); prev = pt;
}
const Q0 = new THREE.Quaternion();
staticBox(14, .6, 6, new THREE.Vector3(0, ty - .3, tz - 3), Q0, woodM, true, roundedBox(14, .6, 6, .1)); // launch deck
// ---------- the catapult: back centre of the attackers' side, on a platform behind the launch deck ----------
// It lobs a launcher's dealt object high over the ramp onto the tower top, or flings the launcher themselves.
const CATA = { z: -50.5, pivotY: 3.2, arm: 4.5, rest: -.62, fire: 1.9 };
staticBox(9, .6, 8, new THREE.Vector3(0, ty - .3, -50), Q0, woodM, true, roundedBox(9, .6, 8, .1));
for (const x of [-4, 4]) for (const z of [-53.6, -46.4]) staticBox(.6, ty - .6, .6, new THREE.Vector3(x, (ty - .6) / 2, z), Q0, woodM, false);
for (const z of [-53.6, -46.4]) staticBox(.3, .3, 8.6, new THREE.Vector3(0, ty * .5, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2), woodM, false);
const cataG = new THREE.Group(); cataG.position.set(0, ty, CATA.z); scene.add(cataG);
const cataArm = new THREE.Group(); cataArm.position.y = CATA.pivotY; cataArm.rotation.x = CATA.rest; cataG.add(cataArm);
let cataBall = null;
{
  const ironM = new THREE.MeshStandardMaterial({ color: 0x3a3f46, metalness: .7, roughness: .4 });
  const add = (parent, geo, mat, x, y, z, rx = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
  for (const x of [-1.4, 1.4]) add(cataG, roundedBox(.5, .5, 5.4, .08), woodM, x, .25, 0);              // base rails
  for (const z of [-2.2, 2.2]) add(cataG, roundedBox(3.3, .4, .45, .08), woodM, 0, .3, z);              // cross beams
  for (const x of [-1.4, 1.4]) for (const s of [-1, 1]) add(cataG, roundedBox(.34, 3.7, .34, .06), woodM, x, 1.75, s * .9, s * .5, 0); // A-frames
  add(cataG, new THREE.CylinderGeometry(.16, .16, 3.4, 12).rotateZ(Math.PI / 2), ironM, 0, CATA.pivotY, 0);  // axle
  add(cataG, roundedBox(3.1, .3, .4, .06), woodM, 0, .55, 1.7);                                          // the stop the arm hits
  add(cataArm, roundedBox(.42, .42, 6.2, .08), woodM, 0, 0, -1.6);                                      // the arm: bucket end at local -z
  add(cataArm, roundedBox(1.3, 1.1, 1.3, .1), new THREE.MeshStandardMaterial({ map: stoneTex, roughness: .9 }), 0, -.3, 1.6); // counterweight
  const cup = new THREE.Mesh(new THREE.SphereGeometry(.85, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI), ironM);
  cup.material = ironM.clone(); cup.material.side = THREE.DoubleSide; cup.position.set(0, .55, -CATA.arm); cup.castShadow = true; cataArm.add(cup);
  cataBall = new THREE.Mesh(rockGeo(.6, 1, .2), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, flatShading: true })); cataBall.position.set(0, .9, -CATA.arm); cataArm.add(cataBall);
  for (const s of [-1, 1]) add(cataG, roundedBox(.12, 1.6, .12, .03), ironM, s * 1.65, 4.2, 0);           // pennant poles
}
// where a shot leaves the bucket at the top of the swing
const CATA_REL = new THREE.Vector3(0, ty + CATA.pivotY + CATA.arm * Math.sin(CATA.fire) + .6, CATA.z - CATA.arm * Math.cos(CATA.fire));
// hazard strip on the lip
{ const a = PH, q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -a); const m = staticBox(CFG.rampW, .05, .9, new THREE.Vector3(0, CFG.lip[1] + .02 - .4 * Math.sin(a), CFG.lip[0] - .4 * Math.cos(a)), q, new THREE.MeshStandardMaterial({ map: hazardTex.clone(), roughness: .5 }), false); m.material.map.needsUpdate = true; m.material.map.repeat.set(5, 1); }
// timber trestle under the ramp
for (let z = tz - 5; z < CFG.lip[0] - 1; z += 3) {
  const top = z < tz ? ty : rampY(z);
  for (const s of [-1, 1]) staticBox(.5, top - .3, .5, new THREE.Vector3(s * 3.8, (top - .3) / 2, z), Q0, woodM, false);
  const brace = staticBox(.25, .25, 7.6, new THREE.Vector3(0, Math.max(.6, top * .5), z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2), woodM, false);
}
// banner arch over the deck
for (const s of [-1, 1]) staticBox(.5, 6.6, .5, new THREE.Vector3(s * 6.8, ty + 3.3, tz - 1), Q0, railMetal, false, new THREE.CylinderGeometry(.25, .3, 6.6, 10));
staticBox(13.5, 1.6, .25, new THREE.Vector3(0, ty + 6, tz - 1), Q0, new THREE.MeshStandardMaterial({ map: bannerTex, roughness: .6 }), false);
// bunting from the arch down both rails
const flagGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-.25, 0, 0, .25, 0, 0, 0, -.5, 0], 3)); flagGeo.computeVertexNormals();
const flags = new THREE.InstancedMesh(flagGeo, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .7 }), 120); let flagN = 0;
for (const s of [-1, 1]) for (let i = 0; i < 40; i++) {
  const z = tz - 1 + i * .7; if (z > CFG.lip[0] - .5) break;
  const sag = Math.sin(i / 39 * Math.PI) * .6, y = (z < tz ? ty : rampY(z)) + 2.4 - sag;
  cm4.compose(new THREE.Vector3(s * 4.7, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0)), new THREE.Vector3(1, 1, 1));
  flags.setMatrixAt(flagN, cm4); flags.setColorAt(flagN, new THREE.Color(crowdCols[i % crowdCols.length])); flagN++;
}
flags.count = flagN; scene.add(flags); deco.push(flags);
for (const s of [-1, 1]) for (let z = tz + 6; z < CFG.lip[0] - 1; z += 8) staticBox(.12, 2.8, .12, new THREE.Vector3(s * 4.7, rampY(z) + 1.4, z), Q0, railMetal, false, new THREE.CylinderGeometry(.06, .06, 2.8, 6));

const dust = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 1, 64, 1, true), new THREE.MeshBasicMaterial({ color: 0xff7a4d, transparent: true, opacity: .35, side: THREE.DoubleSide, depthWrite: false }));
dust.position.set(0, 0, ARENA_Z); dust.visible = false; scene.add(dust);
const dustTop = new THREE.Mesh(new THREE.CircleGeometry(14, 64), dust.material); dustTop.rotation.x = -Math.PI / 2; dustTop.position.y = .5; dust.add(dustTop);

