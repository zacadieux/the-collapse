// ---------- players ----------
const capGeo = new THREE.CapsuleGeometry(.41, .5, 8, 18), armGeo = new THREE.CapsuleGeometry(.078, .2, 4, 10), foreGeo = new THREE.CapsuleGeometry(.07, .17, 4, 10), thighGeo = new THREE.CapsuleGeometry(.1, .19, 4, 10), shinGeo = new THREE.CapsuleGeometry(.088, .2, 4, 10), cuffGeo = new THREE.TorusGeometry(.075, .025, 6, 14).rotateX(Math.PI / 2), beltGeo = new THREE.TorusGeometry(.4, .045, 8, 28).rotateX(Math.PI / 2), jointGeo = new THREE.SphereGeometry(.085, 10, 8), eyeWGeo = new THREE.SphereGeometry(.12, 14, 10), pupilGeo = new THREE.SphereGeometry(.065, 10, 8);
const eyeWM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .2 }), pupilM = new THREE.MeshStandardMaterial({ color: 0x1a1020, roughness: .2 });
const footGeo = roundedBox(.24, .16, .36, .07), handGeo = new THREE.SphereGeometry(.115, 12, 8), coneGeo = new THREE.ConeGeometry(.28, .5, 16);
const byBody = new Map();
const hlGeo = new THREE.SphereGeometry(.03, 8, 6), hlM = new THREE.MeshBasicMaterial({ color: 0xffffff });
const browGeo = roundedBox(.15, .04, .04, .018), smileGeo = new THREE.TorusGeometry(.085, .022, 6, 14, Math.PI), ohGeo = new THREE.TorusGeometry(.05, .022, 6, 14);
const cheekGeo = new THREE.SphereGeometry(.07, 10, 8), cheekM = new THREE.MeshStandardMaterial({ color: 0xff7a9a, roughness: .7, transparent: true, opacity: .55 });
const soleGeo = roundedBox(.26, .06, .38, .03), soleM = new THREE.MeshStandardMaterial({ color: 0xfff4e0, roughness: .6 });
const whiteM = new THREE.MeshStandardMaterial({ color: 0xfff4e0, roughness: .55 }), goldM = new THREE.MeshStandardMaterial({ color: 0xffc83d, metalness: .7, roughness: .3, emissive: 0x553300, emissiveIntensity: .3 });
const crownGeo = (() => { const sh = new THREE.CylinderGeometry(.2, .2, .16, 10, 1, true); return sh; })();
const HATS = ['beanie', 'cap', 'phones', 'bow', 'antenna', 'tuft', 'shades', 'none'];
function makeAvatar(color, human, idx = 0, hat = null) {
  const g = new THREE.Group(), rig = new THREE.Group(); rig.name = 'rig'; rig.position.y = .28; g.add(rig);
  const add = (geo, mat, x, y, z, par = rig) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); par.add(m); return m; };
  const skin = new THREE.MeshStandardMaterial({ color, roughness: .38 }), dark = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(.45), roughness: .6 });
  const accent = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).offsetHSL(.5, 0, 0), roughness: .5 });
  add(capGeo, skin, 0, .42, 0);
  add(beltGeo, dark, 0, .06, 0).scale.set(1, 1, .98); add(roundedBox(.16, .11, .05, .02), new THREE.MeshStandardMaterial({ color: 0xffd23f, metalness: .6, roughness: .3 }), 0, .06, .42); // belt and buckle
  const belly = add(new THREE.SphereGeometry(.3, 16, 12), new THREE.MeshStandardMaterial({ color: new THREE.Color(color).lerp(new THREE.Color('#fff4e0'), .45), roughness: .5 }), 0, .3, .27);
  belly.scale.set(1, 1.05, .45);
  const face = new THREE.Group(); face.name = 'face'; rig.add(face);
  for (const s of [-1, 1]) {
    const eye = new THREE.Group(); eye.position.set(s * .15, .74, .33); eye.name = s < 0 ? 'eyeL' : 'eyeR'; face.add(eye);
    add(eyeWGeo, eyeWM, 0, 0, 0, eye).scale.z = .7;
    add(pupilGeo, pupilM, 0, 0, .09, eye); add(hlGeo, hlM, .03, .035, .15, eye);
    const br = add(browGeo, dark, s * .15, .9, .37, face); br.rotation.z = s * -.12; br.name = s < 0 ? 'browL' : 'browR';
    add(cheekGeo, cheekM, s * .25, .6, .3, face).scale.set(1, .6, .4);
    // arms: shoulder -> upper arm -> elbow -> forearm -> hand; each joint is a group the animation bends
    const sh = new THREE.Group(); sh.position.set(s * .39, .52, 0); sh.rotation.z = s * .25; sh.name = s < 0 ? 'shL' : 'shR'; rig.add(sh);
    add(jointGeo, skin, 0, 0, 0, sh); add(armGeo, skin, 0, -.15, 0, sh);
    const el = new THREE.Group(); el.position.y = -.3; el.rotation.x = -.25; el.name = s < 0 ? 'elL' : 'elR'; sh.add(el);
    add(jointGeo, skin, 0, 0, 0, el).scale.setScalar(.85); add(foreGeo, skin, 0, -.13, 0, el); add(cuffGeo, accent, 0, -.23, 0, el);
    const hnd = add(handGeo, skin, 0, -.3, .02, el); hnd.name = s < 0 ? 'handL' : 'handR'; hnd.scale.set(1, 1.1, .9);
    const thumb = add(new THREE.SphereGeometry(.05, 8, 6), skin, s * -.07, -.27, .08, el); thumb.scale.set(1, 1.3, 1);
    // legs: hip -> thigh -> knee -> shin -> shoe (long legs lift the body; the feet stay where the physics body ends)
    const hip = new THREE.Group(); hip.position.set(s * .17, .2, .02); hip.name = s < 0 ? 'hipL' : 'hipR'; g.add(hip);
    add(thighGeo, dark, 0, -.145, 0, hip);
    const kn = new THREE.Group(); kn.position.y = -.29; kn.name = s < 0 ? 'knL' : 'knR'; hip.add(kn);
    add(jointGeo, dark, 0, 0, .01, kn); add(shinGeo, dark, 0, -.145, 0, kn);
    const f = new THREE.Group(); f.position.set(0, -.29, .04); f.name = s < 0 ? 'footL' : 'footR'; kn.add(f);
    add(footGeo, dark, 0, .02, 0, f); add(soleGeo, soleM, 0, -.07, 0, f);
  }
  const smile = add(smileGeo, pupilM, 0, .6, .405, face); smile.rotation.z = Math.PI; smile.name = 'smile';
  const oh = add(ohGeo, pupilM, 0, .57, .4, face); oh.visible = false; oh.name = 'oh';
  // a little personality: humans get a party hat, bots one of several accessories
  const style = hat || (human ? 'hat' : HATS[idx % HATS.length]);
  if (style === 'hat') { const h = add(new THREE.ConeGeometry(.2, .42, 16), new THREE.MeshStandardMaterial({ map: candyTex, roughness: .5 }), .06, 1.2, 0); h.rotation.z = -.2; add(new THREE.SphereGeometry(.07, 10, 8), whiteM, .1, 1.41, 0).scale.setScalar(1); }
  if (style === 'crown') { const pc = new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: .6 }); add(new THREE.CylinderGeometry(.24, .24, .16, 14, 1, true), pc, 0, 1.12, 0).material.side = THREE.DoubleSide; for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; add(new THREE.ConeGeometry(.06, .16, 4), pc, Math.cos(a) * .22, 1.27, Math.sin(a) * .22); } }
  // hats you unlock with banked stars (see 15-progress.js)
  if (style === 'tophat') { const tm = new THREE.MeshStandardMaterial({ color: 0x1d1a24, roughness: .45 }); add(new THREE.CylinderGeometry(.34, .34, .03, 22), tm, 0, 1.04, 0); add(new THREE.CylinderGeometry(.21, .22, .38, 20), tm, 0, 1.24, 0); add(new THREE.CylinderGeometry(.225, .225, .07, 20), accent, 0, 1.09, 0); }
  if (style === 'chef') { const cw = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .7 }); add(new THREE.CylinderGeometry(.27, .29, .22, 18), cw, 0, 1.1, 0); for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; add(new THREE.SphereGeometry(.16, 12, 10), cw, Math.cos(a) * .14, 1.3, Math.sin(a) * .14); } add(new THREE.SphereGeometry(.18, 12, 10), cw, 0, 1.36, 0); }
  if (style === 'viking') { const vm = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: .7, roughness: .3 }), hm = new THREE.MeshStandardMaterial({ color: 0xf3ead8, roughness: .5 }); add(new THREE.SphereGeometry(.42, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), vm, 0, .9, 0).scale.y = .72; add(new THREE.TorusGeometry(.41, .04, 8, 24).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xc9962e, metalness: .6, roughness: .35 }), 0, .92, 0); for (const s of [-1, 1]) { const h = add(new THREE.ConeGeometry(.07, .34, 10), hm, s * .42, 1.12, 0); h.rotation.z = -s * .85; } }
  if (style === 'wizard') { const wm = new THREE.MeshStandardMaterial({ color: 0x5b3fb0, roughness: .6 }); add(new THREE.CylinderGeometry(.47, .47, .03, 24), wm, 0, 1.0, 0); const c = add(new THREE.ConeGeometry(.33, .78, 20), wm, 0, 1.4, 0); c.rotation.z = -.12; add(new THREE.SphereGeometry(.05, 8, 6), new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0xffa000, emissiveIntensity: .5 }), .09, 1.78, 0); add(new THREE.CylinderGeometry(.3, .3, .06, 20), new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: .5 }), 0, 1.06, 0); }
  if (style === 'halo') { const t = add(new THREE.TorusGeometry(.24, .035, 10, 32), new THREE.MeshStandardMaterial({ color: 0xffe07a, emissive: 0xffc23f, emissiveIntensity: 1, roughness: .3 }), 0, 1.42, 0); t.rotation.x = Math.PI / 2; }
  if (style === 'beanie') { add(new THREE.SphereGeometry(.4, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), accent, 0, .9, 0).scale.y = .8; add(new THREE.TorusGeometry(.4, .06, 8, 24), whiteM, 0, .92, 0).rotation.x = Math.PI / 2; add(new THREE.SphereGeometry(.11, 10, 8), whiteM, 0, 1.24, 0); }
  if (style === 'cap') { add(new THREE.SphereGeometry(.41, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), accent, 0, .92, 0).scale.y = .6; const bill = add(roundedBox(.5, .04, .3, .02), accent, 0, .94, .42); bill.rotation.x = .12; add(new THREE.SphereGeometry(.04, 8, 6), whiteM, 0, 1.17, 0); }
  if (style === 'phones') { add(new THREE.TorusGeometry(.44, .035, 8, 24, Math.PI), dark, 0, .76, 0); for (const s of [-1, 1]) add(new THREE.CylinderGeometry(.13, .13, .1, 14).rotateZ(Math.PI / 2), accent, s * .44, .74, 0); }
  if (style === 'bow') { for (const s of [-1, 1]) { const w = add(new THREE.ConeGeometry(.1, .2, 10), accent, s * .1, 1.08, .05); w.rotation.z = s * Math.PI / 2; } add(new THREE.SphereGeometry(.05, 8, 6), accent, 0, 1.08, .05); }
  if (style === 'antenna') { add(new THREE.CylinderGeometry(.02, .02, .35, 6), dark, 0, 1.2, 0); add(new THREE.SphereGeometry(.07, 10, 8), new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0xffa000, emissiveIntensity: .6 }), 0, 1.4, 0); }
  if (style === 'tuft') for (let i = 0; i < 3; i++) { const t = add(new THREE.ConeGeometry(.06, .22, 8), dark, (i - 1) * .08, 1.12, 0); t.rotation.z = (i - 1) * -.4; }
  if (style === 'shades') { const sm = new THREE.MeshStandardMaterial({ color: 0x15131c, metalness: .5, roughness: .15 }); for (const s of [-1, 1]) add(roundedBox(.2, .12, .05, .03), sm, s * .15, .76, .43, face); add(new THREE.BoxGeometry(.12, .025, .03), sm, 0, .79, .43, face); }
  // a scarf for some bots, in the accent colour
  if (!human && idx % 3 === 1) { add(new THREE.TorusGeometry(.36, .07, 8, 24), accent, 0, .5, 0).rotation.x = Math.PI / 2; const tail = add(roundedBox(.12, .3, .06, .03), accent, .2, .36, .3); tail.rotation.z = .3; }
  // the crown sits on whoever leads the match
  const crown = new THREE.Group(); crown.name = 'crown'; crown.visible = false; crown.position.set(-.08, 1.12, 0); crown.rotation.z = .15; rig.add(crown);
  add(new THREE.CylinderGeometry(.2, .2, .12, 12), goldM, 0, 0, 0, crown);
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; add(new THREE.ConeGeometry(.05, .14, 6), goldM, Math.cos(a) * .17, .12, Math.sin(a) * .17, crown); }
  const glow = new THREE.Mesh(new THREE.SphereGeometry(.9, 16, 12), new THREE.MeshBasicMaterial({ color: 0x9ff3ff, transparent: true, opacity: .18, depthWrite: false })); glow.position.y = .45; glow.name = 'glow'; glow.visible = false; g.add(glow);
  if (human) { const c = new THREE.Mesh(coneGeo, new THREE.MeshBasicMaterial({ color })); c.rotation.x = Math.PI; c.position.y = 2.25; c.name = 'marker'; g.add(c); }
  g.traverse(o => { if (o.isMesh && o !== glow) o.castShadow = true; });
  g.userData.walk = 0; g.userData.blink = rand(1, 4); scene.add(g); return g;
}
function makeSurvivor(name, color, kind, hat) {
  const body = new CANNON.Body({ mass: 3, material: mPlayer, fixedRotation: true, linearDamping: .05 });
  body.addShape(new CANNON.Sphere(.45)); body.addShape(new CANNON.Sphere(.4), new CANNON.Vec3(0, .6, 0));
  body.allowSleep = false; body.updateMassProperties();
  body.sleepSpeedLimit = 4.6; // sleeping tower blocks only wake when a player hits them hard (cannon wakes on speed > limit * sqrt 2)
  const p = { name, color, kind, local: kind === 'human', role: 'Survivor', body, mesh: makeAvatar(color, kind !== 'bot', COLORS.indexOf(color), hat), hat, alive: true, score: 0, roundPts: 0, stars: 0, pw: {},
    grounded: false, hitGround: false, shoveCd: 0, face: Math.PI, ai: { t: 0, tx: 0, tz: 0, ty: 0, aggr: rand(.05, .25) } };
  byBody.set(body.id, p); return p;
}
function makeLauncher(name, color, kind, i, hat) {
  const mesh = makeAvatar(color, kind !== 'bot', COLORS.indexOf(color) + 3, hat); mesh.position.set(-4 + i * 8, ty + .5, tz - 3.5);
  return { name, color, kind, hat, local: kind === 'human', role: 'Launcher', mesh, cd: 2.5 + i * 2, aimX: 0, type: 0, power: 0, charging: false, chT: 0, score: 0, roundPts: 0, stars: 0, pw: {}, active: null };
}

