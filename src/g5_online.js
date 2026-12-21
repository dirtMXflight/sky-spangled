/* ======================================================================
   Sky Spangled online layer (v10)
   ----------------------------------------------------------------------
   Family leaderboard, generated pilot names, device pairing / recovery,
   race challenges with ghost replays, share buttons and a moderator page.

   Talks to Firebase over its plain web (REST) interface: no SDK download,
   so the single HTML file still runs fully offline. Online features turn
   on only when online-config.js (sitting next to the game) defines
   window.SKY_ONLINE = { apiKey, projectId, siteUrl }.

   Privacy design (see firestore.rules for the server side):
   - The family code is never stored or sent. The board's database id is a
     SHA-256 of it, so knowing the code is the only way to find the board.
   - Recovery codes are never stored readable: only their SHA-256, and only
     as a document id that can be fetched one at a time (not listed).
   - Stored per pilot: generated nickname, best times, plane, map, keys or
     touch, and dates (no clock times). No email, phone, location or chat.
   ====================================================================== */

/* ---------- small SHA-256 (works on file:// and in every browser, no crypto.subtle needed) ---------- */
function sha256hex(str) {
  const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  const bytes = new TextEncoder().encode(str), len = bytes.length;
  const nBlocks = ((len + 9 + 63) >> 6), w = new Uint32Array(nBlocks * 16);
  for (let i = 0; i < len; i++) w[i >> 2] |= bytes[i] << (24 - (i & 3) * 8);
  w[len >> 2] |= 0x80 << (24 - (len & 3) * 8);
  w[nBlocks * 16 - 1] = len * 8;                 // message length in bits (strings here are far below 2^32 bits)
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const m = new Uint32Array(64), ror = (x, n) => (x >>> n) | (x << (32 - n));
  for (let b = 0; b < nBlocks; b++) {
    for (let i = 0; i < 16; i++) m[i] = w[b * 16 + i];
    for (let i = 16; i < 64; i++) {
      const s0 = ror(m[i - 15], 7) ^ ror(m[i - 15], 18) ^ (m[i - 15] >>> 3), s1 = ror(m[i - 2], 17) ^ ror(m[i - 2], 19) ^ (m[i - 2] >>> 10);
      m[i] = (m[i - 16] + s0 + m[i - 7] + s1) | 0;
    }
    let [a, bb, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + m[i]) | 0;
      const t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + bb) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  return H.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

/* ---------- word lists: pilot names and recovery codes ----------
   Kid-friendly words only, chosen so no pair reads as anything rude, and
   nothing that looks like a real first name, town or year. */
const NAME_TITLES = ['Captain', 'Major', 'Ace', 'Commander', 'Sky', 'Turbo', 'Super', 'Mega', 'Rocket', 'Admiral', 'Chief', 'Wing'];
const NAME_ADJ = ['Thunder', 'Lightning', 'Blazing', 'Cosmic', 'Golden', 'Silver', 'Stormy', 'Speedy', 'Lucky', 'Mighty', 'Rapid', 'Jolly', 'Brave',
  'Sneaky', 'Fuzzy', 'Daring', 'Zippy', 'Starry', 'Sunny', 'Frosty', 'Bouncy', 'Rusty', 'Shiny', 'Wild', 'Atomic', 'Electric', 'Giant', 'Tiny',
  'Crimson', 'Cobalt', 'Spicy', 'Happy', 'Noble', 'Swift', 'Clever', 'Loud', 'Turbo', 'Neon', 'Comet', 'Patriot'];
const NAME_NOUN = ['Eagle', 'Falcon', 'Hawk', 'Pickle', 'Taco', 'Bison', 'Mustang', 'Comet', 'Rocket', 'Panda', 'Badger', 'Otter', 'Moose',
  'Tornado', 'Meteor', 'Biscuit', 'Waffle', 'Pretzel', 'Cactus', 'Walrus', 'Narwhal', 'Yeti', 'Dragon', 'Wizard', 'Pilot', 'Jet', 'Glider',
  'Thunderbird', 'Raccoon', 'Armadillo', 'Pancake', 'Nugget', 'Sparrow', 'Condor', 'Lobster', 'Penguin', 'Gator', 'Coyote', 'Beaver', 'Banjo'];
const CODE_WORDS = ['APPLE', 'ARROW', 'BACON', 'BADGE', 'BANJO', 'BEACH', 'BERRY', 'BLAZE', 'BOOTS', 'BRICK', 'BRUSH', 'CABIN', 'CAMEL', 'CANDY',
  'CANOE', 'CHALK', 'CHESS', 'CHILI', 'CLOUD', 'CLOVER', 'COMET', 'CORAL', 'CRANE', 'CROWN', 'DAISY', 'DELTA', 'DRUM', 'EAGLE', 'EMBER', 'FERN',
  'FLAME', 'FLUTE', 'FORGE', 'FROST', 'GECKO', 'GHOST', 'GLOBE', 'GRAPE', 'HAWK', 'HONEY', 'IGLOO', 'IVORY', 'JELLY', 'JUMBO', 'KAYAK', 'KITE',
  'LAKE', 'LASER', 'LEMON', 'LILAC', 'LLAMA', 'LOTUS', 'MAPLE', 'MANGO', 'MARSH', 'MEDAL', 'MELON', 'MINT', 'MOOSE', 'NOVA', 'OCEAN', 'OLIVE',
  'ORBIT', 'OTTER', 'PANDA', 'PEARL', 'PEPPER', 'PIANO', 'PILOT', 'PIXEL', 'PLANET', 'PLUM', 'POLAR', 'PRISM', 'QUAIL', 'RADAR', 'RAVEN', 'REEF',
  'RIVER', 'ROBIN', 'ROCKET', 'RUBY', 'SADDLE', 'SALSA', 'SCOUT', 'SHARK', 'SHELL', 'SKATE', 'SLOTH', 'SOLAR', 'SPARK', 'SPRUCE', 'STONE', 'STORM',
  'SUGAR', 'SWAN', 'TACO', 'TIGER', 'TOAST', 'TORCH', 'TRAIL', 'TULIP', 'TUNDRA', 'TURBO', 'VELVET', 'VIOLA', 'WAFFLE', 'WALNUT', 'WHALE', 'WILLOW',
  'WIZARD', 'ZEBRA', 'ZINC', 'ACORN', 'ANVIL', 'BISON', 'CEDAR', 'DUNE', 'FALCON', 'GRAVY', 'HAZEL', 'JADE', 'KOALA', 'LUNAR', 'NACHO', 'OPAL'];

/* ---------- local online state (separate key from the game save) ---------- */
const OL_KEY = 'skyspangled.online.v1';
const OL_SCHEMA = 1;
const ARTIFACT_URL = 'https://dirtmxflight.github.io/sky-spangled/';   // the family's web copy: offline copies and the claude.ai link share this address
const MAP_IDS = ['canyon', 'harbor', 'farm', 'lake'];
const ol = (() => {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(OL_KEY) || '{}') || {}; } catch (_) { s = {}; }
  if (typeof s !== 'object' || Array.isArray(s)) s = {};
  if (!Array.isArray(s.queue)) s.queue = [];
  if (!Array.isArray(s.myCh)) s.myCh = [];
  s.v = OL_SCHEMA;
  return s;
})();
function olWrite() { try { localStorage.setItem(OL_KEY, JSON.stringify(ol)); } catch (_) {} }
const CFG = (typeof window !== 'undefined' && window.SKY_ONLINE && typeof window.SKY_ONLINE === 'object') ? window.SKY_ONLINE : null;
// the config template ships with PASTE_... placeholders: those count as "not set up yet"
const cfgVal = v => typeof v === 'string' && v.trim() !== '' && !/^PASTE/i.test(v.trim());
const olEnabled = () => !!(CFG && cfgVal(CFG.apiKey) && cfgVal(CFG.projectId));
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const verNum = () => parseInt(GAME_VERSION.slice(1), 10);
const randId = (n, abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789') => {
  const a = new Uint32Array(n); crypto.getRandomValues(a); let s = '';
  for (let i = 0; i < n; i++) s += abc[a[i] % abc.length];
  return s;
};
const randInt = n => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };
const deviceKind = () => (typeof prefersTouch === 'function' && prefersTouch()) || /iPhone|iPad|Android/i.test(navigator.userAgent) ? 'phone' : 'computer';

function genName() {
  const adj = NAME_ADJ[randInt(NAME_ADJ.length)];
  let noun = NAME_NOUN[randInt(NAME_NOUN.length)];
  while (noun === adj) noun = NAME_NOUN[randInt(NAME_NOUN.length)];
  const r = randInt(3);
  if (r === 0) { let t = NAME_TITLES[randInt(NAME_TITLES.length)]; while (t === adj || t === noun) t = NAME_TITLES[randInt(NAME_TITLES.length)]; return t + ' ' + adj + ' ' + noun; }
  if (r === 1) return adj + ' ' + noun + ' ' + (2 + randInt(98));
  return adj + ' ' + noun;
}
const pilotId = name => name.toLowerCase().replace(/ /g, '-');
const genCode = () => [0, 1, 2, 3].map(() => CODE_WORDS[randInt(CODE_WORDS.length)]).join('-') + '-' + (10 + randInt(90));
const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const normFamily = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const boardIdOf = fam => sha256hex('skyspangled-board:' + normFamily(fam)).slice(0, 32);
const keyHashOf = (board, code) => sha256hex('skyspangled-key:' + board + ':' + normCode(code));
const PAIR_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no I, L, O, 0, 1: easy to read aloud

/* ---------- REST: auth ---------- */
const OLE = (CFG && CFG.emulator) || null;   // local test servers only
const authUrl = ep => (OLE ? OLE.auth + '/' : 'https://') + 'identitytoolkit.googleapis.com/v1/accounts:' + ep + '?key=' + encodeURIComponent(CFG.apiKey);
const tokenUrl = () => (OLE ? OLE.auth + '/' : 'https://') + 'securetoken.googleapis.com/v1/token?key=' + encodeURIComponent(CFG.apiKey);
const fsRoot = () => (OLE ? OLE.fs : 'https://firestore.googleapis.com') + '/v1/projects/' + CFG.projectId + '/databases/(default)/documents';
const fsName = path => 'projects/' + CFG.projectId + '/databases/(default)/documents/' + path;

class OLError extends Error { constructor(msg, status, code) { super(msg); this.status = status; this.code = code; } }
async function httpJson(url, opts) {
  let r;
  try { r = await fetch(url, opts); } catch (e) { throw new OLError('offline', 0, 'NETWORK'); }
  let j = null; try { j = await r.json(); } catch (_) { j = null; }
  if (!r.ok) {
    const err = j && j.error, code = err ? (err.status || err.message || '') : '';
    throw new OLError(err && err.message ? String(err.message) : 'HTTP ' + r.status, r.status, String(code));
  }
  return j;
}
// one session per role: 'anon' is the device's own identity, 'mod' the moderator's sign-in (kept only for this tab)
const sess = { anon: null, mod: null, test: null };
async function signUpAnon() {
  const j = await httpJson(authUrl('signUp'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }) });
  return { uid: j.localId, token: j.idToken, refresh: j.refreshToken, exp: Date.now() + (+j.expiresIn - 60) * 1000 };
}
async function refreshSession(s) {
  const j = await httpJson(tokenUrl(), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(s.refresh) });
  s.token = j.id_token; s.refresh = j.refresh_token; s.uid = j.user_id; s.exp = Date.now() + (+j.expires_in - 60) * 1000;
  return s;
}
async function anonSession() {
  if (sess.anon && sess.anon.exp > Date.now()) return sess.anon;
  if (!sess.anon && ol.auth && ol.auth.refresh) sess.anon = { uid: ol.auth.uid, refresh: ol.auth.refresh, token: null, exp: 0 };
  if (sess.anon) {
    try { await refreshSession(sess.anon); }
    catch (e) {
      if (e.status === 0) throw e;
      // the anonymous account is gone (deleted or expired): start a fresh one. The pilot can come back with its code.
      sess.anon = null; ol.auth = null; if (ol.pilot) ol.pilot.lost = true;
    }
  }
  if (!sess.anon) sess.anon = await signUpAnon();
  ol.auth = { uid: sess.anon.uid, refresh: sess.anon.refresh }; olWrite();
  return sess.anon;
}

/* ---------- REST: Firestore values ---------- */
function encVal(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encVal) } };
  return { mapValue: { fields: encFields(v) } };
}
const encFields = o => { const f = {}; for (const k in o) if (o[k] !== undefined) f[k] = encVal(o[k]); return f; };
function decVal(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return parseInt(v.integerValue, 10);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('mapValue' in v) return decFields(v.mapValue.fields || {});
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decVal);
  return null;
}
const decFields = f => { const o = {}; for (const k in f) o[k] = decVal(f[k]); return o; };
const decDoc = d => d ? Object.assign(decFields(d.fields || {}), { _id: d.name.split('/').pop(), _ut: d.updateTime }) : null;

/* ---------- REST: Firestore calls ---------- */
const authHdr = s => ({ 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token });
async function fsGet(s, path) {   // null when the document is missing or not ours to read (rules hide both the same way)
  try { return decDoc(await httpJson(fsRoot() + '/' + path, { headers: authHdr(s) })); }
  catch (e) { if (e.status === 404 || e.status === 403) return null; throw e; }
}
async function fsCommit(s, writes) {
  return httpJson(fsRoot() + ':commit', { method: 'POST', headers: authHdr(s), body: JSON.stringify({ writes }) });
}
async function fsQuery(s, parent, coll, orderField, limit) {
  const body = { structuredQuery: { from: [{ collectionId: coll }], limit } };
  if (orderField) body.structuredQuery.orderBy = [{ field: { fieldPath: orderField }, direction: 'ASCENDING' }];
  const j = await httpJson(fsRoot() + '/' + parent + ':runQuery', { method: 'POST', headers: authHdr(s), body: JSON.stringify(body) });
  return (j || []).filter(r => r.document).map(r => decDoc(r.document));
}
async function fsList(s, parent, coll) {
  const out = []; let tok = '';
  for (let i = 0; i < 50; i++) {
    const j = await httpJson(fsRoot() + '/' + parent + '/' + coll + '?pageSize=300' + (tok ? '&pageToken=' + encodeURIComponent(tok) : ''), { headers: authHdr(s) });
    (j.documents || []).forEach(d => out.push(decDoc(d)));
    if (!j.nextPageToken) break; tok = j.nextPageToken;
  }
  return out;
}
// write builders
const wCreate = (path, data, transforms) => Object.assign({ update: { name: fsName(path), fields: encFields(data) }, currentDocument: { exists: false } },
  transforms ? { updateTransforms: transforms } : {});
const wSet = (path, data) => ({ update: { name: fsName(path), fields: encFields(data) } });
const wPatch = (path, data, ut) => ({ update: { name: fsName(path), fields: encFields(data) }, updateMask: { fieldPaths: Object.keys(data) },
  currentDocument: ut ? { updateTime: ut } : { exists: true } });
const wDel = path => ({ delete: fsName(path) });
const nowT = field => [{ fieldPath: field, setToServerValue: 'REQUEST_TIME' }];

/* ---------- paths ---------- */
const P = {
  board: b => 'boards/' + b,
  pilot: (b, p) => 'boards/' + b + '/pilots/' + p,
  link: (b, p, u) => 'boards/' + b + '/pilots/' + p + '/links/' + u,
  priv: (b, p) => 'boards/' + b + '/pilots/' + p + '/priv/key',
  key: (b, h) => 'boards/' + b + '/keys/' + h,
  pair: (b, c) => 'boards/' + b + '/pairs/' + c,
  timesColl: (map, sp, ctl) => 't_' + map + '_' + sp + '_' + ctl,
  time: (b, coll, p) => 'boards/' + b + '/' + coll + '/' + p,
  ch: (b, id) => 'boards/' + b + '/ch/' + id
};
const ALL_TIME_COLLS = [];
for (const m of MAP_IDS) for (const sp of Object.keys(SPEEDS)) for (const c of ['keys', 'touch']) ALL_TIME_COLLS.push(P.timesColl(m, sp, c));

/* ---------- account actions ---------- */
const OL = {
  status: 'off',        // off | ready | offline
  boardName: '', minVer: 0, busy: false,
  ch: null,             // the challenge being raced: { id, map, sp, pl, t, name, ghost }
  last: null            // the player's last finished race, for the Challenge button
};
const hasBoard = () => !!(ol.board && ol.board.id);
const hasPilot = () => !!(hasBoard() && ol.pilot && ol.pilot.id && !ol.pilot.lost);

async function joinBoard(fam) {
  const id = boardIdOf(fam);
  if (normFamily(fam).length < 6) throw new OLError('Family codes are at least 6 letters or numbers.', 400, 'SHORT');
  const s = await anonSession();
  const b = await fsGet(s, P.board(id));
  if (!b) throw new OLError('No board uses that family code. Check it with whoever set up the game.', 404, 'NOBOARD');
  if (ol.board && ol.board.id !== id) { ol.pilot = null; ol.queue = []; ol.myCh = []; }
  ol.board = { id, name: b.name || 'Family board' }; olWrite();
  OL.boardName = ol.board.name; OL.minVer = b.minVer || 0;
  return b;
}
async function claimPilot(name) {
  const s = await anonSession(), b = ol.board.id, pid = pilotId(name), code = genCode(), h = keyHashOf(b, code), gid = randId(16), d = today();
  try {
    await fsCommit(s, [
      wCreate(P.pilot(b, pid), { name, gid, n: 1, lu: s.uid, created: d, seen: d }),
      wCreate(P.link(b, pid, s.uid), { k: h, g: gid, d, dv: deviceKind() }),
      wCreate(P.key(b, h), { p: pid, g: gid }),
      wSet(P.priv(b, pid), { h })
    ]);
  } catch (e) {
    if (e.status === 0) throw e;
    const taken = await fsGet(s, P.pilot(b, pid)).catch(() => null);
    if (taken) throw new OLError('Someone already has that name. Tap Shuffle for another one.', 409, 'TAKEN');
    throw e;
  }
  ol.pilot = { id: pid, name, gid, code, h }; olWrite();
  return code;
}
// link this device to the pilot that owns a recovery code
async function recoverPilot(codeIn) {
  const s = await anonSession(), b = ol.board.id, h = keyHashOf(b, codeIn);
  const k = await fsGet(s, P.key(b, h));
  if (!k) throw new OLError('That code didn\'t match a pilot on this board. Check the spelling, or ask the moderator to reset it.', 404, 'NOKEY');
  const pilot = await fsGet(s, P.pilot(b, k.p));
  if (!pilot || pilot.gid !== k.g) throw new OLError('That pilot no longer exists.', 404, 'GONE');
  const mine = await fsGet(s, P.link(b, k.p, s.uid));
  if (!(mine && mine.g === pilot.gid)) {
    if (pilot.n >= 4) throw new OLError('That pilot already has 4 devices. Remove one from the Online pilot screen on another device first.', 409, 'FULL');
    await fsCommit(s, [
      wCreate(P.link(b, k.p, s.uid), { k: h, g: pilot.gid, d: today(), dv: deviceKind() }),
      wPatch(P.pilot(b, k.p), { n: pilot.n + 1, lu: s.uid, seen: today() }, pilot._ut)
    ]);
  }
  ol.pilot = { id: k.p, name: pilot.name, gid: pilot.gid, code: normCode(codeIn), h }; olWrite();
  return pilot.name;
}
// new device: put up a pairing code and wait for a linked device to approve it
async function startPairing() {
  const s = await anonSession(), b = ol.board.id;
  for (let i = 0; i < 5; i++) {
    const c = randId(6, PAIR_ABC);
    try { await fsCommit(s, [wCreate(P.pair(b, c), { u: s.uid, dv: deviceKind() }, nowT('t'))]); return { code: c, until: Date.now() + 10 * 60 * 1000 }; }
    catch (e) { if (e.status === 0) throw e; }   // taken: try another code
  }
  throw new OLError('Couldn\'t make a pairing code. Try again.', 500, 'PAIR');
}
async function pollPairing(code) {
  const s = await anonSession(), b = ol.board.id;
  const pr = await fsGet(s, P.pair(b, code));
  if (!pr || !pr.p) return null;
  const pilot = await fsGet(s, P.pilot(b, pr.p)), link = await fsGet(s, P.link(b, pr.p, s.uid));
  if (!pilot || !link || link.g !== pilot.gid) return null;
  ol.pilot = { id: pr.p, name: pilot.name, gid: pilot.gid, code: null, h: null }; olWrite();
  fsCommit(s, [wDel(P.pair(b, code))]).catch(() => {});
  return pilot.name;
}
// a linked device approves the code shown on a new device
async function approvePairing(codeIn) {
  const s = await anonSession(), b = ol.board.id, c = String(codeIn || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (c.length !== 6) throw new OLError('Pairing codes are 6 letters and numbers.', 400, 'BADPAIR');
  const pr = await fsGet(s, P.pair(b, c));
  if (!pr) throw new OLError('No device is showing that code. Check it, or make a new code on the other device.', 404, 'NOPAIR');
  if (pr.p) throw new OLError('That code was already used.', 409, 'USED');
  const pilot = await fsGet(s, P.pilot(b, ol.pilot.id));
  if (!pilot) throw new OLError('Your pilot was not found.', 404, 'GONE');
  if (pilot.n >= 4) throw new OLError('Your pilot already has 4 devices. Remove one below first.', 409, 'FULL');
  // the link and the device count change together; telling the new device which pilot it joined is a second, small write
  await fsCommit(s, [
    wCreate(P.link(b, ol.pilot.id, pr.u), { k: 'pair', c, g: pilot.gid, d: today(), dv: pr.dv === 'phone' ? 'phone' : 'computer' }),
    wPatch(P.pilot(b, ol.pilot.id), { n: pilot.n + 1, lu: pr.u, seen: today() }, pilot._ut)
  ]);
  await fsCommit(s, [wPatch(P.pair(b, c), { p: ol.pilot.id })]);
}
async function listDevices() {
  const s = await anonSession(), b = ol.board.id;
  const links = await fsList(s, P.pilot(b, ol.pilot.id), 'links');
  return links.filter(l => l.g === ol.pilot.gid).map(l => ({ uid: l._id, d: l.d, dv: l.dv, me: l._id === s.uid }));
}
async function removeDevice(uid, forDelete) {
  const s = await anonSession(), b = ol.board.id, pilot = await fsGet(s, P.pilot(b, ol.pilot.id));
  if (!pilot) throw new OLError('Your pilot was not found.', 404, 'GONE');
  if (pilot.n <= 1 && !forDelete) throw new OLError('This is the pilot\'s only device. To stop using it, delete the pilot instead.', 409, 'LAST');
  await fsCommit(s, [wDel(P.link(b, ol.pilot.id, uid)), wPatch(P.pilot(b, ol.pilot.id), { n: pilot.n - 1, lu: uid }, pilot._ut)]);
  if (uid === s.uid) { ol.pilot = null; olWrite(); }
}
// make a new recovery code (the old one stops working)
async function newRecoveryCode() {
  const s = await anonSession(), b = ol.board.id, pid = ol.pilot.id;
  const priv = await fsGet(s, P.priv(b, pid)), code = genCode(), h = keyHashOf(b, code);
  const writes = [wCreate(P.key(b, h), { p: pid, g: ol.pilot.gid }), wSet(P.priv(b, pid), { h })];
  if (priv && priv.h) writes.push(wDel(P.key(b, priv.h)));
  await fsCommit(s, writes);
  ol.pilot.code = code; ol.pilot.h = h; olWrite();
  return code;
}
async function codeIsCurrent() {
  if (!ol.pilot || !ol.pilot.h) return false;
  const s = await anonSession(), priv = await fsGet(s, P.priv(ol.board.id, ol.pilot.id));
  return !!(priv && priv.h === ol.pilot.h);
}
async function deletePilot() {
  const s = await anonSession(), b = ol.board.id, pid = ol.pilot.id;
  // best times and challenges first, 4 per batch: each delete costs the rules 4 lookups and a batch may use 20
  for (let i = 0; i < ALL_TIME_COLLS.length; i += 4) await fsCommit(s, ALL_TIME_COLLS.slice(i, i + 4).map(c => wDel(P.time(b, c, pid))));
  for (const id of ol.myCh) await fsCommit(s, [wDel(P.ch(b, id))]).catch(() => {});
  // unlink the other devices one at a time (each keeps the device count honest), then the recovery key,
  // then this device's link together with the pilot itself
  const links = await fsList(s, P.pilot(b, pid), 'links');
  for (const l of links) if (l._id !== s.uid) await removeDevice(l._id, true);
  const priv = await fsGet(s, P.priv(b, pid));
  const keyW = [wDel(P.priv(b, pid))];
  if (priv && priv.h) keyW.unshift(wDel(P.key(b, priv.h)));
  await fsCommit(s, keyW);
  await fsCommit(s, [wDel(P.link(b, pid, s.uid)), wDel(P.pilot(b, pid))]);
  ol.pilot = null; ol.queue = []; ol.myCh = []; olWrite();
}
// on start: is this device still linked? (the moderator may have removed the pilot)
async function checkPilot() {
  if (!hasPilot()) return;
  const s = await anonSession(), b = ol.board.id;
  const [pilot, link] = [await fsGet(s, P.pilot(b, ol.pilot.id)), await fsGet(s, P.link(b, ol.pilot.id, s.uid))];
  if (!pilot || !link || link.g !== pilot.gid) { ol.pilot.lost = true; olWrite(); return; }
  if (pilot.seen !== today()) fsCommit(s, [wPatch(P.pilot(b, ol.pilot.id), { seen: today() }, pilot._ut)]).catch(() => {});
}

/* ---------- best times ----------
   Every finished race is queued on the device first, so a race flown offline
   (a Chromebook in the car) posts the next time the game is online. */
const MIN_MS = { regular: 45000, fast: 32000, mega: 24000 };   // keep in step with MINS in firestore.rules
function queueTime(e) {
  const i = ol.queue.findIndex(q => q.coll === e.coll);
  if (i >= 0) { if (ol.queue[i].t <= e.t) return; ol.queue.splice(i, 1); }
  ol.queue.push(e); olWrite();
}
async function flushQueue() {
  if (!hasPilot() || !ol.queue.length) return { posted: 0 };
  const s = await anonSession(), b = ol.board.id, pid = ol.pilot.id;
  let posted = 0;
  for (const e of ol.queue.slice()) {
    try {
      const cur = await fsGet(s, P.time(b, e.coll, pid));
      const data = { n: ol.pilot.name, g: ol.pilot.gid, t: e.t, pen: e.pen, pl: e.pl, d: e.d, v: verNum() };
      if (!cur) await fsCommit(s, [wCreate(P.time(b, e.coll, pid), data)]);
      else if (cur.g !== ol.pilot.gid || e.t < cur.t) await fsCommit(s, [Object.assign(wSet(P.time(b, e.coll, pid), data), { currentDocument: { updateTime: cur._ut } })]);
      posted++;
    } catch (err) {
      if (err.status === 0) throw err;   // offline: keep the rest for later
      console.warn('score not accepted', e.coll, err.message);
    }
    ol.queue = ol.queue.filter(q => q !== e && q.coll !== e.coll); olWrite();
  }
  return { posted };
}
async function fetchBoard(coll) {
  const s = await anonSession();
  return fsQuery(s, P.board(ol.board.id), coll, 't', 20);
}

/* ---------- ghost replays ----------
   10 samples a second of position and orientation, packed into 16-bit numbers:
   a 2-minute race is about 30 KB of text. */
const GHOST_HZ = 10;
const rec = { on: false, t: 0, data: [] };
function ghostRecord() {
  if (!player || mode !== 'race' || state !== 'race' || player.fin || !rec.on) return;
  while (rec.t <= raceTime) {
    const q = player.q;
    rec.data.push(clamp(Math.round(player.x * 4), -32767, 32767), clamp(Math.round(player.y * 4), -32767, 32767), clamp(Math.round(player.z * 4), -32767, 32767),
      Math.round(q.x * 32767), Math.round(q.y * 32767), Math.round(q.z * 32767), Math.round(q.w * 32767));
    rec.t += 1 / GHOST_HZ;
    if (rec.data.length > 7 * GHOST_HZ * 900) { rec.on = false; break; }   // 15 minutes max
  }
}
function packGhost(arr) {
  const a = new Int16Array(arr), u = new Uint8Array(a.buffer); let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return '1:' + btoa(s);
}
function unpackGhost(str) {
  if (typeof str !== 'string' || str.slice(0, 2) !== '1:') return null;
  try {
    const bin = atob(str.slice(2)), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    if (u.length % 14) return null;
    return new Int16Array(u.buffer);
  } catch (_) { return null; }
}
const ghost = { mesh: null, label: null, data: null };
function ghostMaterialize(m) {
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
const _gq = new THREE.Quaternion(), _gq2 = new THREE.Quaternion();
function ghostDraw() {
  if (!ghost.mesh || !ghost.data) return;
  const d = ghost.data, n = d.length / 7, f = (state === 'countdown' ? 0 : raceTime) * GHOST_HZ;
  if (f >= n - 1) { ghost.mesh.visible = false; ghost.label.visible = false; return; }
  const i = Math.floor(f), a = f - i, j = i * 7, k = j + 7;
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
const _gv = new THREE.Vector3();
// the challenge banner sits just under the race stats, clear of the buttons along the top
function placeChHud() {
  const st = document.querySelector('.stats.raceonly'), el = $('chHud');
  if (!st || el.hidden) return;
  if (typeof hudFree !== 'undefined' && hudFree.active) {   // phones: top-left corner of the open sky (penalties use the right side)
    el.style.left = 'max(8px, env(safe-area-inset-left, 0px))'; el.style.top = Math.round(hudFree.top) + 'px'; return;
  }
  const r = st.getBoundingClientRect();
  el.style.left = Math.round(r.left) + 'px'; el.style.top = Math.round(r.bottom + 8) + 'px';
}
addEventListener('resize', () => setTimeout(placeChHud, 50));

/* ---------- sharing ---------- */
function siteUrl() {
  if (CFG && typeof CFG.siteUrl === 'string' && /^https:\/\//.test(CFG.siteUrl)) return CFG.siteUrl.replace(/#.*$/, '');
  try {
    if (/^https?:$/.test(location.protocol) && window.top === window && !/claudeusercontent|localhost|127\.0\.0\.1/.test(location.host)) return location.origin + location.pathname;
  } catch (_) {}
  return ARTIFACT_URL;
}
async function shareThing(title, text, url) {
  if (navigator.share) {
    try { await navigator.share({ title, text, url }); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }   // they closed the share sheet; anything else falls back below
  }
  showShareBox(title, text, url);
}
function showShareBox(title, text, url) {
  const full = text + ' ' + url;
  $('shTitle').textContent = title;
  $('shText').value = full;
  $('shSms').href = 'sms:?&body=' + encodeURIComponent(full);
  $('shMsg').textContent = '';
  $('share').hidden = false;
}
function shareGame() {
  shareThing('Sky Spangled', 'Come fly with me in Sky Spangled, a red, white and blue air race game. It runs right in the browser:', siteUrl());
}
// challenge links: #ch=<id or ->~map~speed~plane~timeMs~name
function challengeUrl(id, r) {
  const parts = [id || '-', r.map, r.sp, r.pl, r.t, encodeURIComponent(r.name || '')];
  return siteUrl() + '#ch=' + parts.join('~');
}
function parseChallenge(hash) {
  const m = /^#ch=([^&]+)/.exec(hash || ''); if (!m) return null;
  const [id, map, sp, pl, t, name] = m[1].split('~');
  const tt = parseInt(t, 10);
  if (!MAP_IDS.includes(map) || !SPEEDS[sp] || !finite(tt) || tt < 10000 || tt > 3600000) return null;
  let nm = ''; try { nm = decodeURIComponent(name || '').replace(/[^A-Za-z0-9 ]/g, '').slice(0, 40); } catch (_) { nm = ''; }
  return { id: /^[A-Za-z0-9]{16,24}$/.test(id) ? id : null, map, sp, pl: PLANES.some(p => p.id === pl) ? pl : 'racer', t: tt, name: nm, ghost: null };
}
async function makeChallenge() {
  const r = OL.last; if (!r) return;
  const btn = $('chBtn'); btn.disabled = true; btn.textContent = 'Getting it ready...';
  let id = null;
  try {
    if (olEnabled() && hasPilot() && r.ghost) {
      const s = await anonSession(), cid = randId(20);
      await fsCommit(s, [wCreate(P.ch(ol.board.id, cid), { by: ol.pilot.id, n: ol.pilot.name, map: r.map, sp: r.sp, pl: r.pl, ctl: r.ctl, t: r.t, pen: r.pen, g: r.ghost, d: today(), v: verNum() })]);
      id = cid; ol.myCh.push(cid); if (ol.myCh.length > 50) ol.myCh.shift(); olWrite();
    }
  } catch (e) { console.warn('challenge upload failed, sharing the time only', e.message); }
  btn.disabled = false; btn.textContent = 'Challenge a friend';
  const mapName = MAPS.find(m => m.id === r.map).name, sp = SPEEDS[r.sp].name;
  const who = hasPilot() ? ol.pilot.name : '';
  const text = 'I flew ' + mapName + ' (' + sp + ') in ' + fmtMs(r.t) + ' in Sky Spangled' + (who ? ' as ' + who : '') + '. Think you can beat it?';
  shareThing('Beat my time in Sky Spangled', text, challengeUrl(id, Object.assign({}, r, { name: who })));
}
const fmtMs = ms => fmt(ms / 1000);

/* ---------- challenge accept ---------- */
async function loadChallenge(c) {
  OL.ch = c;
  showChallengeBanner();
  if (c.id && olEnabled() && hasBoard()) {
    try {
      const s = await anonSession(), doc = await fsGet(s, P.ch(ol.board.id, c.id));
      if (doc && doc.map === c.map) { c.ghost = unpackGhost(doc.g); c.name = doc.n || c.name; c.t = doc.t || c.t; c.pl = doc.pl || c.pl; }
    } catch (_) {}
    showChallengeBanner();
  }
}
function showChallengeBanner() {
  const c = OL.ch, el = $('chBanner');
  if (!c) { el.hidden = true; return; }
  const mapName = MAPS.find(m => m.id === c.map).name, plane = PLANES.find(p => p.id === c.pl);
  el.innerHTML = '<b>Challenge!</b> ' + escapeHtml(c.name || 'A friend') + ' flew ' + escapeHtml(mapName) + ' (' + SPEEDS[c.sp].name + ') in <b>' + fmtMs(c.t) + '</b>' +
    (plane ? ' in the ' + escapeHtml(plane.name) : '') + '.' +
    (c.ghost ? ' Race their ghost!' : (c.id && !hasBoard() ? ' Join their family board to race their ghost.' : '')) +
    '<div class="chrow"><button class="rbtn gold" id="chGo" type="button">Accept challenge</button><button class="rbtn" id="chNo" type="button">Not now</button></div>';
  el.hidden = false;
  $('chGo').onclick = acceptChallenge;
  $('chNo').onclick = () => { OL.ch = null; el.hidden = true; };
}
function acceptChallenge() {
  const c = OL.ch; if (!c) return;
  setMode('race');
  setSpeed(c.sp);
  selectMap(MAPS.findIndex(m => m.id === c.map));
  const pi = PLANES.findIndex(p => p.id === c.pl);
  if (pi >= 0 && planeUnlocked(PLANES[pi])) selectPlane(pi);
  startRace();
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
  OL.last = { map: MAP.id, sp: save.speed, pl: player.type, ctl, t, pen: player.pen * 1000, ghost: rec.data.length >= 70 ? packGhost(rec.data) : null };
  let line = '';
  if (OL.ch && OL.ch.map === MAP.id && OL.ch.sp === save.speed) {
    const diff = (t - OL.ch.t) / 1000, who = OL.ch.name || 'your friend';
    line = diff < 0 ? '<b>You beat ' + escapeHtml(who) + ' by ' + (-diff).toFixed(1) + 's!</b> ' : '<b>' + escapeHtml(who) + ' wins by ' + diff.toFixed(1) + 's.</b> Race again to try for it. ';
  }
  const el = $('rOnline');
  $('chBtn').hidden = false;
  if (olEnabled() && hasPilot()) {
    queueTime({ coll: P.timesColl(MAP.id, save.speed, ctl), t, pen: player.pen * 1000, pl: player.type, d: today() });
    if (t < MIN_MS[save.speed]) line += 'That time is too fast to be real, so it stays off the leaderboard.';
    else line += 'Posting your time to the ' + (ctl === 'touch' ? 'Touch' : 'Keyboard') + ' board...';
    el.innerHTML = line; el.hidden = false;
    flushQueue().then(() => { el.innerHTML = line.replace(/Posting your time.*$/, 'Time saved to the ' + (ctl === 'touch' ? 'Touch' : 'Keyboard') + ' leaderboard (it only changes when you beat your best).'); })
      .catch(() => { el.innerHTML = line.replace(/Posting your time.*$/, 'You\'re offline. Your time will post the next time the game is online.'); });
  } else { el.innerHTML = line; el.hidden = !line; }
};

/* ---------- menu status and overlays ---------- */
function olStatusLine() {
  const el = $('olStatus');
  if (!olEnabled()) { el.textContent = 'Offline copy: leaderboards and challenges work on the web version.'; return; }
  if (!hasBoard()) { el.textContent = 'Not on a family board yet. Tap Online pilot to join.'; return; }
  if (ol.pilot && ol.pilot.lost) { el.textContent = 'This device was signed out of its pilot. Tap Online pilot to get it back.'; return; }
  el.textContent = (hasPilot() ? 'Flying online as ' + ol.pilot.name : 'No online pilot yet') + ' on ' + (ol.board.name || 'your family board') +
    (OL.status === 'offline' ? ' (offline right now)' : '') + (ol.queue.length ? ' · ' + ol.queue.length + ' time(s) waiting to post' : '');
  const upd = $('updBanner'); upd.hidden = !(OL.minVer > verNum());
}
let olView = 'home', olMsg = '', olPair = null, olPairTimer = null, olName = '';
const olOpen = () => !$('online').hidden || !$('board').hidden || !$('share').hidden || !$('privacy').hidden || !$('admin').hidden;
function showOnline(view) {
  if (!olEnabled()) { olView = 'disabled'; }
  else if (view) olView = view;
  else olView = !hasBoard() ? 'join' : hasPilot() ? 'pilot' : 'start';
  olMsg = ''; renderOnline(); $('online').hidden = false;
}
function closeOnline() { $('online').hidden = true; stopPairPoll(); olStatusLine(); }
function stopPairPoll() { if (olPairTimer) clearInterval(olPairTimer); olPairTimer = null; olPair = null; }
async function olDo(fn) {   // run an online action with a busy state and friendly errors
  if (OL.busy) return; OL.busy = true; olMsg = 'Working...'; renderOnline(true);
  try { await fn(); if (olMsg === 'Working...') olMsg = ''; OL.status = 'ready'; }
  catch (e) { olMsg = e.status === 0 ? 'Can\'t reach the internet right now. Try again when you\'re online.' : e.message || 'Something went wrong.'; if (e.status === 0) OL.status = 'offline'; console.warn(e); }
  OL.busy = false; renderOnline();
}
function renderOnline(keepInputs) {
  const el = $('olBody'), msg = olMsg ? '<p class="olmsg">' + escapeHtml(olMsg) + '</p>' : '';
  if (keepInputs && el.querySelector('input')) { const m = el.querySelector('.olmsg'); if (m) m.textContent = olMsg; else el.insertAdjacentHTML('afterbegin', msg); return; }
  const B = (id, label, cls) => '<button class="go ' + (cls || '') + '" id="' + id + '" type="button">' + label + '</button>';
  let h = '';
  if (olView === 'disabled') {
    h = '<p>This copy of the game is offline only. Leaderboards, pilot names and ghost challenges work on the web version of Sky Spangled.</p>' +
      '<p class="small">Grown-ups: the setup guide explains how to put the game online for your family.</p>' + B('olClose', 'Back', 'ghost');
  } else if (olView === 'join') {
    h = '<p>Enter your family code to join your family leaderboard. Ask the grown-up who set up the game.</p>' +
      '<input id="olFam" type="text" maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Family code" aria-label="Family code">' +
      B('olJoin', 'Join board') + B('olPriv', 'What we store', 'ghost') + B('olClose', 'Back', 'ghost');
  } else if (olView === 'start') {
    h = '<p>You\'re on <b>' + escapeHtml(ol.board.name) + '</b>.</p>' + (ol.pilot && ol.pilot.lost ? '<p class="olmsg">This device was signed out of <b>' + escapeHtml(ol.pilot.name) + '</b>. Use your recovery code or a pairing code to get it back.</p>' : '') +
      B('olNew', 'Make a new pilot') + B('olHave', 'I already have a pilot', 'ghost') + B('olLeave', 'Use a different family code', 'ghost') + B('olClose', 'Back', 'ghost');
  } else if (olView === 'new') {
    if (!olName) olName = genName();
    h = '<p>Your pilot name is made from fun words, so it never gives away who you are.</p><div class="olname">' + escapeHtml(olName) + '</div>' +
      '<div class="olrow"><button class="rbtn" id="olShuffle" type="button">Shuffle</button></div>' +
      '<p class="small">You can shuffle as many times as you like. Once you claim a name it stays yours.</p>' + B('olClaim', 'Claim this name') + B('olBack', 'Back', 'ghost');
  } else if (olView === 'code') {
    h = '<p>You\'re <b>' + escapeHtml(ol.pilot.name) + '</b>! Here is your <b>recovery code</b>:</p><div class="olcode">' + escapeHtml(ol.pilot.code || '') + '</div>' +
      '<p><b>Write it down and keep it somewhere safe.</b> It lets you move your pilot to a new phone or Chromebook. Anyone who has it can fly as you, so keep it secret, like a password.</p>' +
      B('olDone', 'I wrote it down');
  } else if (olView === 'have') {
    h = '<p><b>Have your other device?</b> Get a pairing code here, then approve it on the device you already fly on.</p>' + B('olPairStart', 'Get a pairing code') +
      '<p style="margin-top:18px"><b>Or type your recovery code:</b></p>' +
      '<input id="olCode" type="text" maxlength="60" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="TIGER-MAPLE-ROCKET-OCEAN-42" aria-label="Recovery code">' +
      B('olRecover', 'Use recovery code') + B('olBack', 'Back', 'ghost');
  } else if (olView === 'pairwait') {
    const left = olPair ? Math.max(0, Math.round((olPair.until - Date.now()) / 60000)) : 0;
    h = '<p>On the device you already fly on, open <b>Online pilot</b>, tap <b>Link another device</b> and type this code:</p><div class="olcode">' + (olPair ? olPair.code : '...') + '</div>' +
      '<p class="small">Waiting for approval. The code works for ' + left + ' more minute' + (left === 1 ? '' : 's') + '.</p>' + B('olBack', 'Cancel', 'ghost');
  } else if (olView === 'pilot') {
    h = '<div class="olname">' + escapeHtml(ol.pilot.name) + '</div><p class="small">On ' + escapeHtml(ol.board.name) + '</p>' +
      '<div id="olDevs" class="small">Linked devices: loading...</div>' +
      B('olLink', 'Link another device') + B('olShow', 'Show my recovery code', 'ghost') + B('olNewCode', 'Get a new recovery code', 'ghost') +
      B('olPriv', 'What we store', 'ghost') + B('olDel', 'Delete my pilot', 'ghost danger') + B('olClose', 'Back', 'ghost');
  } else if (olView === 'showcode') {
    h = '<p>Your recovery code:</p><div class="olcode">' + escapeHtml(ol.pilot.code) + '</div><p class="small">Keep it secret. Anyone who has it can fly as you.</p>' + B('olBack2', 'Back', 'ghost');
  } else if (olView === 'linkdev') {
    h = '<p>On the new device, open Online pilot, tap <b>I already have a pilot</b>, then <b>Get a pairing code</b>. Type the code it shows:</p>' +
      '<input id="olPairIn" type="text" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="6-letter code" aria-label="Pairing code">' +
      B('olApprove', 'Link it') + B('olBack2', 'Back', 'ghost');
  } else if (olView === 'del') {
    h = '<p>Delete <b>' + escapeHtml(ol.pilot.name) + '</b>? This removes the name, its best times and its challenges from every device, and it can\'t be undone.</p>' +
      B('olDelYes', 'Yes, delete my pilot', 'danger') + B('olBack2', 'Keep my pilot', 'ghost');
  }
  el.innerHTML = msg + h;
  const on = (id, f) => { const b = $(id); if (b) b.onclick = f; };
  on('olClose', closeOnline);
  on('olPriv', () => { $('privacy').hidden = false; });
  on('olJoin', () => olDo(async () => { await joinBoard($('olFam').value); olView = hasPilot() ? 'pilot' : 'start'; }));
  on('olNew', () => { olView = 'new'; olName = ''; olMsg = ''; renderOnline(); });
  on('olHave', () => { olView = 'have'; olMsg = ''; renderOnline(); });
  on('olLeave', () => { ol.board = null; ol.pilot = null; ol.queue = []; olWrite(); olView = 'join'; olMsg = ''; renderOnline(); });
  on('olShuffle', () => { olName = genName(); olMsg = ''; renderOnline(); });
  on('olClaim', () => olDo(async () => { await claimPilot(olName); olView = 'code'; olName = ''; }));
  on('olDone', () => { olView = 'pilot'; olMsg = ''; renderOnline(); });
  on('olBack', () => { stopPairPoll(); olView = hasPilot() ? 'pilot' : 'start'; olMsg = ''; renderOnline(); });
  on('olBack2', () => { olView = 'pilot'; olMsg = ''; renderOnline(); });
  on('olRecover', () => olDo(async () => { const n = await recoverPilot($('olCode').value); olView = 'pilot'; olMsg = 'Welcome back, ' + n + '!'; }));
  on('olPairStart', () => olDo(async () => {
    olPair = await startPairing(); olView = 'pairwait';
    olPairTimer = setInterval(async () => {
      if (!olPair || Date.now() > olPair.until) { stopPairPoll(); olView = 'have'; olMsg = 'The pairing code ran out. Make a new one.'; renderOnline(); return; }
      try { const n = await pollPairing(olPair.code); if (n) { stopPairPoll(); olView = 'pilot'; olMsg = 'Linked! You\'re ' + n + '.'; renderOnline(); } else if (olView === 'pairwait') renderOnline(); }
      catch (_) {}
    }, 2500);
  }));
  on('olLink', () => { olView = 'linkdev'; olMsg = ''; renderOnline(); });
  on('olApprove', () => olDo(async () => { await approvePairing($('olPairIn').value); olView = 'pilot'; olMsg = 'Linked! The other device is ready to fly.'; }));
  on('olShow', () => olDo(async () => {
    if (!ol.pilot.code) { olMsg = 'This device didn\'t make your current code. Tap Get a new recovery code to make one here (the old code stops working).'; return; }
    if (!(await codeIsCurrent())) { olMsg = 'Your code was changed on another device. Tap Get a new recovery code to make one here.'; return; }
    olView = 'showcode';
  }));
  on('olNewCode', () => olDo(async () => { await newRecoveryCode(); olView = 'code'; }));
  on('olDel', () => { olView = 'del'; olMsg = ''; renderOnline(); });
  on('olDelYes', () => olDo(async () => { await deletePilot(); olView = 'start'; olMsg = 'Your pilot was deleted.'; }));
  if (olView === 'pilot' && hasPilot()) {
    listDevices().then(ds => {
      const box = $('olDevs'); if (!box) return;
      box.innerHTML = 'Linked devices (' + ds.length + ' of 4):<ul class="oldev">' + ds.map(d => '<li>' + (d.dv === 'phone' ? 'Phone or tablet' : 'Computer') +
        ', since ' + escapeHtml(d.d || '') + (d.me ? ' <i>(this one)</i>' : '') + ' <button class="rbtn" data-u="' + escapeHtml(d.uid) + '" type="button">Remove</button></li>').join('') + '</ul>';
      box.querySelectorAll('button[data-u]').forEach(b => b.onclick = () => olDo(async () => {
        await removeDevice(b.dataset.u);
        if (!hasPilot()) { olView = 'start'; olMsg = 'This device is no longer linked.'; } else olMsg = 'Device removed.';
      }));
    }).catch(e => { const box = $('olDevs'); if (box) box.textContent = e.status === 0 ? 'Offline right now.' : 'Couldn\'t load devices.'; if (e.status === 0) OL.status = 'offline'; });
  }
  const inp = el.querySelector('input'); if (inp) inp.focus({ preventScroll: true });
}

/* ---------- leaderboard overlay ---------- */
const lb = { ctl: 'keys', map: null, sp: null };
function showBoard() {
  lb.map = MAP.id; lb.sp = save.speed; lb.ctl = touchMode() ? 'touch' : 'keys';
  $('lbMap').innerHTML = MAPS.map(m => '<option value="' + m.id + '">' + escapeHtml(m.name) + '</option>').join('');
  $('lbSp').innerHTML = Object.keys(SPEEDS).map(k => '<option value="' + k + '">' + SPEEDS[k].name + '</option>').join('');
  $('board').hidden = false; loadBoard();
}
async function loadBoard() {
  $('lbMap').value = lb.map; $('lbSp').value = lb.sp;
  document.querySelectorAll('.lbtab').forEach(b => b.setAttribute('aria-checked', String(b.dataset.c === lb.ctl)));
  const body = $('lbBody');
  if (!olEnabled()) { body.innerHTML = '<tr><td>Leaderboards work on the web version of the game.</td></tr>'; return; }
  if (!hasBoard()) { body.innerHTML = '<tr><td>Join your family board first: tap Online pilot.</td></tr>'; return; }
  body.innerHTML = '<tr><td>Loading...</td></tr>';
  const want = lb.ctl + lb.map + lb.sp;
  try {
    await flushQueue().catch(() => {});
    const rows = await fetchBoard(P.timesColl(lb.map, lb.sp, lb.ctl));
    if (want !== lb.ctl + lb.map + lb.sp) return;   // they switched tabs while it loaded
    OL.status = 'ready';
    body.innerHTML = rows.length ? rows.map((r, i) => {
      const plane = PLANES.find(p => p.id === r.pl);
      return '<tr class="' + (hasPilot() && r._id === ol.pilot.id ? 'me' : '') + '"><td>' + (i + 1) + '</td><td>' + escapeHtml(r.n) + '<span class="lbpl">' + (plane ? escapeHtml(plane.name) : '') +
        '</span></td><td class="pen">' + (r.pen ? '+' + Math.round(r.pen / 1000) + 's' : '') + '</td><td>' + fmtMs(r.t) + '</td><td class="lbd">' + escapeHtml(r.d || '') + '</td></tr>';
    }).join('') : '<tr><td>No times yet. Be the first!</td></tr>';
  } catch (e) { body.innerHTML = '<tr><td>' + (e.status === 0 ? 'Can\'t reach the internet right now.' : 'Couldn\'t load the leaderboard.') + '</td></tr>'; if (e.status === 0) OL.status = 'offline'; }
}

/* ---------- moderator page (open the game with #admin at the end of the address) ---------- */
const adm = { board: null };
async function modSignIn(email, password) {
  const j = await httpJson(authUrl('signInWithPassword'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
  sess.mod = { uid: j.localId, token: j.idToken, refresh: j.refreshToken, exp: Date.now() + (+j.expiresIn - 60) * 1000 };
}
async function modSession() { if (!sess.mod) throw new OLError('Sign in first.', 401, 'NOMOD'); if (sess.mod.exp <= Date.now()) await refreshSession(sess.mod); return sess.mod; }
function admLog(html) { $('admOut').innerHTML = html; }
async function admDo(fn) {
  admLog('Working...');
  try { await fn(); } catch (e) { admLog('<b>Error:</b> ' + escapeHtml(e.message || String(e)) + (e.status === 403 ? '<br>Permission denied: check that the moderator UID in the database rules matches this account.' : '')); console.warn(e); }
}
async function admDeletePilot(s, b, pid) {
  for (let i = 0; i < ALL_TIME_COLLS.length; i += 10) await fsCommit(s, ALL_TIME_COLLS.slice(i, i + 10).map(c => wDel(P.time(b, c, pid))));
  const links = await fsList(s, P.pilot(b, pid), 'links'), priv = await fsGet(s, P.priv(b, pid));
  const writes = links.map(l => wDel(P.link(b, pid, l._id)));
  if (priv && priv.h) writes.push(wDel(P.key(b, priv.h)));
  writes.push(wDel(P.priv(b, pid)), wDel(P.pilot(b, pid)));
  await fsCommit(s, writes);
}
async function admResetCode(s, b, pid) {
  const pilot = await fsGet(s, P.pilot(b, pid)); if (!pilot) throw new OLError('Pilot not found', 404, 'GONE');
  const priv = await fsGet(s, P.priv(b, pid)), code = genCode(), h = keyHashOf(b, code);
  const writes = [wCreate(P.key(b, h), { p: pid, g: pilot.gid }), wSet(P.priv(b, pid), { h })];
  if (priv && priv.h) writes.push(wDel(P.key(b, priv.h)));
  await fsCommit(s, writes);
  return code;
}
async function admListPilots() {
  const s = await modSession(), b = adm.board;
  const ps = await fsList(s, P.board(b), 'pilots');
  admLog('<b>' + ps.length + ' pilot(s)</b><table class="admt">' + ps.map(p => '<tr><td>' + escapeHtml(p.name) + '</td><td>' + p.n + ' device(s)</td><td>last seen ' + escapeHtml(p.seen || '') +
    '</td><td><button class="rbtn" data-reset="' + escapeHtml(p._id) + '">Reset code</button> <button class="rbtn" data-del="' + escapeHtml(p._id) + '">Delete</button></td></tr>').join('') + '</table>');
  $('admOut').querySelectorAll('[data-reset]').forEach(x => x.onclick = () => admDo(async () => { const c = await admResetCode(await modSession(), adm.board, x.dataset.reset); admLog('New recovery code for <b>' + escapeHtml(x.dataset.reset) + '</b>:<div class="olcode">' + c + '</div>Give it to the pilot. Their old code no longer works.'); }));
  $('admOut').querySelectorAll('[data-del]').forEach(x => x.onclick = () => { if (confirm('Delete pilot ' + x.dataset.del + ' and all their times?')) admDo(async () => { await admDeletePilot(await modSession(), adm.board, x.dataset.del); await admListPilots(); }); });
}
async function admListTimes(coll) {
  const s = await modSession(), rows = await fsQuery(s, P.board(adm.board), coll, 't', 100);
  admLog('<b>' + escapeHtml(coll) + '</b> (' + rows.length + ')<table class="admt">' + rows.map(r => '<tr><td>' + escapeHtml(r.n) + '</td><td>' + fmtMs(r.t) + '</td><td>' + escapeHtml(r.d || '') +
    '</td><td><button class="rbtn" data-t="' + escapeHtml(r._id) + '">Delete time</button></td></tr>').join('') + '</table>');
  $('admOut').querySelectorAll('[data-t]').forEach(x => x.onclick = () => admDo(async () => { await fsCommit(await modSession(), [wDel(P.time(adm.board, coll, x.dataset.t))]); await admListTimes(coll); }));
}
async function admCleanup() {
  const s = await modSession(), b = adm.board, cut = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10), chCut = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  const ps = await fsList(s, P.board(b), 'pilots'), old = ps.filter(p => !p.seen || p.seen < cut);
  for (const p of old) await admDeletePilot(s, b, p._id);
  // orphan times (pilot deleted) and challenges older than 60 days
  const live = new Set(ps.filter(p => !old.includes(p)).map(p => p._id)); let orphans = 0;
  for (const c of ALL_TIME_COLLS) {
    const rows = await fsList(s, P.board(b), c);
    const dead = rows.filter(r => !live.has(r._id));
    for (let i = 0; i < dead.length; i += 100) { await fsCommit(s, dead.slice(i, i + 100).map(r => wDel(P.time(b, c, r._id)))); }
    orphans += dead.length;
  }
  const chs = await fsList(s, P.board(b), 'ch'), oldCh = chs.filter(c => !c.d || c.d < chCut || !live.has(c.by));
  for (let i = 0; i < oldCh.length; i += 100) await fsCommit(s, oldCh.slice(i, i + 100).map(c => wDel(P.ch(b, c._id))));
  const pairs = await fsList(s, P.board(b), 'pairs');
  if (pairs.length) await fsCommit(s, pairs.slice(0, 400).map(p => wDel(P.pair(b, p._id))));
  admLog('Cleanup done: removed ' + old.length + ' pilot(s) not seen in 12 months, ' + orphans + ' leftover time(s), ' + oldCh.length + ' old challenge(s) and ' + pairs.length + ' pairing code(s).');
}
/* Security self-test: plays the part of two strangers and a cheater against the live database,
   and checks that the rules say no where they should. Cleans up after itself. */
async function admSelfTest() {
  const b = adm.board, out = [], ok = (name, pass, note) => { out.push('<li class="' + (pass ? 'pass' : 'fail') + '">' + (pass ? 'PASS' : 'FAIL') + ': ' + escapeHtml(name) + (note ? ' <i>' + escapeHtml(note) + '</i>' : '') + '</li>'); admLog('<ul class="admtest">' + out.join('') + '</ul>'); };
  const denied = async p => { try { await p; return false; } catch (e) { return e.status === 403 || e.status === 400 || e.status === 409 || /PERMISSION|ALREADY|FAILED_PRECONDITION/.test(e.code + e.message); } };
  const allowed = async p => { try { await p; return true; } catch (e) { return false; } };
  const A = await signUpAnon(), Bx = await signUpAnon(), mod = await modSession();
  const fakeBoard = 'f' + sha256hex('nope' + Math.random()).slice(0, 31);
  ok('A stranger can\'t list all boards', await denied(httpJson(fsRoot() + '/boards?pageSize=5', { headers: authHdr(A) })));
  ok('A stranger can\'t read a board without its code', (await fsGet(A, P.board(fakeBoard))) === null);
  ok('A stranger can\'t create a board', await denied(fsCommit(A, [wCreate(P.board(fakeBoard), { name: 'x' })])));
  ok('A player with the family code can read the board', !!(await fsGet(A, P.board(b))));
  const name = 'Test Pilot ' + (1000 + randInt(9000)), pid = pilotId(name), code = genCode(), h = keyHashOf(b, code), gid = randId(16), d = today();
  const claimW = (s, nm, pp, hh, gg) => [wCreate(P.pilot(b, pp), { name: nm, gid: gg, n: 1, lu: s.uid, created: d, seen: d }), wCreate(P.link(b, pp, s.uid), { k: hh, g: gg, d, dv: 'computer' }),
    wCreate(P.key(b, hh), { p: pp, g: gg }), wSet(P.priv(b, pp), { h: hh })];
  ok('Player A can claim a name', await allowed(fsCommit(A, claimW(A, name, pid, h, gid))));
  const h2 = keyHashOf(b, genCode());
  ok('Player B can\'t claim the same name', await denied(fsCommit(Bx, claimW(Bx, name, pid, h2, randId(16)))));
  ok('Names that don\'t match their id are refused', await denied(fsCommit(Bx, claimW(Bx, 'Other Name', pid + '-x', h2, randId(16)))));
  const coll = P.timesColl('canyon', 'regular', 'keys'), tdata = t => ({ n: name, g: gid, t, pen: 0, pl: 'racer', d, v: verNum() });
  ok('Player B can\'t post a time for A\'s pilot', await denied(fsCommit(Bx, [wCreate(P.time(b, coll, pid), tdata(100000))])));
  ok('A time faster than the minimum is refused', await denied(fsCommit(A, [wCreate(P.time(b, coll, pid), tdata(1000))])));
  ok('Player A can post a real time', await allowed(fsCommit(A, [wCreate(P.time(b, coll, pid), tdata(100000))])));
  ok('A slower time can\'t replace a faster one', await denied(fsCommit(A, [wSet(P.time(b, coll, pid), tdata(120000))])));
  ok('Player B can\'t read A\'s device links', await denied(httpJson(fsRoot() + '/' + P.link(b, pid, A.uid), { headers: authHdr(Bx) })));
  ok('Player B can\'t list recovery keys', await denied(httpJson(fsRoot() + '/' + P.board(b) + '/keys?pageSize=5', { headers: authHdr(Bx) })));
  ok('Player B can\'t read A\'s private key record', await denied(httpJson(fsRoot() + '/' + P.priv(b, pid), { headers: authHdr(Bx) })));
  const pilotDoc = await fsGet(A, P.pilot(b, pid));
  ok('Player B can\'t link to A\'s pilot without the code', await denied(fsCommit(Bx, [wCreate(P.link(b, pid, Bx.uid), { k: h2, g: gid, d, dv: 'phone' }), wPatch(P.pilot(b, pid), { n: 2, lu: Bx.uid, seen: d }, pilotDoc._ut)])));
  ok('Player B can\'t change the device count by itself', await denied(fsCommit(Bx, [wPatch(P.pilot(b, pid), { n: 1, lu: Bx.uid, seen: d })])));
  ok('Player B can link with the right recovery code', await allowed(fsCommit(Bx, [wCreate(P.link(b, pid, Bx.uid), { k: h, g: gid, d, dv: 'phone' }), wPatch(P.pilot(b, pid), { n: 2, lu: Bx.uid, seen: d }, pilotDoc._ut)])));
  const C = await signUpAnon();
  ok('A stranger can\'t delete someone else\'s pilot', await denied(fsCommit(C, [wDel(P.pilot(b, pid))])));
  ok('A stranger can\'t write a challenge as someone else', await denied(fsCommit(C, [wCreate(P.ch(b, randId(20)), { by: pid, n: name, map: 'canyon', sp: 'regular', pl: 'racer', ctl: 'keys', t: 100000, pen: 0, g: '1:', d, v: 1 })])));
  ok('A pairing code can\'t be made for another device', await denied(fsCommit(C, [wCreate(P.pair(b, 'ZZZZZ9'), { u: A.uid, dv: 'phone' }, nowT('t'))])));
  try { await admDeletePilot(mod, b, pid); ok('Moderator cleanup of the test pilot', true); } catch (e) { ok('Moderator cleanup of the test pilot', false, e.message); }
  const fails = out.filter(x => x.includes('class="fail"')).length;
  out.unshift('<li class="' + (fails ? 'fail' : 'pass') + '"><b>' + (fails ? fails + ' check(s) failed. Re-paste the rules file and run this again.' : 'All security checks passed.') + '</b></li>');
  admLog('<ul class="admtest">' + out.join('') + '</ul>');
}
function showAdmin() {
  $('menu').hidden = true; $('admin').hidden = false;
  const on = (id, f) => { $(id).onclick = f; };
  on('admSign', () => admDo(async () => { await modSignIn($('admEmail').value.trim(), $('admPass').value); $('admPass').value = ''; admLog('Signed in as moderator. Your UID is <code>' + escapeHtml(sess.mod.uid) + '</code>. Now enter the family code.'); }));
  on('admUse', () => admDo(async () => {
    const fam = $('admFam').value; if (normFamily(fam).length < 6) throw new OLError('Use a family code of at least 6 letters or numbers. Longer is safer: 10 or more is best.', 400, 'SHORT');
    adm.board = boardIdOf(fam); const s = await modSession(), bd = await fsGet(s, P.board(adm.board));
    const weak = normFamily(fam).length < 10 ? '<br><b>Tip:</b> this code is short. A code of 10 or more letters and numbers that isn\'t a name, address or birthday is much harder to guess.' : '';
    admLog((bd ? 'Board <b>' + escapeHtml(bd.name) + '</b> found. Minimum version: ' + (bd.minVer || 'none') + '.' : 'No board with that code yet. Type a board name and tap Create board.') + weak);
  }));
  on('admCreate', () => admDo(async () => {
    if (!adm.board) throw new OLError('Enter the family code first.', 400, 'NOB');
    const nm = $('admName').value.trim().replace(/[^A-Za-z0-9 '\-]/g, '').slice(0, 40) || 'Family board';
    await fsCommit(await modSession(), [wSet(P.board(adm.board), { name: nm, minVer: 0, created: today() })]);
    admLog('Board <b>' + escapeHtml(nm) + '</b> is ready. Players join with the family code.');
  }));
  on('admMin', () => admDo(async () => {
    const v = parseInt($('admMinV').value, 10); if (!finite(v) || v < 0) throw new OLError('Type a version number, like 10.', 400, 'NOV');
    await fsCommit(await modSession(), [wPatch(P.board(adm.board), { minVer: v })]);
    admLog('Players on versions older than ' + v + ' now see an update banner.');
  }));
  on('admPilots', () => admDo(admListPilots));
  on('admTimes', () => admDo(() => admListTimes($('admColl').value)));
  on('admClean', () => { if (confirm('Delete pilots not seen in 12 months, leftover times, and challenges older than 60 days?')) admDo(admCleanup); });
  on('admTest', () => admDo(admSelfTest));
  on('admExit', () => { sess.mod = null; $('admin').hidden = true; location.hash = ''; showMenu(); });
  $('admColl').innerHTML = ALL_TIME_COLLS.map(c => '<option>' + c + '</option>').join('');
  if (!olEnabled()) admLog('Online features aren\'t set up: online-config.js is missing or empty.');
}

/* ---------- wiring ---------- */
$('olBtn').addEventListener('click', () => showOnline());
$('lbBtn').addEventListener('click', showBoard);
$('shareBtn').addEventListener('click', shareGame);
$('chBtn').addEventListener('click', makeChallenge);
$('lbClose').addEventListener('click', () => { $('board').hidden = true; });
$('lbMap').addEventListener('change', e => { lb.map = e.target.value; loadBoard(); });
$('lbSp').addEventListener('change', e => { lb.sp = e.target.value; loadBoard(); });
document.querySelectorAll('.lbtab').forEach(b => b.addEventListener('click', () => { lb.ctl = b.dataset.c; loadBoard(); }));
$('shClose').addEventListener('click', () => { $('share').hidden = true; });
$('shCopy').addEventListener('click', async () => {
  const t = $('shText');
  try { await navigator.clipboard.writeText(t.value); $('shMsg').textContent = 'Copied! Paste it into a text message.'; }
  catch (_) { t.select(); try { document.execCommand('copy'); $('shMsg').textContent = 'Copied! Paste it into a text message.'; } catch (__) { $('shMsg').textContent = 'Select the text above and copy it.'; } }
});
$('privClose').addEventListener('click', () => { $('privacy').hidden = true; });
$('privBtn').addEventListener('click', () => { $('privacy').hidden = false; });
$('updBtn').addEventListener('click', () => location.reload());
// while an online screen is open, keys belong to it (Escape closes it) and don't steer the menu behind
addEventListener('keydown', e => {
  if (!olOpen()) return;
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA')) {
    if (e.code === 'Enter' && e.target.id === 'olFam') $('olJoin').click();
    if (e.code === 'Enter' && e.target.id === 'olCode') $('olRecover').click();
    if (e.code === 'Enter' && e.target.id === 'olPairIn') $('olApprove').click();
    e.stopImmediatePropagation(); return;
  }
  if (e.code === 'Escape') {
    if (!$('privacy').hidden) $('privacy').hidden = true;
    else if (!$('share').hidden) $('share').hidden = true;
    else if (!$('board').hidden) $('board').hidden = true;
    else if (!$('online').hidden) closeOnline();
  }
  if (e.code !== 'Tab') e.stopImmediatePropagation();
}, true);

// startup
function readHash() {   // a challenge or the moderator page, from the address (on load, or a link opened while the game is already open)
  const c = parseChallenge(location.hash);
  if (/^#admin\b/.test(location.hash)) { if ($('admin').hidden) showAdmin(); }
  else if (c) {
    try { history.replaceState(null, '', location.pathname + location.search); } catch (_) {}
    if (state !== 'menu') showMenu();
    // make sure the challenge banner is what they see
    ['online', 'board', 'share', 'privacy', 'records'].forEach(id => { $(id).hidden = true; });
    stopPairPoll();
    loadChallenge(c);
  }
}
addEventListener('hashchange', readHash);
(function olStart() {
  readHash();
  if (hasBoard()) OL.boardName = ol.board.name;
  olStatusLine();
  if (!olEnabled() || !hasBoard()) return;
  (async () => {
    try {
      const s = await anonSession(), bd = await fsGet(s, P.board(ol.board.id));
      if (bd) { OL.minVer = bd.minVer || 0; if (bd.name) { ol.board.name = bd.name; olWrite(); } }
      await checkPilot(); await flushQueue(); OL.status = 'ready';
    } catch (e) { if (e.status === 0) OL.status = 'offline'; }
    olStatusLine();
  })();
  addEventListener('online', () => { flushQueue().then(() => { OL.status = 'ready'; olStatusLine(); }).catch(() => {}); });
})();
