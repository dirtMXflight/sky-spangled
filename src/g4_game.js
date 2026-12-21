/* =====================================================================
   Part 4: pilots and the flight model, AI pilots, gates and penalties,
   the race (countdown, laps, finish, results), free flying (coins,
   rings, ? boxes, items, unlocks, secrets), camera and the main loop.
   ===================================================================== */
let LAPS = 3;
let sidewaysTipShown = false;   // the phone 'turn sideways' tip shows once per visit
let pilots = [], player = null;
let mode = 'race', state = 'menu', cd = 0, raceTime = 0, time = 0, finishT = -1;
let testPilot = false;            // headless tests: fly the player with the physics autopilot
let nanCount = 0;                 // headless tests: count of NaN recoveries (should stay 0)
const AI_PILOTS = [
  { name: 'Ace Morgan', skill: 0.95 }, { name: 'Betty Rivers', skill: 0.925 }, { name: 'Hank Steele', skill: 0.97 },
  { name: 'Dolly Sparks', skill: 0.9 }, { name: 'Jax Holloway', skill: 0.94 }
];
const GRID = [[-130, -12], [-130, 12], [-165, 0], [-200, -12], [-200, 12], [-235, 0]];   // [meters before the start gate, sideways]
const GRID_OF = [2, 0, 1, 3, 4, 5];   // grid slot for each pilot; you start third
const VIEWS = ['Chase', 'Cockpit', 'Wing', 'Cinematic'];   // 'Wing' on the rocket rides on a tail fin
let viewMode = 0;
function cycleView() { viewMode = (viewMode + 1) % VIEWS.length; $('view').textContent = 'View: ' + VIEWS[viewMode]; cin.t = 0; }

/* ---------- vectors used every frame (no garbage) ---------- */
const V = { f: new THREE.Vector3(), u: new THREE.Vector3(), r: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3() };
const Q = { a: new THREE.Quaternion(), b: new THREE.Quaternion() };
const AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
const EU = new THREE.Euler(0, 0, 0, 'YXZ');
const PP = {};   // scratch path point
function basis(p) {   // forward, up and right of a pilot's plane in world space
  V.f.set(0, 0, -1).applyQuaternion(p.q); V.u.set(0, 1, 0).applyQuaternion(p.q); V.r.set(1, 0, 0).applyQuaternion(p.q);
  p.fx = V.f.x; p.fy = V.f.y; p.fz = V.f.z;
}
const bankOf = () => Math.atan2(-V.r.y, V.u.y);   // + = right wing down

/* ---------- pilots ---------- */
const planeTop = (pl) => pl.top * (mode === 'race' ? SPD().race : SPD().free);
const turnScale = () => Math.pow(mode === 'race' ? SPD().race : SPD().free, 0.85);
// computer pilots pace themselves to your plane (slower for the biplane, quicker for the jet), so every race stays close
const aiPace = () => PLANES[0].top * SPD().race * 0.93 * Math.pow(PLANES[planeIdx].top / PLANES[0].top, 0.85);
function makePilot(id, name, color, type, livery, skill) {
  return { id, name, color, type, livery, skill: skill || 1, plane: PLANES.find(p => p.id === type),
    x: 0, y: 0, z: 0, q: new THREE.Quaternion(), fx: 0, fy: 0, fz: -1, vy: 0, speed: 0, thr: 0.7, boostMeter: 100, boosting: false, smoke: false,
    s: 0, k: 0, next: 0, lap: 1, pen: 0, penList: [], fin: false, ft: 0, total: 0, bestLap: 0, lapStart: undefined,
    bank: 0, ph: Math.random() * TAU, wob: 4 + Math.random() * 4, auto: id !== 0, safeT: 0, rollT: 0, rollDir: 1, smokeAcc: 0, lastSafe: null };
}
function placeOnPath(p, s, lat, up) {
  pathAt(s, PP);
  p.x = PP.x - PP.tz * lat; p.z = PP.z + PP.tx * lat; p.y = PP.y + (up || 0);
  EU.set(Math.asin(clamp(PP.ty, -0.9, 0.9)), Math.atan2(-PP.tx, -PP.tz), 0, 'YXZ'); p.q.setFromEuler(EU);
  basis(p); p.bank = 0; p.s = s; p.k = nearestPath(p.x, p.z).k; p.prevX = p.x; p.prevY = p.y; p.prevZ = p.z;
}
function resetRace() {
  const pl = PLANES[planeIdx], showRace = mode === 'race' || state === 'menu';
  const gold = mode === 'free' && R().bank >= 300;
  pilots = [];
  player = makePilot(0, save.cur, GOLD, pl.id, gold ? { body: GOLD, wing: WHITE, trim: NAVY, disc: NAVY } : LIVERY.player);
  pilots.push(player);
  if (showRace) AI_PILOTS.forEach((a, i) => pilots.push(makePilot(i + 1, a.name, LIVERY.ai[i].body, 'racer', LIVERY.ai[i], a.skill)));
  pilots.forEach((p, i) => {
    const g = GRID[GRID_OF[i]];
    placeOnPath(p, g[0], g[1], mode === 'free' && state !== 'menu' ? 40 : 0);
    p.pace = aiPace() * p.skill;
    p.speed = p.auto ? p.pace : planeTop(pl) * 0.75; p.thr = 0.75;
    p.supersonic = p.speed > 343;   // already faster than sound at the start: no boom on the first frame
  });
  player.auto = state === 'menu';
  player.smoke = false; player.lastSafe = { x: player.x, y: player.y, z: player.z, q: player.q.clone() };
  raceTime = 0; finishT = -1; coinsRide = 0; ringsRide = 0; trickScore = 0; combo.n = 0; heldItem = null; spinT = 0; power.id = null; power.t = 0;
  for (const c of coins) { c.alive = true; c.home = undefined; if (c.x0 === undefined) { c.x0 = c.x; c.y0 = c.y; c.z0 = c.z; } c.x = c.x0; c.y = c.y0; c.z = c.z0; }
  for (const r of rings) { r.alive = true; r.respawn = 0; }
  for (const b of boxes) { b.alive = true; b.respawn = 0; }
  showCollectibles(mode === 'free' && save.kart && state !== 'menu');
  for (const g of gates) for (const py of g.pyl) { py.bend = 0; py.bv = 0; py.grp.rotation.set(0, 0, 0); }
  smokeP.list.length = 0;
  attach3d();
  hudCache = {};
}
// the attract mode behind the menu: everyone flies the course on autopilot
function setupMenuScene() {
  if (!path) return;
  const keep = mode; mode = 'race'; state = 'menu'; resetRace(); mode = keep;
  pilots.forEach((p, i) => { p.auto = true; p.s = 200 + i * 60; p.next = 1; placeOnPath(p, p.s, 0, 0); });
  viewMode = 3; cin.t = 0; $('view').textContent = 'View: ' + VIEWS[viewMode];
}

/* ---------- gates: crossing, penalties, laps ---------- */
const G_ = () => gates.length;
const gateS = n => Math.floor(n / G_()) * path.L + gates[((n % G_()) + G_()) % G_()].s;   // distance along the course of the nth gate passed
function progressOf(p) {
  if (p.fin) return LAPS * path.L + 1e6 - p.ft;
  if (p.auto) return p.s;
  const g = gates[p.next % G_()], d = Math.hypot(p.x - g.x, p.z - g.z), seg = p.next > 0 ? gateS(p.next) - gateS(p.next - 1) : 200;
  return gateS(p.next) - Math.min(d, seg);
}
function ranking() {
  const pace = aiPace();
  return pilots.slice().sort((a, b) => {
    if (a.fin && b.fin) return (a.ft + a.pen) - (b.ft + b.pen);
    if (a.fin !== b.fin) return a.fin ? -1 : 1;
    return (progressOf(b) - b.pen * pace) - (progressOf(a) - a.pen * pace);
  });
}
function finalOrder() {
  const pace = aiPace();
  for (const p of pilots) p.total = p.fin ? p.ft + p.pen : raceTime + Math.max(0, LAPS * path.L - progressOf(p)) / (p.auto ? p.pace : pace) + p.pen;
  return pilots.slice().sort((a, b) => a.total - b.total);
}
function addPenalty(p, kind, secs, label, g) {
  p.pen += secs;
  p.penList.push({ kind, s: secs, label, lap: clamp(p.lap, 1, LAPS), where: g ? 'gate ' + (g.i + 1) : 'course' });
  if (p === player && !p.auto) {
    penFeed('+' + secs + 's', label);
    sfx(kind === 'pylon' ? 'pylon' : kind === 'angle' ? 'wrong' : kind === 'crash' ? 'crash' : 'miss');
  }
}
// what angle the plane is at for a gate: 'ok' or 'wrong'
function angleOK(p, g) {
  const b = Math.abs(p.bankDeg);
  return g.type === 'K' ? (b >= 55 && b <= 125) : b <= 32;
}
function passGate(p, g, inside) {
  if (inside === 'miss') addPenalty(p, 'miss', 3, 'Missed gate', g);
  else if (!angleOK(p, g)) addPenalty(p, 'angle', 2, g.type === 'K' ? 'Not on edge' : 'Not level', g);
  else if (p === player && !p.auto) { sfx('gate'); if (g.type === 'K') penFeed('Knife edge!', '', true); }
  p.next++;
  if (g.i === 0) {
    if (p.next === 1) p.lapStart = raceTime;
    else {
      noteLap(p); p.lapStart = raceTime;
      if (p.next - 1 >= LAPS * G_()) finishPilot(p);
      else { p.lap = Math.floor((p.next - 1) / G_()) + 1; if (p === player) { sfx('lap'); showBig(p.lap === LAPS ? 'FINAL LAP' : 'LAP ' + p.lap, 1.2); } }
    }
  }
}
function finishPilot(p) {
  p.fin = true; p.ft = raceTime; p.lap = LAPS;
  if (p === player) {
    showBig('FINISH', 2); sfx('finish'); sfx('cheer'); crowd.cheer = 1;
    launchFireworks(16, standPos.x, standPos.y + 10, standPos.z, 220);
    // hand the plane to the autopilot so it keeps flying while the results come up
    p.auto = true; p.pace = Math.max(p.speed, aiPace() * 0.8);
    const n = nearestPath(p.x, p.z); p.s = n.k * path.ds + Math.floor(p.next / G_()) * path.L;
    while (p.s < gateS(p.next - 1)) p.s += path.L;
    finishT = 4.2;
    hook('finish');
  }
}
// player: did the plane cross the next gate's line this frame, and how?
function checkGates(p, x0, y0, z0, x1, y1, z1) {
  const n = G_();
  const cross = g => {
    const d0 = (x0 - g.x) * g.nx + (z0 - g.z) * g.nz, d1 = (x1 - g.x) * g.nx + (z1 - g.z) * g.nz;
    if (!(d0 < 0 && d1 >= 0)) return null;
    const t = d0 / (d0 - d1), cx = x0 + (x1 - x0) * t, cy = y0 + (y1 - y0) * t, cz = z0 + (z1 - z0) * t;
    return { lat: (cx - g.x) * g.rx + (cz - g.z) * g.rz, y: cy };
  };
  const g = gates[p.next % n], c = cross(g);
  if (c && Math.abs(c.lat) < 400 && Math.abs(c.y - g.y) < 300) {
    const inside = Math.abs(c.lat) < g.hw + 2.5 && c.y < g.top + 3 && c.y > g.base;
    passGate(p, g, inside ? 'in' : 'miss');
    return;
  }
  // flew straight past the next gate and through the one after: the skipped one is missed
  const g2 = gates[(p.next + 1) % n], c2 = cross(g2);
  if (c2 && Math.abs(c2.lat) < g2.hw + 60 && Math.abs(c2.y - g2.y) < 120 && p.next > 0) {
    passGate(p, g, 'miss');
    const inside = Math.abs(c2.lat) < g2.hw + 2.5 && c2.y < g2.top + 3 && c2.y > g2.base;
    passGate(p, g2, inside ? 'in' : 'miss');
  }
}
// pylons: brushing one costs a second, bends it over, and it pops back up
function checkPylons(p) {
  for (const g of gates) {
    if (Math.abs(g.x - p.x) > 40 || Math.abs(g.z - p.z) > 40) continue;
    for (const py of g.pyl) {
      if (py.cool > 0 || p.y > py.top + 1.5 || p.y < py.base) continue;
      const dx = py.x - p.x, dz = py.z - p.z, d = Math.hypot(dx, dz);
      if (d < 2.4 + 3.2) {
        py.cool = 1.2; py.ax = dx / (d || 1); py.az = dz / (d || 1); py.bv = 3.2;
        if (mode === 'race' && state === 'race' && !p.fin) addPenalty(p, 'pylon', 1, 'Hit a pylon', g);
        else if (p === player) sfx('pylon');
      }
    }
  }
}

/* ---------- crashes and resets ----------
   Touching the ground, water or a building costs 3 seconds in a race and puts you back
   just above the course. A reset (R) does the same without the penalty. Never game over. */
function crash(p, kind) {
  if (!p || p.auto || state !== 'race') return;
  if (kind !== 'reset') {
    for (let k = 0; k < 26; k++) emit(smokeP, p.x, p.y, p.z, (Math.random() - 0.5) * 30, Math.random() * 18, (Math.random() - 0.5) * 30, 4, 7, 2.2, k % 3 ? '#5b5b5b' : '#ff9a3a', 0.85);
    if (power.id === 'shield') { p.y = floorAt(p.x, p.z) + 25; p.safeT = 1; sfx('pylon'); toast('Star Shield!', 'Bounced right off'); return; }
    if (mode === 'race' && !p.fin) addPenalty(p, 'crash', 3, kind === 'water' ? 'Splashdown' : kind === 'solid' ? 'Hit a building' : 'Crashed', null);
    else sfx('crash');
  }
  if (mode === 'race') {
    // back just after the last gate you passed, flying along the course
    const s = p.next > 0 ? gateS(p.next - 1) + 40 : GRID[GRID_OF[0]][0];
    placeOnPath(p, s, 0, 6);
    p.speed = planeTop(p.plane) * 0.72; p.thr = Math.max(p.thr, 0.72);
  } else {
    const L = p.lastSafe;
    p.x = L.x; p.z = L.z; p.y = Math.max(L.y, floorAt(L.x, L.z) + 30) + 40;
    basis(p); const h = Math.atan2(-V.f.x, -V.f.z); EU.set(0, h, 0, 'YXZ'); p.q.setFromEuler(EU); basis(p);
    p.prevX = p.x; p.prevY = p.y; p.prevZ = p.z; p.speed = planeTop(p.plane) * 0.6;
  }
  p.safeT = 2; p.rollT = 0; p.loopT = 0; combo.n = 0; snapCamera();
  if (kind === 'reset' && spaceT > 0.05) { toast('Welcome home!', 'Back over ' + MAP.name, 2); return; }
  toast(kind === 'reset' ? 'Reset' : 'Crash!', kind === 'reset' ? 'Back above the course' : mode === 'race' ? '+3 seconds. Back above the course' : 'Back in the air', 1.6);
}
/* ---------- space flight helpers (rocket only) ---------- */
function nearestBody(p) {
  let best = null, bd = 1e12;
  for (const b of space.bodies) { const d = Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z) - b.r; if (d < bd) { bd = d; best = b; } }
  return { b: best, d: bd };
}
function spaceWarp(p) {
  if (p.y < SPACE_START) {   // low down: only speed up to get back over the map after a trip out
    const out = Math.max(Math.abs(p.x), Math.abs(p.z)) - BOUND;
    return out > 300 && p.y > 300 ? clamp(1 + out / 600, 1, 40) : 1;
  }
  const alt = 1 + (p.y - SPACE_START) / 250, near = Math.max(1, nearestBody(p).d / 90);
  return clamp(Math.min(alt, near), 1, 150);
}
// bump into the Moon, a planet or the station: bounce off and point away (never a crash in space)
function spaceBump(p) {
  const n = nearestBody(p); if (!n.b) return;
  const b = n.b;
  if (n.d < 2 + (b.name === 'the Sun' ? 400 : 0)) {
    let nx = p.x - b.x, ny = p.y - b.y, nz = p.z - b.z; const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L;
    const out = b.r + (b.r > 1000 ? 250 : 40) + (b.name === 'the Sun' ? 400 : 0);
    p.x = b.x + nx * out; p.y = b.y + ny * out; p.z = b.z + nz * out;
    EU.set(Math.asin(clamp(ny, -0.95, 0.95)), Math.atan2(-nx, -nz), 0, 'YXZ'); p.q.setFromEuler(EU); basis(p);
    sfx('pylon'); toast(b.name === 'the Sun' ? 'Ouch, hot!' : 'Bonk!', 'You bounced off ' + b.name, 1.8);
  }
  // a little tour guide: one cheer per place per flight
  if (n.b && n.b.hint && n.d < Math.max(400, n.b.r * 0.8) && !hints['space:' + n.b.name]) { hints['space:' + n.b.name] = 1; toast(n.b.hint, 'Rocket tour: ' + n.b.name, 3); sfx('ring'); }
  if (p.y > SPACE_FULL && !hints['space:up']) { hints['space:up'] = 1; toast('You made it to SPACE!', 'Visit the space station, the Moon and the planets. Press R (or Reset) to fly home.', 4.5); sfx('egg'); }
}
/* ---------- sonic boom ----------
   When any plane goes faster than sound (343 m/s, about 767 mph) in the air it booms once,
   with a vapor cone flash. It has to slow below 740 mph before it can boom again. */
const SOUND_SPEED = 343;
function checkSonic(b) {
  const v = b.speed * (b.warp || 1);
  if (b.supersonic) { if (v < SOUND_SPEED * 0.965) b.supersonic = false; return; }
  if (v <= SOUND_SPEED) return;
  b.supersonic = true;
  if (b.y > SPACE_START) return;   // no air up there, no boom
  if (b.mesh) vaporCone(b);
  const d = Math.hypot(b.x - camera.position.x, b.y - camera.position.y, b.z - camera.position.z);
  sfx('boom', clamp(1 / (1 + d / 400), 0.15, 1));
  if (b === player && !b.auto) {
    camShake = 1;
    if (!hints.boom) { hints.boom = 1; toast('SONIC BOOM!', 'You broke the sound barrier: 767 mph', 2.6); }
    trickDone('Sonic boom', 75);
  }
  for (let k = 0; k < 30; k++) { const a = k / 30 * TAU; emit(smokeP, b.x + Math.cos(a) * 4 * V.r.x, b.y + Math.sin(a) * 4, b.z + Math.cos(a) * 4 * V.r.z, Math.cos(a) * 6, Math.sin(a) * 6, 0, 2.5, 6, 1.2, '#ffffff', 0.6); }
}
let camShake = 0;
function barrelRoll(dir) {
  if (!player || player.auto || player.rollT > 0 || player.loopT > 0) return;
  player.rollT = 0.85; player.rollDir = dir; sfx('roll');
}
/* ---------- tricks: barrel rolls (Q / E, or tap left/right twice) and loops (L) ----------
   In free flying each finished trick scores points; chaining tricks within 3 seconds builds a
   combo that multiplies them (x2, x3 ...). The best score is saved in the records. */
const LOOP_TIME = 2.6;
function loopTrick() {
  const p = player;
  if (!p || p.auto || p.loopT > 0 || p.rollT > 0 || state !== 'race') return;
  if (p.y - floorAt(p.x, p.z) < 70) { toast('Climb higher to loop', 'You need about 250 feet of room', 1.6); return; }
  p.loopT = LOOP_TIME; sfx('roll');
}
let trickScore = 0, combo = { n: 0, t: -9 };
function trickDone(name, pts) {
  if (mode !== 'free' || !player || player.auto) return;
  combo.n = time - combo.t < 3 ? combo.n + 1 : 1; combo.t = time;
  const got = pts * combo.n; trickScore += got;
  penFeed('+' + got, combo.n > 1 ? name + ' x' + combo.n : name, true);
  sfx(combo.n > 1 ? 'combo' : 'trick');
}
/* style points while free flying, checked every frame:
   upside down or on edge for 2 seconds, a fast low pass, flying under the Star Harbor bridge */
const style = { inv: 0, edge: 0, low: 0, lowCool: 0, bridgeCool: 0 };
function styleTricks(p, dt) {
  if (mode !== 'free' || p.auto || state !== 'race' || p.safeT > 0) return;
  const b = Math.abs(p.bankDeg || 0), alt = p.y - floorAt(p.x, p.z), top = planeTop(p.plane);
  style.inv = b > 150 && !(p.loopT > 0) && !(p.rollT > 0) ? style.inv + dt : 0;
  if (style.inv > 2) { style.inv = -3; trickDone('Upside down', 60); }
  style.edge = b > 70 && b < 110 && !(p.rollT > 0) ? style.edge + dt : 0;
  if (style.edge > 2) { style.edge = -3; trickDone('Knife edge', 40); }
  style.lowCool -= dt; style.bridgeCool -= dt;
  style.low = alt < 12 && p.speed > top * 0.8 ? style.low + dt : 0;
  if (style.low > 1.2 && style.lowCool <= 0) { style.low = 0; style.lowCool = 6; trickDone('Low pass', 40); }
  if (MAP.id === 'harbor' && style.bridgeCool <= 0 && Math.abs(p.z) < 10 && Math.abs(p.x - HARBOR.chX) < 300 && p.y < 56 && p.y > 0) { style.bridgeCool = 5; trickDone('Under the bridge', 150); }
}
// C: cycle the smoke color (and turn smoke on)
const SMOKE_COLORS = [['White', WHITE], ['Red', RED], ['Blue', '#3a6fe0'], ['Gold', GOLD], ['Red, white and blue', 'rwb'], ['Rainbow', 'rainbow']];
function cycleSmokeColor() {
  const p = player; if (!p || p.auto) return;
  const n = R().eggs.code ? SMOKE_COLORS.length : SMOKE_COLORS.length - 1;   // rainbow after the secret code
  p.smokeCol = ((p.smokeCol || 0) + (p.smoke ? 1 : 0)) % n; p.smoke = true; sfx('smoke');
  toast('Smoke: ' + SMOKE_COLORS[p.smokeCol][0], n < SMOKE_COLORS.length ? 'Press C again for the next color' : 'Press C again for the next color', 1.2);
}
// H: each kind of plane has its own horn
function horn() {
  const p = player; if (!p || state === 'menu') return;
  const t = p.type;
  sfx(t === 'car' ? 'horn-car' : t === 'chair' ? 'horn-chair' : t === 'rocket' ? 'horn-rocket' : p.plane.kind === 'jet' ? 'horn-jet' : 'horn-prop');
}
// X: a fireworks show ahead of you (a short wait between shows)
let showT = -99;
function fireworksShow() {
  const p = player; if (!p || p.auto || time - showT < 6) return;
  showT = time;
  launchFireworks(9, p.x + p.fx * 260, Math.max(p.y - 60, floorAt(p.x + p.fx * 260, p.z + p.fz * 260) + 5), p.z + p.fz * 260, 200);
}
function toggleSmoke() {
  if (!player || state === 'menu') return;
  player.smoke = !player.smoke; sfx('smoke');
}

/* ---------- the player's flight model ----------
   Arcade, not a simulator. Left/right bank to a set angle (hold to tip on edge, let go
   and the wings roll level again); up/down pitch the nose like a flight stick (push
   forward to dive) unless arcade style is ticked; with the stick centered the nose eases
   back to level. Banking turns the plane. No stalls and no spins. */
function controls() {
  const inv = save.arcade ? 1 : -1;   // flight-sim (default): up arrow and stick forward dive, down and stick back climb
  return {
    pitch: clamp(((K.up ? 1 : 0) - (K.down ? 1 : 0)) * inv - T.jy * inv, -1, 1),
    roll: clamp((K.right ? 1 : 0) - (K.left ? 1 : 0) + T.jx, -1, 1),
    yaw: (K.yawR ? 1 : 0) - (K.yawL ? 1 : 0),
    boost: K.boost || T.boost
  };
}
// physics autopilot used by the headless tests: aims for a point ahead on the course
function autoControls(p) {
  const n = nearestPath(p.x, p.z, p.k, 30); p.k = n.k;
  const look = Math.max(60, p.speed * 1.0);
  let tx, ty, tz;
  const g = gates[p.next % G_()], dg = Math.hypot(g.x - p.x, g.z - p.z);
  if (dg < look * 1.2) { tx = g.x; ty = g.y; tz = g.z; }
  else { pathAt(n.k * path.ds + look, PP); tx = PP.x; ty = PP.y; tz = PP.z; }
  const herr = wrapPi(Math.atan2(tz - p.z, tx - p.x) - Math.atan2(p.fz, p.fx));
  V.a.set(tx - p.x, ty - p.y, tz - p.z).applyQuaternion(Q.a.copy(p.q).invert());
  const vert = Math.atan2(V.a.y, -V.a.z);
  let roll = clamp(herr * 3.2, -1, 1);
  if (g.type === 'K' && dg < p.speed * 1.4) roll = pathCurv(g.s) >= 0 ? 1 : -1;   // tip on edge toward the turn and hold it
  if (g.type !== 'K' && dg < p.speed * 0.5 && Math.abs(herr) < 0.15) roll = 0;
  // on edge the pitch stick steers sideways toward the gate, upright it climbs and dives
  const pitch = clamp(vert * 5, -1, 1);
  return { pitch, roll, yaw: clamp(herr * 2, -1, 1), boost: false };
}
function stepPlayer(p, dt) {
  const pl = p.plane, top = planeTop(pl), ts = turnScale();
  const c = testPilot ? autoControls(p) : controls();
  if (testPilot) p.thr = 1;
  // throttle: W/S nudge it, the touch slider sets it directly
  if (K.thrUp) p.thr = Math.min(1, p.thr + dt * 0.7);
  if (K.thrDn) p.thr = Math.max(0, p.thr - dt * 0.7);
  if (T.thr !== null && touchMode()) p.thr = T.thr;
  basis(p);
  const bank = bankOf();
  p.bankDeg = bank * 180 / Math.PI;
  // roll: bank toward the target angle (82 degrees at full stick), or spin through a barrel roll
  let rollRate;
  if (p.rollT > 0) { p.rollT -= dt; rollRate = p.rollDir * TAU / 0.85; if (p.rollT <= 0) trickDone('Barrel roll', 50); }
  else if (p.loopT > 0) rollRate = 0;   // wings stay put through a loop
  else rollRate = clamp(wrapPi(c.roll * 82 * Math.PI / 180 - bank) * 5, -pl.roll, pl.roll);
  Q.a.setFromAxisAngle(AX.z, -rollRate * dt); p.q.multiply(Q.a);
  // pitch and yaw around the plane's own axes (a loop pulls the nose all the way around on its own)
  let pitchRate = c.pitch * pl.pitch * Math.pow(ts, 0.7);
  if (p.loopT > 0) { p.loopT -= dt; pitchRate = TAU / LOOP_TIME; if (p.loopT <= 0) trickDone('Loop', 100); }
  Q.a.setFromAxisAngle(AX.x, pitchRate * dt); p.q.multiply(Q.a);
  Q.a.setFromAxisAngle(AX.y, -c.yaw * pl.yaw * dt); p.q.multiply(Q.a);
  basis(p);
  // banking turns the plane (turn rate follows how far the wings are tipped)
  const turn = pl.turn * ts * V.r.y * (V.u.y > -0.3 ? 1 : 0.4);   // right wing down (r.y < 0) turns right (negative turn about y)
  Q.a.setFromAxisAngle(AX.y, turn * dt); p.q.premultiply(Q.a);
  // stick centered: ease the nose back toward level
  if (Math.abs(c.pitch) < 0.1 && p.rollT <= 0 && !(p.loopT > 0)) {
    basis(p);
    const pitch = Math.asin(clamp(V.f.y, -1, 1));
    if (Math.abs(V.f.y) < 0.97) {
      V.a.set(V.f.x, 0, V.f.z).normalize(); V.b.crossVectors(V.f, AX.y).normalize();
      Q.a.setFromAxisAngle(V.b, clamp(-pitch * 1.4, -0.9, 0.9) * dt); p.q.premultiply(Q.a);
    } else { Q.a.setFromAxisAngle(AX.x, -Math.sign(pitch) * 0.9 * dt); p.q.multiply(Q.a); }
  }
  // ground cushion: low and sinking, the nose lifts a little (kid-friendly; you can still crash in a steep dive)
  {
    basis(p);
    const alt = p.y - floorAt(p.x + V.f.x * p.speed * 0.4, p.z + V.f.z * p.speed * 0.4);
    if (alt < 16 && V.f.y < 0.05 && p.safeT <= 0) {
      V.b.crossVectors(V.f, AX.y); if (V.b.lengthSq() > 1e-4) { V.b.normalize(); Q.a.setFromAxisAngle(V.b, (16 - Math.max(0, alt)) / 16 * 1.3 * dt); p.q.premultiply(Q.a); }
    }
  }
  // stay inside the map: past the boundary the plane turns itself back toward the middle
  const out = Math.max(Math.abs(p.x), Math.abs(p.z)) - BOUND;
  const spaceFlight = p.type === 'rocket' && p.y > 1500;   // the rocket can head out over the edge on its way to space
  if (out > 0 && !spaceFlight) {
    basis(p);
    const want = Math.atan2(-p.z, -p.x), have = Math.atan2(p.fz, p.fx), err = wrapPi(want - have);
    Q.a.setFromAxisAngle(AX.y, -clamp(err, -1, 1) * Math.min(1.5, 0.4 + out / 150) * dt); p.q.premultiply(Q.a);
    if (!p.outWarn) { toast('Turn back', 'The course is the other way', 1.5); p.outWarn = true; }
  } else p.outWarn = false;
  if (p.y > 2600 && p.type !== 'rocket') { Q.a.setFromAxisAngle(AX.x, -0.6 * dt); p.q.multiply(Q.a); }   // only the rocket goes higher
  if (p.y > 190000) { Q.a.setFromAxisAngle(AX.x, -0.8 * dt); p.q.multiply(Q.a); }
  // the edge of space: past the far planets the rocket turns itself back toward home
  if (p.type === 'rocket' && Math.hypot(p.x, p.z) > 160000) {
    const want = Math.atan2(-p.z, -p.x), err = wrapPi(want - Math.atan2(p.fz, p.fx));
    Q.a.setFromAxisAngle(AX.y, -clamp(err, -1, 1) * 0.8 * dt); p.q.premultiply(Q.a);
  }
  p.q.normalize();
  basis(p);
  // speed: throttle sets the cruise, boost adds a burst, climbing slows you and diving speeds you up
  const boostUnlocked = R().bank >= 40;
  p.boosting = c.boost && p.boostMeter > 1;
  if (power.id === 'turbo' && mode === 'free') { p.boosting = true; p.boostMeter = 100; }
  if (p.boosting) p.boostMeter = Math.max(0, p.boostMeter - dt * (pl.drain || 24));
  else p.boostMeter = Math.min(100, p.boostMeter + dt * Math.max(pl.refill || 7, boostUnlocked && mode === 'free' ? 11 : 7));
  if (p.boosting && !p.wasBoost) sfx('boost');
  p.wasBoost = p.boosting;
  if (K.brake && p.boosting) p.boosting = false;
  const want = p.boosting ? top * (pl.boost || (pl.ab ? 1.55 : 1.35)) : K.brake ? top * 0.3 : lerp(top * 0.35, top, p.thr);   // B: air brakes
  const dv = want - p.speed;
  p.speed += clamp(dv, -pl.acc * (K.brake ? 3.5 : 1.4) * dt, pl.acc * (p.boosting ? 1.8 : 1) * dt * Math.pow(ts, 0.5));
  p.speed -= G * V.f.y * 0.55 * dt;
  p.speed = clamp(p.speed, top * 0.3, top * Math.max(1.7, (pl.boost || 0) + 0.1));
  // move in small steps so fast planes cannot skip through thin things
  // space warp (rocket only): above the sky the rocket covers ground faster the higher it is and the
  // farther it is from anything, and slows right down near the Moon, planets and the station
  p.warp = p.type === 'rocket' ? spaceWarp(p) : 1;
  const dist = p.speed * p.warp * dt;
  const steps = Math.min(80, Math.max(1, Math.ceil(dist / (p.y > SPACE_START ? 150 : 4)))), h = dt / steps;
  const x0 = p.x, y0 = p.y, z0 = p.z;
  for (let i = 0; i < steps; i++) {
    p.x += V.f.x * p.speed * p.warp * h; p.y += V.f.y * p.speed * p.warp * h; p.z += V.f.z * p.speed * p.warp * h;
    if (p.safeT > 0) continue;
    const gnd = groundAt(p.x, p.z), w = waterAt(p.x, p.z);
    if (p.y < gnd + 1.2 && gnd >= w) { crash(p, 'ground'); return; }
    if (p.y < w + 0.8) { crash(p, 'water'); return; }
    if (solidHit(p.x, p.y, p.z, 1.6)) { crash(p, 'solid'); return; }
  }
  if (p.safeT > 0) {   // just reset: keep clear of the ground while blinking
    p.safeT -= dt;
    const f = floorAt(p.x, p.z); if (p.y < f + 8) p.y = f + 8;
  }
  p.vy = (p.y - y0) / dt;
  if (p.type === 'rocket' && p.y > 1200) spaceBump(p);
  if (mode === 'race' && !p.fin && state === 'race') checkGates(p, x0, y0, z0, p.x, p.y, p.z);
  checkPylons(p);
  // remember a safe spot for free flying resets
  if (p.y < SPACE_START && p.y - floorAt(p.x, p.z) > 35 && !solidHit(p.x, p.y, p.z, 30) && Math.max(Math.abs(p.x), Math.abs(p.z)) < BOUND - 50 && (!p.safeClock || time - p.safeClock > 0.5)) {
    p.safeClock = time; p.lastSafe.x = p.x; p.lastSafe.y = p.y; p.lastSafe.z = p.z;
  }
}
/* ---------- AI pilots ----------
   They fly the course spline itself, which threads every gate center and is carved clear
   of terrain and buildings, so they always finish. They bank into turns, tip on edge
   through red gates, wobble a little between gates, and sometimes clip a pylon. */
function stepAI(p, dt) {
  let v = p.pace;
  if (mode === 'race' && state === 'race' && player && !player.fin && p !== player) {
    const diff = p.s - progressOf(player);   // rubber band: keep the pack close to you
    v *= clamp(1 - diff / 5000, 0.94, 1.06);
  }
  p.speed = v;
  p.s += v * dt;
  const ng = p.fin ? 9e9 : gateS(p.next) - p.s, pg = p.next > 0 ? p.s - gateS(p.next - 1) : 9e9;
  const ease = smooth(15, 110, Math.min(Math.abs(ng), Math.abs(pg)));
  pathAt(p.s, PP);
  const lat = Math.sin(time * 0.37 + p.ph) * p.wob * ease, up = Math.sin(time * 0.53 + p.ph * 2) * 3 * ease;
  const nx = PP.x - PP.tz * lat, nz = PP.z + PP.tx * lat, ny = PP.y + up;
  // keep a little clear of the ground even with the wobble
  const fl = floorAt(nx, nz);
  p.x = nx; p.z = nz; p.y = Math.max(ny, fl + 6);
  // bank: into the turn, or on edge through knife-edge gates
  const curv = pathCurv(p.s);
  let tb = Math.atan(v * v * curv / G);
  tb = clamp(tb, -1.4, 1.4);
  const gNext = gates[p.next % G_()], gPrev = gates[(p.next - 1 + G_()) % G_()];
  const nearK = (!p.fin && gNext.type === 'K' && ng < Math.max(80, v * 0.9)) || (p.next > 0 && gPrev.type === 'K' && pg < 25);
  const nearL = (!p.fin && gNext.type !== 'K' && ng < Math.max(45, v * 0.45)) || (p.next > 0 && gPrev.type !== 'K' && pg < 20);
  if (nearK) tb = (Math.abs(tb) > 0.05 ? Math.sign(tb) : (p.ph > Math.PI ? 1 : -1)) * Math.PI / 2;
  else if (nearL) tb = 0;   // wings level through blue gates
  p.bank += clamp(tb - p.bank, -3.2 * dt, 3.2 * dt);
  p.bankDeg = p.bank * 180 / Math.PI;
  EU.set(Math.asin(clamp(PP.ty, -0.9, 0.9)), Math.atan2(-PP.tx, -PP.tz), -p.bank, 'YXZ'); p.q.setFromEuler(EU);
  basis(p);
  // gates for the computer pilots: passed when their distance along the course reaches the gate
  if (mode === 'race' && (state === 'race' || state === 'results') && !p.fin && p !== player) {
    while (p.s >= gateS(p.next) && !p.fin) {
      const g = gates[p.next % G_()];
      if (g.i !== 0 || p.next > 0) {
        const r = Math.random();
        if (r < 0.035) { addPenalty(p, 'pylon', 1, 'Hit a pylon', g); const py = g.pyl[Math.random() < 0.5 ? 0 : 1]; py.ax = g.rx * (py === g.pyl[0] ? -1 : 1); py.az = g.rz * (py === g.pyl[0] ? -1 : 1); py.bv = 3; }
        else if (r < 0.05) addPenalty(p, 'angle', 2, g.type === 'K' ? 'Not on edge' : 'Not level', g);
      }
      passGate(p, g, 'in');
    }
  }
  p.boosting = false;
}

/* ---------- free flying: coins, rings, ? boxes, items, unlocks, secrets ---------- */
const UNLOCKS = [
  { at: 40, id: 'tank', name: 'Quick Boost (boost refills faster)' },
  { at: 100, id: 'magnet', name: 'Coin Magnet (coins come to you from further away)' },
  { at: 175, id: 'chair', name: 'Jet Lawn Chair' },
  { at: 300, id: 'gold', name: 'Gold Paint' },
  { at: 500, id: 'sparkle', name: 'Sparkle Smoke' }
];
const ITEMS = [
  { id: 'turbo', name: 'Turbo', icon: '\u{1F680}', t: 5 },
  { id: 'magnet', name: 'Super Magnet', icon: '\u{1F9F2}', t: 10 },
  { id: 'shield', name: 'Star Shield', icon: '\u2B50', t: 10 },
  { id: 'show', name: 'Fireworks', icon: '\u{1F386}', t: 0 },
  { id: 'rainbow', name: 'Rainbow Smoke', icon: '\u{1F308}', t: 15 }
];
let heldItem = null, spinT = 0, spinTick = 0, coinsRide = 0, ringsRide = 0, rainbow = false;
const power = { id: null, t: 0 };
function grantItem() { spinT = 1; spinTick = 0; heldItem = ITEMS[Math.floor(Math.random() * ITEMS.length)]; sfx('box'); }
function useItem() {
  if (state !== 'race' || mode !== 'free' || !heldItem || spinT > 0) return;
  const it = heldItem; heldItem = null; sfx('use');
  if (it.id === 'show') { launchFireworks(10, player.x + player.fx * 200, player.y - 40, player.z + player.fz * 200, 160); toast('Fireworks!', 'Happy flying'); return; }
  power.id = it.id; power.t = it.t;
  if (it.id === 'rainbow') player.smoke = true;
  toast(it.name + '!', it.id === 'turbo' ? 'Endless boost for 5 seconds' : it.id === 'magnet' ? 'Coins fly to you' : it.id === 'shield' ? 'Crashes bounce right off' : 'Smoke in every color', 1.8);
}
function collectCoin(c) {
  c.alive = false; c.home = undefined; coinsRide++; bankCoins(1); sfx('coin');
  emit(sparkP, c.x, c.y, c.z, 0, 6, 0, 3, 4, 0.5, GOLD, 1);
}
function bankCoins(n) {
  const before = R().bank; R().bank += n; writeSave();
  for (const u of UNLOCKS) if (before < u.at && R().bank >= u.at) { toast('Unlocked: ' + u.name + '!', 'You banked ' + u.at + ' coins', 3.2); sfx('unlock'); }
}
function updateFree(dt) {
  const p = player;
  if (power.id) { power.t -= dt; if (power.t <= 0) { if (power.id === 'rainbow') p.smoke = false; power.id = null; } }
  if (spinT > 0) { spinT -= dt; spinTick -= dt; if (spinTick <= 0) { spinTick = 0.08; hudEl.item.textContent = ITEMS[Math.floor(Math.random() * ITEMS.length)].icon; hudCache.item = null; sfx('tick'); } if (spinT <= 0) { sfx('got'); hudCache.item = null; } }
  if (save.kart) {
    // every coin drifts toward you once you are close; the unlock and the item reach further
    const mag = power.id === 'magnet' ? 75 : R().bank >= 100 ? 32 : 20;
    // A coin inside the pull radius locks onto the plane: its offset from the plane shrinks to zero
    // over a quarter second, measured from where the plane is now, so even a jet can't outrun it.
    for (const c of coins) {
      if (!c.alive) continue;
      if (c.home === undefined) {
        const dx = c.x - p.x, dy = c.y - p.y, dz = c.z - p.z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < 9 * 9) { collectCoin(c); continue; }
        if (d2 < mag * mag) { c.home = 0; c.ox = dx; c.oy = dy; c.oz = dz; }
        continue;
      }
      c.home = Math.min(1, c.home + dt / 0.25);
      const k = 1 - c.home * c.home;   // eases in, then snaps home
      c.x = p.x + c.ox * k; c.y = p.y + c.oy * k; c.z = p.z + c.oz * k;
      if (c.home >= 1) collectCoin(c);
    }
    for (const r of rings) {
      if (!r.alive) { r.respawn -= dt; if (r.respawn <= 0) { r.alive = true; r.mesh.visible = true; } continue; }
      // counts if you cross the ring's plane anywhere inside it (with room to spare) or just fly close to its middle
      const side = (p.x - r.x) * r.nx + (p.z - r.z) * r.nz, dist = Math.hypot(p.x - r.x, p.y - r.y, p.z - r.z);
      if ((r.side && Math.sign(side) !== Math.sign(r.side) && dist < 15) || dist < 7) {
        r.alive = false; r.mesh.visible = false; r.respawn = 30; ringsRide++; coinsRide += 5; bankCoins(5); p.boostMeter = 100; sfx('ring');
        for (let k = 0; k < 24; k++) { const a = k / 24 * TAU; emit(sparkP, r.x + Math.cos(a) * 13 * r.nz, r.y + Math.sin(a) * 13, r.z - Math.cos(a) * 13 * r.nx, 0, 0, 0, 3, 2, 0.8, k % 2 ? '#ffffff' : '#ff9df0', 1); }
      }
      r.side = side;
    }
    for (const b of boxes) {
      if (!b.alive) { b.respawn -= dt; if (b.respawn <= 0) { b.alive = true; b.mesh.visible = true; } continue; }
      if (Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z) < 11) { b.alive = false; b.mesh.visible = false; b.respawn = 20; if (!heldItem && spinT <= 0) grantItem(); else sfx('box'); }
    }
  }
  // the map's secret: a hint when you get close, found when you reach it
  if (secret && !R().eggs[secret.id]) {
    const d = Math.hypot(p.x - secret.x, p.y - secret.y, p.z - secret.z), dh = Math.hypot(p.x - secret.x, p.z - secret.z);
    if (dh < 650 && !hints[secret.id]) { hints[secret.id] = 1; toast(secret.hint, secret.sub, 3.6); sfx('tick'); }
    const lowOK = !secret.low || p.y - groundAt(p.x, p.z) < secret.low;
    if ((secret.low ? dh : d) < secret.r && lowOK) { eggFound(secret.id); if (secret.onFind) secret.onFind(); }
  }
  freeTop = Math.max(freeTop, p.speed * (p.warp || 1) * MPH);
}
function eggFound(id) {
  if (R().eggs[id]) return;
  R().eggs[id] = 1; writeSave();
  toast('Secret found: ' + EGGS[id] + '!', eggCount() + ' of 5 secrets found', 3.6); sfx('egg');
  if (player) launchFireworks(8, player.x + player.fx * 150, player.y - 20, player.z + player.fz * 150, 120);
}
function konami() {
  rainbow = !rainbow;
  if (state === 'race' && player) player.smoke = true;
  eggFound('code');
  if (R().eggs.code) toast(rainbow ? 'Rainbow smoke on!' : 'Rainbow smoke off', 'Shift turns smoke on and off', 2.4);
}

/* ---------- smoke trails ---------- */
const RAINBOW = ['#ff4040', '#ff9a30', '#ffe14a', '#4cd964', '#3aa0ff', '#8a5cff'];
function emitSmoke(p, dt) {
  const on = p.smoke || (p.plane.smoke === 'rwb' && p.boosting);
  if (!on) { p.smokeAcc = 0; return; }
  p.smokeAcc += p.speed * dt;
  if (p.smokeAcc < 3) return;
  // one puff every 3 meters, filled in along the stretch flown this frame so fast planes leave a solid trail
  const n = Math.min(8, Math.floor(p.smokeAcc / 3)), em = p.mesh.userData.smoke, sc = p.mesh.scale.x;
  for (let k = 0; k < n; k++) {
    const back = p.smokeAcc - 3 - k * 3;   // meters behind the plane's current spot
    for (const e of em) {
      V.a.set(e[0] * sc, e[1] * sc, e[2] * sc).applyQuaternion(p.q);
      let c = e[3] || WHITE;
      const pick = p.smokeCol ? SMOKE_COLORS[p.smokeCol][1] : null;
      if (pick === 'rainbow' || rainbow || power.id === 'rainbow') c = RAINBOW[Math.floor(time * 4 + em.indexOf(e)) % RAINBOW.length];
      else if (pick === 'rwb') c = em.length > 1 ? (e[3] || WHITE) : [RED, WHITE, '#3a6fe0'][Math.floor(time * 5) % 3];
      else if (pick) c = pick;
      const x = p.x + V.a.x - p.fx * back, y = p.y + V.a.y - p.fy * back, z = p.z + V.a.z - p.fz * back;
      emit(smokeP, x, y, z, (Math.random() - 0.5) * 1.5, 1 + Math.random(), (Math.random() - 0.5) * 1.5, 2.2, 5.5, 5, c, 0.75);
      if (R().bank >= 500 && mode === 'free' && k === 0) emit(sparkP, x, y, z, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, 1.2, 0, 1, GOLD, 1);
    }
  }
  p.smokeAcc -= n * 3;
}

/* ---------- wingtip vapor trails ----------
   Thin white trails stream off the wingtips when you pull a hard, fast turn, and always at
   high altitude, like real jets. Player only, to keep the particle budget for smoke. */
function emitContrails(p, dt) {
  const ud = p.mesh && p.mesh.userData; if (!ud || !ud.tips || p.auto) return;
  const f = V.a.set(p.fx, p.fy, p.fz);
  const rate = p.prevF ? Math.acos(clamp(f.dot(p.prevF), -1, 1)) / Math.max(dt, 1e-3) : 0;
  p.prevF = (p.prevF || new THREE.Vector3()).copy(f);
  const top = planeTop(p.plane), hard = rate > 0.4 && p.speed > top * 0.6, high = p.y > 1400 && p.y < SPACE_START;
  if (!hard && !high) { p.tipAcc = 0; return; }
  p.tipAcc = (p.tipAcc || 0) + p.speed * dt;
  if (p.tipAcc < 3) return;
  p.tipAcc = 0;
  const sc = p.mesh.scale.x;
  for (const t of ud.tips) {
    V.b.set(t[0] * sc, t[1] * sc, t[2] * sc).applyQuaternion(p.q);
    emit(smokeP, p.x + V.b.x, p.y + V.b.y, p.z + V.b.z, 0, 0, 0, 0.7, 1.6, high ? 3 : 1.3, '#ffffff', high ? 0.7 : 0.5);
  }
}

/* ---------- start, update ---------- */
function startRace() {
  initAudio(); endRide();
  if (!planeUnlocked(PLANES[planeIdx])) selectPlane(0);
  $('menu').hidden = true; $('results').hidden = true; $('records').hidden = true; $('pens').innerHTML = '';
  document.body.dataset.mode = mode;
  state = mode === 'free' ? 'race' : 'countdown'; document.body.dataset.state = 'fly';
  ctlUsed.keys = false; ctlUsed.touch = false;
  resetRace();
  viewMode = 0; $('view').textContent = 'View: ' + VIEWS[viewMode];
  snapCamera();
  layoutHud();
  hook('start');
  if (mode === 'free') {
    showBig('FREE FLYING', 1.4); beep(660, .2); riding = true; freeTop = 0;
    setTimeout(() => { if (state === 'race' && mode === 'free') toast(save.kart ? 'Grab coins, rings and ? boxes' : 'The sky is yours', 'A secret is hidden somewhere on this map'); }, 1500);
  } else { cd = 3; showBig('3'); beep(440, .18); }
  // phones only: a tablet held upright is already wide enough to fly comfortably
  if (touchMode() && innerHeight > innerWidth && innerWidth < 600 && !sidewaysTipShown && (sidewaysTipShown = true)) setTimeout(() => toast('Turn your phone sideways', 'for a wider view of the sky'), mode === 'free' ? 4600 : 3600);
}
function update(dt) {
  time += dt;
  if (state === 'countdown') {
    const before = Math.ceil(cd); cd -= dt;
    if (cd <= 0) { state = 'race'; showBig('GO!', 0.9); tone(880, .35, 'square', .06); raceTime = 0; }
    else if (Math.ceil(cd) !== before) { showBig(String(Math.ceil(cd))); beep(440, .18); }
  }
  if (state === 'race' || state === 'results') raceTime += dt;
  for (const p of pilots) {
    p.prevX = p.x; p.prevY = p.y; p.prevZ = p.z;
    if (state === 'countdown') continue;            // everyone holds position on the grid
    if (p.auto) stepAI(p, dt);
    else if (state === 'race') stepPlayer(p, dt);
    if (!finite(p.x + p.y + p.z + p.q.x + p.q.w + p.speed)) {   // safety net: never let a bad number freeze the game
      nanCount++; console.warn('NaN recovered for', p.name);
      p.q.set(0, 0, 0, 1); placeOnPath(p, p.next > 0 ? gateS(p.next - 1) + 40 : 0, 0, 6); p.speed = aiPace();
    }
    emitSmoke(p, dt);
    if (state !== 'menu') { checkSonic(p); emitContrails(p, dt); if (p === player) styleTricks(p, dt); }
  }
  if (state === 'race' && mode === 'free') updateFree(dt);
  hook('update', dt);
  if (finishT > 0) { finishT -= dt; if (finishT <= 0 && state === 'race') showResults(); }
  if (state === 'race' && mode === 'free' && riding && time % 5 < dt) saveFree();
  // music of the engines and a little crowd roar as you fly past the grandstand
  const p = player;
  if (p) {
    const top = planeTop(p.plane);
    engineSound(state !== 'menu' && !muted, p, top, dt);
    flybySound(state !== 'menu' && !muted && mode === 'race', dt);
    if (state === 'race' && Math.hypot(p.x - standPos.x, p.z - standPos.z) < 160 && (!p.cheerT || time - p.cheerT > 8)) { p.cheerT = time; sfx('cheer'); crowd.cheer = Math.max(crowd.cheer, 0.6); }
  }
  animateGates(dt, mode === 'race' && p && !p.fin && state !== 'menu' ? gates[p.next % G_()] : null);
  updateLife(dt); updateFireworks(dt); updateParticles(dt); updateCrowd(dt); updateSpace(dt);
  if (bigT > 0) { bigT -= dt; if (bigT <= 0) $('big').hidden = true; }
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').hidden = true; }
}

/* ---------- camera ---------- */
const cin = { t: 0, x: 0, y: 0, z: 0 };
const camUp = new THREE.Vector3(0, 1, 0);
function snapCamera() { cin.t = 0; camPrev = null; if (player) { basis(player); camera.position.set(player.x - V.f.x * 22, player.y + 6, player.z - V.f.z * 22); } }
let camPrev = null;
function updateCamera(dt) {
  const p = player; if (!p) return;
  basis(p);
  // move the camera with the plane first, so the smoothing below only handles turns, not raw speed
  if (camPrev && viewMode === 0) { const jump = Math.hypot(p.x - camPrev.x, p.y - camPrev.y, p.z - camPrev.z); if (jump < 5000) camera.position.add(V.b.set(p.x - camPrev.x, p.y - camPrev.y, p.z - camPrev.z)); }
  camPrev = camPrev || {}; camPrev.x = p.x; camPrev.y = p.y; camPrev.z = p.z;
  // in space the camera sees much further (and does not need to see as close)
  const nf = spaceT > 0.001 ? [2, 600000] : [0.5, 14000];
  if (camera.near !== nf[0] || camera.far !== nf[1]) { camera.near = nf[0]; camera.far = nf[1]; camera.updateProjectionMatrix(); }
  const top = planeTop(p.plane), sp = clamp(p.speed / top, 0, 1.7);
  let fov = 66 + (p.boosting ? 8 : 0) + Math.max(0, sp - 0.8) * 6;
  const sc = p.mesh ? p.mesh.scale.x : 1;
  if (viewMode === 0) {
    const D = (16 + sp * 6 + (p.type === 'jet' ? 4 : 0)) * (hudFree.active ? 0.85 : 1);   // a little closer on a phone's smaller screen
    V.a.set(p.x - V.f.x * D + V.u.x * 2, p.y - V.f.y * D + 5 + V.u.y * 1.5, p.z - V.f.z * D + V.u.z * 2);
    const fl = floorAt(V.a.x, V.a.z) + 2; if (V.a.y < fl) V.a.y = fl;
    camera.position.lerp(V.a, 1 - Math.exp(-dt * 9));
    camUp.lerp(V.b.set(V.u.x * 0.35, 0.65 + V.u.y * 0.35, V.u.z * 0.35).normalize(), 1 - Math.exp(-dt * 5));
    camera.up.copy(camUp);
    camera.lookAt(p.x + V.f.x * 30, p.y + V.f.y * 30 + 1.5, p.z + V.f.z * 30);
  } else if (viewMode === 1 || viewMode === 2) {
    const off = viewMode === 1 ? { x: 0, y: (p.type === 'chair' ? 1.3 : p.type === 'car' ? 0.75 : 0.85), z: p.type === 'chair' ? 0.2 : -0.3 } : { x: p.type === 'chair' ? 1.3 : p.type === 'jet' ? 5 : p.type === 'rocket' ? 3.2 : p.type === 'car' ? 1.6 : 4.4, y: 0.4, z: 0.4 };
    V.a.set(off.x * sc, off.y * sc, off.z * sc).applyQuaternion(p.q);
    camera.position.set(p.x + V.a.x, p.y + V.a.y, p.z + V.a.z);
    camera.quaternion.copy(p.q);
    camera.up.set(0, 1, 0);
  } else {
    // cinematic: a camera parked ahead of the plane that watches it fly past
    const d = Math.hypot(cin.x - p.x, cin.y - p.y, cin.z - p.z);
    const behind = (cin.x - p.x) * V.f.x + (cin.z - p.z) * V.f.z < -60;
    if (cin.t <= 0 || d > 420 || (behind && d > 120)) {
      const ahead = clamp(p.speed * (p.warp || 1) * 3.2, 120, 380), side = (Math.random() < 0.5 ? -1 : 1) * (30 + Math.random() * 50);
      cin.x = p.x + V.f.x * ahead + V.r.x * side; cin.z = p.z + V.f.z * ahead + V.r.z * side;
      cin.y = Math.max(p.y + V.f.y * ahead + (Math.random() * 30 - 8), floorAt(cin.x, cin.z) + 6);
      cin.t = 1;
    }
    camera.position.set(cin.x, cin.y, cin.z);
    camera.up.set(0, 1, 0); camera.lookAt(p.x, p.y, p.z);
    fov = clamp(30 + d * 0.06, 30, 66);
  }
  // hold Tab: look back over your tail (great for seeing who is chasing you)
  if (K.back && state !== 'menu') {
    camera.position.set(p.x + V.f.x * 14 + V.u.x * 4, p.y + V.f.y * 14 + 4, p.z + V.f.z * 14 + V.u.z * 4);
    camera.up.set(0, 1, 0); camera.lookAt(p.x - V.f.x * 60, p.y - V.f.y * 60, p.z - V.f.z * 60); camPrev = null; fov = 70;
  }
  if (K.zoom && state !== 'menu') fov = Math.min(fov, 30);   // hold Z: zoom in
  // light shake at high speed (not in cinematic)
  if (viewMode !== 3 && state === 'race') {
    camShake = Math.max(0, camShake - dt * 2.2);
    const amp = (smooth(0.6, 1.1, sp) * 0.18 + (p.boosting ? 0.12 : 0)) * (1 - spaceT) + camShake * 1.4;
    if (amp > 0) camera.position.add(V.a.set((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp));
  }
  // fov eases toward its goal; cameraFov() turns it into the right value for this screen layout
  if (Math.abs(camFovGoal - fov) > 0.05) camFovGoal += (fov - camFovGoal) * Math.min(1, dt * 4);
  const cf = cameraFov(camFovGoal);
  if (Math.abs(camera.fov - cf) > 0.02) { camera.fov = cf; camera.updateProjectionMatrix(); }
}

/* ---------- draw ---------- */
const _proj = new THREE.Vector3();
function draw(dt) {
  for (const b of pilots) {
    if (!b.mesh) continue;
    b.mesh.position.set(b.x, b.y, b.z); b.mesh.quaternion.copy(b.q);
    b.mesh.visible = !(b.safeT > 0 && Math.floor(time * 10) % 2 === 0) && !(b === player && viewMode === 1);
    const ud = b.mesh.userData;
    if (ud.prop) ud.prop.rotation.z += dt * (40 + b.speed * 0.6);
    for (const f of ud.flames) {
      if (ud.rocket) { f.visible = true; const L = b.boosting ? 1.7 + Math.random() * 0.6 : 0.6 + b.thr * 0.6 + Math.random() * 0.15; f.scale.set(b.boosting ? 1.3 : 1, b.boosting ? 1.3 : 1, L); }
      else { f.visible = b.boosting || (b.auto && b.plane.kind === 'jet'); f.scale.set(1, 1, b.boosting ? 1 + Math.random() * 0.4 : 0.5); }
    }
    animateVapor(b, dt);
    if (ud.hoverMat) ud.hoverMat.opacity = 0.6 + 0.3 * Math.sin(time * 9) + (b.boosting ? 0.1 : 0);   // hover pads pulse
    if (ud.balloons) ud.balloons.forEach((bb, i) => { bb.position.y = 2.6 + (i % 2) * 0.3 + Math.sin(time * 3 + i) * 0.12; });
    const fl = floorAt(b.x, b.z), alt = b.y - fl;
    b.shadow.visible = alt < 160; b.shadow.position.set(b.x, fl + 0.4, b.z);
    const s = (b.type === 'bi' ? 4.6 : b.type === 'jet' ? 6 : b.type === 'ww2' ? 5.5 : b.type === 'rocket' ? 3.6 : b.type === 'car' ? 3.4 : 4.2) * (1 - clamp(alt / 220, 0, 0.7));
    b.shadow.scale.set(s, 1, s);
  }
  updateCamera(dt);
  declutterLabels();
  drawCollectibles();
  guideHud();
  hook('draw', dt);
  renderer.render(scene, camera);
}
/* name tags over the computer pilots: small and fixed size on screen, hidden when the plane is very
   close (you can see who it is) or far away, and when two would overlap only the nearer one shows */
const _lab = [];
function declutterLabels() {
  _lab.length = 0;
  for (const b of pilots) {
    if (!b.label) continue;
    b.label.position.set(b.x, b.y + 4.5 * (b.mesh ? b.mesh.scale.x : 1), b.z);
    const d = Math.hypot(b.x - camera.position.x, b.y - camera.position.y, b.z - camera.position.z);
    b.label.visible = false;
    if (d < 45 || d > 850 || state === 'menu') continue;
    _proj.copy(b.label.position).project(camera);
    if (_proj.z > 1 || Math.abs(_proj.x) > 1.1 || Math.abs(_proj.y) > 1.1) continue;
    _lab.push({ b, d, x: (_proj.x + 1) * vw / 2, y: (1 - _proj.y) * vh / 2 });
  }
  _lab.sort((a, c) => a.d - c.d);
  const placed = [], w = vh * 0.0425 * 4 * 0.5 * 0.8, h = vh * 0.0425 * 0.5 * 0.9;   // half the tag's width and height in pixels
  for (const L of _lab) {
    if (placed.some(q => Math.abs(q.x - L.x) < w * 2 && Math.abs(q.y - L.y) < h * 2)) continue;
    placed.push(L); L.b.label.visible = true;
    L.b.label.material.opacity = clamp((L.d - 45) / 15, 0, 1);
  }
}
// arrow toward the next gate (when it is off screen) and the gate-type chip
function guideHud() {
  const show = state !== 'menu' && mode === 'race' && player && !player.fin;
  const gd = $('guide'), chip = $('gchip');
  if (gd.hidden === show) gd.hidden = !show;
  if (chip.hidden === show) chip.hidden = !show;
  if (!show) return;
  const g = gates[player.next % G_()];
  _proj.set(g.x, g.y, g.z).project(camera);
  const behind = _proj.z > 1;
  let x = _proj.x, y = _proj.y;
  const onScreen = !behind && Math.abs(x) < 0.85 && Math.abs(y) < 0.8;
  if (behind) { x = -x; y = -y; }
  const ang = Math.atan2(x, y), ga = $('garrow');
  ga.style.opacity = onScreen ? '0' : '1';
  ga.style.transform = 'rotate(' + ang.toFixed(3) + 'rad) translateY(' + (-Math.min(vw, hudFree.active ? hudFree.bottom - hudFree.top : vh) * 0.14).toFixed(0) + 'px)';
  const dist = Math.hypot(g.x - player.x, g.y - player.y, g.z - player.z);
  const kn = g.type === 'K';
  setText($('gtype'), 'gtype', (g.type === 'S' ? (player.next === 0 ? 'Start gate' : player.next >= LAPS * G_() ? 'Finish gate' : 'Lap gate') : kn ? 'Knife edge' : 'Level') + ' ' + ((player.next % G_()) + 1) + '/' + G_());
  setText($('gdist'), 'gdist', Math.round(dist * FT / 10) * 10 + ' ft');
  const cls = (kn ? 'kn' : 'lvl') + (angleOK(player, g) ? ' ok' : '');
  if (chip.className !== cls) chip.className = cls;
  $('bank').style.transform = 'rotate(' + (player.bankDeg || 0).toFixed(0) + 'deg)';
}

/* ---------- pause when the game loses keyboard focus ----------
   If another window or the page around the game (for example an app showing it in a
   preview) takes the keyboard, key presses stop reaching the game. Instead of the plane
   flying on with dead controls, the game pauses and says so. A click, tap or key resumes. */
let paused = false;
const flying = () => state === 'race' || state === 'countdown';
function pauseGame(manual) {
  if (paused || !flying() || testPilot) return;
  paused = true; releaseAll(); $('pause').hidden = false;
  $('pauseMsg').textContent = manual ? 'Take a break. Press P, click, tap or press any key to keep flying.' : 'The game stopped hearing the keyboard, so it paused to keep you from crashing. Click or tap anywhere, or press any key, to keep flying.';
  if (AC && AC.state === 'running') AC.suspend().catch(() => {});
}
function resumeGame() {
  if (!paused) return;
  paused = false; $('pause').hidden = true; releaseAll(); last = performance.now();
  try { window.focus(); } catch (_) {}
  if (AC && AC.state === 'suspended') AC.resume().catch(() => {});
}
addEventListener('blur', () => { if (!touchMode()) pauseGame(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });
addEventListener('pointerdown', () => { if (paused) resumeGame(); }, true);
addEventListener('keydown', e => { if (paused && e.code !== 'Escape') { resumeGame(); if (e.code === 'KeyP') e.stopImmediatePropagation(); } }, true);
$('resume').addEventListener('click', resumeGame);
$('pauseMenu').addEventListener('click', () => { resumeGame(); showMenu(); });

/* ---------- loop ---------- */
let last = performance.now(), loopOn = true, focusCheck = 0;
function frame(now) {
  const dt = Math.min(0.033, Math.max(0, (now - last) / 1000)); last = now;
  // some embedded views take focus without a blur event; check now and then
  if ((focusCheck += dt) > 0.5) { focusCheck = 0; if (!touchMode() && flying() && !document.hasFocus()) pauseGame(); }
  if (loopOn && !paused) { update(dt); draw(dt); updateHud(); watchFrameRate(now); }
  requestAnimationFrame(frame);
}
// High graphics but the device can't keep up (under ~30 frames a second for 10 seconds of flying): switch to Low once
const fps = { t0: 0, n: 0, slow: 0 };
function watchFrameRate(now) {
  if (!gfxHigh() || !flying() || testPilot) { fps.t0 = 0; return; }
  if (!fps.t0) { fps.t0 = now; fps.n = 0; return; }
  fps.n++;
  if (now - fps.t0 < 5000) return;
  const rate = fps.n * 1000 / (now - fps.t0); fps.t0 = now; fps.n = 0;
  fps.slow = rate < 30 ? fps.slow + 1 : 0;
  if (fps.slow >= 2) { setGfx('low', true); toast('Switched to Low graphics', 'so the game runs smoother. You can change it in the menu.', 3.5); }
}
// startup
setCtl(save.ctl);
markGfx();
document.body.dataset.kart = save.kart ? '1' : '0';
document.querySelectorAll('.kt').forEach(b => b.setAttribute('aria-checked', String((b.dataset.kart === '1') === save.kart)));
fillRiders();
{ const i = PLANES.findIndex(p => p.id === save.plane); planeIdx = i >= 0 && planeUnlocked(PLANES[i]) ? i : 0; }
/* Launch Pad (https://dirtmxflight.github.io/) links here with ?map=<id> ("Beat the leader"). A known id opens on
   that map without changing the saved favorite; anything else is ignored. A challenge link (#ch=) still wins,
   because it selects its own map after start-up. */
function startMapIdx() {
  let id = null;
  try { id = new URLSearchParams(location.search).get('map'); } catch (_) { id = null; }
  const linked = typeof id === 'string' ? MAPS.findIndex(m => m.id === id) : -1;
  return linked >= 0 ? linked : Math.max(0, MAPS.findIndex(m => m.id === save.map));
}
// "More games" goes to Launch Pad in the same tab on the web copy; the offline file and the artifact open it in a new tab
function moreGamesLink() {
  const a = $('moreGames'); if (!a) return;
  if (location.protocol !== 'https:' || location.hostname !== 'dirtmxflight.github.io') { a.target = '_blank'; a.rel = 'noopener'; }
}
$('ver').textContent = 'Version ' + GAME_VERSION.slice(1);
$('whatsnew').innerHTML = CHANGELOG.map(([v, t]) => '<li><b>' + v + '</b> ' + t + '</li>').join('');
$('verBtn').addEventListener('click', e => { const w = $('whatsnew'); w.hidden = !w.hidden; e.currentTarget.textContent = w.hidden ? "What's new" : 'Hide'; });
document.title = 'Sky Spangled ' + GAME_VERSION;
document.body.dataset.state = 'menu';
setMode('race');
setSpeed(save.speed);
applyGfx();
buildSpace();
loadMap(startMapIdx());   // ?map=<id> from a Launch Pad link, otherwise the map you flew last
moreGamesLink();
buildMenu();
buildPlanes();
setupMenuScene();
updateProgress(); updateTrackRec();
// redraw text textures once the embedded fonts are ready
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (state === 'menu') { loadMap(mapIdx); setupMenuScene(); } });
requestAnimationFrame(frame);
