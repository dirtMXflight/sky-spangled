/* Local stand-in for Firebase Auth + Firestore REST, for testing every game on the shared backend
   (Sky Spangled v10+, Dust Devil MX v9+) offline.
   - Implements the REST calls the game makes (signUp, signInWithPassword, token refresh,
     get, commit with preconditions and REQUEST_TIME transforms, runQuery, list).
   - Enforces a JavaScript mirror of firestore.rules, evaluated against the state before and
     after each batch, and counts every document lookup (no caching, the worst case) against
     Firestore's limits of 10 per write and 20 per batch.
   Usage: node mockfb.js <port>   (MODUID account: mod@test.local / modpass123)
   RULES=<path to a built firestore.rules> sets where the pilot-name pattern is read from
   (default /home/claude/build/firestore.rules, where Sky Spangled's tests build it).
   Keep this mirror in step with src/firestore.rules.in whenever either one changes. */
const http = require('http');
const PORT = +process.argv[2] || 9150;
const PROJECT = 'demo-sky';
const MODUID = 'MODUID';
const db = new Map();          // path -> { data, ut }
const users = new Map();       // uid -> { email, pass }
users.set(MODUID, { email: 'mod@test.local', pass: 'modpass123' });
let seq = 0;
const stats = { denied: [], lookupsMaxOp: 0, lookupsMaxBatch: 0, commits: 0 };

/* ---------- values ---------- */
function dec(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return { int: parseInt(v.integerValue, 10) };
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return { ts: Date.parse(v.timestampValue) };
  if ('mapValue' in v) return decF(v.mapValue.fields || {});
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(dec);
  throw new Error('bad value');
}
const decF = f => { const o = {}; for (const k in f) o[k] = dec(f[k]); return o; };
function enc(v) {
  if (v === null) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return { doubleValue: v };
  if (v.int !== undefined) return { integerValue: String(v.int) };
  if (v.ts !== undefined) return { timestampValue: new Date(v.ts).toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  const f = {}; for (const k in v) f[k] = enc(v[k]); return { mapValue: { fields: f } };
}
const encF = o => { const f = {}; for (const k in o) f[k] = enc(o[k]); return f; };
const iv = x => (x && typeof x === 'object' && x.int !== undefined) ? x.int : x;   // integer or plain
const isInt = x => !!(x && typeof x === 'object' && x.int !== undefined);
const isStr = x => typeof x === 'string';
const docJson = (path, d) => ({ name: 'projects/' + PROJECT + '/databases/(default)/documents/' + path, fields: encF(d.data), createTime: d.ct, updateTime: d.ut });

/* ---------- rules mirror ---------- */
class Deny extends Error {}
function makeCtx(before, after, uid, now) {
  const c = { n: 0, uid, now };
  c.get = p => { c.n++; const d = before.get(p); if (!d) throw new Deny('get missing ' + p); return d.data; };
  c.getAfter = p => { c.n++; const d = after.get(p); if (!d) throw new Deny('getAfter missing ' + p); return d.data; };
  c.exists = p => { c.n++; return before.has(p); };
  c.existsAfter = p => { c.n++; return after.has(p); };
  return c;
}
// error-tolerant OR like the rules language: an error in one branch doesn't sink a true branch
function OR(...fs) { let err = null; for (const f of fs) { try { if (f()) return true; } catch (e) { if (!(e instanceof Deny)) throw e; err = e; } } if (err) throw err; return false; }
const DATE = /^20[0-9][0-9]-[01][0-9]-[0-3][0-9]$/;
const isDate = s => isStr(s) && DATE.test(s);
const hasOnly = (o, ks) => Object.keys(o).every(k => ks.includes(k));
const MIN = { regular: 45000, fast: 32000, mega: 24000 };
const TIMES = /^t_(canyon|harbor|farm|lake)_(regular|fast|mega)_(keys|touch)$/;
// Dust Devil MX (ddMinMs, isDdTimes, ddVehicle in the rules)
const DD_MIN = { pine: { regular: 45000, fast: 33000, mega: 25000 }, gulch: { regular: 35000, fast: 25000, mega: 19000 }, arena: { regular: 33000, fast: 23000, mega: 17000 },
  country: { regular: 132000, fast: 91000, mega: 67000 }, town: { regular: 45000, fast: 30000, mega: 23000 } };
const DD_TIMES = /^dd_(pine|gulch|arena|country|town)_(regular|fast|mega)_(keys|touch)$/;
const DD_TRACKS = ['pine', 'gulch', 'arena', 'country', 'town'], DD_SPEEDS = ['regular', 'fast', 'mega'];
const ddVehicle = v => isStr(v) && ['bike', 'quad', 'buggy', 'truck', 'ufo', 'car'].includes(v);

// the pilot-name pattern, read from the built rules file so the mock and the real rules can't drift apart
const NAME_RULE = new RegExp(require('fs').readFileSync(process.env.RULES || '/home/claude/build/firestore.rules', 'utf8').match(/d\.name\.matches\('([^']+)'\)/)[1]);
function evalRule(op, path, resource, rdata, c) {
  const segs = path.split('/');
  const uid = c.uid, signed = !!uid, isMod = uid === MODUID;
  const PP = p => 'pilots/' + p, LP = (p, u) => PP(p) + '/links/' + u, KP = h => 'keys/' + h, AP = x => 'pairs/' + x, BP = b => 'boards/' + b, MP = (b, p) => BP(b) + '/members/' + p;
  const boardOk = b => signed && (b === 'everyone' || c.exists(BP(b)));
  const linked = p => signed && c.exists(LP(p, uid)) && c.get(LP(p, uid)).g === c.get(PP(p)).gid;
  const read = op === 'get' || op === 'list';
  const isHash = s => isStr(s) && /^[0-9a-f]{64}$/.test(s), isPid = s => isStr(s) && /^[a-z0-9-]{3,40}$/.test(s);
  const changedOnly = (d, o, ks) => Object.keys(Object.assign({}, d, o)).filter(k => JSON.stringify(d[k]) !== JSON.stringify(o[k])).every(k => ks.includes(k));
  const root = segs[0];
  if (root === 'config') return op === 'get' ? signed : isMod;
  if (root === 'pilots' && segs.length === 2) {
    const p = segs[1];
    if (op === 'get') return signed;
    if (op === 'list') return isMod;
    if (op === 'create') {
      if (!signed) return false;
      const d = rdata, la = c.getAfter(LP(p, uid)), ka = c.getAfter(KP(c.getAfter(LP(p, uid)).k));
      return hasOnly(d, ['name', 'gid', 'n', 'lu', 'created', 'seen']) && isStr(d.name) && d.name.length <= 40 && NAME_RULE.test(d.name) &&
        d.name.toLowerCase().replace(/ /g, '-') === p && isStr(d.gid) && /^[A-Za-z0-9]{16}$/.test(d.gid) && iv(d.n) === 1 && d.lu === uid &&
        isDate(d.created) && isDate(d.seen) && la.g === d.gid && ka.p === p && ka.g === d.gid;
    }
    if (op === 'update') {
      if (isMod) return true;
      if (!signed) return false;
      const d = rdata, o = resource;
      if (!changedOnly(d, o, ['n', 'lu', 'seen']) || !isDate(d.seen)) return false;
      return OR(
        () => iv(d.n) === iv(o.n) && d.lu === o.lu && linked(p),
        () => iv(d.n) === iv(o.n) + 1 && iv(d.n) <= 4 && !c.exists(LP(p, d.lu)) && c.getAfter(LP(p, d.lu)).g === o.gid,
        () => iv(d.n) === iv(o.n) - 1 && c.exists(LP(p, d.lu)) && !c.existsAfter(LP(p, d.lu)) && linked(p));
    }
    if (op === 'delete') return isMod || (signed && iv(resource.n) === 1 && linked(p));
  }
  if (root === 'pilots' && segs[2] === 'links') {
    const p = segs[1], u = segs[3];
    if (op === 'get') return isMod || (signed && (u === uid || linked(p)));
    if (op === 'list') return isMod || linked(p);
    if (op === 'update') return false;
    if (op === 'create') {
      if (isMod) return true;
      const d = rdata;
      if (!(signed && hasOnly(d, ['k', 'c', 'g', 'd', 'dv']) && (d.k === 'pair' || isHash(d.k)) && isStr(d.g) && (!('c' in d) || /^[A-HJ-NP-Z2-9]{6}$/.test(d.c)) && isDate(d.d) && ['phone', 'computer'].includes(d.dv))) return false;
      const counterUp = (after, before) => after.lu === u && iv(after.n) === iv(before.n) + 1;
      return OR(
        () => u === uid && !c.exists(PP(p)) && (() => { const pa = c.getAfter(PP(p)), ka = c.getAfter(KP(d.k)); return iv(pa.n) === 1 && d.g === pa.gid && ka.p === p && ka.g === d.g; })(),
        () => u === uid && d.k !== 'pair' && c.exists(PP(p)) && (() => { const pl = c.get(PP(p)), k = c.get(KP(d.k)), pa = c.getAfter(PP(p));
          return isHash(d.k) && d.g === pl.gid && k.p === p && k.g === pl.gid && counterUp(pa, pl); })(),
        () => d.k === 'pair' && isStr(d.c) && linked(p) && (() => { const pl = c.get(PP(p)), pr = c.get(AP(d.c)), pa = c.getAfter(PP(p));
          return d.g === pl.gid && pr.u === u && c.now < pr.t.ts + 600000 && counterUp(pa, pl); })());
    }
    if (op === 'delete') {
      if (isMod) return true;
      return signed && (u === uid || linked(p)) &&
        (!c.existsAfter(PP(p)) || (() => { const a = c.getAfter(PP(p)), bf = c.get(PP(p)); return a.lu === u && iv(a.n) === iv(bf.n) - 1; })());
    }
  }
  if (root === 'pilots' && segs[2] === 'priv') {
    const p = segs[1], docId = segs[3];
    if (op === 'get') return isMod || linked(p);
    if (op === 'list') return false;
    if (op === 'delete') return isMod || linked(p);
    if (isMod) return true;
    const d = rdata;
    if (!signed) return false;
    return OR(
      () => docId === 'key' && hasOnly(d, ['h']) && isHash(d.h) && OR(
        () => !c.exists(PP(p)) && c.getAfter(LP(p, uid)).k === d.h && c.getAfter(KP(d.h)).p === p,
        () => linked(p) && c.getAfter(KP(d.h)).p === p),
      () => docId === 'boards' && linked(p) && hasOnly(d, ['b', 'nm']) && Array.isArray(d.b) && d.b.length <= 8 && Array.isArray(d.nm) && d.nm.length <= 8);
  }
  if (root === 'keys') {
    const h = segs[1];
    if (op === 'get') return signed;
    if (op === 'list') return isMod;
    if (op === 'update') return false;
    if (op === 'delete') return isMod || (signed && linked(resource.p));
    if (isMod) return true;
    const d = rdata;
    return signed && isHash(h) && hasOnly(d, ['p', 'g']) && isPid(d.p) && isStr(d.g) && OR(
      () => !c.exists(PP(d.p)) && c.getAfter(LP(d.p, uid)).k === h && c.getAfter(LP(d.p, uid)).g === d.g,
      () => linked(d.p) && c.get(PP(d.p)).gid === d.g);
  }
  if (root === 'pairs') {
    const x = segs[1];
    if (op === 'get') return signed;
    if (op === 'list') return isMod;
    if (op === 'create') { const d = rdata; return signed && /^[A-HJ-NP-Z2-9]{6}$/.test(x) && hasOnly(d, ['u', 't', 'dv']) && d.u === uid && d.t && d.t.ts === c.now && ['phone', 'computer'].includes(d.dv); }
    if (op === 'update') { const d = rdata, o = resource; return signed && changedOnly(d, o, ['p']) && isPid(d.p) && c.now < o.t.ts + 600000 && linked(d.p); }
    if (op === 'delete') return isMod || (signed && resource.u === uid);
  }
  if (root === 'ch') {
    const id = segs[1];
    if (op === 'get') return signed;
    if (op === 'list') return isMod;
    if (op === 'update') return false;
    if (op === 'delete') return isMod || (signed && linked(resource.by));
    const d = rdata;
    if (!(signed && /^[A-Za-z0-9]{16,24}$/.test(id) && isPid(d.by) && linked(d.by))) return false;
    const pl = c.get(PP(d.by));
    return hasOnly(d, ['by', 'n', 'map', 'sp', 'pl', 'ctl', 't', 'pen', 'g', 'd', 'v']) && d.n === pl.name && ['canyon', 'harbor', 'farm', 'lake'].includes(d.map) &&
      ['regular', 'fast', 'mega'].includes(d.sp) && ['keys', 'touch'].includes(d.ctl) && isStr(d.pl) && d.pl.length <= 12 && isInt(d.t) && iv(d.t) >= MIN[d.sp] &&
      iv(d.t) <= 3600000 && isInt(d.pen) && iv(d.pen) >= 0 && isStr(d.g) && d.g.length < 600000 && isDate(d.d) && isInt(d.v);
  }
  if (root === 'chd') {   // Dust Devil MX challenges
    const id = segs[1];
    if (op === 'get') return signed;
    if (op === 'list') return isMod;
    if (op === 'update') return false;
    if (op === 'delete') return isMod || (signed && linked(resource.by));
    const d = rdata;
    if (!(signed && /^[A-Za-z0-9]{16,24}$/.test(id) && isPid(d.by) && linked(d.by))) return false;
    const pl = c.get(PP(d.by));
    return hasOnly(d, ['by', 'n', 'trk', 'sp', 'pl', 'ctl', 't', 'g', 'd', 'v']) && d.n === pl.name && DD_TRACKS.includes(d.trk) && DD_SPEEDS.includes(d.sp) &&
      ['keys', 'touch'].includes(d.ctl) && ddVehicle(d.pl) && isInt(d.t) && iv(d.t) >= DD_MIN[d.trk][d.sp] && iv(d.t) <= 3600000 &&
      isStr(d.g) && d.g.length < 600000 && isDate(d.d) && isInt(d.v);
  }
  if (root === 'boards') {
    const b = segs[1];
    if (segs.length === 2) {
      if (op === 'get') return (signed && (b === 'everyone' || resource != null)) || isMod;
      return isMod;
    }
    const coll = segs[2], p = segs[3];
    if (coll === 'members') {
      if (read) return boardOk(b) || isMod;
      if (op === 'delete') return isMod || (signed && linked(p));
      const d = rdata;
      return (b === 'everyone' || /^[0-9a-f]{32}$/.test(b)) && boardOk(b) && linked(p) && (() => { const pl = c.get(PP(p)); return hasOnly(d, ['n', 'g', 'd']) && d.n === pl.name && d.g === pl.gid && isDate(d.d); })();
    }
    if (TIMES.test(coll) && segs.length === 4) {
      if (read) return boardOk(b) || isMod;
      if (op === 'delete') return isMod || (signed && linked(p));
      if (!(boardOk(b) && linked(p))) return false;
      const d = rdata, pl = c.get(PP(p)), mem = c.get(MP(b, p)), sp = coll.split('_')[2];
      const ok = hasOnly(d, ['n', 'g', 't', 'pen', 'pl', 'd', 'v']) && d.n === pl.name && d.g === pl.gid && mem.g === pl.gid && isInt(d.t) && iv(d.t) >= MIN[sp] && iv(d.t) <= 3600000 &&
        isInt(d.pen) && iv(d.pen) >= 0 && iv(d.pen) <= iv(d.t) && isStr(d.pl) && d.pl.length <= 12 && isDate(d.d) && isInt(d.v);
      if (op === 'create') return ok;
      return ok && (iv(d.t) < iv(resource.t) || resource.g !== d.g);
    }
    if (DD_TIMES.test(coll) && segs.length === 4) {   // Dust Devil MX times (the second, separate match in the rules)
      if (read) return boardOk(b) || isMod;
      if (op === 'delete') return isMod || (signed && linked(p));
      if (!(boardOk(b) && linked(p))) return false;
      const d = rdata, pl = c.get(PP(p)), mem = c.get(MP(b, p)), [, trk, sp] = coll.split('_');
      const ok = hasOnly(d, ['n', 'g', 't', 'pl', 'd', 'v']) && d.n === pl.name && d.g === pl.gid && mem.g === pl.gid && isInt(d.t) && iv(d.t) >= DD_MIN[trk][sp] &&
        iv(d.t) <= 3600000 && ddVehicle(d.pl) && isDate(d.d) && isInt(d.v);
      if (op === 'create') return ok;
      return ok && (iv(d.t) < iv(resource.t) || resource.g !== d.g);
    }
  }
  return false;
}
function allowed(op, path, resource, rdata, before, after, uid, now, budget) {
  const c = makeCtx(before, after, uid, now);
  let res;
  try { res = evalRule(op, path, resource, rdata, c); } catch (e) { if (e instanceof Deny) res = false; else throw e; }
  stats.lookupsMaxOp = Math.max(stats.lookupsMaxOp, c.n);
  if (budget) budget.n += c.n;
  if (c.n > 10) { stats.denied.push('LOOKUP LIMIT (op ' + c.n + ') ' + op + ' ' + path); return false; }
  return res;
}

/* ---------- http ---------- */
function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' });
  res.end(JSON.stringify(obj));
}
const err = (res, code, status, message) => send(res, code, { error: { code, status, message } });
function uidOf(req) { const m = /^Bearer tok_(.+)$/.exec(req.headers.authorization || ''); return m && users.has(m[1]) ? m[1] : null; }
const PFX = '/v1/projects/' + PROJECT + '/databases/(default)/documents';
const nameToPath = n => n.replace('projects/' + PROJECT + '/databases/(default)/documents/', '');

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {});
  let body = '';
  req.on('data', d => body += d);
  req.on('end', () => {
    try { route(req, res, body); } catch (e) { console.error(e); err(res, 500, 'INTERNAL', String(e)); }
  });
});
function route(req, res, body) {
  const url = new URL(req.url, 'http://x'), p = decodeURIComponent(url.pathname);
  if (p === '/__stats') return send(res, 200, Object.assign({ docs: db.size }, stats));
  if (p === '/__dump') return send(res, 200, Object.fromEntries([...db].map(([k, v]) => [k, v.data])));
  if (p === '/__reset') { db.clear(); stats.denied = []; stats.lookupsMaxOp = 0; stats.lookupsMaxBatch = 0; return send(res, 200, {}); }
  if (p === '/__seed') { const j = JSON.parse(body); for (const k in j) db.set(k, { data: j[k], ct: new Date().toISOString(), ut: new Date(Date.now() + seq++).toISOString() }); return send(res, 200, {}); }
  if (p === '/identitytoolkit.googleapis.com/v1/accounts:signUp') {
    const uid = 'u' + (++seq) + Math.random().toString(36).slice(2, 8); users.set(uid, {});
    return send(res, 200, { localId: uid, idToken: 'tok_' + uid, refreshToken: 'ref_' + uid, expiresIn: '3600' });
  }
  if (p === '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword') {
    const j = JSON.parse(body);
    for (const [uid, u] of users) if (u.email && u.email === j.email && u.pass === j.password) return send(res, 200, { localId: uid, idToken: 'tok_' + uid, refreshToken: 'ref_' + uid, expiresIn: '3600' });
    return err(res, 400, 'INVALID_LOGIN_CREDENTIALS', 'INVALID_LOGIN_CREDENTIALS');
  }
  if (p === '/securetoken.googleapis.com/v1/token') {
    const m = /refresh_token=ref_([^&]+)/.exec(body); const uid = m && decodeURIComponent(m[1]);
    if (!uid || !users.has(uid)) return err(res, 400, 'INVALID_REFRESH_TOKEN', 'INVALID_REFRESH_TOKEN');
    return send(res, 200, { id_token: 'tok_' + uid, refresh_token: 'ref_' + uid, user_id: uid, expires_in: '3600' });
  }
  if (!p.startsWith(PFX)) return err(res, 404, 'NOT_FOUND', 'no route');
  const uid = uidOf(req), rest = p.slice(PFX.length);
  if (rest === ':commit' && req.method === 'POST') return commit(res, JSON.parse(body).writes || [], uid);
  if (rest.endsWith(':runQuery') && req.method === 'POST') {
    const parent = rest.slice(rest.startsWith('/') ? 1 : 0, -':runQuery'.length), q = JSON.parse(body).structuredQuery, coll = q.from[0].collectionId;
    const base = (parent ? parent + '/' : '') + coll + '/';
    if (!allowed('list', base + 'x', null, null, db, db, uid, Date.now())) return err(res, 403, 'PERMISSION_DENIED', 'Missing or insufficient permissions.');
    let rows = [...db].filter(([k]) => k.startsWith(base) && !k.slice(base.length).includes('/'));
    if (q.orderBy) { const f = q.orderBy[0].field.fieldPath; rows = rows.filter(([, v]) => v.data[f] !== undefined).sort((a, z) => iv(a[1].data[f]) - iv(z[1].data[f])); }
    rows = rows.slice(0, q.limit || 1000);
    return send(res, 200, rows.length ? rows.map(([k, v]) => ({ document: docJson(k, v), readTime: new Date().toISOString() })) : [{ readTime: new Date().toISOString() }]);
  }
  const path = rest.slice(1), segs = path.split('/');
  if (req.method === 'GET' && segs.length % 2 === 0) {
    const d = db.get(path);
    if (!allowed('get', path, d ? d.data : null, null, db, db, uid, Date.now())) return err(res, 403, 'PERMISSION_DENIED', 'Missing or insufficient permissions.');
    if (!d) return err(res, 404, 'NOT_FOUND', 'Document not found');
    return send(res, 200, docJson(path, d));
  }
  if (req.method === 'GET') {   // list a collection (path is "coll" at the root, or "parent/doc/coll")
    if (!allowed('list', path + '/x', null, null, db, db, uid, Date.now())) return err(res, 403, 'PERMISSION_DENIED', 'Missing or insufficient permissions.');
    const base = path + '/', docs = [...db].filter(([k]) => k.startsWith(base) && !k.slice(base.length).includes('/')).map(([k, v]) => docJson(k, v));
    return send(res, 200, docs.length ? { documents: docs } : {});
  }
  err(res, 404, 'NOT_FOUND', 'no route');
}
function commit(res, writes, uid) {
  stats.commits++;
  const now = Date.now(), before = db, after = new Map(db), ut = new Date(now + (seq++)).toISOString();
  const ops = [];
  for (const w of writes) {
    if (w.delete) { const path = nameToPath(w.delete); ops.push({ op: 'delete', path, resource: before.has(path) ? before.get(path).data : null }); after.delete(path); continue; }
    const path = nameToPath(w.update.name), cur = after.get(path);
    const pre = w.currentDocument;
    if (pre) {
      if (pre.exists === false && cur) return err(res, 409, 'ALREADY_EXISTS', 'Document already exists: ' + path);
      if (pre.exists === true && !cur) return err(res, 404, 'NOT_FOUND', 'No document to update: ' + path);
      if (pre.updateTime && (!cur || cur.ut !== pre.updateTime)) return err(res, 400, 'FAILED_PRECONDITION', 'the stored version does not match the required base version');
    }
    let data = decF(w.update.fields || {});
    if (w.updateMask) { const merged = Object.assign({}, cur ? cur.data : {}); for (const f of w.updateMask.fieldPaths) { if (f in data) merged[f] = data[f]; else delete merged[f]; } data = merged; }
    for (const t of (w.updateTransforms || [])) if (t.setToServerValue === 'REQUEST_TIME') data[t.fieldPath] = { ts: now };
    ops.push({ op: cur || before.has(path) ? 'update' : 'create', path, resource: before.has(path) ? before.get(path).data : null, data });
    after.set(path, { data, ct: cur ? cur.ct : ut, ut });
  }
  const budget = { n: 0 };
  for (const o of ops) {
    const op = o.op === 'update' && !o.resource ? 'create' : o.op;
    if (!allowed(op, o.path, o.resource, o.data, before, after, uid, now, budget)) {
      stats.denied.push(op + ' ' + o.path + ' by ' + uid);
      return err(res, 403, 'PERMISSION_DENIED', 'Missing or insufficient permissions.');
    }
  }
  stats.lookupsMaxBatch = Math.max(stats.lookupsMaxBatch, budget.n);
  if (budget.n > 20) { stats.denied.push('LOOKUP LIMIT (batch ' + budget.n + ')'); return err(res, 403, 'PERMISSION_DENIED', 'batch lookup limit'); }
  db.clear(); for (const [k, v] of after) db.set(k, v);
  send(res, 200, { writeResults: ops.map(() => ({ updateTime: ut })), commitTime: ut });
}
server.listen(PORT, '127.0.0.1', () => console.log('mock firebase on', PORT));
