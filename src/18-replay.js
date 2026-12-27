// ---------- replay: the moment the round was decided, again in slow motion ----------
// While a round is played the meshes' poses are recorded 30 times a second (the last 5 s are kept).
// When the round ends on a knockout, the last 4.5 s play back at 40% speed around the player who fell,
// then the results come up. Enter, Space, a click or gamepad A skips it. Settings can turn it off.
const REC = { frames: [], last: 0 };
const REC_HZ = 30, REC_KEEP = 150;
function recReset() { REC.frames.length = 0; REC.last = -1; S.lastOut = null; }
function recFrame() {
  if (!SET.replay || S.mode === 'tutorial' || S.state !== 'play' || S.clock - REC.last < 1 / REC_HZ) return;
  REC.last = S.clock;
  const refs = [];
  for (const p of S.survivors) refs.push(p.mesh);
  for (const bl of blocks) refs.push(bl.mesh);
  for (const q of projs) for (const r of q.parts) refs.push(r.mesh);
  const d = new Float32Array(refs.length * 8);
  refs.forEach((m, i) => { const o = i * 8; d[o] = m.position.x; d[o + 1] = m.position.y; d[o + 2] = m.position.z; d[o + 3] = m.quaternion.x; d[o + 4] = m.quaternion.y; d[o + 5] = m.quaternion.z; d[o + 6] = m.quaternion.w; d[o + 7] = m.visible ? 1 : 0; });
  REC.frames.push({ refs, d });
  if (REC.frames.length > REC_KEEP) REC.frames.shift();
}
function playReplay(focus) {
  if (!SET.replay || S.mode === 'tutorial' || REC.frames.length < 20 || !focus) return false;
  const f = REC.frames.slice(-135), all = new Set(); for (const fr of f) for (const m of fr.refs) all.add(m);
  S.replay = { f, t: 0, focus: focus.mesh, all, yaw: camYaw + .6 };
  releaseMouse(); $('#replay').classList.remove('hidden'); $('#timer').style.visibility = $('#hint').style.visibility = $('#launchp').style.visibility = $('#split').style.visibility = 'hidden';
  return true;
}
function tickReplay(dt) {
  const R = S.replay; R.t += dt * .4;
  const n = Math.min(R.f.length - 1, Math.floor(R.t * REC_HZ)), fr = R.f[n];
  const seen = new Set();
  fr.refs.forEach((m, i) => { const o = i * 8, d = fr.d; m.position.set(d[o], d[o + 1], d[o + 2]); m.quaternion.set(d[o + 3], d[o + 4], d[o + 5], d[o + 6]); m.visible = d[o + 7] > 0; seen.add(m); });
  for (const m of R.all) if (!seen.has(m)) m.visible = false; // not in the scene at this moment (a shot not fired yet)
  // circle slowly around the player who went out, looking at them
  const fp = R.focus.position; R.yaw += dt * .35;
  camA.position.set(fp.x + Math.sin(R.yaw) * 8, Math.max(fp.y, SEA + 2) + 3.5, fp.z + Math.cos(R.yaw) * 8); camA.lookAt(fp.x, fp.y + .6, fp.z);
  const skip = tapped.has('Enter') || tapped.has('Space') || tapped.has('Escape') || mouse.tap.size || anyPadTap(0);
  if (skip || n >= R.f.length - 1 && R.t * REC_HZ > R.f.length + 12) endReplay();
}
function endReplay() {
  const R = S.replay; S.replay = null; $('#replay').classList.add('hidden'); $('#timer').style.visibility = $('#hint').style.visibility = $('#launchp').style.visibility = $('#split').style.visibility = '';
  for (const m of R.all) m.visible = true;
  for (const p of S.survivors) p.mesh.visible = !!p.body.world || p.alive; // fallen players who sank stay hidden
  for (const q of projs) for (const r of q.parts) r.mesh.visible = true;
  S.endT = Math.min(S.endT, .4); NET.endT = Math.min(NET.endT, .4);
}
