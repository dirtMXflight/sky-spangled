/* ======================================================================
   Sky Spangled's adapter for the shared online layer (online_core.js)
   ----------------------------------------------------------------------
   The shared layer (pilots, boards, pairing, recovery codes, the name
   picker, leaderboards, sharing, tips, the moderator page) lives in
   https://github.com/dirtMXflight/arcade-online and is built into this
   file by build.py. This file holds only what is Sky Spangled's own:

     boards/{b}/t_<map>_<speed>_<keys|touch>/{pilot}   best race times
         fields: n (name), g (pilot generation), t (ms, penalties included),
                 pen (penalty ms), pl (plane id), d (date), v (game version)
     ch/{id}      challenges with ghost replays (Dust Devil MX's are in chd/)
     config/app   minVer for Sky Spangled (Dust Devil MX uses config/ddmx)

   Pilots, recovery keys, pairing codes, boards and board members are shared
   with Dust Devil MX exactly as they are, so a name claimed in either game
   works in both.
   ====================================================================== */

const MAP_IDS = ['canyon', 'harbor', 'farm', 'lake'];
const SKY_SPEED_IDS = Object.keys(SPEEDS);                             // regular, fast, mega
const SKY_TIMES_RE = /^t_(canyon|harbor|farm|lake)_(regular|fast|mega)_(keys|touch)$/;   // keep in step with isTimes in firestore.rules
const MIN_MS = { regular: 45000, fast: 32000, mega: 24000 };             // keep in step with minMs in firestore.rules
const skyTimesColl = (map, sp, ctl) => 't_' + map + '_' + sp + '_' + ctl;
const SKY_TIME_COLLS = [];
for (const m of MAP_IDS) for (const sp of SKY_SPEED_IDS) for (const c of ['keys', 'touch']) SKY_TIME_COLLS.push(skyTimesColl(m, sp, c));
/* Dust Devil MX's time collections: deleting a pilot or leaving a board here wipes those too
   (same pilot in both games). Same tracks, speeds and controls as the rules regex
   ^dd_(pine|gulch|arena|country|town)_(regular|fast|mega)_(keys|touch)$. */
const DD_TIME_COLLS = [];
for (const t of ['pine', 'gulch', 'arena', 'country', 'town']) for (const sp of ['regular', 'fast', 'mega']) for (const c of ['keys', 'touch']) DD_TIME_COLLS.push('dd_' + t + '_' + sp + '_' + c);
// Operation Bot Nap's time collections (twelve mission slots, as in isBnTimes in firestore.rules): the same pilot again
const BN_TIME_COLLS = [];
for (let m = 1; m <= 12; m++) for (const d of ['spy', 'soldier', 'special']) for (const c of ['keys', 'touch']) BN_TIME_COLLS.push('bn_m' + m + '_' + d + '_' + c);
const planeName = id => (PLANES.find(p => p.id === id) || { name: '' }).name;

/* ---------- ghost replays ----------
   10 samples a second of position and orientation, packed into 16-bit numbers (format '1:'):
   position x4 and the orientation quaternion x32767. A 2-minute race is about 30 KB of text. */
const GHOST_HZ = 10, GHOST_N = 7;
const rec = { on: false, t: 0, data: [] };
const i16 = v => clamp(Math.round(v), -32767, 32767);
function ghostRecord() {
  if (!player || mode !== 'race' || state !== 'race' || player.fin || !rec.on) return;
  while (rec.t <= raceTime) {
    const q = player.q;
    rec.data.push(i16(player.x * 4), i16(player.y * 4), i16(player.z * 4), Math.round(q.x * 32767), Math.round(q.y * 32767), Math.round(q.z * 32767), Math.round(q.w * 32767));
    rec.t += 1 / GHOST_HZ;
    if (rec.data.length > GHOST_N * GHOST_HZ * 900) { rec.on = false; break; }   // 15 minutes max
  }
}
function packGhost(arr) {
  const a = new Int16Array(arr), u = new Uint8Array(a.buffer); let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return '1:' + btoa(s);
}
function unpackGhost(str) {   // anything that isn't a well-formed ghost comes back as null
  if (typeof str !== 'string' || str.slice(0, 2) !== '1:' || str.length > 600000) return null;
  try {
    const bin = atob(str.slice(2)), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    if (u.length % (2 * GHOST_N)) return null;
    return new Int16Array(u.buffer);
  } catch (_) { return null; }
}
const ghost = { mesh: null, label: null, data: null };
function ghostMaterialize(m) {   // see-through copy of the plane that casts no shadow
  m.traverse(o => {
    if (!o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const out = mats.map(mt => { const c = mt.clone(); c.transparent = true; c.opacity = Math.min(c.opacity, 0.38); c.depthWrite = false; return c; });
    o.material = Array.isArray(o.material) ? out : out[0];
    o.castShadow = false; o.receiveShadow = false;
  });
}
function ghostRemove() {
  if (ghost.mesh) { scene.remove(ghost.mesh); disposeTree(ghost.mesh); ghost.mesh = null; }
  if (ghost.label) { scene.remove(ghost.label); ghost.label.material.map.dispose(); ghost.label.material.dispose(); ghost.label = null; }
}
function ghostSpawn() {
  ghostRemove();
  if (!OL.ch || !OL.ch.ghost || mode !== 'race' || MAP.id !== OL.ch.map) return;
  const type = PLANES.some(p => p.id === OL.ch.pl) ? OL.ch.pl : 'racer';
  ghost.mesh = makePlaneMesh(type, LIVERY.player);
  ghostMaterialize(ghost.mesh); scene.add(ghost.mesh);
  ghost.label = makeLabel('Ghost: ' + (OL.ch.name || 'friend'), '#bfe0ff'); scene.add(ghost.label);
  ghost.data = OL.ch.ghost;
}
const _gq = new THREE.Quaternion(), _gq2 = new THREE.Quaternion(), _gv = new THREE.Vector3();
function ghostDraw() {
  if (!ghost.mesh || !ghost.data) return;
  const d = ghost.data, n = d.length / GHOST_N, f = (state === 'countdown' ? 0 : raceTime) * GHOST_HZ;
  if (f >= n - 1) { ghost.mesh.visible = false; ghost.label.visible = false; return; }
  const i = Math.floor(f), a = f - i, j = i * GHOST_N, k = j + GHOST_N;
  ghost.mesh.visible = true;
  ghost.mesh.position.set(lerp(d[j], d[k], a) / 4, lerp(d[j + 1], d[k + 1], a) / 4, lerp(d[j + 2], d[k + 2], a) / 4);
  _gq.set(d[j + 3], d[j + 4], d[j + 5], d[j + 6]).normalize(); _gq2.set(d[k + 3], d[k + 4], d[k + 5], d[k + 6]).normalize();
  ghost.mesh.quaternion.copy(_gq).slerp(_gq2, a);
  const dist = camera.position.distanceTo(ghost.mesh.position);
  ghost.label.position.set(ghost.mesh.position.x, ghost.mesh.position.y + 7, ghost.mesh.position.z);
  ghost.label.visible = false;
  if (dist < 45 || dist > 900) return;
  // like the pilot name tags: don't draw it on top of a tag that's already showing
  _gv.copy(ghost.label.position).project(camera);
  if (_gv.z > 1) return;
  const gx = (_gv.x + 1) * vw / 2, gy = (1 - _gv.y) * vh / 2, w = vh * 0.0425 * 4 * 0.8, h = vh * 0.0425 * 0.9;
  for (const b of pilots) {
    if (!b.label || !b.label.visible) continue;
    _gv.copy(b.label.position).project(camera);
    if (Math.abs((_gv.x + 1) * vw / 2 - gx) < w && Math.abs((1 - _gv.y) * vh / 2 - gy) < h) return;
  }
  ghost.label.visible = true;
}
// the challenge banner sits just under the race stats, clear of the buttons along the top
function placeChHud() {
  const st = document.querySelector('.stats.raceonly'), el = $('chHud');
  if (!st || !el || el.hidden) return;
  if (typeof hudFree !== 'undefined' && hudFree.active) {   // phones: top-left corner of the open sky (penalties use the right side)
    el.style.left = 'max(8px, env(safe-area-inset-left, 0px))'; el.style.top = Math.round(hudFree.top) + 'px'; return;
  }
  const r = st.getBoundingClientRect();
  el.style.left = Math.round(r.left) + 'px'; el.style.top = Math.round(r.bottom + 8) + 'px';
}
addEventListener('resize', () => setTimeout(placeChHud, 50));

/* ---------- challenge links: #ch=<id or ->~map~speed~plane~timeMs~name ----------
   Every field of a link is treated as hostile: unknown values are refused or replaced,
   the name keeps only letters, numbers and spaces, and nothing goes into innerHTML unescaped. */
function challengeUrl(id, r) {
  return siteUrl() + '#ch=' + [id || '-', r.map, r.sp, r.pl, r.t, encodeURIComponent(r.name || '')].join('~');
}
function parseChallenge(hash) {
  const m = /^#ch=([^&]{1,400})/.exec(hash || ''); if (!m) return null;
  const [id, map, sp, pl, t, name] = m[1].split('~');
  const tt = parseInt(t, 10);
  if (!MAP_IDS.includes(map) || !SKY_SPEED_IDS.includes(sp) || !Number.isFinite(tt) || tt < 10000 || tt > 3600000) return null;
  let nm = ''; try { nm = decodeURIComponent(name || '').replace(/[^A-Za-z0-9 ]/g, '').slice(0, 40); } catch (_) { nm = ''; }
  return { id: /^[A-Za-z0-9]{16,24}$/.test(id || '') ? id : null, map, sp, pl: PLANES.some(p => p.id === pl) ? pl : 'racer', t: tt, name: nm, ghost: null };
}
async function makeChallenge() {
  const r = OL.last; if (!r) return;
  const btn = $('chBtn'); btn.disabled = true; btn.textContent = 'Getting it ready...';
  let id = null;
  const me = curPilot();
  try {
    if (olEnabled() && hasPilot() && r.ghost) {
      const s = await anonSession(), cid = randId(20);
      await fsCommit(s, [wCreate(P.ch(cid), { by: me.id, n: me.name, map: r.map, sp: r.sp, pl: r.pl, ctl: r.ctl, t: r.t, pen: r.pen, g: r.ghost, d: today(), v: verNum() })]);
      id = cid; ol.myCh.push(cid); if (ol.myCh.length > 50) ol.myCh.shift(); olWrite();
    }
  } catch (e) { console.warn('challenge upload failed, sharing the time only', e.message); }
  btn.disabled = false; btn.textContent = 'Challenge a friend';
  const mapName = MAPS.find(m => m.id === r.map).name, sp = SPEEDS[r.sp].name;
  const who = hasPilot() ? me.name : '';
  const text = 'I flew ' + mapName + ' (' + sp + ') in ' + fmtMs(r.t) + ' in Sky Spangled' + (who ? ' as ' + who : '') + '. Think you can beat it?';
  shareThing('Beat my time in Sky Spangled', text, challengeUrl(id, Object.assign({}, r, { name: who })));
}
async function loadChallenge(c) {
  OL.ch = c;
  showChallengeBanner();
  if (c.id && olEnabled()) {
    try {
      const s = await anonSession(), doc = await fsGet(s, P.ch(c.id));
      // the stored challenge wins over the link, but only with values this game knows
      if (doc && doc.map === c.map) {
        c.ghost = unpackGhost(doc.g);
        if (typeof doc.n === 'string' && nameOk(doc.n)) c.name = doc.n;
        if (Number.isInteger(doc.t) && doc.t >= 10000 && doc.t <= 3600000) c.t = doc.t;
        if (PLANES.some(p => p.id === doc.pl)) c.pl = doc.pl;
      }
    } catch (_) {}
    if (OL.ch === c) showChallengeBanner();
  }
}
function showChallengeBanner() {
  const c = OL.ch, el = $('chBanner');
  if (!c) { el.hidden = true; return; }
  const mapName = MAPS.find(m => m.id === c.map).name, plane = PLANES.find(p => p.id === c.pl);
  el.innerHTML = '<b>Challenge!</b> ' + escapeHtml(c.name || 'A friend') + ' flew ' + escapeHtml(mapName) + ' (' + SPEEDS[c.sp].name + ') in <b>' + fmtMs(c.t) + '</b>' +
    (plane ? ' in the ' + escapeHtml(plane.name) : '') + '.' + (c.ghost ? ' Race their ghost!' : '') +
    '<div class="chrow"><button class="rbtn gold" id="chGo" type="button" data-tip="Race the same map and speed. Beat their time to win">Accept challenge</button><button class="rbtn" id="chNo" type="button" data-tip="Hide this challenge">Not now</button></div>';
  el.hidden = false;
  $('chGo').onclick = acceptChallenge;
  $('chNo').onclick = () => { OL.ch = null; el.hidden = true; };
}
function acceptChallenge() {
  const c = OL.ch; if (!c) return;
  if (olEnabled() && !hasPilot()) { showOnline('welcome'); return; }   // pick a pilot name first
  setMode('race');
  setSpeed(c.sp);
  selectMap(MAPS.findIndex(m => m.id === c.map));
  const pi = PLANES.findIndex(p => p.id === c.pl);
  if (pi >= 0 && planeUnlocked(PLANES[pi])) selectPlane(pi);
  startRace();
}
function readHash() {   // a challenge or the moderator page, from the address (on load, or a link opened while the game is already open)
  if (/^#admin\b/.test(location.hash)) { if ($('admin').hidden) showAdmin(); return; }
  const c = parseChallenge(location.hash);
  if (!c) return;
  try { history.replaceState(null, '', location.pathname + location.search); } catch (_) {}
  if (state !== 'menu') showMenu();
  ['board', 'share', 'privacy', 'records'].forEach(id => { $(id).hidden = true; });
  if (!mustPick()) { $('online').hidden = true; stopPairPoll(); }
  loadChallenge(c);
}

/* ---------- hooks into the game ---------- */
hooks.start = () => {
  rec.on = mode === 'race'; rec.t = 0; rec.data = [];
  if (OL.ch && (mode !== 'race' || MAP.id !== OL.ch.map || save.speed !== OL.ch.sp)) OL.ch = null;   // they changed the setup: it's a normal race now
  ghostSpawn();
  $('chHud').hidden = !OL.ch;
  if (OL.ch) { $('chHud').textContent = 'Beat ' + fmtMs(OL.ch.t) + (OL.ch.ghost ? ' · ghost on' : ''); placeChHud(); }
};
hooks.update = () => ghostRecord();
hooks.draw = () => ghostDraw();
hooks.finish = () => { rec.on = false; };
hooks.menu = () => {
  ghostRemove(); $('chHud').hidden = true; rec.on = false;
  showChallengeBanner(); olStatusLine();
};
hooks.results = () => {
  $('chHud').hidden = true;
  const t = Math.round((player.ft + player.pen) * 1000), ctl = ctlUsed.keys || !ctlUsed.touch ? 'keys' : 'touch';
  OL.last = { map: MAP.id, sp: save.speed, pl: player.type, ctl, t, pen: player.pen * 1000, ghost: rec.data.length >= GHOST_N * 10 ? packGhost(rec.data) : null };
  let line = '';
  if (OL.ch && OL.ch.map === MAP.id && OL.ch.sp === save.speed) {
    const diff = (t - OL.ch.t) / 1000, who = OL.ch.name || 'your friend';
    line = diff < 0 ? '<b>You beat ' + escapeHtml(who) + ' by ' + (-diff).toFixed(1) + 's!</b> ' : '<b>' + escapeHtml(who) + ' wins by ' + diff.toFixed(1) + 's.</b> Race again to try for it. ';
  }
  const el = $('rOnline'), kind = ctl === 'touch' ? 'Touch' : 'Keyboard';
  $('chBtn').hidden = false;
  if (olEnabled() && hasPilot()) {
    const nb = myBoards().length;
    // a time the rules would refuse isn't queued at all, so it can't sit in the queue retrying
    if (t < MIN_MS[save.speed]) { el.innerHTML = line + 'That time is too fast to be real, so it stays off the leaderboards.'; el.hidden = false; return; }
    queueTime({ pid: curPilot().id, coll: skyTimesColl(MAP.id, save.speed, ctl), t, pen: player.pen * 1000, pl: player.type, d: today() });
    line += 'Posting your time...';
    el.innerHTML = line; el.hidden = false;
    const done = 'Time saved to the ' + kind + ' leaderboard' + (nb > 1 ? 's on your ' + nb + ' boards' : '') + ' (it only changes when you beat your best).';
    flushQueue().then(() => { el.innerHTML = line.replace(/Posting your time.*$/, done); })
      .catch(() => { el.innerHTML = line.replace(/Posting your time.*$/, 'You\'re offline. Your time will post the next time the game is online.'); });
  } else { el.innerHTML = line; el.hidden = !line; }
};

/* ---------- the pilot list: online names replace the local ones on the web version ---------- */
const _fillRidersLocal = fillRiders;
fillRiders = function () { olFillRiders(); };

/* ---------- Sky Spangled's own security self-test checks (run by the moderator page) ---------- */
async function skySelfTest(x) {
  const { A, Bx, C, pid, name, gid, d, fakeBoard, ok, denied, allowed } = x, E = PUBLIC_BOARD;
  const coll = skyTimesColl('canyon', 'regular', 'keys'), tdata = t => ({ n: name, g: gid, t, pen: 0, pl: 'racer', d, v: verNum() });
  ok('Anyone can read the Everyone board', await allowed(fsQuery(A, P.board(E), coll, 't', 1)));
  ok('A time on a board you haven\'t joined is refused', await denied(fsCommit(A, [wCreate(P.time(fakeBoard, coll, pid), tdata(100000))])));
  ok('Player B can\'t post a time for A\'s pilot', await denied(fsCommit(Bx, [wCreate(P.time(E, coll, pid), tdata(100000))])));
  ok('A time faster than the minimum is refused', await denied(fsCommit(A, [wCreate(P.time(E, coll, pid), tdata(1000))])));
  ok('Player A can post a real time', await allowed(fsCommit(A, [wCreate(P.time(E, coll, pid), tdata(100000))])));
  ok('A slower time can\'t replace a faster one', await denied(fsCommit(A, [wSet(P.time(E, coll, pid), tdata(120000))])));
  // the shared rules still serve Dust Devil MX for the same pilot (removed by the moderator cleanup)
  ok('Dust Devil MX times still work for the same pilot', await allowed(fsCommit(A, [wCreate(P.time(E, 'dd_pine_regular_keys', pid), { n: name, g: gid, t: 120000, pl: 'bike', d, v: 9 })])));
  ok('Operation Bot Nap times still work for the same pilot', await allowed(fsCommit(A, [wCreate(P.time(E, 'bn_m1_spy_keys', pid), { n: name, g: gid, t: 60000, d, v: 1 })])));
  ok('A stranger can\'t write a challenge as someone else', await denied(fsCommit(C, [wCreate(P.ch(randId(20)), { by: pid, n: name, map: 'canyon', sp: 'regular', pl: 'racer', ctl: 'keys', t: 100000, pen: 0, g: '1:', d, v: 1 })])));
}

/* ---------- plug Sky Spangled into the shared layer ---------- */
olInit({
  name: 'Sky Spangled',
  alsoIn: 'Dust Devil MX',
  homeUrl: 'https://dirtmxflight.github.io/sky-spangled/',
  shareText: 'Come fly with me in Sky Spangled, a red, white and blue air race game. It runs right in the browser:',
  term: { one: 'pilot', One: 'Pilot', Playing: 'Flying' },
  // Sky Spangled's own wording on the online screens (kept exactly as players saw it in v15)
  text: {
    welcome: '<p>Welcome to Sky Spangled! Pick a pilot name. It shows on the leaderboards, goes with you to any phone or computer, and works in Dust Devil MX too. It\'s made from fun words, so it never gives away who you are.</p>',
    claimNote: 'Once you claim a name, it\'s yours for good. Already have a name from Dust Devil MX? Tap I already have a pilot.',
    claimNoteAdd: 'Once you claim a name, it\'s yours for good.',
    haveBtn: 'I already have a pilot',
    haveTip: 'Use your pilot from another device or your rider name from Dust Devil MX, with a pairing code or your recovery code',
    playAs: 'fly',
    have: '<p>Your name from <b>Dust Devil MX</b> works here too: it\'s the same pilot in both games.</p>' +
      '<p><b>Have your other device?</b> Get a pairing code here, then approve it on the device you already play on, in either game.</p>',
    pairwait: '<p>On the device you already play on, open <b>My pilot</b> here (or <b>My rider</b> in Dust Devil MX), tap <b>Link another device</b> and type this code:</p>',
    delTip: 'Remove this pilot, its times and its challenges in every game',
    linkdev: '<p>On the new device, open Sky Spangled or Dust Devil MX, tap <b>I already have a pilot</b> (or <b>I already have a name</b>), then <b>Get a pairing code</b>. Type the code it shows:</p>',
    del: me => '<p>Delete <b>' + escapeHtml(me.name) + '</b>? This removes the name, its best times on every board and its challenges, in every game (Sky Spangled, Dust Devil MX and Operation Bot Nap) and on every device. It can\'t be undone.</p>'
  },
  olKey: 'skyspangled.online.v1',
  importKeys: ['dustdevilmx.online.v1', 'operationbotnap.online.v1'],   // our other games on the same web address: same device sign-in, same pilots
  importChallenges: [['dustdevilmx.online.v1', 'chd']],   // its challenge ids, so a delete here clears them too
  configDoc: 'app',
  chColl: 'ch',
  otherChColls: ['chd'],
  timesColl: skyTimesColl,
  ownTimeColls: () => SKY_TIME_COLLS,
  otherTimeColls: DD_TIME_COLLS.concat(BN_TIME_COLLS),
  isOwnTimeColl: c => SKY_TIMES_RE.test(c),
  timeData: (e, me) => ({ n: me.name, g: me.gid, t: e.t, pen: e.pen, pl: e.pl, d: e.d, v: verNum() }),
  rowNote: r => planeName(r.pl),
  maps: () => MAPS.map(m => ({ id: m.id, name: m.name })),
  speeds: () => SPEEDS,
  curMap: () => MAP.id,
  curSpeed: () => save.speed,
  touchMode: () => prefersTouch(),
  inMenu: () => state === 'menu',
  hideMenu: () => { $('menu').hidden = true; },
  showMenu: () => showMenu(),
  readHash,
  selfTest: skySelfTest,
  local: {
    riders: () => save.riders,
    cur: () => save.cur,
    setCur: n => { save.cur = n; },
    newRider: () => newPilot(),
    write: () => writeSave(),
    fill: () => _fillRidersLocal(),
    refresh: () => { fillRiders(); updateProgress(); updateTrackRec(); buildPlanes(); olStatusLine(); }
  }
});
$('chBtn').addEventListener('click', makeChallenge);
