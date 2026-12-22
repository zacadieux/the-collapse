// ---------- input ----------
const keys = new Set(), tapped = new Set();
addEventListener('keydown', e => {
  const ui = e.target && e.target.closest && e.target.closest('button,select,input');
  if (!ui && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(e.code)) e.preventDefault();
  if (e.code === 'F11' && !window.desktop) { e.preventDefault(); if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); }
  if (!e.repeat) tapped.add(e.code); keys.add(e.code);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
// Mouse: who it belongs to depends on the mode. Hold the tower: left = shove, right = jump, move to look
// (the pointer is captured after the first click; dragging also turns the camera if capture isn't allowed).
// Run the ramp, and P2 in two-player: point at the tower to aim, left = fire, right or wheel = next object.
let camYaw = 0, dragX = null;
const mouse = { x: 0, y: 0, held: new Set(), tap: new Set(), wheel: 0, moved: false, active: false };
const flungMe = () => S.mode !== 'versus' && S.survivors.some(p => p.local && p.from && p.alive);
const mouseRole = () => flungMe() ? 'tower' : S.mode === 'tutorial' ? S.tutRole : S.mode === 'survive' ? 'tower' : S.mode === 'launch' || S.mode === 'versus' ? 'ramp' : S.mode === 'online' ? (S.survivors.some(p => p.local) ? 'tower' : S.launchers.some(l => l.local) ? 'ramp' : null) : null;
const playing = () => (S.state === 'play' || S.state === 'countdown') && !S.paused;
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  canvas.focus(); mouse.held.add(e.button); mouse.tap.add(e.button); mouse.active = true;
  if (mouseRole() === 'tower' && playing() && document.pointerLockElement !== canvas && canvas.requestPointerLock) { try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (_) {} }
  if (document.pointerLockElement !== canvas) dragX = e.clientX;
});
addEventListener('pointerup', e => { mouse.held.delete(e.button); dragX = null; });
addEventListener('blur', () => mouse.held.clear());
addEventListener('pointermove', e => {
  const r = canvas.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; mouse.moved = true; if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) mouse.active = true;
  if (document.pointerLockElement === canvas) { if (mouseRole() === 'tower') camYaw -= e.movementX * .004; return; }
  if (dragX !== null && mouseRole() === 'tower') { camYaw -= (e.clientX - dragX) * .006; dragX = e.clientX; }
});
canvas.addEventListener('wheel', e => { mouse.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && mouseRole() === 'tower' && S.state === 'play' && !S.paused) setPaused(true); }); // Esc while captured
const releaseMouse = () => { if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock(); };
const k = c => keys.has(c) ? 1 : 0;
// gamepads: polled once per frame; edge-detected taps per pad
let pads = [];
const padPrev = new Map();
function pollPads() {
  const list = navigator.getGamepads ? [...navigator.getGamepads()].filter(g => g && g.connected) : [];
  pads = list.map(gp => {
    const cur = gp.buttons.map(b => b.pressed || b.value > .5), prev = padPrev.get(gp.index) || [];
    padPrev.set(gp.index, cur);
    return { gp, held: i => !!cur[i], tap: i => !!cur[i] && !prev[i], ax: i => { const v = gp.axes[i] || 0; return Math.abs(v) > .18 ? v : 0; } };
  });
}
const anyPadTap = i => pads.some(p => p.tap(i));
const anyPadHeld = i => pads.some(p => p.held(i));
// which pad drives which human: tower player gets pad 0 unless the only human is the launcher; in versus a 2nd pad drives P2
const towerPad = () => flungMe() || S.mode === 'tutorial' && S.tutRole === 'tower' ? pads[0] : S.mode === 'launch' || mouseRole() === 'ramp' && S.mode === 'online' ? null : pads[0];
const rampPad = () => S.mode === 'tutorial' ? (S.tutRole === 'ramp' ? pads[0] : null) : S.mode === 'launch' || S.mode === 'online' && mouseRole() === 'ramp' ? pads[0] : S.mode === 'versus' ? pads[1] : null;
function survivorInput() {
  const inp = { mx: k('KeyD') - k('KeyA'), mz: k('KeyW') - k('KeyS'), jump: keys.has('Space'), shove: tapped.has('KeyF') || tapped.has('ShiftLeft'), kick: tapped.has('KeyE') || tapped.has('KeyQ'), use: tapped.has('KeyX') };
  if (mouseRole() === 'tower') { if (mouse.tap.has(0)) inp.shove = true; if (mouse.held.has(2)) inp.jump = true; if (mouse.tap.has(1) || mouse.wheel) inp.kick = true; }
  const p = towerPad();
  if (p) {
    inp.mx += p.ax(0); inp.mz -= p.ax(1); camYaw -= p.ax(2) * .05;
    if (p.held(0)) inp.jump = true; if (p.tap(2)) inp.shove = true; if (p.tap(1)) inp.kick = true; if (p.tap(3)) inp.use = true;
  }
  return inp;
}
function launcherInput() {
  const inp = S.mode === 'versus'
    ? { aim: k('ArrowRight') - k('ArrowLeft'), boost: keys.has('ArrowUp'), charge: keys.has('Enter') || keys.has('NumpadEnter'), cycle: tapped.has('ArrowDown') ? 1 : 0, pick: -1 }
    : { aim: k('KeyD') - k('KeyA'), boost: keys.has('KeyW'), charge: keys.has('Space'), cycle: tapped.has('KeyE') ? 1 : tapped.has('KeyQ') ? -1 : 0, pick: -1 };
  if (S.mode !== 'versus') ['Digit1', 'Digit2', 'Digit3'].forEach((c, i) => { if (tapped.has(c)) inp.pick = i; });
  if (S.mode === 'versus') { if (tapped.has('ArrowDown')) inp.cata = true; } else { if (tapped.has('KeyC')) inp.cata = true; if (tapped.has('KeyG')) inp.fling = true; }
  if (mouseRole() === 'ramp' && mouse.active) {
    if (mouse.tap.has(0)) inp.fire = true; if (mouse.held.has(0)) inp.boost = true; if (mouse.tap.has(2)) inp.cata = true;
    inp.point = mouseAimPoint();
  }
  const p = rampPad();
  if (p) {
    inp.aim = clamp(inp.aim + p.ax(0) + (p.held(15) ? 1 : 0) - (p.held(14) ? 1 : 0), -1, 1);
    if (p.held(0)) inp.charge = true; if (p.held(7) || p.held(3)) inp.boost = true;
    if (p.tap(4)) inp.cata = true; if (p.tap(5) && S.mode !== 'versus') inp.fling = true;
  }
  return inp;
}

