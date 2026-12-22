"use strict";
/* =====================================================================
   Sky Spangled
   Part 1: helpers, version and save data, planes, the four maps (race
   course control points, terrain shape and colors), the race path,
   terrain heightfield and collision against solid objects.

   World units are meters. x is east, z is south, y is up.
   ===================================================================== */
const $ = id => document.getElementById(id);
const cv = $('game');
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const wrapPi = a => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const finite = v => typeof v === 'number' && isFinite(v);

/* ---------- version ----------
   Bump GAME_VERSION and add a CHANGELOG entry with every change.
   SAVE_SCHEMA only goes up when the saved-data layout changes (add a step to migrateSave). */
const GAME_VERSION = 'v20';
const CHANGELOG = [
  ['v20', 'New: a big More games button next to Start race, so you can hop back to the arcade any time.'],
  ['v19', 'New: your name works in Operation Bot Nap too, our new spy laser-tag game. Find it on More games.'],
  ['v18', 'New: a big Play now button at the top of My pilot, so you can jump straight into a race right after you pick your name.'],
  ['v17', 'New: a More games link at the bottom of the menu opens Launch Pad, where all our games live. And Beat the leader on Launch Pad now opens Sky Spangled right on that map.'],
  ['v16', 'Behind the scenes: Sky Spangled and Dust Devil MX now share the same online engine for pilot names, boards and leaderboards, so improvements to one game\'s online features reach both. Everything works the same as before, and your pilot, records and boards carry right over.'],
  ['v15', 'Sky Spangled and Dust Devil MX are teammates now! If you already have a rider name from Dust Devil MX on this phone or computer, it shows up here ready to fly, with no code to type. Pairing a new device works from either game. And deleting your pilot now clears your times in both games.'],
  ['v14', 'Everyone can race now! There is a public Everyone leaderboard for all players, and special boards (like your family board) still work with their own code. Pick your pilot name the first time you play, using the word pickers or Shuffle. That one name goes on every board you join and moves with you to any device. Brothers and sisters can each have their own pilot on a shared device. Hover over any button (or press and hold on a touch screen) for a tip.'],
  ['v13', 'Sky Spangled is online at dirtmxflight.github.io/sky-spangled. Share game and Challenge a friend now send that address from every copy, so friends always land on the version with leaderboards.'],
  ['v12', 'A real phone layout. The race stats, map and buttons now sit in one slim strip at the top, the thumb controls are smaller and see-through, and the camera keeps your plane in the open sky between them instead of behind the gauges. Held upright, the view is wider so you can see the turns coming. Penalty pop-ups, tips, the countdown and the gate arrow all show in open sky, never on top of a button.'],
  ['v11', 'Tablet check-up: tested on iPad, iPad mini, iPad Pro and Android tablet screen sizes in both directions. Touch controls turn on by themselves, and the "turn your phone sideways" tip no longer shows on a tablet held upright.'],
  ['v10', 'Online! Claim a pilot name made from fun words and race on your family leaderboard, with separate Keyboard and Touch boards for every map and speed. After a race, tap Challenge a friend to text them a link: they race a see-through ghost of your exact run. Share the game from the menu. Move your pilot to a new phone or Chromebook with a pairing code or your recovery code. Nothing personal is stored: no real names, no chat, no locations. The game still works fully offline.'],
  ['v9', 'Alien fans! Little green aliens in flying saucers float along every course, waving flags and GO EARTHLING signs, and cheer when you zoom past. Fun surprises pop up while you fly: flying pigs, Santa and his reindeer, an alien mothership, a giant rubber duck, a leaping whale, a cow getting beamed up, the Pinecrest Lake monster, and golden coin balloons in free flying. Fly close for Close encounter points.'],
  ['v8', 'More controls and more to do. Q / E barrel rolls, L loops, B air brakes, C changes smoke color, H honks a horn (every plane has its own), X launches a fireworks show, hold Tab to look behind you, hold Z to zoom, P pauses. Tricks score points in free flying, with combos for chaining them, and your best is saved in Records. LOOP and HORN buttons on touch screens. The controls list in the menu is easier to read.'],
  ['v7', 'Better graphics. New High setting: real-time sun shadows, shiny paint, sparkling water that catches the sun and stronger sunlight. On every setting: a glowing sun in the sky, puffier shaded clouds that drift, terrain shading that shows off the hills and canyons, and wingtip vapor trails in hard turns and up high. The game switches itself to Low if your computer can\'t keep up.'],
  ['v6', 'Flying cars! Fly the new Sky Cruiser, a retro flying car with tail fins and glowing hover wheels, and watch flying car traffic cruise the skies over every map.'],
  ['v5', 'The Liberty Rocket can fly to space: climb high and the sky turns black, the stars come out and the round Earth shows below. Visit the space station, satellites, the Moon (with a flag and lander), Mars, Jupiter, Saturn and the Sun. Every plane makes a sonic boom with a vapor cone when it passes the speed of sound, and the HUD shows your Mach number. Coins, rings and ? boxes are a little harder to grab again.'],
  ['v4', 'New plane: the Liberty Rocket, a red, white and blue rocket ship with the biggest boost in the sky. Its rocket flame is always lit and roars when you boost.'],
  ['v3', 'Fix: coins pulled in by the magnet no longer get stuck trailing behind the plane. They now zip straight to you and count right away, even at jet speed.'],
  ['v2', 'Flight-sim controls by default: up arrow (or pushing the joystick up) dives, down climbs. Tick the box in the menu for arcade style. Realistic engine sounds for every plane: they labor in a climb, rev up and scream in a dive, spool up and down on the jets, and computer planes roar past. Pilot name tags stay small and never pile up on the screen. Coins, rings and ? boxes are much easier to grab and come in lines, circles and clusters, not just arcs. The game pauses itself if it stops hearing the keyboard, instead of leaving you with dead controls.'],
  ['v1', 'First flight. Air race through pylon gates on 4 maps (Sunset Canyon, Star Harbor, Heartland Farms, Pinecrest Lake) against 5 computer pilots, with live penalties. Free flying with coins, rings, ? box items, coin unlocks and 5 hidden secrets. 6 planes including the Jet Lawn Chair. Pilot names and records, Regular, Fast and Mega Fast speeds, keyboard and touch controls.']
];
const SAVE_SCHEMA = 2;
const SAVE_KEY = 'skyspangled.v1';
/* hooks: later code (the online layer) can listen for game events without the core game knowing about it */
const hooks = {};
function hook(name, ...args) { const f = hooks[name]; if (!f) return; try { f(...args); } catch (e) { console.error('hook ' + name, e); } }
/* which controls actually flew this race: any flight key makes it a Keyboard run, the joystick alone a Touch run */
const ctlUsed = { keys: false, touch: false };   // separate from Dust Devil MX ('dustdevilmx.v1') so the games never share saves

/* speed settings: race multiplies each plane's tuned race speed, free multiplies it for free flying */
const SPEEDS = {
  regular: { name: 'Regular', race: 1, free: 1.3 },
  fast: { name: 'Fast', race: 1.4, free: 2.6 },
  mega: { name: 'Mega Fast', race: 1.9, free: 4.0 }
};
const MPH = 2.23694;   // meters per second to miles per hour
const FT = 3.28084;    // meters to feet
const G = 9.8;

/* ---------- save data ----------
   localStorage works for a file opened straight from a Chromebook's
   Downloads folder; every access is wrapped so a blocked store never
   breaks the game. */
const newPilot = () => ({ bank: 0, eggs: {}, rec: {} });
function migrateSave(s) {
  // schema 0 -> 1: nothing older exists yet; this is where future layout changes get upgraded
  if (!s.riders || typeof s.riders !== 'object') s.riders = {};
  for (const n in s.riders) {
    const r = s.riders[n];
    if (!r || typeof r !== 'object') { s.riders[n] = newPilot(); continue; }
    if (!finite(r.bank)) r.bank = 0;
    if (!r.eggs || typeof r.eggs !== 'object') r.eggs = {};
    if (!r.rec || typeof r.rec !== 'object') r.rec = {};
  }
  if (!Object.keys(s.riders).length) s.riders['Pilot 1'] = newPilot();
  if (!s.riders[s.cur]) s.cur = Object.keys(s.riders)[0];
  if (typeof s.kart !== 'boolean') s.kart = true;
  // schema 1 -> 2: 'invert' (an opt-in flight-sim switch) becomes 'arcade' (an opt-in arcade switch); everyone starts on flight-sim
  if ((s.v || 0) < 2) { delete s.invert; s.arcade = false; }
  if (typeof s.arcade !== 'boolean') s.arcade = false;
  if (!SPEEDS[s.speed]) s.speed = 'regular';
  s.v = SAVE_SCHEMA;
  return s;
}
const save = (() => {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') || {}; } catch (_) { s = {}; }
  if (typeof s !== 'object' || Array.isArray(s)) s = {};
  return migrateSave(s);
})();
function writeSave() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (_) {} }
const SPD = () => SPEEDS[save.speed];
const raceKey = () => save.speed === 'regular' ? 'race' : 'race:' + save.speed;
const R = () => save.riders[save.cur];
function recFor(mapId, m) {
  const r = R(); r.rec = r.rec || {};
  const t = r.rec[mapId] = r.rec[mapId] || {};
  return t[m] = t[m] || {};
}

/* ---------- random numbers and noise ---------- */
function rng(seed) {   // mulberry32: small, fast, repeatable
  let a = seed >>> 0;
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function hash2(i, j, seed) {
  let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function vnoise(x, z, seed) {   // value noise in -1..1
  const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(i, j, seed), b = hash2(i + 1, j, seed), c = hash2(i, j + 1, seed), d = hash2(i + 1, j + 1, seed);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
function fbm(x, z, seed, oct = 4) {
  let s = 0, a = 1, f = 1, n = 0;
  for (let o = 0; o < oct; o++) { s += a * vnoise(x * f, z * f, seed + o * 17); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
function ridge(x, z, seed, oct = 4) {   // sharp mountain ridges, 0..1
  let s = 0, a = 1, f = 1, n = 0;
  for (let o = 0; o < oct; o++) { const r = 1 - Math.abs(vnoise(x * f, z * f, seed + o * 31)); s += a * r * r; n += a; a *= 0.5; f *= 2.1; }
  return s / n;
}

/* ---------- planes ----------
   st: menu stat bars (1-5). top: race top speed at Regular (m/s). acc: throttle response (m/s^2).
   turn: banked turn rate (rad/s at full bank). pitch/roll/yaw: control rates (rad/s).
   kind: engine sound and smoke source. ab: afterburner boost. lock: coins needed to unlock. */
const PLANES = [
  { id: 'racer', name: 'Star Racer', desc: 'Nimble single-seat race plane. The best all-rounder.', st: { spd: 4, acc: 4, turn: 4, agi: 5 }, top: 112, acc: 40, turn: 0.64, pitch: 1.25, roll: 3.4, yaw: 0.5, kind: 'prop' },
  { id: 'bi', name: 'Barnstormer', desc: 'Classic biplane. Slow, but it turns the tightest.', st: { spd: 2, acc: 3, turn: 5, agi: 4 }, top: 88, acc: 30, turn: 0.88, pitch: 1.45, roll: 2.9, yaw: 0.6, kind: 'prop' },
  { id: 'ww2', name: 'Ironwing 44', desc: 'WWII-style propeller fighter. Fast and steady.', st: { spd: 4, acc: 3, turn: 3, agi: 3 }, top: 120, acc: 31, turn: 0.56, pitch: 1.05, roll: 2.6, yaw: 0.45, kind: 'prop' },
  { id: 'jet', name: 'Stratoblade', desc: 'Modern fighter jet. Fastest top speed and an afterburner, but wide turns.', st: { spd: 5, acc: 4, turn: 2, agi: 3 }, top: 134, acc: 46, turn: 0.4, pitch: 0.95, roll: 3.0, yaw: 0.35, kind: 'jet', ab: true },
  { id: 'stunt', name: 'Star Spangler', desc: 'Air show stunt jet. Its smoke comes out red, white and blue.', st: { spd: 4, acc: 4, turn: 3, agi: 4 }, top: 124, acc: 40, turn: 0.58, pitch: 1.15, roll: 3.7, yaw: 0.45, kind: 'jet', smoke: 'rwb' },
  // boost: how hard Space pushes past top speed (others: 1.35, jet afterburner 1.55). drain/refill: boost meter rates (others 24/7).
  { id: 'rocket', name: 'Liberty Rocket', desc: 'A retro rocket ship. The biggest boost in the sky, and the boost meter refills fast.', st: { spd: 4, acc: 5, turn: 3, agi: 4 }, top: 126, acc: 60, turn: 0.55, pitch: 1.15, roll: 3.4, yaw: 0.45, kind: 'jet', boost: 1.85, drain: 20, refill: 12 },
  { id: 'car', name: 'Sky Cruiser', desc: 'A flying car from the future: tail fins, a bubble roof and glowing hover wheels.', st: { spd: 3, acc: 4, turn: 4, agi: 4 }, top: 108, acc: 44, turn: 0.68, pitch: 1.2, roll: 3.2, yaw: 0.6, kind: 'jet' },
  { id: 'chair', name: 'Jet Lawn Chair', desc: 'A lawn chair with two jet engines bolted on. Unlock with coins.', st: { spd: 3, acc: 5, turn: 5, agi: 5 }, top: 104, acc: 56, turn: 0.82, pitch: 1.4, roll: 4.0, yaw: 0.7, kind: 'jet', lock: 175 }
];
const planeUnlocked = p => !p.lock || R().bank >= p.lock;

/* ---------- maps ----------
   course: closed loop of control points [x, z, altitude, type]. A gate stands at every point.
   type: 'S' start/finish, 'L' level gate (blue), 'K' knife-edge gate (red), 'W' waypoint (no gate).
   Points with no type: the 4 sharpest turns become 'K', the rest 'L' (see gateTypes).
   raw(x, z): natural terrain height. cut: how terrain is carved around the race path so the route
   is always clear: max height = floor(alt) + max(0, d - flat) * slope, d = distance from the path.
   color(x, z, h): ground color for a triangle. water(x, z): water level there.
   stand: grandstand spot (meters along the path from the start, side, distance, ground height). */
const HS = 3200;        // terrain half size: the ground runs from -HS to HS
const BOUND = 2650;     // flying boundary: planes are steered back inside this
const LAKE = { x: 0, z: -100, r: 850 };
const HARBOR = { chX: 920, chW: 250, isl: { x: 1500, z: 1120, r: 280 } };
const harborCoast = x => 240 + 60 * Math.sin(x / 400) + 30 * Math.sin(x / 150 + 1);
const lakeGorgeX = z => z < 1100 ? (z - 750) * 0.12 : 42 + (z - 1100) * 0.55;

const MAPS = [
  {
    id: 'canyon', name: 'Sunset Canyon', desc: 'Race low between red-rock walls with a river below.', tag: 'Twisty',
    sky: ['#f6c58a', '#8fbfe6', '#3f7fc7'], fog: '#e9c9a0', fogNear: 700, fogFar: 3600, sun: '#fff0d8', seed: 101,
    course: [[0, 750, 26, 'S'], [450, 735, 28], [825, 600, 30], [1090, 300, 26], [1125, -75, 30], [940, -410, 28], [600, -560, 32], [260, -450, 26],
      [-75, -640, 30], [-490, -710, 28], [-860, -525, 26], [-1050, -150, 30], [-940, 260, 28], [-525, 600, 26]],
    cut: { floor: () => -8, flat: 72, slope: 1.7 },
    raw(x, z) {
      const r = Math.max(Math.abs(x), Math.abs(z));
      let h = 228 + fbm(x / 900, z / 900, 11) * 40;
      const b = fbm(x / 420 + 40, z / 420, 12, 3);
      if (b > 0.22) h += (b - 0.22) * 300;      // buttes and mesas
      return h + smooth(2400, 3200, r) * 220;
    },
    post: h => h > 7 ? Math.floor(h / 20) * 20 + 6 : h,   // stepped rock layers
    water: () => 0,
    color(x, z, h) {
      if (h < 1.5) return 0x8a7350;
      if (h < 8) return hash2(Math.floor(x / 60), Math.floor(z / 60), 5) < 0.35 ? 0x6f8f4a : 0xd8b98a;
      const band = ['#b5532f', '#c9693a', '#dd8d55', '#e8b37e', '#a8462a', '#c45f36', '#d47a45'];
      const i = Math.floor(h / 20) % band.length;
      return h > 220 && hash2(Math.floor(x / 90), Math.floor(z / 90), 9) < 0.18 ? 0x8a9a5a : parseInt(band[i].slice(1), 16);
    },
    stand: { s: -120, side: 1, off: 190, y: 6 }
  },
  {
    id: 'harbor', name: 'Star Harbor', desc: 'Fly over the city, then under the big suspension bridge.', tag: 'City',
    sky: ['#cfe4f5', '#86b8e6', '#3b78c4'], fog: '#c4dbee', fogNear: 900, fogFar: 4200, sun: '#ffffff', seed: 202,
    course: [[-160, 560, 25, 'S'], [-640, 520, 25], [-1000, 280, 40], [-1120, -120, 65], [-920, -480, 75], [-480, -680, 75], [0, -720, 75],
      [480, -640, 70], [800, -360, 45], [920, 0, 28, 'L'], [880, 360, 25], [640, 680, 25], [240, 760, 25]],
    cut: { floor: a => a - 15, flat: 45, slope: 1.25 },
    raw(x, z) {
      const dc = harborCoast(x) - z;   // positive on land (north of the shore)
      let h;
      if (dc > 0) h = 3 + Math.min(dc, 200) / 200 * 5 + Math.max(0, fbm(x / 800, z / 800, 21)) * 70 * smooth(200, 1000, dc) + smooth(1900, 3100, -z) * 240;
      else h = Math.max(-22, -2 + dc * 0.08);
      // the strait the bridge crosses: water from the shore north to the map edge
      const cd = Math.abs(x - HARBOR.chX);
      if (cd < HARBOR.chW + 60) h = Math.min(h, lerp(-16, h, smooth(HARBOR.chW - 40, HARBOR.chW + 60, cd)));
      const I = HARBOR.isl, di = Math.hypot(x - I.x, z - I.z);
      if (di < I.r) h = Math.max(h, 3 + smooth(I.r, I.r * 0.3, di) * 22);
      return h + smooth(2500, 3200, Math.abs(x)) * 160;
    },
    water: () => 0,
    color(x, z, h) {
      if (h < 0.5) return 0x3d7a8c;
      if (h < 4.5) return 0xe4d2a0;
      const city = z < harborCoast(x) - 50 && Math.abs(x) < 1700 && z > -1500;
      if (city) return hash2(Math.floor(x / 70), Math.floor(z / 70), 3) < 0.15 ? 0x6f9a4e : 0x8c9198;
      return h > 120 ? 0x5d7f45 : 0x6f9a4e;
    },
    stand: { s: -130, side: 1, off: 190, y: 3 }
  },
  {
    id: 'farm', name: 'Heartland Farms', desc: 'Skim the fields past barns, grain elevators, wind turbines and the county fair.', tag: 'Wide open',
    sky: ['#fbe9c6', '#9ccaf0', '#4a8ad6'], fog: '#dfe9ee', fogNear: 900, fogFar: 4400, sun: '#fff6e0', seed: 303,
    course: [[0, 720, 22, 'S'], [480, 680, 24], [880, 480, 26], [1040, 80, 22], [880, -320, 28], [520, -480, 24], [160, -280, 22], [-200, -520, 26],
      [-640, -600, 24], [-1000, -360, 22], [-1080, 80, 26], [-840, 480, 24], [-400, 700, 22]],
    cut: { floor: a => a - 15, flat: 45, slope: 1.25 },
    raw(x, z) {
      let h = Math.max(5, 16 + fbm(x / 1100, z / 1100, 31) * 24 + fbm(x / 300, z / 300, 32, 2) * 3);   // dry farmland everywhere but the pond
      const dp = Math.hypot(x + 300, z - 1060);   // the fairground pond
      if (dp < 170) h = Math.min(h, -5 + dp * 0.06);
      return h + smooth(2400, 3200, Math.max(Math.abs(x), Math.abs(z))) * 180;
    },
    water: () => 0,
    color(x, z, h) {
      if (h < 0.5) return 0x4d6f5a;
      if (h > 90) return 0x6f8f4a;
      const rx = ((x % 780) + 780) % 780, rz = ((z % 650) + 650) % 650;
      if (rx < 14 || rz < 14) return 0xbaa684;   // gravel section roads
      const f = ['#d9b949', '#7fa83f', '#9a6b3e', '#a7c75a', '#5f8f34', '#e3c75e', '#86a845'];
      return parseInt(f[Math.floor(hash2(Math.floor((x + 9000) / 260), Math.floor((z + 9000) / 195), 7) * f.length)].slice(1), 16);
    },
    stand: { s: -120, side: 1, off: 180, y: null }
  },
  {
    id: 'lake', name: 'Pinecrest Lake', desc: 'Over the mountain lake, across the dam and down the gorge.', tag: 'Mountains',
    sky: ['#e6f1fb', '#8ec0ec', '#2f6fc0'], fog: '#cfe0ef', fogNear: 900, fogFar: 4600, sun: '#ffffff', seed: 404,
    course: [[-420, 300, 22, 'S'], [-120, 520, 22, 'L'], [0, 750, 24, 'L'], [40, 1060, -8], [200, 1360, -14], [520, 1440, 10], [820, 1160, 65],
      [900, 720, 55], [780, 260, 24], [640, -280, 22], [300, -700, 24], [-250, -820, 22], [-680, -580, 26], [-800, -120, 22]],
    cut: { floor: a => a - 15, flat: 75, slope: 1.1 },
    raw(x, z) {
      const dl = Math.hypot(x - LAKE.x, z - LAKE.z);
      const mtn = 140 + ridge(x / 950, z / 950, 41) * 760 + fbm(x / 300, z / 300, 42, 2) * 25;
      let h = lerp(-22, mtn, smooth(LAKE.r - 120, LAKE.r + 650, dl));
      if (z > 735) {   // the gorge below the dam
        const w = Math.abs(x - lakeGorgeX(z));
        h = Math.min(h, -64 + Math.max(0, w - 90) * 1.35);
      }
      return h;
    },
    water: (x, z) => Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r && z < 752 ? 0 : -60,
    color(x, z, h) {
      const n = hash2(Math.floor(x / 80), Math.floor(z / 80), 4);
      if (h < -55) return 0x6b6a58;
      if (h < 3) return h < -10 ? 0x58685a : 0xcdbf93;
      if (h > 560 + n * 80) return 0xf2f5fa;
      if (h > 380 + n * 60) return 0x7b7468;
      if (h > 90) return n < 0.5 ? 0x2f5a2c : 0x3a6630;
      return n < 0.3 ? 0x5e8a3c : 0x4f7f3a;
    },
    stand: { s: -120, side: -1, off: 190, y: 4 }
  }
];
let mapIdx = 0, MAP = MAPS[0];
const waterAt = (x, z) => MAP.water(x, z);

/* ---------- race path ----------
   A closed Catmull-Rom spline through every gate, resampled every DS meters so
   any point along it is a quick array lookup. AI pilots fly it, the terrain is
   carved around it, and the HUD measures progress along it. */
const DS = 4;
let path = null, gates = [];
function cr(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}
function buildPath(def) {
  const P = def.course, n = P.length, SUB = 60, dense = [];
  for (let i = 0; i < n; i++) {
    const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
    for (let k = 0; k < SUB; k++) {
      const t = k / SUB;
      dense.push([cr(p0[0], p1[0], p2[0], p3[0], t), cr(p0[1], p1[1], p2[1], p3[1], t), cr(p0[2], p1[2], p2[2], p3[2], t)]);
    }
  }
  const cum = new Float64Array(dense.length + 1);
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1], b = dense[i % dense.length];
    cum[i] = cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  const L = cum[dense.length], m = Math.round(L / DS), ds = L / m;
  const x = new Float32Array(m), y = new Float32Array(m), z = new Float32Array(m), tx = new Float32Array(m), tz = new Float32Array(m), ty = new Float32Array(m);
  let j = 0;
  for (let k = 0; k < m; k++) {
    const s = k * ds;
    while (cum[j + 1] < s) j++;
    const a = dense[j], b = dense[(j + 1) % dense.length], f = (s - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
    x[k] = lerp(a[0], b[0], f); z[k] = lerp(a[1], b[1], f); y[k] = lerp(a[2], b[2], f);
  }
  for (let k = 0; k < m; k++) {
    const a = (k - 1 + m) % m, b = (k + 1) % m;
    let dx = x[b] - x[a], dz = z[b] - z[a], dy = y[b] - y[a];
    const hl = Math.hypot(dx, dz) || 1, l3 = Math.hypot(dx, dy, dz) || 1;
    tx[k] = dx / hl; tz[k] = dz / hl; ty[k] = dy / l3;
  }
  path = { m, L, ds, x, y, z, tx, tz, ty };
  // gates: one per control point except waypoints
  const types = gateTypes(def);
  gates = [];
  for (let i = 0; i < n; i++) {
    const p = P[i], type = types[i];
    if (type === 'W') continue;
    const k = Math.round(cum[i * SUB] / ds) % m;
    gates.push({ i: gates.length, s: cum[i * SUB], k, type, x: p[0], z: p[1], y: p[2], nx: tx[k], nz: tz[k], rx: -tz[k], rz: tx[k], hw: 17 });
  }
}
/* gate colors: the KNIFE sharpest turns of the course are knife-edge (red), the rest are level (blue).
   A type written in the course data ('S', 'L', 'K', 'W') always wins. */
const KNIFE = 4;
function gateTypes(def) {
  const P = def.course, n = P.length;
  const turn = P.map((p, i) => {
    const a = P[(i - 1 + n) % n], b = P[(i + 1) % n];
    return Math.abs(wrapPi(Math.atan2(b[1] - p[1], b[0] - p[0]) - Math.atan2(p[1] - a[1], p[0] - a[0])));
  });
  const free = P.map((p, i) => i).filter(i => !P[i][3]).sort((a, b) => turn[b] - turn[a]);
  const knife = new Set(free.slice(0, KNIFE));
  return P.map((p, i) => p[3] || (knife.has(i) ? 'K' : 'L'));
}
// point and direction on the path at distance s (wraps around the loop)
function pathIdx(s) { const f = (((s / path.ds) % path.m) + path.m) % path.m; return f; }
function pathAt(s, out) {
  const f = pathIdx(s), k = Math.floor(f), k2 = (k + 1) % path.m, t = f - k;
  out.x = lerp(path.x[k], path.x[k2], t); out.y = lerp(path.y[k], path.y[k2], t); out.z = lerp(path.z[k], path.z[k2], t);
  out.tx = lerp(path.tx[k], path.tx[k2], t); out.tz = lerp(path.tz[k], path.tz[k2], t); out.ty = lerp(path.ty[k], path.ty[k2], t);
  const l = Math.hypot(out.tx, out.tz) || 1; out.tx /= l; out.tz /= l;
  return out;
}
// horizontal turn rate of the path (radians per meter, + = turning right) around s
function pathCurv(s) {
  const a = pathAt(s - 30, {}), b = pathAt(s + 30, {});
  return wrapPi(Math.atan2(b.tz, b.tx) - Math.atan2(a.tz, a.tx)) / 60;
}
// nearest path sample to (x, z): {k, d}. 'near' limits the search to a window around a known index.
function nearestPath(x, z, near, win) {
  let best = 1e18, bk = 0;
  const m = path.m;
  if (near !== undefined) {
    for (let o = -win; o <= win; o++) { const k = ((near + o) % m + m) % m, dx = path.x[k] - x, dz = path.z[k] - z, d = dx * dx + dz * dz; if (d < best) { best = d; bk = k; } }
  } else {
    for (let k = 0; k < m; k += 3) { const dx = path.x[k] - x, dz = path.z[k] - z, d = dx * dx + dz * dz; if (d < best) { best = d; bk = k; } }
    for (let o = -3; o <= 3; o++) { const k = ((bk + o) % m + m) % m, dx = path.x[k] - x, dz = path.z[k] - z, d = dx * dx + dz * dz; if (d < best) { best = d; bk = k; } }
  }
  return { k: bk, d: Math.sqrt(best) };
}

/* ---------- terrain ----------
   A GN x GN grid of heights. Triangles split each cell along the same diagonal as the
   3D mesh, so groundAt() returns exactly the height of the triangle you can see. */
const GN = 160, CELL = 2 * HS / GN, GW = GN + 1;
let HGT = new Float32Array(GW * GW);
let standPos = { x: 0, z: 0, y: 0, face: 0 };
function terrainHeight(def, x, z, stand) {
  let h = def.raw(x, z);
  // carve around the race path (min over every path sample, so overlapping loops are all respected)
  const c = def.cut, step = 2;
  for (let k = 0; k < path.m; k += step) {
    const fl = c.floor(path.y[k]);
    if (fl >= h) {   // even directly under this sample the floor is above the ground: no cut
      continue;
    }
    const lim = c.flat + (h - fl) / c.slope;
    const dx = path.x[k] - x; if (dx > lim || dx < -lim) continue;
    const dz = path.z[k] - z; if (dz > lim || dz < -lim) continue;
    const d = Math.sqrt(dx * dx + dz * dz); if (d >= lim) continue;
    const allowed = fl + Math.max(0, d - c.flat) * c.slope;
    if (allowed < h) h = allowed;
  }
  if (def.post) h = def.post(h);
  // flat ground for the grandstand
  if (stand) {
    const ds = Math.hypot(x - stand.x, z - stand.z);
    if (ds < 150) h = lerp(stand.y, h, smooth(95, 150, ds));
  }
  return h;
}
function buildTerrain(def) {
  // grandstand spot first: beside the path a little before the start gate
  const st = def.stand, p = pathAt(st.s, {});
  const sx = p.x - p.tz * st.side * st.off, sz = p.z + p.tx * st.side * st.off;
  standPos = { x: sx, z: sz, y: st.y === null ? def.raw(sx, sz) : st.y, face: Math.atan2(p.tz * st.side, -p.tx * st.side) };
  standPos.px = p.x; standPos.pz = p.z;
  for (let j = 0; j < GW; j++) for (let i = 0; i < GW; i++) {
    HGT[j * GW + i] = terrainHeight(def, -HS + i * CELL, -HS + j * CELL, standPos);
  }
}
function groundAt(x, z) {
  const fx = clamp((x + HS) / CELL, 0, GN - 1e-4), fz = clamp((z + HS) / CELL, 0, GN - 1e-4);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const h00 = HGT[j * GW + i], h10 = HGT[j * GW + i + 1], h01 = HGT[(j + 1) * GW + i], h11 = HGT[(j + 1) * GW + i + 1];
  // triangles (00, 01, 10) and (10, 01, 11): split along the 10-01 diagonal
  if (u + v < 1) return h00 + (h10 - h00) * u + (h01 - h00) * v;
  return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
}
const floorAt = (x, z) => Math.max(groundAt(x, z), waterAt(x, z));

/* ---------- solids: buildings, towers, bridge parts ----------
   Boxes, upright cylinders and spheres in a spatial hash. Touching one is a crash. */
let solids = [];
const SHASH = new Map(), HC = 200;
function addSolid(s) {
  if (s.kind === 'box') { s.ax = s.x0; s.bx = s.x1; s.az = s.z0; s.bz = s.z1; }
  else if (s.kind === 'cyl') { s.ax = s.x - s.r; s.bx = s.x + s.r; s.az = s.z - s.r; s.bz = s.z + s.r; }
  else { s.ax = s.x - s.r; s.bx = s.x + s.r; s.az = s.z - s.r; s.bz = s.z + s.r; }
  solids.push(s);
  for (let i = Math.floor(s.ax / HC); i <= Math.floor(s.bx / HC); i++) for (let j = Math.floor(s.az / HC); j <= Math.floor(s.bz / HC); j++) {
    const key = i * 4096 + j; let c = SHASH.get(key); if (!c) SHASH.set(key, c = []); c.push(s);
  }
  return s;
}
const addBox = (x0, x1, y0, y1, z0, z1, tag) => addSolid({ kind: 'box', x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0, y1, z0: Math.min(z0, z1), z1: Math.max(z0, z1), tag });
const addCyl = (x, z, r, y0, y1, tag) => addSolid({ kind: 'cyl', x, z, r, y0, y1, tag });
const addSph = (x, y, z, r, tag) => addSolid({ kind: 'sph', x, y, z, r, tag });
function clearSolids() { solids = []; SHASH.clear(); }
function solidHit(x, y, z, pad) {
  const c = SHASH.get(Math.floor(x / HC) * 4096 + Math.floor(z / HC));
  if (!c) return null;
  for (const s of c) {
    if (s.kind === 'box') { if (x > s.x0 - pad && x < s.x1 + pad && z > s.z0 - pad && z < s.z1 + pad && y > s.y0 - pad && y < s.y1 + pad) return s; }
    else if (s.kind === 'cyl') { if (y > s.y0 - pad && y < s.y1 + pad && (x - s.x) ** 2 + (z - s.z) ** 2 < (s.r + pad) ** 2) return s; }
    else if ((x - s.x) ** 2 + (y - s.y) ** 2 + (z - s.z) ** 2 < (s.r + pad) ** 2) return s;
  }
  return null;
}
// is a spot clear of the race route? (used when placing scenery)
function clearOfPath(x, z, top, foot) {
  const n = nearestPath(x, z);
  if (n.d > foot + 90) return true;
  return top < path.y[n.k] - 28 && n.d > foot + 30;
}

/* ---------- secrets (one per map plus a key code) ---------- */
const EGGS = { arch: 'Thread the Arch', torch: 'Torch Touch', ufo: 'Crop Circle Visitor', bigfoot: 'Bigfoot Sighting', code: 'Rainbow Code' };
const eggCount = () => Object.keys(EGGS).filter(k => R().eggs[k]).length;
