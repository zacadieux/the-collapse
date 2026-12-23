// ---------- progress: the star bank, unlocks and match stats ----------
// Every round you play banks ★ 1 plus whatever stars you won that round. The bank is kept on this
// computer (in settings) and spent in Customise on locked colours and hats.
const UNLOCKS = {
  '#f4f1ea': { cost: 8 }, '#3a3f6b': { cost: 8 }, '#8b5a3c': { cost: 8 }, '#e0a526': { cost: 15 },
  tophat: { cost: 10 }, chef: { cost: 10 }, viking: { cost: 15 }, wizard: { cost: 20 }, halo: { cost: 30 },
};
SET.me.bank = SET.me.bank | 0; SET.me.owned = Array.isArray(SET.me.owned) ? SET.me.owned : [];
if (!owns(SET.me.hat)) SET.me.hat = 'hat';
if (!owns(SET.me.color)) SET.me.color = COLORS[0];
function owns(k) { return !UNLOCKS[k] || SET.me.owned.includes(k); }
function buyUnlock(k) {
  if (owns(k)) return true;
  if (SET.me.bank < UNLOCKS[k].cost) return false;
  SET.me.bank -= UNLOCKS[k].cost; SET.me.owned.push(k); saveSet(); return true;
}
function bankStars(n) {
  if (!(n > 0)) return;
  SET.me.bank += n; saveSet();
  $('#bankNote').innerHTML = `★ ${n} banked · ${SET.me.bank} in your star bank${nextUnlockNote()}`;
}
function nextUnlockNote() {
  const next = Object.entries(UNLOCKS).filter(([k]) => !owns(k)).sort((a, b) => a[1].cost - b[1].cost)[0];
  if (!next) return '';
  const [k, u] = next, name = HAT_CHOICES.find(h => h[0] === k)?.[1] || colorName(k) + ' colour';
  return SET.me.bank >= u.cost ? ` · you can unlock the ${name} in Customise` : ` · ${u.cost - SET.me.bank} more for the ${name}`;
}
// called by endRound: each human playing on this computer banks what they earned (two-player mode banks the better one)
function bankRound() {
  $('#bankNote').innerHTML = '';
  if (S.mode === 'tutorial') return;
  const mine = [...S.survivors.filter(p => !p.from), ...S.launchers].filter(p => p.local);
  if (mine.length) bankStars(1 + Math.max(...mine.map(p => p.roundStars || 0)));
}

// match stats: kept on each player for the whole match (players are made fresh for every match)
const stOf = p => { const a = p.from || p; return a.st || (a.st = { ko: 0, push: 0, hits: 0, items: 0, fall: 0, time: 0 }); };
function statHit(p, o) { stOf(p).hits++; o.pushedBy = p; o.pushedT = S.clock; }
function statOut(p, launcher) {
  if (launcher) stOf(launcher).ko++;
  else if (p.pushedBy && p.pushedBy !== p && S.clock - p.pushedT < 5) stOf(p.pushedBy).push++;
  statFall(p);
}
function statFall(p) { const d = (p.fallTop ?? p.body.position.y) - p.body.position.y; if (d > stOf(p).fall) stOf(p).fall = d; }
function tickStats(dt) {
  if (S.state !== 'play' || S.mode === 'tutorial') return;
  for (const p of S.survivors) {
    if (!p.alive || p.flying) { p.fallTop = null; continue; }
    const y = p.body.position.y; stOf(p).time += dt;
    if (p.grounded) { if (p.fallTop != null && p.fallTop - y > 2) statFall(p); p.fallTop = y; }
    else p.fallTop = Math.max(p.fallTop ?? y, y);
  }
}
const AWARDS = [
  ['ko', 'Most knockouts', v => v], ['push', 'Most push-offs', v => v], ['hits', 'Most shoves and kicks landed', v => v],
  ['items', 'Most items grabbed', v => v], ['fall', 'Longest fall', v => v.toFixed(1) + ' m'], ['time', 'Longest on the tower', v => Math.round(v) + ' s'],
];
function statsHtml() {
  const all = [...S.survivors.filter(p => !p.from), ...S.launchers];
  const rows = AWARDS.map(([k, label, fmt]) => {
    const best = all.reduce((b, p) => (stOf(p)[k] > (b ? stOf(b)[k] : 0) ? p : b), null);
    return best && stOf(best)[k] >= (k === 'fall' ? 2 : k === 'time' ? 1 : 1) ? `<div class="aw"><span>${label}</span><b>${tag(best)}</b><em>${fmt(stOf(best)[k])}</em></div>` : '';
  }).join('');
  return rows ? `<h3>${S.matchOver ? 'Match awards' : 'Match so far'}</h3><div class="awards">${rows}</div>` : '';
}
