/* =====================================================================
   Part 2: keyboard and touch input, synthesized audio, HUD, menus,
   pilot names, records and results.
   ===================================================================== */

/* ---------- keyboard ----------
   K holds the keys that are down. The flight code reads them each frame. */
const K = { up: false, down: false, left: false, right: false, yawL: false, yawR: false, thrUp: false, thrDn: false, boost: false, brake: false, back: false, zoom: false };
const keymap = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', KeyA: 'yawL', KeyD: 'yawR', KeyW: 'thrUp', KeyS: 'thrDn', Space: 'boost', KeyB: 'brake', KeyZ: 'zoom' };
const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'KeyB', 'KeyA'];
let kseq = [], lastRollTap = { code: '', t: 0 };
addEventListener('keydown', e => {
  // typing a pilot name: leave the keys alone
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) { if (e.code === 'Enter' && e.target.id === 'nameIn') saveName(); if (e.code === 'Escape') hideNameRow(); return; }
  if (keymap[e.code]) { K[keymap[e.code]] = true; e.preventDefault(); if (state === 'race' || state === 'countdown') ctlUsed.keys = true; }
  if (!e.repeat) {
    kseq.push(e.code); if (kseq.length > 10) kseq.shift();
    if (kseq.join() === KONAMI.join()) { kseq = []; konami(); }
    // tap left or right twice quickly for a barrel roll
    if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight') && state === 'race') {
      const now = performance.now();
      if (lastRollTap.code === e.code && now - lastRollTap.t < 320) { barrelRoll(e.code === 'ArrowRight' ? 1 : -1); lastRollTap.t = 0; }
      else lastRollTap = { code: e.code, t: now };
    }
  }
  if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat) toggleSmoke();
  if (e.code === 'KeyR' && state === 'race' && !e.repeat) crash(player, 'reset');
  if (e.code === 'KeyF' && !e.repeat) useItem();
  // tricks and fun
  if (!e.repeat && state === 'race') {
    if (e.code === 'KeyQ') barrelRoll(-1);
    if (e.code === 'KeyE') barrelRoll(1);
    if (e.code === 'KeyL') loopTrick();
    if (e.code === 'KeyC') cycleSmokeColor();
    if (e.code === 'KeyH') horn();
    if (e.code === 'KeyX') fireworksShow();
  }
  if (e.code === 'Tab' && state !== 'menu') { K.back = true; e.preventDefault(); }   // hold to look behind
  if (e.code === 'KeyP' && !e.repeat && (state === 'race' || state === 'countdown')) { if (paused) resumeGame(); else pauseGame(true); }
  if (e.code === 'Escape' && state !== 'menu') showMenu();
  if (state === 'menu' && !$('records').hidden) { if (e.code === 'Escape') $('records').hidden = true; return; }
  if (state === 'menu' && e.code === 'Tab') return;
  if (state === 'menu' && (e.code === 'ArrowUp' || e.code === 'ArrowDown')) setMode(mode === 'race' ? 'free' : 'race');
  if (state === 'menu' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) selectMap((mapIdx + (e.code === 'ArrowRight' ? 1 : MAPS.length - 1)) % MAPS.length);
  if (state === 'menu' && /^Digit[1-9]$/.test(e.code)) selectPlane(+e.code.slice(5) - 1);
  if (e.code === 'KeyM') toggleMute();
  if (e.code === 'KeyV') cycleView();
  if (e.code === 'Enter' && (state === 'menu' || state === 'results') && document.activeElement && document.activeElement.tagName !== 'BUTTON') startRace();
});
addEventListener('keyup', e => { if (e.target && e.target.tagName === 'INPUT') return; if (keymap[e.code]) { K[keymap[e.code]] = false; e.preventDefault(); } if (e.code === 'Tab') K.back = false; });
addEventListener('blur', releaseAll);
function releaseAll() {
  for (const k in K) K[k] = false;
  T.boost = false; T.jx = 0; T.jy = 0; joyPtr = null; setKnob(0, 0);
  document.querySelectorAll('.tb.on').forEach(b => b.classList.remove('on'));
}

/* ---------- touch screen mode (picked in the menu; keyboard play is unchanged) ----------
   Left: a virtual joystick (up/down = climb/dive, sideways = bank).
   Right: a throttle slider and a BOOST button, plus SMOKE and ITEM. */
const T = { jx: 0, jy: 0, boost: false, thr: null };
const joyEl = $('joy'), knobEl = $('knob'), thrEl = $('thr');
let joyPtr = null;
function setKnob(x, y) {
  const r = joyEl.clientWidth * 0.32;
  knobEl.style.transform = 'translate(' + (x * r).toFixed(1) + 'px,' + (y * r).toFixed(1) + 'px)';
}
function joyMove(e) {
  const b = joyEl.getBoundingClientRect(), r = b.width * 0.32;
  let dx = (e.clientX - (b.left + b.width / 2)) / r, dy = (e.clientY - (b.top + b.height / 2)) / r;
  const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
  // a small dead zone so a resting thumb flies straight
  T.jx = Math.abs(dx) < 0.08 ? 0 : dx; T.jy = Math.abs(dy) < 0.08 ? 0 : dy;
  if (T.jx || T.jy) ctlUsed.touch = true;
  setKnob(dx, dy);
}
joyEl.addEventListener('pointerdown', e => { e.preventDefault(); initAudio(); try { joyEl.setPointerCapture(e.pointerId); } catch (_) {} joyPtr = e.pointerId; joyMove(e); });
joyEl.addEventListener('pointermove', e => { if (e.pointerId === joyPtr) joyMove(e); });
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) joyEl.addEventListener(ev, e => { if (e.pointerId === joyPtr) { joyPtr = null; T.jx = 0; T.jy = 0; setKnob(0, 0); } });
joyEl.addEventListener('contextmenu', e => e.preventDefault());
let thrPtr = null;
function thrMove(e) {
  const b = thrEl.getBoundingClientRect();
  T.thr = clamp(1 - (e.clientY - b.top) / b.height, 0, 1);
}
thrEl.addEventListener('pointerdown', e => { e.preventDefault(); try { thrEl.setPointerCapture(e.pointerId); } catch (_) {} thrPtr = e.pointerId; thrMove(e); });
thrEl.addEventListener('pointermove', e => { if (e.pointerId === thrPtr) thrMove(e); });
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) thrEl.addEventListener(ev, e => { if (e.pointerId === thrPtr) thrPtr = null; });
thrEl.addEventListener('contextmenu', e => e.preventDefault());
document.querySelectorAll('.tb').forEach(btn => {
  const k = btn.dataset.k;
  const set = v => {
    if (k === 'item') { if (v) useItem(); }
    else if (k === 'loop') { if (v) loopTrick(); }
    else if (k === 'horn') { if (v) horn(); }
    else if (k === 'smoke') { if (v) toggleSmoke(); }
    else T[k] = v;
    btn.classList.toggle('on', v);
  };
  btn.addEventListener('pointerdown', e => { e.preventDefault(); initAudio(); try { btn.setPointerCapture(e.pointerId); } catch (_) {} set(true); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(ev, () => set(false));
  btn.addEventListener('contextmenu', e => e.preventDefault());
});
const prefersTouch = () => { try { return matchMedia('(pointer:coarse)').matches && !matchMedia('(any-pointer:fine)').matches; } catch (_) { return false; } };
if (save.ctl !== 'kb' && save.ctl !== 'touch') save.ctl = prefersTouch() ? 'touch' : 'kb';
const touchMode = () => save.ctl === 'touch';
function setCtl(c) {
  save.ctl = c; writeSave();
  document.body.dataset.ctl = c;
  document.querySelectorAll('.ctl').forEach(b => b.setAttribute('aria-checked', String(b.dataset.c === c)));
  if (typeof resize === 'function' && renderer) resize();
}
document.querySelectorAll('.ctl').forEach(b => b.addEventListener('click', () => setCtl(b.dataset.c)));
/* graphics quality: High (shadows, shine, sparkle) or Low (the flat original, fastest) */
if (save.gfx !== 'high' && save.gfx !== 'low') save.gfx = 'high';
function markGfx() { document.querySelectorAll('.gq').forEach(b => b.setAttribute('aria-checked', String(b.dataset.g === save.gfx))); }
function setGfx(g, quiet) {
  if (save.gfx === g) return;
  save.gfx = g; writeSave(); markGfx(); applyGfx();
  // the map's water and the planes pick their materials when built, so rebuild them in the menu
  if (state === 'menu' && !quiet) { loadMap(mapIdx); setupMenuScene(); }
}
document.querySelectorAll('.gq').forEach(b => b.addEventListener('click', () => setGfx(b.dataset.g)));
// unticked (the default) = flight-sim pitch: up arrow / stick forward dives. Ticked = arcade: up climbs.
$('invert').checked = save.arcade;
$('invert').addEventListener('change', e => { save.arcade = e.target.checked; writeSave(); e.target.blur(); });
$('resetBtn').addEventListener('click', e => { if (state === 'race') crash(player, 'reset'); e.currentTarget.blur(); });
const fsEl = document.documentElement;
const canFS = !!(fsEl.requestFullscreen || fsEl.webkitRequestFullscreen);
if (!canFS) $('fsBtn').remove();
else $('fsBtn').addEventListener('click', e => {
  e.currentTarget.blur();
  const on = document.fullscreenElement || document.webkitFullscreenElement;
  try {
    if (on) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else {
      const pr = (fsEl.requestFullscreen || fsEl.webkitRequestFullscreen).call(fsEl);
      if (pr && pr.then) pr.then(() => { try { screen.orientation.lock('landscape').catch(() => {}); } catch (_) {} }).catch(() => {});
    }
  } catch (_) {}
});

/* ---------- audio: engines, wind and effects, all synthesized (no sound files) ----------
   Each plane has its own engine voice (ENGINE_PROFILE). Every frame engineSound() feeds it:
   - spool: the engine's speed, lagging the throttle (props answer fast, jets spool up slowly)
   - load:  climbing and pulling hard turns make a prop engine labor: rpm sags a little, it gets
            louder and grittier
   - over:  faster than full-throttle level flight (a dive or a boost): the prop overspeeds and
            the wind starts to scream
   A second, simpler voice plays the nearest computer plane with a Doppler shift as it roars past. */
let AC = null, muted = false, noiseBuf = null, master = null;
const ENG = {};
const ENGINE_PROFILE = {
  // prop: idle/max = firing frequency (Hz) at idle and full power, blades = prop blades (sets the "wub"), lump = radial-engine roughness
  racer: { kind: 'prop', idle: 64, max: 132, sub: 0.45, lp: [800, 2800], vol: 0.05, drive: 1.6, exhaust: 0.025, blades: 2, lump: 0.15 },
  bi:    { kind: 'prop', idle: 26, max: 54, sub: 0.75, lp: [380, 1300], vol: 0.06, drive: 2.4, exhaust: 0.05, blades: 2, lump: 0.55 },
  ww2:   { kind: 'prop', idle: 38, max: 80, sub: 0.85, lp: [420, 1700], vol: 0.065, drive: 2.8, exhaust: 0.045, blades: 3, lump: 0.25 },
  // jet: whine and roar frequency ranges from idle to full spool, ab = afterburner rumble when boosting
  jet:   { kind: 'jet', whine: [1100, 3300], roar: [260, 850], vol: 0.13, ab: 0.18, tau: 1.6 },
  stunt: { kind: 'jet', whine: [1500, 4100], roar: [360, 1150], vol: 0.11, ab: 0.1, tau: 1.2 },
  chair: { kind: 'jet', whine: [2300, 5600], roar: [650, 1900], vol: 0.075, ab: 0.06, tau: 0.8 },
  // rocket: no turbine, so almost no whine; a deep wide roar and a big rumble when boosting
  // flying car: a smooth electric hover hum instead of a turbine
  car: { kind: 'jet', whine: [600, 1500], roar: [180, 480], vol: 0.07, ab: 0.08, tau: 0.6, whineVol: 1.6 },
  rocket: { kind: 'jet', whine: [500, 900], roar: [180, 620], vol: 0.16, ab: 0.24, tau: 0.5, whineVol: 0.25 }
};
function initAudio() {
  if (AC) { if (AC.state === 'suspended' && !(typeof paused !== 'undefined' && paused)) AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    master = AC.createGain(); master.gain.value = muted ? 0 : 1; master.connect(AC.destination);
    noiseBuf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noise = () => { const s = AC.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.start(0, Math.random() * 2); return s; };
    const osc = (type, f) => { const o = AC.createOscillator(); o.type = type; o.frequency.value = f; o.start(); return o; };
    const gain = v => { const g = AC.createGain(); g.gain.value = v; return g; };
    const filt = (type, f, q) => { const b = AC.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q) b.Q.value = q; return b; };
    // soft clipper: more drive = grittier, like an engine under load
    const shaper = AC.createWaveShaper(), curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(x * 2.5) / Math.tanh(2.5); }
    shaper.curve = curve;
    // ---- prop engine: firing note + an octave-down sub + a bright upper partial, driven into the clipper,
    // low-passed, then pulsed by the propeller blades (amplitude wobble) ----
    ENG.p1 = osc('sawtooth', 60); ENG.p2 = osc('square', 30); ENG.p3 = osc('sawtooth', 121);
    ENG.p2g = gain(0.5); ENG.p3g = gain(0.22); ENG.drive = gain(1.6);
    ENG.p1.connect(ENG.drive); ENG.p2.connect(ENG.p2g); ENG.p2g.connect(ENG.drive); ENG.p3.connect(ENG.p3g); ENG.p3g.connect(ENG.drive);
    ENG.drive.connect(shaper);
    ENG.plp = filt('lowpass', 900, 0.9); shaper.connect(ENG.plp);
    ENG.pam = gain(0.8); ENG.plp.connect(ENG.pam);
    ENG.lfo = osc('sine', 20); ENG.lfoG = gain(0.2); ENG.lfo.connect(ENG.lfoG); ENG.lfoG.connect(ENG.pam.gain);
    ENG.pg = gain(0); ENG.pam.connect(ENG.pg); ENG.pg.connect(master);
    ENG.exn = noise(); ENG.exbp = filt('bandpass', 300, 1.2); ENG.exg = gain(0); ENG.exn.connect(ENG.exbp); ENG.exbp.connect(ENG.exg); ENG.exg.connect(master);
    ENG.tipn = noise(); ENG.tipbp = filt('bandpass', 2600, 3); ENG.tipg = gain(0); ENG.tipn.connect(ENG.tipbp); ENG.tipbp.connect(ENG.tipg); ENG.tipg.connect(master);   // prop tips going supersonic when overspeeding
    // ---- jet engine: roar (band-passed noise), turbine whine (two partials), intake hiss, afterburner rumble ----
    ENG.jn = noise(); ENG.jbp = filt('bandpass', 500, 0.7); ENG.jg = gain(0); ENG.jn.connect(ENG.jbp); ENG.jbp.connect(ENG.jg); ENG.jg.connect(master);
    ENG.jw = osc('sine', 2000); ENG.jw2 = osc('triangle', 4000); ENG.jwg = gain(0); ENG.jw2g = gain(0.3);
    ENG.jw.connect(ENG.jwg); ENG.jw2.connect(ENG.jw2g); ENG.jw2g.connect(ENG.jwg); ENG.jwg.connect(master);
    ENG.hn = noise(); ENG.hhp = filt('highpass', 3500); ENG.hg = gain(0); ENG.hn.connect(ENG.hhp); ENG.hhp.connect(ENG.hg); ENG.hg.connect(master);
    ENG.an = noise(); ENG.alp = filt('lowpass', 160, 0.8); ENG.ag = gain(0); ENG.an.connect(ENG.alp); ENG.alp.connect(ENG.ag); ENG.ag.connect(master);
    // ---- wind over the airframe, and the scream of a hard dive ----
    ENG.wn = noise(); ENG.wlp = filt('lowpass', 500); ENG.wg = gain(0); ENG.wn.connect(ENG.wlp); ENG.wlp.connect(ENG.wg); ENG.wg.connect(master);
    ENG.sn = noise(); ENG.sbp = filt('bandpass', 1800, 2); ENG.sg = gain(0); ENG.sn.connect(ENG.sbp); ENG.sbp.connect(ENG.sg); ENG.sg.connect(master);
    // ---- fly-by voice for the nearest computer plane ----
    ENG.f1 = osc('sawtooth', 110); ENG.f2 = osc('square', 55); ENG.f2g = gain(0.4);
    ENG.flp = filt('lowpass', 1400); ENG.fg = gain(0);
    ENG.f1.connect(ENG.flp); ENG.f2.connect(ENG.f2g); ENG.f2g.connect(ENG.flp); ENG.flp.connect(ENG.fg); ENG.fg.connect(master);
  } catch (_) { AC = null; }
}
const eng = { spool: 0.5, prevD: 0 };
// p: the player's pilot; top: full-throttle level speed for this plane and setting
function engineSound(on, p, top, dt) {
  if (!AC || !ENG.pg || !p) return;
  const P = ENGINE_PROFILE[p.type] || ENGINE_PROFILE.racer, t = AC.currentTime, k = 0.06, set = (prm, v) => prm.setTargetAtTime(v, t, k);
  const thr = p.auto ? 0.85 : p.thr, want = p.boosting ? 1.12 : thr;
  eng.spool += (want - eng.spool) * (1 - Math.exp(-dt / (P.kind === 'jet' ? P.tau : 0.35)));
  const sp = eng.spool, climb = clamp(p.fy || 0, -1, 1), bank = Math.min(Math.abs(p.bankDeg || 0), 80) * Math.PI / 180;
  const turnLoad = clamp((1 / Math.cos(bank) - 1) * 0.35, 0, 0.8);
  const load = clamp(Math.max(0, climb) * 1.8 + turnLoad, 0, 1);
  const over = clamp(p.speed / top - 1.02, 0, 0.8);
  const vfrac = clamp(p.speed / top, 0, 1.8);
  eng.last = { load: +load.toFixed(2), over: +over.toFixed(2) };   // what the engine is doing (read by the tests)
  if (P.kind === 'prop') {
    const f = lerp(P.idle, P.max, sp) * (1 - 0.09 * load) * (1 + 0.32 * over);
    eng.last.rpmHz = Math.round(f); eng.last.vol = +(P.vol * (0.55 + 0.45 * sp) * (1 + 0.45 * load)).toFixed(3); eng.last.drive = +(P.drive * (0.55 + 0.6 * sp + 0.9 * load)).toFixed(2);
    set(ENG.p1.frequency, f); set(ENG.p2.frequency, f * 0.5); set(ENG.p3.frequency, f * 2.01);
    set(ENG.p2g.gain, P.sub); set(ENG.drive.gain, P.drive * (0.55 + 0.6 * sp + 0.9 * load));
    set(ENG.plp.frequency, lerp(P.lp[0], P.lp[1], sp) * (1 + 0.45 * load + 0.3 * over));
    set(ENG.lfo.frequency, f * P.blades / 4); set(ENG.lfoG.gain, 0.12 + P.lump * 0.35); set(ENG.pam.gain, 0.75);
    set(ENG.pg.gain, on ? P.vol * (0.55 + 0.45 * sp) * (1 + 0.45 * load) : 0);
    set(ENG.exbp.frequency, f * 3.2); set(ENG.exg.gain, on ? P.exhaust * (0.4 + sp + load) : 0);
    set(ENG.tipbp.frequency, 2200 + over * 2500); set(ENG.tipg.gain, on ? over * 0.09 : 0);
    set(ENG.jg.gain, 0); set(ENG.jwg.gain, 0); set(ENG.hg.gain, 0); set(ENG.ag.gain, 0);
  } else {
    const wf = lerp(P.whine[0], P.whine[1], sp) * (1 + 0.08 * over), rf = lerp(P.roar[0], P.roar[1], sp) * (1 + 0.25 * load);
    eng.last.whineHz = Math.round(wf); eng.last.roarHz = Math.round(rf); eng.last.spool = +sp.toFixed(2);
    set(ENG.jw.frequency, wf); set(ENG.jw2.frequency, wf * 2.02);
    set(ENG.jwg.gain, on ? (0.006 + sp * 0.01) * (P.whineVol || 1) : 0);
    set(ENG.jbp.frequency, rf); set(ENG.jg.gain, on ? P.vol * (0.3 + 0.7 * sp) * (1 + 0.3 * load) : 0);
    set(ENG.hg.gain, on ? 0.006 + sp * 0.014 : 0);
    set(ENG.ag.gain, on && p.boosting ? P.ab : 0);
    set(ENG.pg.gain, 0); set(ENG.exg.gain, 0); set(ENG.tipg.gain, 0);
  }
  const air = 1 - (typeof spaceT === 'number' ? spaceT : 0);   // no wind noise in space
  set(ENG.wlp.frequency, 300 + vfrac * 1500); set(ENG.wg.gain, on ? (0.012 + 0.1 * vfrac * vfrac) * air : 0);
  set(ENG.sbp.frequency, 1500 + over * 2500); set(ENG.sg.gain, on ? over * over * 0.18 * air : 0);
  eng.last.wind = +(0.012 + 0.1 * vfrac * vfrac).toFixed(3); eng.last.scream = +(over * over * 0.18).toFixed(3);
}
// the nearest computer plane: louder as it closes in, pitch bends up then down as it passes (Doppler)
function flybySound(on, dt) {
  if (!AC || !ENG.fg) return;
  const t = AC.currentTime;
  let best = null, bd = 1e9;
  if (on) for (const b of pilots) { if (b === player) continue; const d = Math.hypot(b.x - camera.position.x, b.y - camera.position.y, b.z - camera.position.z); if (d < bd) { bd = d; best = b; } }
  if (!best || bd > 400) { ENG.fg.gain.setTargetAtTime(0, t, 0.1); eng.prevD = bd; return; }
  const vRel = clamp((bd - eng.prevD) / Math.max(dt, 1e-3), -300, 300); eng.prevD = bd;   // + = moving away
  const dop = 343 / (343 + vRel), f = 62 * dop;
  ENG.f1.frequency.setTargetAtTime(f, t, 0.05); ENG.f2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
  ENG.flp.frequency.setTargetAtTime(700 + 2000 / (1 + bd / 60), t, 0.05);
  ENG.fg.gain.setTargetAtTime(0.09 / (1 + (bd / 45) ** 2), t, 0.05);
}
function tone(f, dur, type = 'square', vol = 0.05, f2 = 0, delay = 0) {
  if (!AC || muted) return;
  const t0 = AC.currentTime + delay, o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t0); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.02);
}
function hiss(dur, vol, freq, delay = 0, type = 'lowpass', f2 = 0) {
  if (!AC || muted || !noiseBuf) return;
  const t0 = AC.currentTime + delay, s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
  s.buffer = noiseBuf; f.type = type; f.frequency.setValueAtTime(freq, t0); if (f2) f.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t0, Math.random()); s.stop(t0 + dur + 0.02);
}
const beep = (f, d) => tone(f, d, 'square', 0.05);
function sfx(n, vol = 1) {
  switch (n) {
    case 'horn-car':   // the classic "ah-oo-gah"
      tone(220, 0.25, 'sawtooth', 0.09, 330); tone(330, 0.45, 'sawtooth', 0.09, 300, 0.25); break;
    case 'horn-prop': tone(660, 0.16, 'square', 0.06); tone(660, 0.22, 'square', 0.06, 0, 0.22); break;
    case 'horn-jet': tone(440, 0.7, 'sawtooth', 0.07); tone(554, 0.7, 'sawtooth', 0.06); tone(659, 0.7, 'sawtooth', 0.05); break;
    case 'horn-chair': tone(520, 0.12, 'triangle', 0.08, 900); tone(900, 0.2, 'triangle', 0.08, 400, 0.13); break;   // a party kazoo
    case 'horn-rocket': tone(880, 0.5, 'sine', 0.07, 1760); tone(1320, 0.5, 'sine', 0.05, 2640, 0.1); break;
    case 'trick': tone(784, 0.08, 'triangle', 0.07); tone(1175, 0.14, 'triangle', 0.07, 0, 0.07); break;
    case 'combo': [784, 988, 1319, 1568].forEach((f, i) => tone(f, 0.1, 'triangle', 0.07, 0, i * 0.05)); break;
    case 'bleep': [1200, 1500, 900, 1800].forEach((f, i) => tone(f, 0.07, 'square', 0.03, f * 0.7, i * 0.07)); break;   // alien cheering
    case 'oink': tone(300, 0.12, 'sawtooth', 0.06, 180); tone(260, 0.14, 'sawtooth', 0.05, 150, 0.15); break;
    case 'jingle': [1568, 1760, 1568, 2093].forEach((f, i) => tone(f, 0.12, 'triangle', 0.04, 0, i * 0.12)); hiss(0.4, 0.03, 6000, 0, 'highpass'); break;
    case 'quack': tone(720, 0.14, 'sawtooth', 0.06, 380); tone(700, 0.16, 'sawtooth', 0.06, 360, 0.2); break;
    case 'moo': tone(170, 0.9, 'sawtooth', 0.05, 115); break;
    case 'splash': hiss(0.8, 0.3, 900); tone(160, 0.4, 'sine', 0.08, 60); break;
    case 'mega': [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.18, 'square', 0.04, 0, i * 0.07)); break;
    case 'boom':
      hiss(0.5, 0.55 * vol, 1800, 0, 'lowpass', 90); tone(70, 0.6, 'sine', 0.3 * vol, 28);
      hiss(0.5, 0.45 * vol, 1500, 0.13, 'lowpass', 80); tone(60, 0.5, 'sine', 0.25 * vol, 25, 0.13);
      hiss(1.6, 0.08 * vol, 400, 0.2, 'lowpass', 60);   // the rumble rolling away
      break;
    case 'gate': tone(880, .09, 'triangle', .07); tone(1320, .18, 'triangle', .07, 0, .07); break;
    case 'lap': [660, 880, 1100].forEach((f, i) => tone(f, .16, 'triangle', .07, 0, i * .08)); break;
    case 'pylon': tone(240, .35, 'sine', .14, 90); hiss(.12, .15, 500); tone(520, .25, 'triangle', .05, 260, .05); break;
    case 'wrong': tone(180, .35, 'square', .05); tone(170, .35, 'square', .04, 0, .02); break;
    case 'miss': tone(330, .22, 'square', .05); tone(220, .4, 'square', .05, 0, .22); break;
    case 'crash': hiss(1.1, .45, 900, 0, 'lowpass', 120); tone(110, .7, 'sine', .2, 35); break;
    case 'coin': tone(988, .07, 'square', .035); tone(1319, .22, 'square', .035, 0, .06); break;
    case 'ring': [784, 988, 1175, 1568].forEach((f, i) => tone(f, .14, 'triangle', .06, 0, i * .05)); break;
    case 'box': tone(520, .1, 'triangle', .07, 1040); break;
    case 'got': tone(784, .1, 'square', .04); tone(1175, .25, 'square', .04, 0, .09); break;
    case 'use': tone(300, .35, 'sawtooth', .05, 900); hiss(.3, .08, 2500); break;
    case 'boost': hiss(.6, .12, 400, 0, 'bandpass', 2400); break;
    case 'tick': tone(1400, .025, 'square', .02); break;
    case 'smoke': hiss(.25, .06, 1800, 0, 'highpass'); break;
    case 'roll': hiss(.5, .08, 700, 0, 'bandpass', 1600); break;
    case 'pop': {   // a firework: thump, then a crackle
      const d = Math.random() * .1;
      tone(90 + Math.random() * 40, .3, 'sine', .12, 40, d); hiss(.5, .14, 2400, d, 'lowpass', 400);
      for (let i = 0; i < 5; i++) hiss(.05, .05, 4000, d + .25 + i * .06 + Math.random() * .05, 'highpass');
    } break;
    case 'egg': [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, .2, 'square', .045, 0, i * .09)); break;
    case 'unlock': [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, .25, 'triangle', .07, 0, i * .1)); break;
    case 'finish': [523, 659, 784, 1047, 1319, 1047, 1319, 1568].forEach((f, i) => tone(f, .22, 'triangle', .07, 0, i * .11)); break;
    case 'cheer': if (AC && !muted && noiseBuf) {   // a crowd roar that swells and fades
      const t0 = AC.currentTime, s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
      s.buffer = noiseBuf; s.loop = true; f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 0.7;
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.1, t0 + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.2);
      s.connect(f); f.connect(g); g.connect(master); s.start(t0); s.stop(t0 + 2.3);
    } break;
    case 'ufo': tone(300, 1.2, 'sine', .07, 1600); tone(310, 1.2, 'sine', .05, 1650, .05); break;
    case 'roar': tone(140, .9, 'sawtooth', .07, 70); hiss(.8, .1, 600); break;
  }
}
function toggleMute() {
  muted = !muted; $('mute').textContent = muted ? 'Sound off' : 'Sound on';
  if (master) master.gain.value = muted ? 0 : 1;
}
$('mute').addEventListener('click', e => { toggleMute(); e.currentTarget.blur(); });
$('view').addEventListener('click', e => { cycleView(); e.currentTarget.blur(); });

/* ---------- big text, toasts and the live penalty feed ---------- */
function showBig(txt, secs) {
  const el = $('big'), clone = el.cloneNode(false);
  clone.textContent = txt; clone.hidden = false; el.replaceWith(clone);
  bigT = secs || 1.2;
}
let bigT = 0, toastT = 0;
function toast(title, sub, secs = 2.6) {
  const el = $('toast'); el.hidden = false; el.innerHTML = '';
  el.append(document.createTextNode(title));
  if (sub) { const s = document.createElement('small'); s.textContent = sub; el.append(s); }
  toastT = secs;
}
function penFeed(text, label, good) {
  const box = $('pens'), d = document.createElement('div');
  d.textContent = text; if (good) d.className = 'good';
  if (label) { const s = document.createElement('small'); s.textContent = label; d.append(s); }
  box.prepend(d);
  while (box.children.length > 4) box.lastChild.remove();
  setTimeout(() => d.remove(), 2600);
}
const ord = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : Math.min(n % 10, 4) % 4] || 'th');
const fmt = t => { if (!finite(t)) return '–'; const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); };
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- HUD ---------- */
const hudEl = { pos: $('pos'), lap: $('lap'), time: $('time'), pen: $('pen'), spd: $('spd'), alt: $('alt'), bbar: $('bbar'), tbar: $('tbar'), thv: $('thv'), smk: $('smk'),
  coins: $('coins'), item: $('item'), eggs: $('eggs'), pw: $('pw'), thrfill: $('thrfill'), warn: $('warn') };
let hudCache = {};
function setText(el, key, v, html) { if (hudCache[key] === v) return; hudCache[key] = v; if (html) el.innerHTML = v; else el.textContent = v; }
function updateHud() {
  if (!player) return;
  const p = player;
  if (mode === 'race') {
    const rk = ranking(), pos = rk.indexOf(p) + 1;
    setText(hudEl.pos, 'pos', pos + '<i>/' + pilots.length + '</i>', true);
    setText(hudEl.lap, 'lap', clamp(p.lap, 1, LAPS) + '<i>/' + LAPS + '</i>', true);
    setText(hudEl.time, 'time', fmt(Math.max(0, p.fin ? p.ft : raceTime)));
    setText(hudEl.pen, 'pen', '+' + p.pen + '<i>s</i>', true);
  } else {
    setText(hudEl.coins, 'coins', String(coinsRide));
    if (spinT <= 0) setText(hudEl.item, 'item', heldItem ? heldItem.icon : '–');
    setText(hudEl.eggs, 'eggs', eggCount() + '<i>/5</i>', true);
    setText($('tricks'), 'tricks', String(trickScore));
    if (power.id) { const it = ITEMS.find(i => i.id === power.id); hudEl.pw.hidden = false; setText(hudEl.pw, 'pw', it.icon + ' ' + it.name + ' ' + Math.ceil(power.t)); }
    else hudEl.pw.hidden = true;
  }
  const vTrue = p.speed * (p.warp || 1), altFt = Math.max(0, (p.y - floorAt(p.x, p.z)) * FT);
  setText(hudEl.spd, 'spd', Math.round(vTrue * MPH).toLocaleString('en-US'));
  const mach = vTrue / 343;
  setText(hudEl.alt, 'alt', (altFt > 30000 ? 'ALT ' + Math.round(altFt / 5280).toLocaleString('en-US') + ' MI' : 'ALT ' + Math.round(altFt / 10) * 10 + ' FT') +
    (p.y > 2500 && p.type === 'rocket' ? ' · SPACE' : mach > 0.8 ? ' · MACH ' + mach.toFixed(1) : ''));
  hudEl.bbar.style.width = p.boostMeter.toFixed(1) + '%';
  hudEl.bbar.style.opacity = p.boosting ? 1 : 0.8;
  hudEl.tbar.style.width = (p.thr * 100).toFixed(0) + '%';
  hudEl.thrfill.style.height = (p.thr * 100).toFixed(0) + '%';
  setText(hudEl.thv, 'thv', Math.round(p.thr * 100) + '%');
  setText(hudEl.smk, 'smk', p.smoke ? 'Smoke on' : '');
  const low = state === 'race' && !p.auto && p.y - floorAt(p.x, p.z) < 18 && p.vy < -4 && p.safeT <= 0;
  if (hudEl.warn.hidden === low) hudEl.warn.hidden = !low;
  drawMini();
}
let mctx = null, mw = 0, mh = 0;
function sizeMini() {
  const m = $('mini'), r = m.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 2);
  mw = r.width; mh = r.height; m.width = Math.max(1, mw * d); m.height = Math.max(1, mh * d); mctx = m.getContext('2d'); mctx.setTransform(d, 0, 0, d, 0, 0);
}
// minimap: north up, the course, gates (next one gold), coins in free flying, every plane
function drawMini() {
  if (!mctx || !path) return;
  const g = mctx, ext = 1500, sc = Math.min(mw, mh) / (ext * 2) * 0.95;
  const ox = mw / 2, oy = mh / 2, X = x => ox + x * sc, Z = z => oy + z * sc;
  g.clearRect(0, 0, mw, mh);
  g.beginPath();
  for (let k = 0; k < path.m; k += 6) { const x = X(path.x[k]), y = Z(path.z[k]); k ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.closePath(); g.lineJoin = 'round'; g.strokeStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 3; g.stroke();
  if (mode === 'race') {
    for (const gt of gates) {
      g.fillStyle = gt.i === player.next % gates.length ? '#f2c230' : gt.type === 'K' ? '#e0353d' : gt.type === 'S' ? '#ffffff' : '#3a78e0';
      const s = gt.i === player.next % gates.length ? 4 : 2.5;
      g.fillRect(X(gt.x) - s / 2, Z(gt.z) - s / 2, s, s);
    }
  } else {
    g.fillStyle = '#f2c230';
    for (const c of coins) if (c.alive) g.fillRect(X(c.x) - 0.75, Z(c.z) - 0.75, 1.5, 1.5);
    g.fillStyle = '#ff9df0';
    for (const r of rings) if (r.alive) g.fillRect(X(r.x) - 1.5, Z(r.z) - 1.5, 3, 3);
  }
  for (const b of pilots.slice().reverse()) {
    const x = X(clamp(b.x, -ext, ext)), y = Z(clamp(b.z, -ext, ext));
    if (b === player) {   // a little arrow for you
      const h = Math.atan2(b.fz, b.fx);
      g.save(); g.translate(x, y); g.rotate(h); g.fillStyle = '#fff'; g.strokeStyle = '#0a1530'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(6, 0); g.lineTo(-4, -4); g.lineTo(-2, 0); g.lineTo(-4, 4); g.closePath(); g.fill(); g.stroke(); g.restore();
    } else { g.fillStyle = b.color; g.beginPath(); g.arc(x, y, 3, 0, TAU); g.fill(); }
  }
}

/* ---------- records: best times per map and speed, per pilot ---------- */
let freeTop = 0, riding = false;
function noteLap(p) {
  if (p.lapStart === undefined) return;
  const lt = raceTime - p.lapStart;
  if (lt > 1 && (!p.bestLap || lt < p.bestLap)) p.bestLap = lt;
}
function saveFree() {
  if (!riding || mode !== 'free') return;
  const f = recFor(MAP.id, 'free'); let ch = false;
  if (save.kart && coinsRide > (f.coins || 0)) { f.coins = coinsRide; ch = true; }
  if (save.kart && ringsRide > (f.rings || 0)) { f.rings = ringsRide; ch = true; }
  if (trickScore > (f.tricks || 0)) { f.tricks = trickScore; ch = true; }
  if (Math.round(freeTop) > (f.top || 0)) { f.top = Math.round(freeTop); f.veh = PLANES[planeIdx].name; ch = true; }
  if (ch) writeSave();
}
function endRide() { saveFree(); riding = false; freeTop = 0; }
addEventListener('pagehide', saveFree);
document.addEventListener('visibilitychange', () => { if (document.hidden) { saveFree(); releaseAll(); } });
function recordRace(pos) {
  const rc = recFor(MAP.id, raceKey()), msgs = [], total = player.ft + player.pen;
  rc.races = (rc.races || 0) + 1;
  if (pos === 1) rc.wins = (rc.wins || 0) + 1;
  if (!rc.best || total < rc.best) { msgs.push(rc.best ? 'New best time!' : 'First record set!'); rc.best = total; rc.pen = player.pen; rc.veh = PLANES[planeIdx].name; }
  if (player.bestLap && (!rc.lap || player.bestLap < rc.lap)) { if (rc.lap) msgs.push('New best lap!'); rc.lap = player.bestLap; }
  if (!rc.pos || pos < rc.pos) rc.pos = pos;
  writeSave();
  return msgs;
}
function trackRecText(id) {
  const r = (R().rec || {})[id] || {}, rc = r[raceKey()], f = r.free, parts = [];
  if (rc && rc.best) parts.push(SPD().name + ' race best ' + fmt(rc.best) + (rc.pen ? ' (with +' + rc.pen + 's)' : '') + (rc.lap ? ', lap ' + fmt(rc.lap) : '') + ', ' + (rc.wins || 0) + ' win' + (rc.wins === 1 ? '' : 's'));
  if (f && (f.coins || f.top)) parts.push('Free flying ' + (f.coins ? f.coins + ' coins, ' : '') + (f.tricks ? f.tricks + ' trick points, ' : '') + 'top ' + (f.top || 0) + ' mph');
  return save.cur + ' at ' + MAPS.find(t => t.id === id).name + ': ' + (parts.length ? parts.join('. ') + '.' : 'no flights yet.');
}
function updateTrackRec() { $('trackrec').textContent = trackRecText(MAP.id); }
function showRecords() {
  const names = Object.keys(save.riders), cell = s => '<td>' + s + '</td>';
  const keys = [['race', 'regular'], ['race:fast', 'fast'], ['race:mega', 'mega']];
  let h = '';
  for (const t of MAPS) {
    h += '<tr class="rh"><td colspan="5">' + t.name + '</td></tr><tr class="rl"><td>Pilot</td><td>Race best</td><td>Best lap</td><td>Wins</td><td>Free flying</td></tr>';
    let any = false;
    for (const n of names) {
      const r = (save.riders[n].rec || {})[t.id]; if (!r) continue;
      const f = r.free || {}, rows = keys.filter(([k]) => r[k] && r[k].best);
      const freeCell = (f.coins ? f.coins + ' coins<br>' : '') + (f.rings ? f.rings + ' rings<br>' : '') + (f.tricks ? f.tricks + ' trick points<br>' : '') + (f.top ? f.top + ' mph' : '–');
      if (!rows.length && !f.top && !f.coins) continue;
      any = true;
      const me = n === save.cur ? 'me' : '';
      if (!rows.length) h += '<tr class="' + me + '">' + cell(escapeHtml(n)) + cell('–') + cell('–') + cell('–') + cell(freeCell) + '</tr>';
      rows.forEach(([k, sp], i) => {
        const rc = r[k];
        h += '<tr class="' + me + '">' + cell(escapeHtml(n) + '<small>' + SPEEDS[sp].name + '</small>') +
          cell(fmt(rc.best) + '<small>' + escapeHtml(rc.veh || '') + (rc.pen ? ', +' + rc.pen + 's penalty' : ', no penalties') + '</small>') +
          cell(rc.lap ? fmt(rc.lap) : '–') + cell((rc.wins || 0) + ' of ' + (rc.races || 0)) + cell(i === 0 ? freeCell : '') + '</tr>';
      });
    }
    if (!any) h += '<tr><td colspan="5" class="none">No flights yet</td></tr>';
  }
  $('rectable').innerHTML = h;
  $('records').hidden = false; $('records').querySelector('.card').scrollTop = 0; $('recClose').focus({ preventScroll: true });
}
/* ---------- pilot names ---------- */
let nameMode = null;
function fillRiders() {
  const sel = $('riderSel'); sel.innerHTML = '';
  for (const n of Object.keys(save.riders)) { const o = document.createElement('option'); o.value = n; o.textContent = n; sel.appendChild(o); }
  sel.value = save.cur;
}
function pickRider(n) {
  if (!save.riders[n]) return;
  save.cur = n; writeSave(); fillRiders(); updateProgress(); updateTrackRec(); buildPlanes();
  if (!planeUnlocked(PLANES[planeIdx])) selectPlane(0);
}
function showNameRow(kind) {
  nameMode = kind; $('nameRow').hidden = false;
  $('nameIn').value = kind === 'rename' ? save.cur : ''; $('nameIn').focus(); $('nameMsg').textContent = '';
}
function hideNameRow() { nameMode = null; $('nameRow').hidden = true; }
function saveName() {
  const n = $('nameIn').value.trim().replace(/\s+/g, ' ').slice(0, 14);
  if (!n) { $('nameMsg').textContent = 'Type a name first.'; return; }
  if (save.riders[n] && (nameMode === 'new' || n !== save.cur)) { $('nameMsg').textContent = 'That name is taken. Pick it from the list instead.'; return; }
  if (nameMode === 'rename') { const d = save.riders[save.cur]; delete save.riders[save.cur]; save.riders[n] = d; }
  else if (!save.riders[n]) save.riders[n] = newPilot();
  hideNameRow(); pickRider(n);
}
$('riderSel').addEventListener('change', e => pickRider(e.target.value));
$('riderNew').addEventListener('click', () => showNameRow('new'));
$('riderRen').addEventListener('click', () => showNameRow('rename'));
$('nameOk').addEventListener('click', saveName);
$('nameCancel').addEventListener('click', hideNameRow);
$('recBtn').addEventListener('click', showRecords);
$('recClose').addEventListener('click', () => { $('records').hidden = true; });
/* ---------- free flying power-ups switch ---------- */
function setKart(on) {
  save.kart = on; writeSave();
  document.body.dataset.kart = on ? '1' : '0';
  document.querySelectorAll('.kt').forEach(b => b.setAttribute('aria-checked', String((b.dataset.kart === '1') === on)));
}
document.querySelectorAll('.kt').forEach(b => b.addEventListener('click', () => setKart(b.dataset.kart === '1')));

/* ---------- results ---------- */
function showResults() {
  state = 'results'; document.body.dataset.state = 'results';
  const rk = finalOrder(), pos = rk.indexOf(player) + 1, msgs = recordRace(pos);
  $('rtitle').textContent = pos === 1 ? 'You won the race' : 'You finished ' + ord(pos);
  $('rsub').textContent = LAPS + ' laps in ' + fmt(player.ft) + ' + ' + player.pen + 's penalty = ' + fmt(player.ft + player.pen) +
    (player.bestLap ? '. Best lap ' + fmt(player.bestLap) : '') + '.' + (msgs.length ? '  ' + msgs.join(' ') : '');
  $('rtable').innerHTML = rk.map((b, i) =>
    '<tr class="' + (b === player ? 'me' : '') + '"><td>' + (i + 1) + '</td><td><span class="dot" style="background:' + b.color + '"></span>' + escapeHtml(b.name) +
    '</td><td class="pen">' + (b.pen ? '+' + b.pen + 's' : '') + '</td><td>' + fmt(b.total) + (b.fin ? '' : '*') + '</td></tr>').join('') +
    (rk.some(b => !b.fin) ? '<tr><td></td><td colspan="3" style="font-size:14px;text-align:left">* still flying: estimated finish time</td></tr>' : '');
  const pl = $('rpens'), list = player.penList;
  if (!list.length) { pl.className = 'penlist clean'; pl.innerHTML = '<b>Clean run!</b> No penalties.'; }
  else {
    pl.className = 'penlist';
    const sum = k => list.filter(x => x.kind === k).length;
    const parts = [['pylon', 'pylon hit', 1], ['angle', 'wrong angle', 2], ['miss', 'missed gate', 3], ['crash', 'crash', 3]].filter(([k]) => sum(k))
      .map(([k, n, s]) => sum(k) + ' ' + n + (sum(k) > 1 ? 's' : '') + ' (+' + sum(k) * s + 's)');
    pl.innerHTML = '<b>Penalties: +' + player.pen + 's</b>: ' + parts.join(', ') + '<ul>' +
      list.slice(0, 12).map(x => '<li>Lap ' + x.lap + ', ' + escapeHtml(x.where) + ': ' + escapeHtml(x.label) + ' +' + x.s + 's</li>').join('') +
      (list.length > 12 ? '<li>and ' + (list.length - 12) + ' more</li>' : '') + '</ul>';
  }
  hook('results', pos);
  $('results').hidden = false;
  $('results').querySelector('.card').scrollTop = 0;
  $('again').focus({ preventScroll: true });
}

/* ---------- menu ---------- */
function setMode(m) {
  mode = m;
  document.querySelectorAll('.mode').forEach(b => b.setAttribute('aria-checked', String(b.dataset.m === m)));
  $('start').textContent = m === 'free' ? 'Start free flying' : 'Start race';
  $('kartpick').hidden = m !== 'free'; speedLabels();
}
function showMenu() {
  endRide(); if (typeof paused !== 'undefined' && paused) { paused = false; $('pause').hidden = true; }
  state = 'menu'; document.body.dataset.state = 'menu'; $('results').hidden = true; $('menu').hidden = false; $('big').hidden = true; $('toast').hidden = true;
  $('guide').hidden = true; $('gchip').hidden = true; $('warn').hidden = true; $('pens').innerHTML = '';
  document.body.dataset.mode = 'race';
  releaseAll();
  setupMenuScene();
  layoutHud();
  hook('menu');
  updateProgress(); updateTrackRec(); buildPlanes();
}
function updateProgress() {
  const next = UNLOCKS.find(u => R().bank < u.at);
  const got = UNLOCKS.filter(u => R().bank >= u.at).map(u => u.name);
  $('progress').textContent = save.cur + "'s coin bank: " + R().bank + '  ·  Secrets: ' + eggCount() + '/5  ·  ' +
    (got.length ? 'Unlocked: ' + got.join(', ') + '.  ' : '') + (next ? 'Next: ' + next.name + ' at ' + next.at + ' coins.' : 'Everything unlocked!');
}
document.querySelectorAll('.mode').forEach(b => b.addEventListener('click', () => setMode(b.dataset.m)));
function setSpeed(k) {
  if (!SPEEDS[k]) return;
  save.speed = k; writeSave();
  document.querySelectorAll('.spd').forEach(x => x.setAttribute('aria-checked', String(x.dataset.sp === k)));
  speedLabels(); updateTrackRec();
}
// each button shows the top speed of the chosen plane for the chosen mode
function speedLabels() {
  const pl = PLANES[planeIdx];
  document.querySelectorAll('.spd').forEach(x => {
    const s = SPEEDS[x.dataset.sp], mph = Math.round(pl.top * (mode === 'free' ? s.free : s.race) * MPH / 10) * 10;
    x.querySelector('small').textContent = 'up to ' + mph + ' mph';
  });
}
document.querySelectorAll('.spd').forEach(b => b.addEventListener('click', () => setSpeed(b.dataset.sp)));
$('menuBtn').addEventListener('click', e => { showMenu(); e.currentTarget.blur(); });
$('change').addEventListener('click', showMenu);
$('start').addEventListener('click', startRace);
$('again').addEventListener('click', startRace);

/* map previews: a small top-down picture of the terrain and the course, drawn once */
function drawPreview(c, def) {
  const W = 128, H = 84, g = c.getContext('2d'); c.width = W; c.height = H;
  const keepPath = path, keepGates = gates, keepMap = MAP;
  MAP = def; buildPath(def);
  const ext = 1650, sc = ext * 2 / W, img = g.createImageData(W, H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = (i - W / 2) * sc, z = (j - H / 2) * sc;
    const h = terrainHeight(def, x, z, null), w = def.water(x, z);
    let col = def.color(x, z, h);
    if (h < w) col = 0x2f7fb0;
    const shade = 0.8 + 0.2 * clamp(h / 400, 0, 1), o = (j * W + i) * 4;
    img.data[o] = ((col >> 16) & 255) * shade; img.data[o + 1] = ((col >> 8) & 255) * shade; img.data[o + 2] = (col & 255) * shade; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  g.beginPath();
  for (let k = 0; k < path.m; k += 8) { const x = W / 2 + path.x[k] / sc, y = H / 2 + path.z[k] / sc; k ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.closePath(); g.strokeStyle = '#ffffff'; g.lineWidth = 2.2; g.lineJoin = 'round'; g.stroke();
  for (const gt of gates) { g.fillStyle = gt.type === 'K' ? '#e0353d' : gt.type === 'S' ? '#f2c230' : '#2456b8'; g.fillRect(W / 2 + gt.x / sc - 2, H / 2 + gt.z / sc - 2, 4, 4); }
  path = keepPath; gates = keepGates; MAP = keepMap;
}
function buildMenu() {
  const box = $('tracks'); box.innerHTML = '';
  MAPS.forEach((t, i) => {
    const b = document.createElement('button'); b.className = 'trk'; b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.i = i;
    const c = document.createElement('canvas'); c.className = 'pv'; drawPreview(c, t);
    const ti = document.createElement('div'); ti.className = 'ti';
    ti.innerHTML = '<small>' + t.tag + '</small><b>' + t.name + '</b><span>' + t.desc + '</span><small>' + gateSummary(t) + '</small>';
    b.append(c, ti); b.addEventListener('click', () => selectMap(i)); box.appendChild(b);
  });
  markMap();
}
function gateSummary(def) {
  const t = gateTypes(def), k = t.filter(x => x === 'K').length, l = t.filter(x => x === 'L' || x === 'S').length;
  return (l + k) + ' gates: ' + l + ' level, ' + k + ' knife-edge';
}
function markMap() { document.querySelectorAll('.trk').forEach(b => b.setAttribute('aria-checked', String(+b.dataset.i === mapIdx))); }
function selectMap(i) {
  if (i === mapIdx && path) return;
  loadMap(i); markMap(); updateTrackRec(); save.map = MAP.id; writeSave();
  if (state === 'menu') setupMenuScene();
}
let planeIdx = 0;
function buildPlanes() {
  const box = $('vehicles'); box.innerHTML = '';
  const labels = { spd: 'Speed', acc: 'Accel', turn: 'Turning', agi: 'Agility' };
  PLANES.forEach((v, i) => {
    const b = document.createElement('button'), open = planeUnlocked(v);
    b.className = 'veh' + (open ? '' : ' locked'); b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.i = i;
    b.innerHTML = '<b>' + v.name + '</b><span>' + (open ? v.desc : 'Locked: bank ' + v.lock + ' coins in free flying to unlock. You have ' + R().bank + '.') + '</span>' +
      Object.keys(labels).map(k => '<div class="sb"><em style="font-style:normal">' + labels[k] + '</em><div class="pips">' +
        [1, 2, 3, 4, 5].map(p => '<i' + (p <= v.st[k] ? ' class="on"' : '') + '></i>').join('') + '</div></div>').join('');
    b.addEventListener('click', () => selectPlane(i)); box.appendChild(b);
  });
  markPlane();
}
function markPlane() { document.querySelectorAll('.veh').forEach(b => b.setAttribute('aria-checked', String(+b.dataset.i === planeIdx))); }
function selectPlane(i) {
  if (!PLANES[i]) return;
  if (!planeUnlocked(PLANES[i])) { toast(PLANES[i].name + ' is locked', 'Bank ' + PLANES[i].lock + ' coins in free flying to unlock it'); setTimeout(() => { if (state === 'menu') $('toast').hidden = true; }, 2200); return; }
  planeIdx = i; save.plane = PLANES[i].id; writeSave(); markPlane(); speedLabels();
  if (state === 'menu') setupMenuScene();
}
