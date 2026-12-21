/* =====================================================================
   Part 3: the 3D scene. Renderer and sky, terrain mesh, water, clouds,
   scenery for each map (with its solid objects and secret), the race
   gates, grandstand crowds, balloons, blimp, birds, plane models,
   smoke and firework particles, and free flying collectibles.
   ===================================================================== */
let vw = 0, vh = 0, dpr = 1;
const col = hex => new THREE.Color(hex).convertSRGBToLinear();
const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
renderer.outputEncoding = THREE.sRGBEncoding;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xcfe0ef, 900, 4400);
const camera = new THREE.PerspectiveCamera(66, 1, 0.5, 14000);
const hemi = new THREE.HemisphereLight(0xffffff, 0x6a6048, 0.95); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 0.85); sun.position.set(-700, 560, 480); scene.add(sun); scene.add(sun.target);
const SUN_DIR = new THREE.Vector3(-700, 560, 480).normalize();   // about 35 degrees up: long shadows, and the sun shows up in view   // where the sun sits in the sky (lighting, shadows, the sun disc)
/* ---------- graphics quality ----------
   High: real-time sun shadows that follow you, glossy paint, sparkling water, stronger sunlight.
   Low: the original flat look, fewer pixels, no shadow pass. Saved per device; the game drops
   to Low by itself if the frame rate stays low (see the main loop). */
const gfxHigh = () => save.gfx !== 'low';
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -260, right: 260, top: 260, bottom: -260, near: 50, far: 4000 }); sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.6;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
function applyGfx() {
  const hi = gfxHigh();
  renderer.shadowMap.enabled = hi; sun.castShadow = hi;
  // High: a stronger sun and softer sky light, so shadows read clearly and shapes look solid
  sun.intensity = hi ? 1.15 : 0.85; hemi.intensity = hi ? 0.72 : 0.95;
  scene.traverse(o => { const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; for (const m of ms) m.needsUpdate = true; });
  if (typeof resize === 'function') resize();
}
// mark what casts and receives shadows once a map (or a plane) is built
function shadowFlags(root) {
  root.traverse(o => {
    if (!o.isMesh) return;
    const u = o.userData || {};
    o.castShadow = !u.noCast; o.receiveShadow = !!u.ground || !u.noCast;
  });
}
// High: give a plane glossy paint (same colors and decals, now with highlights)
function glossy(root) {
  root.traverse(o => {
    if (!o.isMesh || !o.material || !o.material.isMeshLambertMaterial) return;
    const m = o.material, ph = new THREE.MeshPhongMaterial({ color: m.color, map: m.map, emissive: m.emissive, side: m.side, transparent: m.transparent, opacity: m.opacity, shininess: 70, specular: new THREE.Color(0x555555) });
    m.dispose(); o.material = ph;
  });
}
const lam = hex => new THREE.MeshLambertMaterial({ color: col(hex) });
const basic = hex => new THREE.MeshBasicMaterial({ color: col(hex) });
const dummy = new THREE.Object3D(); dummy.rotation.order = 'YXZ';
let mapGroup = new THREE.Group(); scene.add(mapGroup);

// release GPU memory for a removed object tree
function disposeTree(root) {
  root.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of ms) { if (m.map && !(m.map.userData && m.map.userData.keep)) m.map.dispose(); m.dispose(); }
  });
}
// many copies of one shape in a single draw call; place(dummy, item, index, mesh) positions each
function instanced(geo, mat, list, place, parent) {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  m.count = list.length;
  m.frustumCulled = false;   // r128 culls instanced meshes by the base geometry's bounds at the origin
  list.forEach((o, i) => { dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.position.set(0, 0, 0); place(dummy, o, i, m); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); });
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
  (parent || mapGroup).add(m); return m;
}
function canvasTex(w, h, paint, keep) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; t.userData = { keep: !!keep }; return t;
}
function drawStar(g, x, y, r, fill) {
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.42 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  g.closePath(); g.fillStyle = fill; g.fill();
}
const RED = '#d8343c', NAVY = '#1d3a8a', WHITE = '#f6f7fb', GOLD = '#f2c230';
const unitBox = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
// a generic flag: 13 stripes and a starry canton (no real emblem beyond stars and stripes)
const flagTex = canvasTex(192, 112, (g, w, h) => {
  for (let i = 0; i < 13; i++) { g.fillStyle = i % 2 ? WHITE : RED; g.fillRect(0, i * h / 13, w, h / 13 + 1); }
  g.fillStyle = NAVY; g.fillRect(0, 0, w * 0.42, h * 7 / 13);
  for (let r = 0; r < 5; r++) for (let c = 0; c < 6; c++) drawStar(g, 8 + c * 12.4 + (r % 2) * 5, 7 + r * 11.5, 3.6, WHITE);
}, true);

/* ---------- sky dome and clouds ---------- */
const skyGeo = new THREE.SphereGeometry(9000, 24, 14);
const skyMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false });
const sky = new THREE.Mesh(skyGeo, skyMat); sky.renderOrder = -1; sky.userData.noCast = true; scene.add(sky);
const sunTex = canvasTex(128, 128, (g) => { const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,245,1)'); gr.addColorStop(0.12, 'rgba(255,250,220,1)'); gr.addColorStop(0.3, 'rgba(255,236,180,.45)'); gr.addColorStop(1, 'rgba(255,220,150,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }, true);
const sunDisc = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunTex, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, toneMapped: false }));
sunDisc.scale.set(2200, 2200, 1); sunDisc.renderOrder = -1; scene.add(sunDisc);
function paintSky(c3) {
  const pos = skyGeo.attributes.position, cols = new Float32Array(pos.count * 3);
  const a = col(c3[0]), b = col(c3[1]), c = col(c3[2]), t = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 9000;
    if (y < 0.08) t.copy(a).lerp(b, clamp((y + 0.05) / 0.13, 0, 1)); else t.copy(b).lerp(c, clamp((y - 0.08) / 0.6, 0, 1));
    cols[i * 3] = t.r; cols[i * 3 + 1] = t.g; cols[i * 3 + 2] = t.b;
  }
  skyGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
}
let clouds = null;
function buildClouds(rnd) {
  const list = [];
  for (let i = 0; i < 46; i++) {
    const cx = (rnd() - 0.5) * 7000, cz = (rnd() - 0.5) * 7000, cy = 650 + rnd() * 500, n = 3 + Math.floor(rnd() * 4);
    for (let k = 0; k < n; k++) list.push({ x: cx + (rnd() - 0.5) * 160, y: cy + rnd() * 30, z: cz + (rnd() - 0.5) * 90, s: 45 + rnd() * 50 });
  }
  // puffier clouds: a rounder shape with soft blue-gray undersides
  const cg = new THREE.IcosahedronGeometry(1, 1), cp = cg.attributes.position, cc = new Float32Array(cp.count * 3);
  for (let i = 0; i < cp.count; i += 3) {
    const y = (cp.getY(i) + cp.getY(i + 1) + cp.getY(i + 2)) / 3, c = new THREE.Color().setHSL(0.6, 0.18, lerp(0.72, 1, smooth(-0.6, 0.4, y))).convertSRGBToLinear();
    for (let k = 0; k < 3; k++) { cc[(i + k) * 3] = c.r; cc[(i + k) * 3 + 1] = c.g; cc[(i + k) * 3 + 2] = c.b; }
  }
  cg.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  clouds = instanced(cg, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: col('#6f7c8c') }), list, (d, o) => { d.position.set(o.x, o.y, o.z); d.scale.set(o.s * 1.4, o.s * 0.62, o.s); d.rotation.y = o.x; });
  clouds.userData.noCast = true;
}

/* ---------- terrain and water ---------- */
let waterMats = [];
function buildTerrainMesh() {
  const tris = GN * GN * 2, pos = new Float32Array(tris * 9), cl = new Float32Array(tris * 9), c = new THREE.Color();
  let o = 0;
  const put = (x, y, z) => { pos[o] = x; pos[o + 1] = y; pos[o + 2] = z; o += 3; };
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) {
    const x0 = -HS + i * CELL, z0 = -HS + j * CELL, x1 = x0 + CELL, z1 = z0 + CELL;
    const h00 = HGT[j * GW + i], h10 = HGT[j * GW + i + 1], h01 = HGT[(j + 1) * GW + i], h11 = HGT[(j + 1) * GW + i + 1];
    const tri = [[x0, h00, z0, x0, h01, z1, x1, h10, z0], [x1, h10, z0, x0, h01, z1, x1, h11, z1]];
    for (const t of tri) {
      const fo = o;
      put(t[0], t[1], t[2]); put(t[3], t[4], t[5]); put(t[6], t[7], t[8]);
      const cx = (t[0] + t[3] + t[6]) / 3, cy = (t[1] + t[4] + t[7]) / 3, cz = (t[2] + t[5] + t[8]) / 3;
      c.setHex(MAP.color(cx, cz, cy)).convertSRGBToLinear();
      // a little variation per triangle, darker on steep faces, a touch lighter up high
      const ax = t[3] - t[0], ay = t[4] - t[1], az = t[5] - t[2], bx2 = t[6] - t[0], by = t[7] - t[1], bz = t[8] - t[2];
      const ny = Math.abs(az * bx2 - ax * bz) / (Math.hypot(ay * bz - az * by, az * bx2 - ax * bz, ax * by - ay * bx2) || 1);
      const sh = (0.93 + hash2(i * 2 + (t === tri[1] ? 1 : 0), j, 77) * 0.12) * (0.78 + 0.22 * ny) * (1 + clamp(cy / 2500, 0, 0.12));
      for (let v = 0; v < 3; v++) { cl[fo + v * 3] = c.r * sh; cl[fo + v * 3 + 1] = c.g * sh; cl[fo + v * 3 + 2] = c.b * sh; }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(cl, 3));
  geo.computeVertexNormals();   // separate vertices per triangle: flat low-poly shading
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.userData.ground = true; mesh.userData.noCast = true;
  mapGroup.add(mesh);
  // ground beyond the edge so the horizon never shows a hole
  const far = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), basic(MAP.id === 'harbor' ? '#3d7a8c' : MAP.id === 'canyon' ? '#c47a45' : MAP.id === 'farm' ? '#7fa83f' : '#3a6630'));
  far.rotation.x = -Math.PI / 2; far.position.y = -70; far.userData.noCast = true; mapGroup.add(far); mapGroup.userData.far = far;   // below every map's lowest ground and water; hidden in space
}
const waterTex = canvasTex(128, 128, (g) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 220; i++) { g.fillStyle = Math.random() < .5 ? 'rgba(170,210,230,.55)' : 'rgba(255,255,255,.9)'; g.fillRect(Math.random() * 128, Math.random() * 128, 6 + Math.random() * 14, 2); }
}, true);
waterTex.wrapS = waterTex.wrapT = THREE.RepeatWrapping;
// little ripples for the water's surface lighting (High graphics)
const waterNormal = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), img = g.createImageData(128, 128);
  for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) {
    const h = (x, z) => Math.sin(x * 0.3 + Math.sin(z * 0.11) * 2) + Math.sin(z * 0.23 + x * 0.07) * 0.7 + Math.sin((x + z) * 0.5) * 0.3;
    const dx = h(i + 1, j) - h(i - 1, j), dz = h(i, j + 1) - h(i, j - 1), o = (j * 128 + i) * 4;
    img.data[o] = 128 + dx * 60; img.data[o + 1] = 128 + dz * 60; img.data[o + 2] = 255; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(160, 160); t.userData = { keep: true }; return t;
})();
function waterSheet(w, h, y, color, x = 0, z = 0, circle) {
  const t = waterTex.clone(); t.needsUpdate = true; t.userData = {}; t.repeat.set(w / 60, h / 60);
  const m = gfxHigh()
    ? new THREE.MeshPhongMaterial({ color: col(color), map: t, normalMap: waterNormal, normalScale: new THREE.Vector2(0.35, 0.35), transparent: true, opacity: 0.86, shininess: 90, specular: new THREE.Color(0x9aa6b0) })
    : new THREE.MeshLambertMaterial({ color: col(color), map: t, transparent: true, opacity: 0.84 });
  const geo = circle ? new THREE.CircleGeometry(w / 2, 48) : new THREE.PlaneGeometry(w, h);
  const s = new THREE.Mesh(geo, m); s.rotation.x = -Math.PI / 2; s.position.set(x, y, z); s.userData.noCast = true; s.userData.ground = true; mapGroup.add(s);
  waterMats.push(t); return s;
}
function buildWater() {
  waterMats = [];
  if (MAP.id === 'lake') {
    waterSheet(LAKE.r * 2, LAKE.r * 2, 0, '#3f86b8', LAKE.x, LAKE.z, true);
    waterSheet(12000, 12000, -60, '#4a8fa8', 0, 0, true);
  } else if (MAP.id === 'canyon') waterSheet(12000, 12000, 0, '#3f8c9e', 0, 0, true);   // round sheets: from space they blend into the ocean
  else if (MAP.id === 'harbor') waterSheet(12000, 12000, 0, '#2f7fb0', 0, 0, true);
  else waterSheet(12000, 12000, 0, '#4f86a0', 0, 0, true);
}

/* ---------- race gates ----------
   Each gate is two tall striped pylons. Blue caps and banner = fly level, red = knife-edge,
   gold checks = start/finish. Pylons pivot at the base so a hit can bend them over. */
function pylonTex(kind) {
  return canvasTex(64, 256, (g, w, h) => {
    const top = h * 0.26;
    for (let i = 0; i < 10; i++) { g.fillStyle = i % 2 ? WHITE : RED; g.fillRect(0, top + i * (h - top) / 10, w, (h - top) / 10 + 1); }
    if (kind === 'S') { for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { g.fillStyle = (r + c) % 2 ? '#111' : GOLD; g.fillRect(c * 16, r * top / 4, 16, top / 4 + 1); } }
    else { g.fillStyle = kind === 'K' ? RED : NAVY; g.fillRect(0, 0, w, top); g.fillStyle = WHITE; g.fillRect(0, top - 6, w, 6); for (let i = 0; i < 3; i++) drawStar(g, 10 + i * 22, top * 0.45 + (i % 2) * 10, 8, WHITE); }
  }, true);
}
function bannerTex(kind) {
  return canvasTex(512, 64, (g, w, h) => {
    g.fillStyle = kind === 'K' ? RED : kind === 'S' ? '#111' : NAVY; g.fillRect(0, 0, w, h);
    if (kind === 'S') for (let c = 0; c < 32; c++) { g.fillStyle = c % 2 ? GOLD : '#111'; g.fillRect(c * 16, 0, 16, 10); g.fillRect(c * 16 + 16, h - 10, 16, 10); }
    g.fillStyle = '#fff'; g.font = '44px Anton, Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(kind === 'K' ? '\u2605  KNIFE EDGE  \u2605' : kind === 'S' ? 'START  \u2605  FINISH' : '\u2605  FLY LEVEL  \u2605', w / 2, h / 2 + 2);
  });
}
const PYL = { geo: new THREE.CylinderGeometry(1.5, 2.6, 1, 14, 1).translate(0, 0.5, 0), tex: {}, mat: {} };
for (const k of ['L', 'K', 'S']) { PYL.tex[k] = pylonTex(k); PYL.mat[k] = new THREE.MeshLambertMaterial({ map: PYL.tex[k], emissive: new THREE.Color(0) }); }
let chevron = null;
function buildGates() {
  const bannerMats = {};
  for (const g of gates) {
    g.pyl = [];
    const gx = g.x, gz = g.z;
    for (const sd of [-1, 1]) {
      const px = gx + g.rx * g.hw * sd, pz = gz + g.rz * g.hw * sd;
      const base = Math.max(groundAt(px, pz), waterAt(px, pz)) - 1;
      const top = g.y + 12, h = top - base;
      const grp = new THREE.Group(); grp.position.set(px, base, pz);
      const mat = PYL.mat[g.type].clone(); mat.userData = {};
      const m = new THREE.Mesh(PYL.geo, mat); m.scale.set(1, h, 1); grp.add(m);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(1.7, 10, 6), lam(g.type === 'K' ? RED : g.type === 'S' ? GOLD : NAVY)); cap.position.y = h; grp.add(cap);
      if (base < waterAt(px, pz) + 1) { const buoy = new THREE.Mesh(new THREE.CylinderGeometry(4, 4.5, 2, 12), lam('#e8e8e8')); buoy.position.y = 0.6; grp.add(buoy); }
      mapGroup.add(grp);
      g.pyl.push({ x: px, z: pz, base, top, grp, mat, bend: 0, bv: 0, ax: 0, az: 0, cool: 0 });
    }
    g.top = g.y + 12; g.base = Math.min(g.pyl[0].base, g.pyl[1].base);
    // banner between the pylon tops
    if (!bannerMats[g.type]) bannerMats[g.type] = new THREE.MeshLambertMaterial({ map: bannerTex(g.type), side: THREE.DoubleSide });
    const ban = new THREE.Mesh(new THREE.PlaneGeometry(g.hw * 2 - 2, 3.4), bannerMats[g.type]);
    ban.position.set(gx, g.top - 1.4, gz); ban.rotation.y = Math.atan2(-g.nx, -g.nz); mapGroup.add(ban);
    g.banner = ban;
  }
  // gold arrow that hovers over the next gate
  const tex = canvasTex(64, 64, (g) => { g.fillStyle = GOLD; g.strokeStyle = '#0a1530'; g.lineWidth = 5; g.beginPath(); g.moveTo(8, 10); g.lineTo(56, 10); g.lineTo(32, 56); g.closePath(); g.fill(); g.stroke(); });
  chevron = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
  chevron.scale.set(9, 9, 1); mapGroup.add(chevron);
}
// pylons spring back after being hit; the next gate glows
function animateGates(dt, nextGate) {
  for (const g of gates) {
    for (const p of g.pyl) {
      if (p.bend || p.bv) {
        p.bv += (-p.bend * 40 - p.bv * 5) * dt; p.bend += p.bv * dt;
        if (Math.abs(p.bend) < 0.002 && Math.abs(p.bv) < 0.01) { p.bend = 0; p.bv = 0; }
        p.grp.rotation.set(p.az * p.bend, 0, -p.ax * p.bend);
      }
      if (p.cool > 0) p.cool -= dt;
      const glow = g === nextGate ? 0.18 + 0.14 * Math.sin(time * 6) : 0;
      p.mat.emissive.setRGB(glow, glow * 0.8, glow * 0.2);
    }
  }
  if (chevron) {
    chevron.visible = !!nextGate && mode === 'race';
    if (nextGate) chevron.position.set(nextGate.x, nextGate.top + 9 + Math.sin(time * 3) * 1.5, nextGate.z);
  }
}

/* ---------- grandstand and crowd at the start ---------- */
const crowd = { list: [], mesh: null, cheer: 0 };
const C_SKIN = ['#f1c7a5', '#d9a27c', '#a86f4c', '#7a4a2e', '#ffdcb8'];
const C_SHIRT = [RED, NAVY, WHITE, RED, NAVY, WHITE, GOLD, '#3a78e0', '#ff8a3d'];
function buildGrandstand(rnd) {
  const S = standPos, grp = new THREE.Group(); grp.position.set(S.x, S.y, S.z); grp.rotation.y = S.face; mapGroup.add(grp);
  // local frame: +z points toward the race path, x runs along it
  const steel = lam('#cfd4dc'), seat = lam('#e9ecf2');
  for (let r = 0; r < 5; r++) { const b = new THREE.Mesh(unitBox, r % 2 ? seat : lam('#b9c1cf')); b.scale.set(90, 2 + r * 2.2, 5); b.position.set(0, 0, -r * 5); grp.add(b); }
  const back = new THREE.Mesh(unitBox, lam(NAVY)); back.scale.set(92, 16, 1.5); back.position.set(0, 0, -25); grp.add(back);
  // striped roof
  const roofTex = canvasTex(256, 32, (g, w, h) => { for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? WHITE : RED; g.fillRect(i * 16, 0, 16, h); } });
  const roof = new THREE.Mesh(new THREE.BoxGeometry(94, 1, 30), new THREE.MeshLambertMaterial({ map: roofTex })); roof.position.set(0, 19, -11); roof.rotation.x = -0.08; grp.add(roof);
  for (const x of [-44, -15, 15, 44]) { const p = new THREE.Mesh(unitBox, steel); p.scale.set(0.8, 19, 0.8); p.position.set(x, 0, -24); grp.add(p); const q = p.clone(); q.position.z = 2; grp.add(q); }
  // bunting along the front rail
  const bunt = canvasTex(256, 32, (g, w, h) => { for (let i = 0; i < 8; i++) { g.fillStyle = [RED, WHITE, NAVY][i % 3]; g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32 + 32, 0); g.lineTo(i * 32 + 16, h); g.fill(); } });
  const b2 = new THREE.Mesh(new THREE.PlaneGeometry(90, 3), new THREE.MeshLambertMaterial({ map: bunt, transparent: true, side: THREE.DoubleSide, alphaTest: 0.5 })); b2.position.set(0, 16.5, 3.2); grp.add(b2);
  // flags along the roof
  for (let i = -2; i <= 2; i++) addFlag(grp, i * 20, 20, -24, 12);
  addSolid({ kind: 'box', x0: S.x - 50, x1: S.x + 50, y0: S.y - 5, y1: S.y + 22, z0: S.z - 50, z1: S.z + 50, tag: 'stand' });
  // fans: on the tiers, plus a crowd standing along the fence in front
  crowd.list = [];
  const cs = Math.cos(S.face), sn = Math.sin(S.face);
  const toWorld = (lx, lz) => ({ x: S.x + lx * cs + lz * sn, z: S.z - lx * sn + lz * cs });
  const pick = a => a[Math.floor(rnd() * a.length)];
  for (let r = 0; r < 5; r++) for (let i = 0; i < 36; i++) {
    if (rnd() < 0.12) continue;
    const w = toWorld(-42 + i * 2.4 + rnd() * 0.6, -r * 5 - 1.5);
    crowd.list.push({ x: w.x, z: w.z, y: S.y + 2 + r * 2.2, shirt: pick(C_SHIRT), skin: pick(C_SKIN), ph: rnd() * TAU, kind: rnd() < 0.3 ? 'wave' : 'cheer' });
  }
  for (let i = 0; i < 70; i++) {
    const w = toWorld(-60 + rnd() * 120, 8 + rnd() * 14);
    crowd.list.push({ x: w.x, z: w.z, y: S.y, shirt: pick(C_SHIRT), skin: pick(C_SKIN), ph: rnd() * TAU, kind: rnd() < 0.4 ? 'wave' : 'cheer' });
  }
  const L = crowd.list, n = Math.max(1, L.length), white = () => new THREE.MeshLambertMaterial({ color: 0xffffff });
  const mk = geo => { const m = new THREE.InstancedMesh(geo, white(), n); m.count = L.length; m.frustumCulled = false; mapGroup.add(m); return m; };
  crowd.mesh = { body: mk(new THREE.BoxGeometry(0.7, 1.3, 0.5).translate(0, 0.65, 0)), head: mk(new THREE.SphereGeometry(0.32, 8, 6)), arms: mk(new THREE.BoxGeometry(1.5, 0.18, 0.18)) };
  L.forEach((p, i) => { crowd.mesh.body.setColorAt(i, col(p.shirt)); crowd.mesh.head.setColorAt(i, col(p.skin)); crowd.mesh.arms.setColorAt(i, col(p.shirt)); });
  for (const k in crowd.mesh) if (crowd.mesh[k].instanceColor) crowd.mesh[k].instanceColor.needsUpdate = true;
  crowd.face = S.face;
  updateCrowd(0, true);
}
const _m4 = new THREE.Matrix4(), _q4 = new THREE.Quaternion(), _v4 = new THREE.Vector3(), _s4 = new THREE.Vector3(1, 1, 1), _e4 = new THREE.Euler();
function updateCrowd(dt, force) {
  if (!crowd.mesh) return;
  const S = standPos;
  if (!force && Math.hypot(camera.position.x - S.x, camera.position.z - S.z) > 1400) return;
  crowd.cheer = Math.max(0, crowd.cheer - dt * 0.15);
  const excite = Math.min(1, crowd.cheer + (player ? smooth(400, 80, Math.hypot(player.x - S.x, player.z - S.z)) : 0));
  const M = crowd.mesh, t = time;
  crowd.list.forEach((p, i) => {
    const amp = 0.15 + excite * 0.6, j = Math.max(0, Math.sin(t * (5 + excite * 4) + p.ph)) * amp;
    _e4.set(0, crowd.face, 0); _q4.setFromEuler(_e4);
    _v4.set(p.x, p.y + j, p.z); _m4.compose(_v4, _q4, _s4); M.body.setMatrixAt(i, _m4);
    _v4.set(p.x, p.y + j + 1.6, p.z); _m4.compose(_v4, _q4, _s4); M.head.setMatrixAt(i, _m4);
    // arms: straight up and waving when excited, at the sides otherwise
    const wave = p.kind === 'wave' ? Math.sin(t * 7 + p.ph) * 0.5 : 0;
    _e4.set(0, crowd.face, excite > 0.3 ? wave : 0); _q4.setFromEuler(_e4);
    const up = excite > 0.3 ? 1.75 : 1.1;
    _v4.set(p.x, p.y + j + up, p.z); _s4.set(1, excite > 0.3 ? 1 : 1, 1);
    if (excite > 0.3) { _e4.set(0, crowd.face, Math.PI / 2 + wave); _q4.setFromEuler(_e4); _s4.set(1.1, 1, 1); }
    _m4.compose(_v4, _q4, _s4); M.arms.setMatrixAt(i, _m4); _s4.set(1, 1, 1);
  });
  M.body.instanceMatrix.needsUpdate = true; M.head.instanceMatrix.needsUpdate = true; M.arms.instanceMatrix.needsUpdate = true;
}
let flags = [];
function addFlag(parent, x, y, z, pole) {
  const p = new THREE.Mesh(unitBox, lam('#dfe3ea')); p.scale.set(0.3, pole, 0.3); p.position.set(x, y - pole + pole, z); p.position.y = y; parent.add(p);
  const geo = new THREE.PlaneGeometry(6, 3.5, 8, 1).translate(3, 0, 0);
  const f = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: flagTex, side: THREE.DoubleSide }));
  f.position.set(x, y + pole - 1.8, z); parent.add(f);
  flags.push({ geo, base: Float32Array.from(geo.attributes.position.array), ph: Math.random() * TAU });
}
function waveFlags() {
  for (const f of flags) {
    const a = f.geo.attributes.position, b = f.base;
    for (let i = 0; i < a.count; i++) { const x = b[i * 3]; a.array[i * 3 + 2] = Math.sin(x * 0.9 - time * 6 + f.ph) * x * 0.09; }
    a.needsUpdate = true;
  }
}

/* ---------- hot air balloons, the blimp and birds ---------- */
let balloons = [], blimp = null, flocks = [];
function balloonTex(i) {
  return canvasTex(256, 128, (g, w, h) => {
    const sets = [[RED, WHITE, NAVY], [NAVY, WHITE], [RED, WHITE], [GOLD, RED, NAVY], [WHITE, NAVY, RED]][i % 5];
    for (let k = 0; k < 16; k++) { g.fillStyle = sets[k % sets.length]; g.fillRect(k * 16, 0, 16, h); }
    g.fillStyle = NAVY; g.fillRect(0, h * 0.42, w, h * 0.16);
    for (let k = 0; k < 8; k++) drawStar(g, 16 + k * 32, h * 0.5, 7, WHITE);
  });
}
function buildBalloons(rnd) {
  balloons = [];
  for (let i = 0, tries = 0; i < 6 && tries < 200; tries++) {
    const x = (rnd() - 0.5) * 3600, z = (rnd() - 0.5) * 3600;
    if (nearestPath(x, z).d < 260) continue;
    const g = new THREE.Group();
    const env = new THREE.Mesh(new THREE.SphereGeometry(13, 16, 12), new THREE.MeshLambertMaterial({ map: balloonTex(i) })); env.scale.y = 1.2; g.add(env);
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(4, 6.5, 6, 16, 1, true), lam(RED)); skirt.position.y = -16; g.add(skirt);
    const basket = new THREE.Mesh(new THREE.BoxGeometry(3, 2.4, 3), lam('#8a5a2b')); basket.position.y = -22; g.add(basket);
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const r = new THREE.Mesh(unitBox, lam('#333')); r.scale.set(0.1, 4, 0.1); r.position.set(a * 1.4, -21, b * 1.4); g.add(r); }
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.8, 2.5, 8), new THREE.MeshBasicMaterial({ color: 0xffb030 })); flame.position.y = -18.5; g.add(flame);
    const y0 = floorAt(x, z) + 140 + rnd() * 260;
    g.position.set(x, y0, z); mapGroup.add(g);
    balloons.push({ g, flame, x, z, y0, ph: rnd() * TAU, r: 80 + rnd() * 160, spd: 0.02 + rnd() * 0.03 });
    i++;
  }
  // the blimp: circles the whole map with the game's name on the side
  const tex = canvasTex(512, 128, (g, w, h) => {
    g.fillStyle = '#eef1f6'; g.fillRect(0, 0, w, h);
    g.fillStyle = NAVY; g.fillRect(0, h * 0.62, w, h * 0.18); g.fillStyle = RED; g.fillRect(0, h * 0.8, w, h * 0.1);
    g.fillStyle = NAVY; g.font = '54px Anton, Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('SKY \u2605 SPANGLED', w * 0.25, h * 0.36); g.fillText('SKY \u2605 SPANGLED', w * 0.75, h * 0.36);
  });
  const bg = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 14), new THREE.MeshLambertMaterial({ map: tex })); body.scale.set(1, 1, 3.4); body.rotation.y = Math.PI / 2; bg.add(body);
  const fin = lam(NAVY);
  for (let k = 0; k < 4; k++) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.6, 10, 9), fin); const a = k * Math.PI / 2; f.position.set(-28, Math.cos(a) * 7, Math.sin(a) * 7); f.rotation.x = a; bg.add(f); }
  const gon = new THREE.Mesh(new THREE.BoxGeometry(9, 3, 3), lam('#d0d5de')); gon.position.set(2, -10.5, 0); bg.add(gon);
  bg.rotation.order = 'YXZ'; mapGroup.add(bg);
  blimp = { g: bg, a: rnd() * TAU, r: 1700, y: 420 };
  // birds: flocks that circle and scatter when you fly through them
  flocks = [];
  const bgeo = new THREE.BufferGeometry();
  bgeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, -0.4, -1.6, 0.5, 0.2, 0, 0, 0.5, 0, 0, -0.4, 0, 0, 0.5, 1.6, 0.5, 0.2]), 3));
  bgeo.computeVertexNormals();
  for (let f = 0; f < 4; f++) {
    let cx = 0, cz = 0;
    for (let t = 0; t < 40; t++) { cx = (rnd() - 0.5) * 3000; cz = (rnd() - 0.5) * 3000; if (nearestPath(cx, cz).d > 120) break; }
    const birds = [];
    for (let b = 0; b < 12; b++) birds.push({ ox: (rnd() - 0.5) * 30, oy: (rnd() - 0.5) * 10, oz: (rnd() - 0.5) * 30, ph: rnd() * TAU, sx: 0, sy: 0, sz: 0 });
    const mesh = new THREE.InstancedMesh(bgeo, new THREE.MeshLambertMaterial({ color: col(MAP.id === 'harbor' ? '#f4f4f4' : '#2b2b2b'), side: THREE.DoubleSide }), birds.length);
    mesh.frustumCulled = false; mapGroup.add(mesh);
    flocks.push({ mesh, birds, cx, cz, y: floorAt(cx, cz) + 70 + rnd() * 80, a: rnd() * TAU, r: 60 + rnd() * 60, scatter: 0 });
  }
}
function updateSky(dt) {
  const c = camera.position, f = player || c;
  // the shadow box is centered just ahead of the plane so its shadow and nearby scenery are sharp
  const ax = (f.x !== undefined ? f.x : c.x), ay = (f.y !== undefined ? f.y : c.y), az = (f.z !== undefined ? f.z : c.z);
  sun.target.position.set(ax, Math.max(0, ay - 40), az);
  sun.position.set(ax + SUN_DIR.x * 1800, Math.max(0, ay - 40) + SUN_DIR.y * 1800, az + SUN_DIR.z * 1800);
  sunDisc.position.set(c.x + SUN_DIR.x * 8500, c.y + SUN_DIR.y * 8500, c.z + SUN_DIR.z * 8500);
  sunDisc.visible = spaceT < 0.6;
  if (clouds) clouds.position.x = (time * 4) % 4000;
}
function updateLife(dt) {
  updateSky(dt);
  for (const b of balloons) {
    b.ph += dt * b.spd;
    b.g.position.set(b.x + Math.cos(b.ph) * b.r, b.y0 + Math.sin(time * 0.3 + b.ph * 3) * 12, b.z + Math.sin(b.ph) * b.r);
    b.flame.visible = Math.sin(time * 1.3 + b.ph * 7) > 0.6;
  }
  if (blimp) {
    blimp.a += dt * 16 / blimp.r;
    const x = Math.cos(blimp.a) * blimp.r, z = Math.sin(blimp.a) * blimp.r;
    blimp.g.position.set(x, blimp.y + Math.sin(time * 0.2) * 8, z);
    blimp.g.rotation.y = -blimp.a;   // nose along the circle
  }
  for (const f of flocks) {
    f.a += dt * 0.25;
    const cx = f.cx + Math.cos(f.a) * f.r, cz = f.cz + Math.sin(f.a) * f.r;
    if (player && f.scatter <= 0 && Math.hypot(player.x - cx, player.y - f.y, player.z - cz) < 60) {
      f.scatter = 6; for (const b of f.birds) { b.sx = (Math.random() - 0.5) * 40; b.sy = 10 + Math.random() * 25; b.sz = (Math.random() - 0.5) * 40; }
    }
    if (f.scatter > 0) f.scatter -= dt;
    const sc = f.scatter > 0 ? Math.sin(Math.min(1, (6 - f.scatter) / 1.5) * Math.PI / 2) * smooth(0, 2, f.scatter) : 0;
    f.birds.forEach((b, i) => {
      const flap = Math.sin(time * (f.scatter > 0 ? 18 : 9) + b.ph);
      dummy.position.set(cx + b.ox + b.sx * sc * 3, f.y + b.oy + Math.sin(time + b.ph) * 2 + b.sy * sc * 3, cz + b.oz + b.sz * sc * 3);
      dummy.rotation.set(0, -f.a, 0); dummy.scale.set(1.2, flap * 1.2, 1.2);
      dummy.updateMatrix(); f.mesh.setMatrixAt(i, dummy.matrix);
    });
    f.mesh.instanceMatrix.needsUpdate = true;
  }
  updateTraffic(dt); updateAlienFans(dt); updateSurprises(dt);
  for (const t of waterMats) { t.offset.x = (time * 0.006) % 1; t.offset.y = (time * 0.004) % 1; }
  waveFlags();
  for (const a of anims) a(dt);
}

/* ---------- flying car traffic ----------
   Flying cars cruise big loops high above each map (well above the race gates), each at its
   own height, speed and direction, banking a little through the curve. They are scenery: you
   can fly right through them. */
let traffic = [];
const TRAFFIC_COLORS = [RED, NAVY, GOLD, '#2a9d8f', WHITE, '#ff8a3d', '#8a5cff', '#4cd964'];
function buildTraffic(rnd) {
  traffic = [];
  for (let i = 0; i < 9; i++) {
    const body = TRAFFIC_COLORS[i % TRAFFIC_COLORS.length], mesh = makePlaneMesh('car', { body, wing: WHITE, trim: body === WHITE ? RED : WHITE, disc: NAVY });
    mapGroup.add(mesh);
    traffic.push({ mesh, cx: (rnd() - 0.5) * 1200, cz: (rnd() - 0.5) * 1200, R: 700 + rnd() * 1300, h: 170 + i * 22 + rnd() * 15,
      a: rnd() * TAU, spd: (35 + rnd() * 30) * (rnd() < 0.5 ? 1 : -1), y: null, wob: rnd() * TAU });
  }
}
function updateTraffic(dt) {
  for (const c of traffic) {
    c.a += c.spd / c.R * dt;
    const x = c.cx + Math.cos(c.a) * c.R, z = c.cz + Math.sin(c.a) * c.R;
    const want = Math.max(c.h, floorAt(x, z) + 120) + Math.sin(time * 0.4 + c.wob) * 6;   // climb over mountains, gentle bob
    c.y = c.y === null ? want : c.y + (want - c.y) * Math.min(1, dt * 0.8);
    const dir = Math.sign(c.spd), tx = -Math.sin(c.a) * dir, tz = Math.cos(c.a) * dir;   // direction of travel
    c.mesh.position.set(x, c.y, z);
    c.mesh.rotation.set(0, Math.atan2(-tx, -tz), dir * 0.18);   // nose along the lane, banked into the turn
    const ud = c.mesh.userData; if (ud.hoverMat) ud.hoverMat.opacity = 0.6 + 0.3 * Math.sin(time * 9 + c.wob);
  }
}

/* ---------- scenery per map ----------
   Each builder adds meshes to mapGroup, solids for collision, and sets the map's secret. */
let anims = [], secret = null;
function placeOK(x, z, top, foot) { return Math.abs(x) < HS - 100 && Math.abs(z) < HS - 100 && clearOfPath(x, z, top, foot) && Math.hypot(x - standPos.x, z - standPos.z) > 140; }
function scatter(rnd, n, test, maxTries) {
  const out = [];
  for (let t = 0; t < (maxTries || n * 8) && out.length < n; t++) { const x = (rnd() - 0.5) * 2 * (HS - 200), z = (rnd() - 0.5) * 2 * (HS - 200), g = groundAt(x, z); const o = test(x, z, g, rnd); if (o) out.push(o); }
  return out;
}
function treeLayer(list, foliage, trunkCol, shape) {
  const fgeo = shape === 'pine' ? new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0) : new THREE.IcosahedronGeometry(1, 0);
  instanced(new THREE.CylinderGeometry(0.25, 0.35, 1, 5).translate(0, 0.5, 0), lam(trunkCol), list, (d, o) => { d.position.set(o.x, o.g, o.z); d.scale.set(o.s, o.s * (shape === 'pine' ? 2.2 : 3), o.s); });
  const m = instanced(fgeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), list, (d, o, i, mesh) => {
    if (shape === 'pine') { d.position.set(o.x, o.g + o.s * 1.6, o.z); d.scale.set(o.s * 2.3, o.s * 6.5, o.s * 2.3); }
    else { d.position.set(o.x, o.g + o.s * 3.6, o.z); d.scale.set(o.s * 2.6, o.s * 2.3, o.s * 2.6); }
    d.rotation.y = o.r;
    mesh.setColorAt(i, col(foliage[i % foliage.length]));
  });
  return m;
}

function buildCanyon(rnd) {
  // shrubs along the river and on the mesas, saguaro cacti on top
  const shrubs = scatter(rnd, 900, (x, z, g) => ((g > 1 && g < 9) || (g > 200 && rnd() < 0.25)) ? { x, z, g, s: 1.2 + rnd() * 1.6, r: rnd() * TAU } : null, 9000);
  treeLayer(shrubs, ['#6f8f4a', '#7f9b4f', '#5e7d3e'], '#6b4a2f', 'round');
  const cacti = scatter(rnd, 160, (x, z, g) => g > 200 ? { x, z, g, s: 0.8 + rnd() * 0.6, r: rnd() * TAU } : null, 4000);
  const cmat = lam('#4f7a3a');
  instanced(new THREE.CylinderGeometry(0.7, 0.8, 1, 7).translate(0, 0.5, 0), cmat, cacti, (d, o) => { d.position.set(o.x, o.g, o.z); d.scale.set(o.s, o.s * 9, o.s); });
  instanced(new THREE.CylinderGeometry(0.45, 0.5, 1, 6).translate(0, 0.5, 0), cmat, cacti, (d, o) => { d.position.set(o.x + Math.cos(o.r) * 1.4 * o.s, o.g + o.s * 3.5, o.z + Math.sin(o.r) * 1.4 * o.s); d.scale.set(o.s, o.s * 4, o.s); });
  // tall rock spires on the rim
  const spires = scatter(rnd, 14, (x, z, g) => g > 150 && placeOK(x, z, g + 120, 20) ? { x, z, g, h: 60 + rnd() * 70, r: 10 + rnd() * 8 } : null, 3000);
  instanced(new THREE.CylinderGeometry(0.55, 1, 1, 7).translate(0, 0.5, 0), lam('#b8572f'), spires, (d, o) => { d.position.set(o.x, o.g - 5, o.z); d.scale.set(o.r, o.h, o.r); });
  for (const s of spires) addCyl(s.x, s.z, s.r * 0.85, s.g - 5, s.g + s.h, 'spire');
  // secret: a natural stone arch on a mesa top. Fly through it.
  let A = null;
  for (let t = 0; t < 400 && !A; t++) {
    const a = rnd() * TAU, r = 1300 + rnd() * 500, x = Math.cos(a) * r, z = Math.sin(a) * r, g = groundAt(x, z);
    if (g > 200 && placeOK(x, z, g + 60, 60) && Math.abs(groundAt(x + 50, z) - g) < 25 && Math.abs(groundAt(x - 50, z) - g) < 25) A = { x, z, g, rot: rnd() * Math.PI };
  }
  if (A) {
    const grp = new THREE.Group(); grp.position.set(A.x, A.g - 4, A.z); grp.rotation.y = A.rot; mapGroup.add(grp);
    const rock = lam('#c0602f'), R0 = 40;
    for (let k = 0; k <= 12; k++) {
      const a = Math.PI * k / 12, seg = new THREE.Mesh(new THREE.BoxGeometry(14, 12, 12), rock);
      seg.position.set(Math.cos(a) * R0, Math.sin(a) * R0, 0); seg.rotation.z = a; grp.add(seg);
      const wx = A.x + Math.cos(a) * R0 * Math.cos(A.rot), wz = A.z - Math.cos(a) * R0 * Math.sin(A.rot);
      addSph(wx, A.g - 4 + Math.sin(a) * R0, wz, 7, 'arch');
    }
    secret = { id: 'arch', x: A.x, y: A.g + 14, z: A.z, r: 20, hint: 'A stone arch stands on a mesa near here', sub: 'Fly right through the middle of it' };
  }
}

function buildHarbor(rnd) {
  // city blocks on the land, shorter near the race route
  const bl = [], winTex = canvasTex(64, 128, (g, w, h) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    for (let r = 0; r < 12; r++) for (let c = 0; c < 4; c++) { g.fillStyle = Math.random() < 0.25 ? '#ffe9a8' : '#4d6b8f'; g.fillRect(4 + c * 15, 4 + r * 10.4, 10, 6); }
  });
  for (let bx = -1700; bx < 1700; bx += 140) for (let bz = -1500; bz < 200; bz += 140) {
    for (let q = 0; q < 4; q++) {
      const x = bx + 30 + (q % 2) * 55 + rnd() * 10, z = bz + 30 + Math.floor(q / 2) * 55 + rnd() * 10;
      if (z > harborCoast(x) - 70 || Math.abs(x - HARBOR.chX) < HARBOR.chW + 50 || rnd() < 0.12) continue;
      const g = groundAt(x, z); if (g < 2) continue;
      const dd = Math.hypot(x + 300, z + 500);
      let h = 14 + rnd() * 24 + 190 * Math.exp(-((dd / 650) ** 2)) * (0.4 + rnd() * 0.6);
      const w = 22 + rnd() * 18, d = 22 + rnd() * 18, foot = Math.max(w, d) / 2 + 6;
      const n = nearestPath(x, z);
      if (n.d < foot + 90) { const cap = path.y[n.k] - 30 - g; if (cap < 10 || n.d < foot + 25) continue; h = Math.min(h, cap); }
      if (Math.hypot(x - standPos.x, z - standPos.z) < 150) continue;
      bl.push({ x, z, g, w, d, h, c: ['#e9e4da', '#c9ced6', '#9fb3c8', '#d8c3a5', '#b85c4b', '#7d8fa6', '#f1efe9'][Math.floor(rnd() * 7)] });
    }
  }
  const side = new THREE.MeshLambertMaterial({ map: winTex }), top = lam('#6d7480');
  instanced(unitBox, [side, side, top, top, side, side], bl, (dm, o, i, m) => { dm.position.set(o.x, o.g - 2, o.z); dm.scale.set(o.w, o.h + 2, o.d); m.setColorAt(i, col(o.c)); });
  for (const o of bl) addBox(o.x - o.w / 2, o.x + o.w / 2, o.g - 5, o.g + o.h, o.z - o.d / 2, o.z + o.d / 2, 'building');
  // park trees
  const trees = scatter(rnd, 500, (x, z, g) => g > 3 && z < harborCoast(x) - 20 && placeOK(x, z, g + 16, 4) && !solidHit(x, g + 5, z, 6) ? { x, z, g, s: 1.4 + rnd(), r: rnd() * TAU } : null, 6000);
  treeLayer(trees, ['#4f7f3a', '#5e8f45', '#3f6f33'], '#6b4a2f', 'round');
  // the suspension bridge across the strait: towers, deck, main cables and hangers
  const cx = HARBOR.chX, red = lam('#c8402f'), deckY = 58, towerX = 195, towerH = 150, half = 360;
  const deck = new THREE.Mesh(unitBox, lam('#59606b')); deck.scale.set(half * 2, 4, 18); deck.position.set(cx, deckY, 0); mapGroup.add(deck);
  addBox(cx - half, cx + half, deckY - 1, deckY + 5, -9, 9, 'bridge');
  const rail = new THREE.Mesh(unitBox, red); rail.scale.set(half * 2, 1.4, 1); for (const z of [-9, 9]) { const r = rail.clone(); r.position.set(cx, deckY + 4, z); mapGroup.add(r); }
  for (const sx of [-1, 1]) {
    const tx = cx + sx * towerX;
    for (const z of [-10, 10]) { const leg = new THREE.Mesh(unitBox, red); leg.scale.set(6, towerH + 16, 5); leg.position.set(tx, -16, z); mapGroup.add(leg); addBox(tx - 3, tx + 3, -16, towerH, z - 2.5, z + 2.5, 'tower'); }
    for (const y of [deckY - 6, 100, towerH - 6]) { const bm = new THREE.Mesh(unitBox, red); bm.scale.set(5, 5, 22); bm.position.set(tx, y, 0); mapGroup.add(bm); addBox(tx - 2.5, tx + 2.5, y, y + 5, -11, 11, 'tower'); }
    // anchorage blocks at the ends
    const an = new THREE.Mesh(unitBox, lam('#8c8f94')); an.scale.set(30, 20, 30); an.position.set(cx + sx * (half + 10), deckY - 14, 0); mapGroup.add(an);
    addBox(cx + sx * (half + 10) - 15, cx + sx * (half + 10) + 15, deckY - 14, deckY + 6, -15, 15, 'bridge');
  }
  // main cables: a sagging curve between the tower tops, straight down to the anchorages outside them
  const cableY = x => { const u = Math.abs(x - cx); if (u <= towerX) return deckY + 8 + (towerH - deckY - 8) * (u / towerX) ** 2; return towerH - (u - towerX) / (half - towerX) * (towerH - deckY - 4); };
  const hangers = [];
  for (const z of [-10, 10]) {
    for (let x = cx - half; x < cx + half; x += 12) {
      const y1 = cableY(x), y2 = cableY(x + 12), seg = new THREE.Mesh(unitBox, red);
      const len = Math.hypot(12, y2 - y1); seg.scale.set(0.9, len, 0.9); seg.position.set(x, y1, z); seg.rotation.z = -Math.atan2(12, y2 - y1); mapGroup.add(seg);
      if (Math.abs(x - cx) < towerX - 4 || (Math.abs(x - cx) > towerX + 4)) hangers.push({ x, z, y: deckY + 4, h: Math.max(0, y1 - deckY - 4) });
    }
  }
  instanced(unitBox, lam('#9a3a2c'), hangers, (d, o) => { d.position.set(o.x, o.y, o.z); d.scale.set(0.3, o.h, 0.3); });
  // boats in the harbor
  const boats = [];
  for (let i = 0; i < 14; i++) { for (let t = 0; t < 40; t++) { const x = (rnd() - 0.5) * 3600, z = 500 + rnd() * 1600; if (groundAt(x, z) < -3 && nearestPath(x, z).d > 60) { boats.push({ x, z, r: rnd() * TAU, s: 1 + rnd() * 1.5, sail: rnd() < 0.6 }); break; } } }
  const hull = instanced(new THREE.BoxGeometry(4, 2, 12).translate(0, 0.5, 0), lam(WHITE), boats, (d, o) => { d.position.set(o.x, 0, o.z); d.rotation.y = o.r; d.scale.setScalar(o.s); });
  const sails = boats.filter(b => b.sail);
  const sailGeo = new THREE.BufferGeometry(); sailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 2, -3, 0, 14, 0, 0, 2, 4]), 3)); sailGeo.computeVertexNormals();
  const sailM = instanced(sailGeo, new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }), sails, (d, o, i, m) => { d.position.set(o.x, 0, o.z); d.rotation.y = o.r; d.scale.setScalar(o.s); m.setColorAt(i, col([RED, WHITE, NAVY][i % 3])); });
  anims.push(dt => {   // boats bob gently and drift forward
    boats.forEach((b, i) => { b.x += Math.sin(b.r) * dt * 3 * -1; b.z += Math.cos(b.r) * dt * 3 * -1; dummy.position.set(b.x, Math.sin(time + i) * 0.3, b.z); dummy.rotation.set(Math.sin(time * 0.8 + i) * 0.04, b.r, 0); dummy.scale.setScalar(b.s); dummy.updateMatrix(); hull.setMatrixAt(i, dummy.matrix); });
    hull.instanceMatrix.needsUpdate = true;
    sails.forEach((b, i) => { dummy.position.set(b.x, Math.sin(time + boats.indexOf(b)) * 0.3, b.z); dummy.rotation.set(0, b.r, 0); dummy.scale.setScalar(b.s); dummy.updateMatrix(); sailM.setMatrixAt(i, dummy.matrix); });
    sailM.instanceMatrix.needsUpdate = true;
  });
  // lighthouse on the point
  const lh = new THREE.Group(), lx = -1500, lz = harborCoast(-1500) - 30, lg = groundAt(lx, lz);
  for (let k = 0; k < 6; k++) { const s = new THREE.Mesh(new THREE.CylinderGeometry(3.4 - k * 0.25, 3.6 - k * 0.25, 6, 12).translate(0, 3, 0), lam(k % 2 ? RED : WHITE)); s.position.y = k * 6; lh.add(s); }
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 3, 10), new THREE.MeshBasicMaterial({ color: 0xfff1a8 })); lamp.position.y = 37.5; lh.add(lamp);
  lh.position.set(lx, lg, lz); mapGroup.add(lh); addCyl(lx, lz, 4, lg, lg + 40, 'lighthouse');
  // secret: the torch statue on the island. Touch the flame.
  const I = HARBOR.isl, ig = groundAt(I.x, I.z), st = new THREE.Group(); st.position.set(I.x, ig, I.z); st.rotation.y = -2.3; mapGroup.add(st);
  const stone = lam('#b9b2a2'), copper = lam('#5fa58f');
  const ped = new THREE.Mesh(unitBox, stone); ped.scale.set(26, 28, 26); st.add(ped);
  const robe = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 7, 30, 10).translate(0, 15, 0), copper); robe.position.y = 28; st.add(robe);
  const head = new THREE.Mesh(new THREE.SphereGeometry(3.4, 10, 8), copper); head.position.y = 61.5; st.add(head);
  for (let k = 0; k < 7; k++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(0.6, 3.4, 4), copper); const a = -Math.PI / 2 + (k - 3) * 0.32; sp.position.set(Math.sin(a) * 3.4, 64 + Math.cos(a) * 1.2, Math.cos(a) * 0.5 - 0.6); sp.rotation.z = -a * 0.7; st.add(sp); }
  const arm = new THREE.Mesh(unitBox, copper); arm.scale.set(2.4, 16, 2.4); arm.position.set(4.5, 52, 0); arm.rotation.z = -0.12; st.add(arm);
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 1.2, 2.5, 8), lam(GOLD)); cup.position.set(6.4, 68.5, 0); st.add(cup);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(1.8, 4.5, 8), new THREE.MeshBasicMaterial({ color: 0xffc23a })); flame.position.set(6.4, 72, 0); st.add(flame);
  const tablet = new THREE.Mesh(unitBox, copper); tablet.scale.set(3.4, 6, 1.4); tablet.position.set(-4.4, 42, 2); st.add(tablet);
  addBox(I.x - 13, I.x + 13, ig - 3, ig + 28, I.z - 13, I.z + 13, 'statue'); addCyl(I.x, I.z, 6.5, ig + 28, ig + 65, 'statue');
  st.updateMatrixWorld(true);
  const fp = new THREE.Vector3(); flame.getWorldPosition(fp);
  anims.push(() => { flame.scale.set(1 + Math.sin(time * 9) * 0.12, 1 + Math.sin(time * 7) * 0.2, 1); });
  secret = { id: 'torch', x: fp.x, y: fp.y, z: fp.z, r: 15, hint: 'The torch statue on the island is close', sub: 'Fly right past the flame' };
}

function buildFarm(rnd) {
  const red = lam('#b5302c'), white = lam(WHITE), gray = lam('#7a7f87');
  // barns with silos, farmhouses with trees
  const prism = new THREE.CylinderGeometry(1, 1, 1, 3).rotateZ(Math.PI / 2).rotateX(Math.PI / 6);
  const barns = scatter(rnd, 16, (x, z, g) => placeOK(x, z, g + 40, 30) ? { x, z, g, r: Math.floor(rnd() * 4) * Math.PI / 2 + (rnd() - 0.5) * 0.2 } : null, 3000);
  for (const b of barns) {
    const grp = new THREE.Group(); grp.position.set(b.x, b.g, b.z); grp.rotation.y = b.r; mapGroup.add(grp);
    const body = new THREE.Mesh(unitBox, red); body.scale.set(22, 12, 34); grp.add(body);
    const roof = new THREE.Mesh(prism, gray); roof.scale.set(34, 13, 13); roof.rotation.y = Math.PI / 2; roof.position.y = 15; grp.add(roof);
    const door = new THREE.Mesh(unitBox, white); door.scale.set(8, 9, 0.6); door.position.set(0, 0, 17.2); grp.add(door);
    const silo = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.5, 28, 12).translate(0, 14, 0), lam('#dcdcd6')); silo.position.set(16, 0, -8); grp.add(silo);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(4.6, 12, 6, 0, TAU, 0, Math.PI / 2), lam('#9aa3ad')); dome.position.set(16, 28, -8); grp.add(dome);
    addBox(b.x - 18, b.x + 18, b.g - 3, b.g + 22, b.z - 18, b.z + 18, 'barn');
    const sw = new THREE.Vector3(16, 0, -8).applyAxisAngle(new THREE.Vector3(0, 1, 0), b.r);
    addCyl(b.x + sw.x, b.z + sw.z, 5, b.g, b.g + 33, 'silo');
  }
  const trees = [];
  for (const b of barns) for (let k = 0; k < 6; k++) { const a = rnd() * TAU, r = 34 + rnd() * 20, x = b.x + Math.cos(a) * r, z = b.z + Math.sin(a) * r; if (placeOK(x, z, groundAt(x, z) + 16, 4)) trees.push({ x, z, g: groundAt(x, z), s: 1.5 + rnd(), r: rnd() * TAU }); }
  // windbreak rows along some field edges
  for (let row = 0; row < 14; row++) {
    const x0 = (rnd() - 0.5) * 4200, z0 = (rnd() - 0.5) * 4200, hz = rnd() < 0.5;
    for (let k = 0; k < 22; k++) { const x = x0 + (hz ? k * 14 : 0), z = z0 + (hz ? 0 : k * 14), g = groundAt(x, z); if (g > 1 && placeOK(x, z, g + 18, 4)) trees.push({ x, z, g, s: 1.6 + rnd() * 0.8, r: rnd() * TAU }); }
  }
  treeLayer(trees, ['#3f6f33', '#4f7f3a', '#5a8a40'], '#6b4a2f', 'round');
  // grain elevators: a row of tall concrete bins with a head house
  for (let e = 0; e < 2; e++) {
    let site = null;
    for (let t = 0; t < 600 && !site; t++) { const x = (rnd() - 0.5) * 2200, z = (rnd() - 0.5) * 1800, g = groundAt(x, z); if (placeOK(x, z, g + 80, 60)) site = { x, z, g }; }
    if (!site) continue;
    const conc = lam('#e3dfd4');
    for (let k = 0; k < 5; k++) {
      const x = site.x + (k - 2) * 15.5, bin = new THREE.Mesh(new THREE.CylinderGeometry(7.6, 7.6, 52, 14).translate(0, 26, 0), conc); bin.position.set(x, site.g, site.z); mapGroup.add(bin);
      addCyl(x, site.z, 7.8, site.g - 2, site.g + 52, 'elevator');
    }
    const hh = new THREE.Mesh(unitBox, lam('#d4cfc2')); hh.scale.set(12, 72, 12); hh.position.set(site.x + 44, site.g, site.z); mapGroup.add(hh);
    addBox(site.x + 38, site.x + 50, site.g - 2, site.g + 72, site.z - 6, site.z + 6, 'elevator');
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(60, 9), new THREE.MeshLambertMaterial({ map: canvasTex(512, 80, (g, w, h) => { g.fillStyle = NAVY; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = '56px Anton, Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('HEARTLAND CO-OP', w / 2, h / 2 + 3); }) }));
    sign.position.set(site.x, site.g + 44, site.z + 7.7); mapGroup.add(sign);
  }
  // wind turbines in a long row east of the course, blades turning
  const blade = new THREE.BoxGeometry(1.6, 40, 0.5).translate(0, 20, 0);
  for (let k = 0; k < 9; k++) {
    const x = 1560 + (k % 2) * 90, z = -1150 + k * 290, g = groundAt(x, z);
    if (!placeOK(x, z, g + 130, 45)) continue;
    const tw = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 2.6, 88, 10).translate(0, 44, 0), white); tw.position.set(x, g, z); mapGroup.add(tw);
    const nac = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 10), white); nac.position.set(x, g + 89, z - 1); mapGroup.add(nac);
    const rotor = new THREE.Group(); rotor.position.set(x, g + 89, z - 6.5); mapGroup.add(rotor);
    for (let b = 0; b < 3; b++) { const bl = new THREE.Mesh(blade, white); bl.rotation.z = b * TAU / 3; rotor.add(bl); }
    const tip = new THREE.Mesh(new THREE.BoxGeometry(1.7, 5, 0.6).translate(0, 37.5, 0), lam(RED)); for (let b = 0; b < 3; b++) { const t2 = tip.clone(); t2.rotation.z = b * TAU / 3; rotor.add(t2); }
    const spd = 0.9 + rnd() * 0.4, ph = rnd() * TAU;
    anims.push(dt => { rotor.rotation.z = ph + time * spd; });
    addCyl(x, z, 3, g - 2, g + 88, 'turbine'); addBox(x - 2.5, x + 2.5, g + 86, g + 92, z - 7, z + 5, 'turbine');
  }
  // the county fair behind the grandstand: ferris wheel, striped tents, a big top
  const S = standPos, back = { x: Math.sin(S.face) * -1, z: Math.cos(S.face) * -1 }, side = { x: Math.cos(S.face), z: -Math.sin(S.face) };
  const fx = S.x + back.x * 130, fz = S.z + back.z * 130, fg = groundAt(fx, fz);
  const wheel = new THREE.Group(); wheel.position.set(fx + side.x * 60, fg + 34, fz + side.z * 60); wheel.rotation.y = S.face; mapGroup.add(wheel);
  const spin = new THREE.Group(); wheel.add(spin);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(28, 0.8, 6, 32), lam(WHITE)); spin.add(ring);
  const ring2 = ring.clone(); ring2.position.z = 3; spin.add(ring2);
  const cars = [];
  for (let k = 0; k < 12; k++) {
    const a = k * TAU / 12, sp = new THREE.Mesh(unitBox, lam(WHITE)); sp.scale.set(0.5, 28, 0.5); sp.rotation.z = a; spin.add(sp);
    const car = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3, 3.4), lam([RED, NAVY, GOLD][k % 3])); car.position.set(Math.sin(a) * 28, -Math.cos(a) * 28, 1.5); spin.add(car); cars.push(car);
  }
  for (const s of [-1, 1]) { const leg = new THREE.Mesh(unitBox, lam('#cfd4dc')); leg.scale.set(1.4, 38, 1.4); leg.position.set(s * 12, -34, -2); leg.rotation.z = s * 0.33; wheel.add(leg); }
  anims.push(dt => { spin.rotation.z = time * 0.18; for (const c of cars) c.rotation.z = -spin.rotation.z; });
  addBox(wheel.position.x - 30, wheel.position.x + 30, fg - 2, fg + 64, wheel.position.z - 30, wheel.position.z + 30, 'ferris');
  const tentTex = (a, b) => canvasTex(128, 32, (g, w, h) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? a : b; g.fillRect(i * 16, 0, 16, h); } });
  const tmatA = new THREE.MeshLambertMaterial({ map: tentTex(WHITE, RED) }), tmatB = new THREE.MeshLambertMaterial({ map: tentTex(WHITE, NAVY) });
  for (let k = 0; k < 8; k++) {
    const x = fx - side.x * (20 + k * 16) + back.x * ((k % 2) * 20), z = fz - side.z * (20 + k * 16) + back.z * ((k % 2) * 20), g = groundAt(x, z);
    const t = new THREE.Mesh(new THREE.ConeGeometry(7, 8, 8).translate(0, 4, 0), k % 2 ? tmatA : tmatB); t.position.set(x, g + 4, z); mapGroup.add(t);
    const w = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 4, 8, 1, true).translate(0, 2, 0), lam(WHITE)); w.position.set(x, g, z); mapGroup.add(w);
  }
  const bigx = fx - side.x * 30 + back.x * 60, bigz = fz - side.z * 30 + back.z * 60, bigg = groundAt(bigx, bigz);
  const big = new THREE.Mesh(new THREE.ConeGeometry(22, 16, 12).translate(0, 8, 0), tmatA); big.position.set(bigx, bigg + 9, bigz); mapGroup.add(big);
  const bigw = new THREE.Mesh(new THREE.CylinderGeometry(22, 22, 9, 12, 1, true).translate(0, 4.5, 0), lam(NAVY)); bigw.position.set(bigx, bigg, bigz); mapGroup.add(bigw);
  addFlag(mapGroup, bigx, bigg + 25, bigz, 8);
  addCyl(bigx, bigz, 22, bigg - 2, bigg + 26, 'tent');
  // cows in the pastures
  const cows = scatter(rnd, 60, (x, z, g) => g > 2 && placeOK(x, z, g + 5, 2) ? { x, z, g, r: rnd() * TAU } : null, 2000);
  instanced(new THREE.BoxGeometry(1.4, 1.3, 2.6).translate(0, 1.2, 0), lam('#f2f2ee'), cows, (d, o) => { d.position.set(o.x, o.g, o.z); d.rotation.y = o.r; });
  instanced(new THREE.BoxGeometry(1.5, 0.9, 1.2).translate(0, 1.4, 0), lam('#222'), cows, (d, o) => { d.position.set(o.x + Math.sin(o.r) * 0.6, o.g, o.z + Math.cos(o.r) * 0.6); d.rotation.y = o.r; });
  // secret: a crop circle. Fly low over it and something visits.
  let C = null;
  for (let t = 0; t < 400 && !C; t++) { const x = (rnd() - 0.5) * 3600, z = (rnd() - 0.5) * 3600, g = groundAt(x, z); if (g > 4 && g < 60 && placeOK(x, z, g + 60, 80) && Math.abs(groundAt(x + 40, z) - g) < 4 && Math.abs(groundAt(x, z + 40) - g) < 4) C = { x, z, g }; }
  if (C) {
    const pale = new THREE.MeshBasicMaterial({ color: col('#f3e7b0'), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 });
    const circles = [[0, 0, 26, 30], [0, 0, 8, 12], [44, 0, 0, 9], [-30, 30, 0, 7], [-30, -30, 0, 7]];
    for (const [ox, oz, r0, r1] of circles) { const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 40), pale); m.rotation.x = -Math.PI / 2; m.position.set(C.x + ox, groundAt(C.x + ox, C.z + oz) + 0.6, C.z + oz); mapGroup.add(m); }
    const ufo = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.SphereGeometry(9, 20, 8), lam('#b9c3cf')); disc.scale.y = 0.28; ufo.add(disc);
    const domeU = new THREE.Mesh(new THREE.SphereGeometry(3.6, 14, 8, 0, TAU, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: col('#7ff0c8'), emissive: col('#1d6b52') })); domeU.position.y = 1.4; ufo.add(domeU);
    for (let k = 0; k < 8; k++) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.7, 6, 4), new THREE.MeshBasicMaterial({ color: k % 2 ? 0xff5050 : 0xfff07a })); l.position.set(Math.cos(k * TAU / 8) * 8.2, -0.4, Math.sin(k * TAU / 8) * 8.2); ufo.add(l); }
    ufo.position.set(C.x, C.g - 30, C.z); ufo.visible = false; mapGroup.add(ufo);
    const fxU = { t: -1 };
    anims.push(dt => {
      if (fxU.t < 0) return;
      fxU.t += dt; ufo.visible = true; ufo.rotation.y += dt * 4;
      const t = fxU.t;
      ufo.position.set(C.x + (t > 4 ? (t - 4) ** 2 * 60 : 0), C.g + Math.min(t, 2) * 30 + (t > 4 ? (t - 4) ** 2 * 80 : Math.sin(t * 3) * 3), C.z);
      if (t > 8) { ufo.visible = false; fxU.t = -1; }
    });
    secret = { id: 'ufo', x: C.x, y: C.g + 18, z: C.z, r: 60, low: 45, hint: 'Strange shapes in a field near here', sub: 'Fly in low over the crop circle', onFind: () => { fxU.t = 0; sfx('ufo'); } };
  }
}

function buildLake(rnd) {
  // pine forest on the slopes
  const pines = scatter(rnd, 2600, (x, z, g) => {
    if (g < 4 || g > 430 + rnd() * 60) return null;
    const sl = Math.abs(groundAt(x + 20, z) - g) + Math.abs(groundAt(x, z + 20) - g); if (sl > 30) return null;
    const s = 1.4 + rnd() * 1.4;
    return placeOK(x, z, g + s * 8.5, 4) ? { x, z, g, s, r: rnd() * TAU } : null;
  }, 14000);
  treeLayer(pines, ['#24502a', '#2d5f30', '#1f4526', '#33683a'], '#5a3d26', 'pine');
  // the dam across the gorge throat
  const conc = lam('#cfcabd');
  const dam = new THREE.Mesh(unitBox, conc); dam.scale.set(470, 72, 16); dam.position.set(0, -66, 750); mapGroup.add(dam);
  const walk = new THREE.Mesh(unitBox, lam('#9a958a')); walk.scale.set(470, 1.4, 18); walk.position.set(0, 6, 750); mapGroup.add(walk);
  const face = new THREE.Mesh(unitBox, lam('#bdb7a8')); face.scale.set(420, 50, 22); face.position.set(0, -66, 765); face.rotation.x = -0.32; mapGroup.add(face);
  for (let k = -3; k <= 3; k++) { const p = new THREE.Mesh(unitBox, conc); p.scale.set(3, 4, 3); p.position.set(k * 60, 7, 742); mapGroup.add(p); }
  addBox(-235, 235, -70, 7.5, 742, 758, 'dam'); addBox(-210, 210, -70, -20, 758, 780, 'dam');
  // spillway foam at the bottom of the dam
  const foam = new THREE.Mesh(new THREE.PlaneGeometry(160, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7 })); foam.rotation.x = -Math.PI / 2; foam.position.set(0, -59.5, 800); mapGroup.add(foam);
  // cabins and docks around the shore, a fire lookout on a peak
  for (let k = 0; k < 10; k++) {
    let p = null;
    for (let t = 0; t < 200 && !p; t++) { const a = rnd() * TAU, r = LAKE.r + 30 + rnd() * 120, x = LAKE.x + Math.cos(a) * r, z = LAKE.z + Math.sin(a) * r, g = groundAt(x, z); if (g > 2 && g < 40 && placeOK(x, z, g + 12, 10)) p = { x, z, g, a }; }
    if (!p) continue;
    const c = new THREE.Group(); c.position.set(p.x, p.g, p.z); c.rotation.y = -p.a + Math.PI / 2; mapGroup.add(c);
    const body = new THREE.Mesh(unitBox, lam('#8a5a32')); body.scale.set(10, 6, 8); c.add(body);
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 3).rotateZ(Math.PI / 2).rotateX(Math.PI / 6), lam(k % 2 ? RED : '#3d4a5c')); roof.scale.set(11, 6, 6); roof.position.y = 7.5; c.add(roof);
    addBox(p.x - 7, p.x + 7, p.g - 2, p.g + 11, p.z - 7, p.z + 7, 'cabin');
  }
  let peak = { x: 0, z: 0, g: -1e9 };
  for (let t = 0; t < 400; t++) { const x = (rnd() - 0.5) * 3000, z = (rnd() - 0.5) * 3000, g = groundAt(x, z); if (g > peak.g && g < 700 && placeOK(x, z, g + 30, 20)) peak = { x, z, g }; }
  if (peak.g > 0) {
    const lk = new THREE.Group(); lk.position.set(peak.x, peak.g, peak.z); mapGroup.add(lk);
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const l = new THREE.Mesh(unitBox, lam('#6b5a48')); l.scale.set(0.6, 18, 0.6); l.position.set(a * 3, 0, b * 3); lk.add(l); }
    const cab = new THREE.Mesh(unitBox, lam('#e9e4d8')); cab.scale.set(8, 5, 8); cab.position.y = 18; lk.add(cab);
    addFlag(lk, 0, 23, 0, 6);
    addBox(peak.x - 5, peak.x + 5, peak.g - 2, peak.g + 30, peak.z - 5, peak.z + 5, 'lookout');
  }
  // boats on the lake
  const boats = [];
  for (let i = 0; i < 8; i++) { const a = rnd() * TAU, r = rnd() * (LAKE.r - 150); boats.push({ a, r, x: LAKE.x + Math.cos(a) * r, z: LAKE.z + Math.sin(a) * r }); }
  const bm = instanced(new THREE.BoxGeometry(2.4, 1.2, 6).translate(0, 0.3, 0), lam(WHITE), boats, (d, o) => { d.position.set(o.x, 0, o.z); d.rotation.y = o.a; });
  anims.push(dt => { boats.forEach((b, i) => { b.a += dt * 0.01; dummy.position.set(LAKE.x + Math.cos(b.a) * b.r, Math.sin(time + i) * 0.2, LAKE.z + Math.sin(b.a) * b.r); dummy.rotation.set(0, -b.a, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); bm.setMatrixAt(i, dummy.matrix); }); bm.instanceMatrix.needsUpdate = true; });
  // secret: Bigfoot in a forest clearing. Fly low past and he waves, then runs off.
  let B = null;
  for (let t = 0; t < 1200 && !B; t++) { const x = (rnd() - 0.5) * 3600, z = (rnd() - 0.5) * 3600, g = groundAt(x, z); if (g > 60 && g < 300 && placeOK(x, z, g + 60, 90) && Math.abs(groundAt(x + 15, z) - g) < 8) B = { x, z, g }; }
  if (B) {
    const bf = new THREE.Group(), fur = lam('#5a3a22');
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.6, 1.6).translate(0, 4.2, 0), fur); bf.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.95, 8, 6), fur); head.position.y = 6.7; bf.add(head);
    const face = new THREE.Mesh(new THREE.BoxGeometry(1, 0.7, 0.3), lam('#b08a6a')); face.position.set(0, 6.6, 0.8); bf.add(face);
    const legs = []; for (const s of [-1, 1]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.6, 0.9).translate(0, -1.3, 0), fur); l.position.set(s * 0.7, 2.5, 0); bf.add(l); legs.push(l); }
    const arms = []; for (const s of [-1, 1]) { const a = new THREE.Mesh(new THREE.BoxGeometry(0.7, 3.2, 0.7).translate(0, -1.6, 0), fur); a.position.set(s * 1.7, 5.8, 0); bf.add(a); arms.push(a); }
    bf.scale.setScalar(1.6); bf.position.set(B.x, B.g, B.z); mapGroup.add(bf);
    const fxB = { t: -1, a: 0 };
    anims.push(dt => {
      if (fxB.t < 0) { arms[0].rotation.x = Math.sin(time) * 0.1; return; }
      fxB.t += dt; const t = fxB.t;
      if (t < 2.5) { arms[1].rotation.z = 2.6 + Math.sin(t * 12) * 0.4; if (player) bf.rotation.y = Math.atan2(player.x - bf.position.x, player.z - bf.position.z); }
      else if (t < 7) { arms[1].rotation.z = 0; const run = Math.sin(t * 10); legs[0].rotation.x = run * 0.7; legs[1].rotation.x = -run * 0.7; arms[0].rotation.x = -run * 0.6; arms[1].rotation.x = run * 0.6;
        bf.position.x += Math.sin(bf.rotation.y + Math.PI) * dt * 9; bf.position.z += Math.cos(bf.rotation.y + Math.PI) * dt * 9; bf.position.y = groundAt(bf.position.x, bf.position.z); }
      else { bf.visible = false; fxB.t = -1; }
    });
    secret = { id: 'bigfoot', x: B.x, y: B.g + 10, z: B.z, r: 140, low: 90, hint: 'Something big is hiding in these woods', sub: 'Fly low over the forest clearings', onFind: () => { fxB.t = 0; sfx('roar'); } };
  }
}

/* ---------- plane models ----------
   Low-poly, built from boxes, cylinders and cones. Local forward is -z, up is +y,
   roughly real size in meters. userData: prop (spins), flame (boost), smoke (emitter points). */
const PV = new THREE.Vector3();
function bx(w, h, d, mat, x, y, z) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; }
function cylZ(rRear, rFront, len, mat, x, y, z, seg = 12) { const m = new THREE.Mesh(new THREE.CylinderGeometry(rRear, rFront, len, seg), mat); m.rotation.x = Math.PI / 2; m.position.set(x, y, z); return m; }
const starGeo = (() => { const s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.42 : 1; i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r); } return new THREE.ShapeGeometry(s); })();
function starDecal(g, x, y, z, r, disc, up = true) {
  const dm = new THREE.Mesh(new THREE.CircleGeometry(r * 1.3, 20), lam(disc)); dm.rotation.x = up ? -Math.PI / 2 : Math.PI / 2; dm.position.set(x, y, z); g.add(dm);
  const st = new THREE.Mesh(starGeo, lam(WHITE)); st.scale.setScalar(r); st.rotation.x = up ? -Math.PI / 2 : Math.PI / 2; st.position.set(x, y + (up ? 0.02 : -0.02), z); g.add(st);
}
function propeller(g, z, len, blades, mat) {
  const p = new THREE.Group(); p.position.set(0, 0, z);
  for (let b = 0; b < blades; b++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(0.22, len, 0.06).translate(0, len / 2, 0), mat); bl.rotation.z = b * TAU / blades; p.add(bl); }
  const disc = new THREE.Mesh(new THREE.CircleGeometry(len, 20), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.15, depthWrite: false })); p.add(disc);
  g.add(p); return p;
}
const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa630, transparent: true, opacity: 0.85 });
function jetFlame(g, x, y, z, r, len) { const f = new THREE.Mesh(new THREE.ConeGeometry(r, len, 10).rotateX(-Math.PI / 2).translate(0, 0, len / 2), flameMat); f.position.set(x, y, z); f.visible = false; g.add(f); return f; }
const glass = () => new THREE.MeshLambertMaterial({ color: col('#9cc9f0'), emissive: col('#123a66') });
const LIVERY = {
  player: { body: NAVY, wing: WHITE, trim: RED, disc: NAVY },
  ai: [{ body: RED, wing: WHITE, trim: NAVY, disc: NAVY }, { body: GOLD, wing: NAVY, trim: WHITE, disc: RED }, { body: WHITE, wing: RED, trim: NAVY, disc: NAVY },
    { body: '#2a9d8f', wing: WHITE, trim: '#e76f51', disc: '#264653' }, { body: '#ff8a3d', wing: '#1d1d1d', trim: WHITE, disc: '#1d1d1d' }]
};
function makePlaneMesh(type, L) {
  const g = new THREE.Group(); g.rotation.order = 'YXZ';
  const body = lam(L.body), wing = lam(L.wing), trim = lam(L.trim), dark = lam('#2a2a2e');
  const ud = { prop: null, flames: [], smoke: [[0, 0, 3]] };
  if (type === 'racer') {
    g.add(cylZ(0.32, 0.82, 6.2, body, 0, 0, 0.4));
    g.add(new THREE.Mesh(new THREE.ConeGeometry(0.55, 1, 12).rotateX(-Math.PI / 2).translate(0, 0, -3.3), trim));
    const cnp = new THREE.Mesh(new THREE.SphereGeometry(0.58, 12, 8), glass()); cnp.scale.set(1, 0.75, 1.7); cnp.position.set(0, 0.62, -0.2); g.add(cnp);
    g.add(bx(8.2, 0.16, 1.5, wing, 0, -0.38, -0.5)); g.add(bx(0.5, 0.2, 1.5, trim, -4.1, -0.38, -0.5)); g.add(bx(0.5, 0.2, 1.5, trim, 4.1, -0.38, -0.5));
    g.add(bx(8.22, 0.17, 0.3, trim, 0, -0.38, 0.1));
    const fin = bx(0.12, 1.5, 1.1, body, 0, 0.9, 3.05); fin.rotation.x = 0.3; g.add(fin);
    g.add(bx(0.14, 0.4, 1.0, trim, 0, 1.5, 3.25)); g.add(bx(2.9, 0.1, 0.8, wing, 0, 0.1, 3.1));
    starDecal(g, -2.8, -0.28, -0.5, 0.45, L.disc); starDecal(g, 2.8, -0.28, -0.5, 0.45, L.disc);
    for (const s of [-1, 1]) { g.add(bx(0.12, 0.9, 0.12, dark, s * 0.9, -0.9, -1.2)); g.add(bx(0.2, 0.42, 0.42, dark, s * 0.9, -1.35, -1.2)); }
    ud.prop = propeller(g, -3.6, 1.5, 2, dark); ud.smoke = [[0, 0, 3.6]];
  } else if (type === 'bi') {
    g.add(bx(1.0, 1.05, 5.8, body, 0, 0, 0.6)); g.add(cylZ(0.62, 0.62, 0.8, dark, 0, 0, -2.6));
    g.add(bx(9, 0.14, 1.45, wing, 0, 1.4, -0.9)); g.add(bx(8.6, 0.14, 1.45, wing, 0, -0.5, -0.6));
    for (const s of [-1, 1]) for (const xx of [1.6, 3.6]) { const st = bx(0.1, 1.8, 0.1, dark, s * xx, 0.45, -0.75); st.rotation.x = 0.08; g.add(st); }
    g.add(bx(9.02, 0.15, 0.3, trim, 0, 1.4, -0.35));
    g.add(bx(0.12, 1.3, 1.0, trim, 0, 0.85, 3.3)); g.add(bx(2.8, 0.1, 0.8, trim, 0, 0.3, 3.3));
    g.add(bx(0.5, 0.4, 0.6, dark, 0, 0.62, 0.3));
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), lam('#7a4a2e')); head.position.set(0, 0.85, 0.3); g.add(head);
    starDecal(g, -3, 1.48, -0.9, 0.45, L.disc); starDecal(g, 3, 1.48, -0.9, 0.45, L.disc);
    for (const s of [-1, 1]) { g.add(bx(0.1, 1, 0.1, dark, s * 0.8, -1.0, -1.0)); g.add(cylZ(0.4, 0.4, 0.2, dark, s * 0.8, -1.5, -1.0).rotateY(0)); }
    ud.prop = propeller(g, -3.05, 1.45, 2, lam('#6b4a2f')); ud.smoke = [[0, 0, 3.6]];
  } else if (type === 'ww2') {
    g.add(cylZ(0.38, 0.95, 8.4, body, 0, 0, 0.3));
    g.add(new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.1, 12).rotateX(-Math.PI / 2).translate(0, 0, -4.5), trim));
    const cnp = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 8), glass()); cnp.scale.set(1, 0.8, 2); cnp.position.set(0, 0.75, -0.6); g.add(cnp);
    for (const s of [-1, 1]) { const w = bx(5.4, 0.2, 1.9, wing, s * 2.9, -0.4, -0.8); w.rotation.z = s * 0.06; g.add(w); g.add(bx(0.6, 0.22, 1.2, trim, s * 5.6, -0.25, -0.6)); }
    g.add(bx(1.0, 0.5, 2, dark, 0, -0.85, 0)); // radiator scoop
    const fin = bx(0.14, 1.7, 1.4, body, 0, 1.0, 3.8); fin.rotation.x = 0.25; g.add(fin);
    for (let k = 0; k < 3; k++) g.add(bx(0.15, 0.24, 1.2, k % 2 ? lam(WHITE) : trim, 0, 0.5 + k * 0.4, 3.9));
    g.add(bx(3.4, 0.12, 1.0, wing, 0, 0.1, 3.8));
    starDecal(g, -3.6, -0.27, -0.8, 0.55, L.disc); starDecal(g, 3.6, -0.27, -0.8, 0.55, L.disc);
    ud.prop = propeller(g, -5.0, 1.8, 3, dark); ud.smoke = [[0, 0, 4.4]];
  } else if (type === 'jet' || type === 'stunt') {
    const big = type === 'jet', len = big ? 13 : 10.5;
    g.add(cylZ(0.75, big ? 0.95 : 0.8, len, body, 0, 0, 0.6));
    g.add(new THREE.Mesh(new THREE.ConeGeometry(big ? 0.95 : 0.8, big ? 3.6 : 2.8, 14).rotateX(-Math.PI / 2).translate(0, 0, -len / 2 - (big ? 1.2 : 0.8)), body));
    const cnp = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 8), glass()); cnp.scale.set(1, 0.8, 2.6); cnp.position.set(0, 0.8, -len / 2 + 2.6); g.add(cnp);
    // swept wings from a flat shape
    const ws = new THREE.Shape(); if (big) { ws.moveTo(0, -2.2); ws.lineTo(5.6, 2.6); ws.lineTo(5.6, 3.6); ws.lineTo(0, 4.2); } else { ws.moveTo(0, -1.2); ws.lineTo(4.4, 1.8); ws.lineTo(4.4, 2.7); ws.lineTo(0, 3.0); }
    const wg = new THREE.ExtrudeGeometry(ws, { depth: 0.18, bevelEnabled: false });
    for (const s of [-1, 1]) { const w = new THREE.Mesh(wg, wing); w.rotation.x = Math.PI / 2; w.scale.x = s; w.position.set(0, -0.1, -0.4); g.add(w); }
    const tipX = big ? 5.6 : 4.4;
    for (const s of [-1, 1]) g.add(bx(0.24, 0.24, 1.2, trim, s * tipX, -0.1, (big ? 2.7 : 1.9) - 0.4));
    const fs = new THREE.Shape(); fs.moveTo(0, 0); fs.lineTo(big ? 2.6 : 2.2, 0); fs.lineTo(big ? 3.2 : 2.8, big ? 2.4 : 2.1); fs.lineTo(big ? 2.2 : 1.9, big ? 2.4 : 2.1);
    const fg = new THREE.ExtrudeGeometry(fs, { depth: 0.14, bevelEnabled: false });
    const fins = big ? [[-0.9, -0.3], [0.9, 0.3]] : [[0, 0]];
    for (const [fx, tilt] of fins) { const f = new THREE.Mesh(fg, trim); f.rotation.y = -Math.PI / 2; f.rotation.order = 'YXZ'; f.position.set(fx, 0.5, len / 2 - (big ? 3.2 : 2.6)); f.rotation.z = tilt; g.add(f); }
    const hs = new THREE.Shape(); hs.moveTo(0, 0); hs.lineTo(2.2, 1.2); hs.lineTo(2.2, 1.9); hs.lineTo(0, 1.9);
    const hg = new THREE.ExtrudeGeometry(hs, { depth: 0.12, bevelEnabled: false });
    for (const s of [-1, 1]) { const h = new THREE.Mesh(hg, wing); h.rotation.x = Math.PI / 2; h.scale.x = s; h.position.set(0, 0, len / 2 - 2.2); g.add(h); }
    if (big) { for (const s of [-1, 1]) g.add(bx(0.8, 0.9, 3, dark, s * 1.15, -0.2, -1.2)); }
    starDecal(g, -2.4, 0.1, 1.4, big ? 0.55 : 0.45, L.disc); starDecal(g, 2.4, 0.1, 1.4, big ? 0.55 : 0.45, L.disc);
    g.add(cylZ(0.7, 0.7, 0.6, dark, 0, 0, len / 2 + 0.6));
    ud.flames.push(jetFlame(g, 0, 0, len / 2 + 0.9, 0.62, big ? 5 : 3.5));
    ud.smoke = type === 'stunt' ? [[-2.6, -0.1, 2.6, RED], [0, 0, len / 2 + 1, WHITE], [2.6, -0.1, 2.6, NAVY]] : [[0, 0, len / 2 + 1]];
  } else if (type === 'rocket') {
    // a retro rocket ship: white body with red and navy bands, a red nose cone, four swept fins,
    // portholes, a pilot bubble and an engine bell with a flame that never goes out
    const len = 8;
    g.add(cylZ(1.05, 1.05, len, lam(WHITE), 0, 0, 0.4, 16));
    g.add(new THREE.Mesh(new THREE.ConeGeometry(1.05, 3.4, 16).rotateX(-Math.PI / 2).translate(0, 0, -len / 2 + 0.4 - 1.7), lam(RED)));
    g.add(cylZ(1.1, 1.1, 0.6, lam(RED), 0, 0, -1.6, 16)); g.add(cylZ(1.1, 1.1, 0.6, lam(NAVY), 0, 0, -0.8, 16));
    g.add(cylZ(1.1, 1.1, 0.5, lam(RED), 0, 0, 2.6, 16));
    for (let k = 0; k < 3; k++) { const ph = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), glass()); ph.position.set(0.98, 0.2, -0.2 + k * 0.9); ph.scale.set(0.4, 1, 1); g.add(ph); const ph2 = ph.clone(); ph2.position.x = -0.98; g.add(ph2); }
    const cnp = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 8), glass()); cnp.scale.set(1, 0.75, 1.5); cnp.position.set(0, 0.95, -2.2); g.add(cnp);
    const fs = new THREE.Shape(); fs.moveTo(0, 0); fs.lineTo(2.2, 0); fs.lineTo(3.0, 2.4); fs.lineTo(2.1, 2.4);
    const fg = new THREE.ExtrudeGeometry(fs, { depth: 0.16, bevelEnabled: false }).translate(0, 0, -0.08);
    for (let k = 0; k < 4; k++) {
      const holder = new THREE.Group(); holder.position.set(0, 0, len / 2 - 2.0); holder.rotation.z = Math.PI / 4 + k * Math.PI / 2; g.add(holder);
      const f = new THREE.Mesh(fg, lam(k % 2 ? NAVY : RED)); f.rotation.y = -Math.PI / 2; f.position.set(0, 0.95, 0); holder.add(f);
    }
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.0, 1.1, 14, 1, true), new THREE.MeshLambertMaterial({ color: col('#8a929c'), side: THREE.DoubleSide }));
    bell.rotation.x = Math.PI / 2; bell.position.set(0, 0, len / 2 + 0.9); g.add(bell);
    ud.flames.push(jetFlame(g, 0, 0, len / 2 + 1.3, 0.85, 4.5));
    const core = jetFlame(g, 0, 0, len / 2 + 1.3, 0.4, 2.6); core.material = new THREE.MeshBasicMaterial({ color: 0xfff3b0 }); ud.flames.push(core);
    ud.rocket = true; ud.smoke = [[0, 0, len / 2 + 2.5]];
  } else if (type === 'car') {
    // a retro flying car: long body with tail fins and chrome trim, a bubble roof with a driver,
    // four wheels turned flat as glowing hover pads, and a little jet out the back
    const body = lam(L.body), trim = lam(L.trim), chrome = lam('#dfe3e8'), dark = lam('#26282c');
    g.add(bx(2.1, 0.75, 5.0, body, 0, 0, 0));                  // main body
    g.add(bx(2.0, 0.5, 1.6, body, 0, 0.55, -1.2));             // hood bulge
    g.add(bx(2.12, 0.18, 5.02, trim, 0, 0.05, 0));             // side stripe
    g.add(bx(2.2, 0.25, 0.3, chrome, 0, -0.1, -2.55)); g.add(bx(2.2, 0.25, 0.3, chrome, 0, -0.1, 2.55));   // bumpers
    for (const sx of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.9, 1.4), body); fin.position.set(sx * 0.95, 0.75, 2.0); fin.rotation.x = 0.35; g.add(fin);
      g.add(bx(0.3, 0.2, 0.08, new THREE.MeshBasicMaterial({ color: 0xff3a30 }), sx * 0.75, 0.05, 2.56));   // tail lights
      g.add(bx(0.32, 0.22, 0.08, new THREE.MeshBasicMaterial({ color: 0xfff6c8 }), sx * 0.75, 0.05, -2.56)); // headlights
    }
    const roof = new THREE.Mesh(new THREE.SphereGeometry(0.85, 14, 10, 0, TAU, 0, Math.PI / 2), glass()); roof.scale.set(1, 0.8, 1.5); roof.position.set(0, 0.38, 0.4); g.add(roof);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), lam('#f1c7a5')); head.position.set(0, 0.75, 0.2); g.add(head);
    starDecal(g, 0, 0.81, -1.2, 0.35, L.disc);
    // hover pads where the wheels were: dark tire, glowing ring underneath
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x6fd8ff, transparent: true, opacity: 0.85 });
    ud.hover = [];
    for (const [hx, hz] of [[-1.05, -1.6], [1.05, -1.6], [-1.05, 1.6], [1.05, 1.6]]) {
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.28, 16), dark); tire.position.set(hx, -0.45, hz); g.add(tire);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.46, 18).rotateX(Math.PI / 2), glowMat); ring.position.set(hx, -0.61, hz); g.add(ring);
      ud.hover.push(ring);
    }
    g.add(cylZ(0.28, 0.32, 0.6, chrome, 0, 0.05, 2.75));
    ud.flames.push(jetFlame(g, 0, 0.05, 3.05, 0.22, 1.6));
    ud.hoverMat = glowMat; ud.smoke = [[0, 0.05, 3.2]];
    g.scale.setScalar(1.5);
  } else if (type === 'chair') {
    // a folding lawn chair with red, white and blue webbing, a pilot in sunglasses, and two jets
    const alu = lam('#d9dde3');
    g.add(bx(1.4, 0.1, 0.1, alu, 0, 0, -0.7)); g.add(bx(1.4, 0.1, 0.1, alu, 0, 0, 0.7));
    for (const s of [-1, 1]) { g.add(bx(0.1, 0.1, 1.5, alu, s * 0.7, 0, 0)); g.add(bx(0.1, 0.1, 1.1, alu, s * 0.7, 0.55, -0.1)); const bk = bx(0.1, 1.5, 0.1, alu, s * 0.7, 0.7, 0.75); bk.rotation.x = -0.25; g.add(bk); }
    for (let k = 0; k < 5; k++) { g.add(bx(1.38, 0.05, 0.24, lam([RED, WHITE, NAVY][k % 3]), 0, 0.04, -0.56 + k * 0.28)); const wb = bx(1.38, 0.24, 0.05, lam([RED, WHITE, NAVY][(k + 1) % 3]), 0, 0.25 + k * 0.27, 0.78 + k * 0.07); wb.rotation.x = -0.25; g.add(wb); }
    g.add(bx(0.6, 0.75, 0.4, lam('#ff8a3d'), 0, 0.45, 0.35)); // pilot's shirt
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), lam('#f1c7a5')); head.position.set(0, 1.05, 0.33); g.add(head);
    g.add(bx(0.4, 0.08, 0.06, lam('#111'), 0, 1.08, 0.1));
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 6, 0, TAU, 0, Math.PI / 2), lam(RED)); cap.position.set(0, 1.12, 0.33); g.add(cap);
    for (const s of [-1, 1]) { g.add(bx(0.16, 0.16, 0.9, lam('#2f4f7f'), s * 0.18, 0.1, -0.5)); const jet = cylZ(0.28, 0.34, 1.6, lam('#9aa3ad'), s * 0.98, 0.2, 0.1); g.add(jet); g.add(cylZ(0.2, 0.2, 0.2, dark, s * 0.98, 0.2, 0.95)); ud.flames.push(jetFlame(g, s * 0.98, 0.2, 1.0, 0.24, 1.8)); }
    const bal = [];
    for (let k = 0; k < 3; k++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), lam([RED, WHITE, NAVY][k])); b.position.set(-0.4 + k * 0.4, 2.6 + (k % 2) * 0.3, 0.8); g.add(b);
      const str = bx(0.02, 1.6, 0.02, lam('#eee'), -0.4 + k * 0.4, 1.8, 0.8); g.add(str); bal.push(b);
    }
    ud.balloons = bal; ud.smoke = [[-0.98, 0.2, 1.1], [0.98, 0.2, 1.1]];
    g.scale.setScalar(2.2);
  }
  g.userData = ud;
  if (gfxHigh()) glossy(g);
  shadowFlags(g);
  // wingtips (for vapor trails): the outermost points of the model
  const bb = new THREE.Box3().setFromObject(g), cz = (bb.min.z + bb.max.z) / 2;
  ud.tips = [[bb.min.x * 0.97, (bb.min.y + bb.max.y) * 0.4, cz + 0.3], [bb.max.x * 0.97, (bb.min.y + bb.max.y) * 0.4, cz + 0.3]];
  return g;
}
function makeLabel(name, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = '700 40px "Barlow Semi Condensed", "Arial Narrow", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 8; g.strokeStyle = 'rgba(10,21,48,.75)'; g.strokeText(name, 128, 34); g.fillStyle = color; g.fillText(name, 128, 34);
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
  // sizeAttenuation off: the tag stays the same small size on screen however close the plane is
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, depthTest: true, fog: false, sizeAttenuation: false }));
  s.scale.set(0.17, 0.0425, 1); s.renderOrder = 2; return s;
}
const shadowGeo = new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2);
const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
let rig = [];
function attach3d() {
  for (const b of rig) { scene.remove(b.mesh, b.shadow); if (b.label) { scene.remove(b.label); b.label.material.map.dispose(); b.label.material.dispose(); } disposeTree(b.mesh); }
  rig = pilots.slice();
  for (const b of pilots) {
    b.mesh = makePlaneMesh(b.type, b.livery); b.shadow = new THREE.Mesh(shadowGeo, shadowMat);
    scene.add(b.mesh, b.shadow);
    if (b !== player) { b.label = makeLabel(b.name, '#f6f7fb'); scene.add(b.label); }
  }
}

/* ---------- particles: smoke (soft, normal blending) and sparks (glowing, additive) ---------- */
function makePoints(max, additive) {
  const pos = new Float32Array(max * 3), cl = new Float32Array(max * 4), size = new Float32Array(max);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('col', new THREE.BufferAttribute(cl, 4));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 600 } }, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: 'attribute vec4 col; attribute float size; uniform float uScale; varying vec4 vc; void main(){ vc = col; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = min(size * uScale / max(-mv.z, 0.5), 256.0); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'varying vec4 vc; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vc.rgb, vc.a * smoothstep(0.5, 0.1, d)); }'
  });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; scene.add(pts);
  return { pos, cl, size, geo, mat, pts, max, list: [] };
}
const smokeP = makePoints(2400, false), sparkP = makePoints(2000, true);
const _c = new THREE.Color();
function emit(sys, x, y, z, vx, vy, vz, size, grow, life, color, alpha, grav = 0) {
  if (sys.list.length >= sys.max) sys.list.shift();
  _c.set(color).convertSRGBToLinear();
  sys.list.push({ x, y, z, vx, vy, vz, size, grow, life, max: life, r: _c.r, g: _c.g, b: _c.b, a: alpha, grav });
}
function updateParticles(dt) {
  for (const sys of [smokeP, sparkP]) {
    const L = sys.list; let w = 0;
    for (let i = 0; i < L.length; i++) {
      const p = L[i]; p.life -= dt; if (p.life <= 0) continue;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vy -= p.grav * dt; p.size += p.grow * dt;
      const drag = Math.exp(-dt * 0.8); p.vx *= drag; p.vz *= drag; if (!p.grav) p.vy *= drag;
      L[w++] = p;
    }
    L.length = w;
    for (let i = 0; i < w; i++) {
      const p = L[i], f = p.life / p.max;
      sys.pos[i * 3] = p.x; sys.pos[i * 3 + 1] = p.y; sys.pos[i * 3 + 2] = p.z;
      sys.cl[i * 4] = p.r; sys.cl[i * 4 + 1] = p.g; sys.cl[i * 4 + 2] = p.b; sys.cl[i * 4 + 3] = p.a * Math.min(1, f * 2.5);
      sys.size[i] = p.size;
    }
    sys.geo.setDrawRange(0, w);
    for (const k of ['position', 'col', 'size']) sys.geo.attributes[k].needsUpdate = true;
  }
}
/* fireworks: rockets climb from around the grandstand and burst red, white, blue and gold */
let rockets = [];
function launchFireworks(n, cx, cy, cz, spread) {
  for (let i = 0; i < n; i++) rockets.push({ t: -i * 0.35 - Math.random() * 0.3, x: cx + (Math.random() - 0.5) * spread, y: cy, z: cz + (Math.random() - 0.5) * spread, vy: 70 + Math.random() * 30, burst: 2.0 + Math.random() * 0.8, done: false });
}
function updateFireworks(dt) {
  for (const r of rockets) {
    r.t += dt; if (r.t < 0 || r.done) continue;
    const y = r.y + r.vy * r.t - 6 * r.t * r.t;
    emit(sparkP, r.x, y, r.z, (Math.random() - 0.5) * 3, -6, (Math.random() - 0.5) * 3, 1.6, 0, 0.5, '#ffd27a', 0.9);
    if (r.t >= r.burst) {
      r.done = true; sfx('pop');
      const c = [RED, '#ffffff', '#4d7dff', GOLD][Math.floor(Math.random() * 4)], c2 = Math.random() < 0.4 ? [RED, '#ffffff', '#4d7dff', GOLD][Math.floor(Math.random() * 4)] : c;
      for (let k = 0; k < 70; k++) {
        const u = Math.random() * 2 - 1, a = Math.random() * TAU, s = Math.sqrt(1 - u * u), sp = 28 + Math.random() * 8;
        emit(sparkP, r.x, y, r.z, Math.cos(a) * s * sp, u * sp, Math.sin(a) * s * sp, 3.2, -0.6, 1.6 + Math.random() * 0.6, k % 2 ? c : c2, 1, 9);
      }
    }
  }
  rockets = rockets.filter(r => !r.done);
}

/* ---------- free flying collectibles ---------- */
let coins = [], rings = [], boxes = [], coinMesh = null;
const coinGeo = new THREE.CylinderGeometry(3, 3, 0.6, 16).rotateX(Math.PI / 2);
const coinMat = new THREE.MeshLambertMaterial({ color: col(GOLD), emissive: col('#5a3a00') });
const ringGeo = new THREE.TorusGeometry(13, 1.4, 8, 28);
const boxTex = canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#e0353d'; g.fillRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 5; g.strokeRect(4, 4, w - 8, h - 8); g.fillStyle = '#fff'; g.font = '46px Anton, Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', w / 2, h / 2 + 2); }, true);
const boxMat = new THREE.MeshLambertMaterial({ map: boxTex, emissive: col('#3a0a0a') });
function buildCollectibles(rnd) {
  coins = []; rings = []; boxes = [];
  const ok = (x, y, z) => Math.abs(x) < BOUND - 100 && Math.abs(z) < BOUND - 100 && y > floorAt(x, z) + 8 && !solidHit(x, y, z, 10);
  // coin groups in different shapes: mostly straight level lines (easy to fly through), plus
  // circles, little clusters and a few gentle arcs. Many sit right on the race line.
  const add = (x, y, z) => { if (ok(x, y, z)) coins.push({ x, y, z, alive: true }); };
  const PP2 = {};
  for (let t = 0; t < 26; t++) {   // along the course
    const s0 = rnd() * path.L, side = rnd() < 0.45 ? 0 : (rnd() - 0.5) * 140, up = 6 + rnd() * 30, kind = rnd();
    for (let k = 0; k < 9; k++) {
      pathAt(s0 + k * 16, PP2);
      const x = PP2.x - PP2.tz * side, z = PP2.z + PP2.tx * side;
      const lift = kind < 0.75 ? 0 : Math.sin(k / 8 * Math.PI) * 10;   // 3 in 4 are flat lines, the rest a low hump
      add(x, Math.max(PP2.y, floorAt(x, z) + 12) + up + lift, z);
    }
  }
  for (let t = 0; t < 20; t++) {   // out over the scenery
    const x0 = (rnd() - 0.5) * 4200, z0 = (rnd() - 0.5) * 4200, a = rnd() * TAU, base = floorAt(x0, z0) + 25 + rnd() * 100, kind = rnd();
    if (kind < 0.45) {   // straight level line
      for (let k = 0; k < 10; k++) { const x = x0 + Math.cos(a) * k * 16, z = z0 + Math.sin(a) * k * 16; add(x, Math.max(base, floorAt(x, z) + 15), z); }
    } else if (kind < 0.7) {   // flat circle you can bank around
      for (let k = 0; k < 12; k++) { const b2 = k / 12 * TAU, x = x0 + Math.cos(b2) * 45, z = z0 + Math.sin(b2) * 45; add(x, Math.max(base, floorAt(x, z) + 15), z); }
    } else if (kind < 0.88) {   // a little cluster
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const x = x0 + i * 9, z = z0 + j * 9; add(x, Math.max(base, floorAt(x, z) + 15) + (i + j) * 2, z); }
    } else {   // gentle arc
      for (let k = 0; k < 9; k++) { const x = x0 + Math.cos(a) * k * 16, z = z0 + Math.sin(a) * k * 16; add(x, Math.max(base, floorAt(x, z) + 15) + Math.sin(k / 8 * Math.PI) * 14, z); }
    }
  }
  coinMesh = new THREE.InstancedMesh(coinGeo, coinMat, Math.max(1, coins.length)); coinMesh.count = coins.length; coinMesh.frustumCulled = false; mapGroup.add(coinMesh);
  // rings: fly through the middle for 5 coins and a boost refill
  for (let t = 0, n = 0; t < 200 && n < 16; t++) {
    const x = (rnd() - 0.5) * 4200, z = (rnd() - 0.5) * 4200, y = floorAt(x, z) + 40 + rnd() * 140;
    if (!ok(x, y, z) || solidHit(x, y, z, 20)) continue;
    const m = new THREE.Mesh(ringGeo, new THREE.MeshLambertMaterial({ color: col(n % 2 ? '#ff5aa5' : '#53c8ff'), emissive: col(n % 2 ? '#5a0a2a' : '#0a3a5a') }));
    const yaw = rnd() * TAU; m.position.set(x, y, z); m.rotation.y = yaw; mapGroup.add(m);
    rings.push({ x, y, z, nx: Math.sin(yaw), nz: Math.cos(yaw), mesh: m, alive: true, side: 0 }); n++;
  }
  // ? boxes
  for (let t = 0, n = 0; t < 200 && n < 14; t++) {
    const x = (rnd() - 0.5) * 4200, z = (rnd() - 0.5) * 4200, y = floorAt(x, z) + 25 + rnd() * 70;
    if (!ok(x, y, z)) continue;
    const m = new THREE.Mesh(new THREE.BoxGeometry(7, 7, 7), boxMat); m.position.set(x, y, z); mapGroup.add(m);
    boxes.push({ x, y, z, mesh: m, alive: true, t: 0 }); n++;
  }
  showCollectibles(false);
}
function showCollectibles(on) {
  if (coinMesh) coinMesh.visible = on;
  for (const r of rings) r.mesh.visible = on && r.alive;
  for (const b of boxes) b.mesh.visible = on && b.alive;
}
function drawCollectibles() {
  if (!coinMesh || !coinMesh.visible) return;
  const a = time * 2.5;
  coins.forEach((c, i) => {
    if (c.alive) { dummy.position.set(c.x, c.y + Math.sin(time * 2 + i) * 0.6, c.z); dummy.rotation.set(0, a + i * 0.3, 0); dummy.scale.setScalar(1); }
    else dummy.scale.setScalar(0);
    dummy.updateMatrix(); coinMesh.setMatrixAt(i, dummy.matrix);
  });
  coinMesh.instanceMatrix.needsUpdate = true;
  for (const b of boxes) if (b.alive) { b.mesh.rotation.y = time * 1.5; b.mesh.rotation.x = time * 0.7; b.mesh.position.y = b.y + Math.sin(time * 2 + b.x) * 1; }
  for (const r of rings) if (r.alive) r.mesh.rotation.z = time * 0.6;
}

/* ---------- outer space: only the Liberty Rocket can get there ----------
   Space sits high above every map (it is the same on all of them). From SPACE_START up the sky
   fades to black, stars come out and the round Earth appears below. The space station and
   satellites orbit above the maps; the Moon, Mars, Jupiter, Saturn and the Sun hang further out.
   Distances are squeezed (and the rocket warps between them, see stepPlayer) so a trip takes
   seconds instead of days. */
const SPACE_START = 2500, SPACE_FULL = 9000;
const space = { group: new THREE.Group(), bodies: [], stars: null, earth: null, iss: null, sats: [], t: 0 };
function sphereColors(geo, paint) {   // flat low-poly colors per triangle, picked by paint(x, y, z) on the unit sphere
  const g = geo.index ? geo.toNonIndexed() : geo.clone(), pos = g.attributes.position, cl = new Float32Array(pos.count * 3), c = new THREE.Color(), v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    v.set(0, 0, 0); for (let k = 0; k < 3; k++) v.add(new THREE.Vector3().fromBufferAttribute(pos, i + k)); v.normalize();
    c.set(paint(v.x, v.y, v.z)).convertSRGBToLinear();
    for (let k = 0; k < 3; k++) { cl[(i + k) * 3] = c.r; cl[(i + k) * 3 + 1] = c.g; cl[(i + k) * 3 + 2] = c.b; }
  }
  g.setAttribute('color', new THREE.BufferAttribute(cl, 3)); g.computeVertexNormals(); return g;
}
function buildSpace() {
  const S = space, G = S.group; G.visible = false; scene.add(G);
  // stars: a shell of points that travels with the camera
  const n = 2600, sp = new Float32Array(n * 3), r = rng(777);
  for (let i = 0; i < n; i++) { const u = r() * 2 - 1, a = r() * TAU, q = Math.sqrt(1 - u * u); sp[i * 3] = Math.cos(a) * q * 300000; sp[i * 3 + 1] = u * 300000; sp[i * 3 + 2] = Math.sin(a) * q * 300000; }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  S.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0, depthWrite: false }));
  S.stars.frustumCulled = false; S.stars.visible = false; scene.add(S.stars);
  // the Earth: a huge low-poly globe just below the maps, so from space you see it curve away
  const ER = 150000;
  // the ice caps sit off to the sides (poles on the z axis) so the maps, on top of the globe, sit in blue ocean
  const eg = sphereColors(new THREE.SphereGeometry(ER, 72, 36), (x, y, z) => {
    if (z > 0.93 || z < -0.93) return '#f4f8fc';
    if (y > 0.985) return '#1f5fa8';
    const land = fbm(x * 3 + 7, z * 3 + y * 2, 51, 4);
    if (fbm(x * 5 + 3, z * 5 - y * 3, 52, 3) > 0.35) return '#f0f4f8';   // clouds
    return land > 0.12 ? (land > 0.35 ? '#b59a63' : '#4f8a3f') : '#1f5fa8';
  });
  S.earth = new THREE.Mesh(eg, new THREE.MeshLambertMaterial({ vertexColors: true, fog: false }));
  S.earth.position.set(0, -ER - 90, 0); S.earth.visible = false; scene.add(S.earth);
  const body = (name, x, y, z, rad, mesh, hint) => { mesh.position.set(x, y, z); G.add(mesh); const b = { name, x, y, z, r: rad, mesh, hint }; S.bodies.push(b); return b; };
  // the Moon, with a flag and a lander on top
  const moon = new THREE.Mesh(sphereColors(new THREE.IcosahedronGeometry(1700, 3), (x, y, z) => {
    const n2 = fbm(x * 4 + 1, z * 4 + y * 3, 61, 3); return n2 > 0.3 ? '#7d7f86' : n2 > 0 ? '#a4a6ac' : '#c3c5ca'; }), new THREE.MeshLambertMaterial({ vertexColors: true, fog: false }));
  const mb = body('the Moon', 6000, 26000, -9000, 1700, moon, 'Around the Moon!');
  const camp = new THREE.Group(); camp.position.set(0, 1700, 0); moon.add(camp);
  const pole = new THREE.Mesh(unitBox, lam('#e8e8e8')); pole.scale.set(0.8, 40, 0.8); camp.add(pole);
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(30, 18).translate(15, 0, 0), new THREE.MeshLambertMaterial({ map: flagTex, side: THREE.DoubleSide, fog: false })); fl.position.y = 31; camp.add(fl);
  const lander = new THREE.Group(); lander.position.set(-45, 0, 25); camp.add(lander);
  const foil = lam('#e1b33c'); const lb = new THREE.Mesh(unitBox, foil); lb.scale.set(16, 10, 16); lb.position.y = 8; lander.add(lb);
  const top = new THREE.Mesh(unitBox, lam('#d8dce2')); top.scale.set(12, 8, 12); top.position.y = 18; lander.add(top);
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const leg = new THREE.Mesh(unitBox, lam('#bfc4cc')); leg.scale.set(1, 12, 1); leg.position.set(a * 10, 0, b * 10); leg.rotation.set(b * 0.3, 0, -a * 0.3); lander.add(leg); }
  // Mars, Jupiter (banded), Saturn (with rings) and the Sun
  body('Mars', -22000, 42000, 14000, 2600, new THREE.Mesh(sphereColors(new THREE.IcosahedronGeometry(2600, 3), (x, y, z) => y > 0.9 ? '#f2ece4' : fbm(x * 3, z * 3 + y, 71, 3) > 0.1 ? '#8e3b22' : '#c1592e'), new THREE.MeshLambertMaterial({ vertexColors: true, fog: false })), 'Hello, Mars!');
  const band = (cols) => canvasTex(16, 256, (g, w, h) => { for (let i = 0; i < 32; i++) { g.fillStyle = cols[(i * 7 + (i >> 2)) % cols.length]; g.fillRect(0, i * 8, w, 8); } });
  body('Jupiter', 32000, 64000, 26000, 8000, new THREE.Mesh(new THREE.SphereGeometry(8000, 40, 24), new THREE.MeshLambertMaterial({ map: band(['#d9b98c', '#b9875a', '#efe1c6', '#a86a43', '#e6cfa6']), fog: false })), 'Jupiter, the biggest planet!');
  const sat = new THREE.Mesh(new THREE.SphereGeometry(6000, 36, 22), new THREE.MeshLambertMaterial({ map: band(['#e8d6a8', '#cdb27a', '#f3e8c8', '#bfa06a']), fog: false }));
  const ringTex = canvasTex(256, 8, (g, w, h) => { for (let i = 0; i < w; i++) { const a = 0.35 + 0.6 * Math.abs(Math.sin(i * 0.21) * Math.cos(i * 0.05)); g.fillStyle = 'rgba(230,214,170,' + a.toFixed(2) + ')'; g.fillRect(i, 0, 1, h); } });
  const ringGeoS = new THREE.RingGeometry(8500, 14000, 96, 1);
  { const uv = ringGeoS.attributes.uv, ps = ringGeoS.attributes.position; for (let i = 0; i < uv.count; i++) { const rr = Math.hypot(ps.getX(i), ps.getY(i)); uv.setXY(i, (rr - 8500) / 5500, 0.5); } }
  const ring = new THREE.Mesh(ringGeoS, new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, side: THREE.DoubleSide, fog: false, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2 + 0.45; sat.add(ring);
  body('Saturn', -38000, 84000, -30000, 6000, sat, 'Saturn and its rings!');
  const sunM = new THREE.Mesh(new THREE.SphereGeometry(14000, 32, 18), new THREE.MeshBasicMaterial({ color: 0xfff2b0, fog: false }));
  const glowT = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(64, 64, 10, 64, 64, 64); gr.addColorStop(0, 'rgba(255,240,170,1)'); gr.addColorStop(0.4, 'rgba(255,200,80,.45)'); gr.addColorStop(1, 'rgba(255,160,40,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })); glow.scale.set(80000, 80000, 1); sunM.add(glow);
  body('the Sun', 15000, 140000, -90000, 14000, sunM, 'The Sun! (Too hot, turn back!)');
  // the space station: a long truss, big solar wings, white modules and radiators. Real size (109 m wide).
  const iss = new THREE.Group(), white = lam('#e9ecf1'), panel = new THREE.MeshLambertMaterial({ color: col('#2d4f8f'), emissive: col('#0b1c3a') }), gold = lam('#d8a640');
  const truss = new THREE.Mesh(unitBox, lam('#b8bec8')); truss.scale.set(110, 3, 3); truss.position.y = -1.5; iss.add(truss);
  for (const sx of [-1, 1]) for (const k of [0, 1]) for (const sz of [-1, 1]) {
    const pn = new THREE.Mesh(new THREE.BoxGeometry(12, 0.3, 34), panel); pn.position.set(sx * (38 + k * 14), 0, sz * 20); iss.add(pn);
    const fr = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.2, 0.8), gold); fr.position.set(sx * (38 + k * 14), 0, sz * 3.5); iss.add(fr);
  }
  for (let k = 0; k < 5; k++) { const m = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 13, 14), white); m.rotation.x = Math.PI / 2; m.position.set((k - 2) * 2, -5, -18 + k * 9); iss.add(m); }
  const rad = new THREE.Mesh(new THREE.BoxGeometry(14, 0.3, 6), white); rad.position.set(0, -10, 6); iss.add(rad);
  const usFlag = new THREE.Mesh(new THREE.PlaneGeometry(6, 3.6), new THREE.MeshLambertMaterial({ map: flagTex, side: THREE.DoubleSide, fog: false })); usFlag.position.set(2.3, -5, 0); usFlag.rotation.y = Math.PI / 2; iss.add(usFlag);
  iss.traverse(o => { if (o.material) o.material.fog = false; });
  G.add(iss);
  S.iss = { g: iss, a: 0, R: 1300, y: 6000, b: { name: 'the space station', x: 0, y: 6000, z: 0, r: 22, hint: 'Waving at the space station crew!' } };
  S.bodies.push(S.iss.b);
  // satellites: a box, two solar panels and a dish, on their own orbits
  for (let i = 0; i < 7; i++) {
    const g = new THREE.Group(), bod = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 4), i % 2 ? gold : white); g.add(bod);
    for (const sx of [-1, 1]) { const pn = new THREE.Mesh(new THREE.BoxGeometry(9, 0.2, 3), panel); pn.position.x = sx * 6.5; g.add(pn); }
    const dish = new THREE.Mesh(new THREE.ConeGeometry(2, 1.2, 12, 1, true), lam('#f2f2f2')); dish.position.y = 2.4; g.add(dish);
    g.traverse(o => { if (o.material) o.material.fog = false; }); g.scale.setScalar(2); G.add(g);
    S.sats.push({ g, a: r() * TAU, R: 1500 + r() * 3500, y: 4500 + r() * 5000, spd: 0.03 + r() * 0.05, tilt: (r() - 0.5) * 0.6, b: { name: 'a satellite', x: 0, y: 0, z: 0, r: 9, hint: '' } });
  }
  for (const s2 of S.sats) S.bodies.push(s2.b);
}
// called every frame: how far into space the camera is (0 = sky, 1 = deep space) and the moving parts
let spaceT = 0;
function updateSpace(dt) {
  const S = space, rocket = player && player.type === 'rocket' && state !== 'menu';
  const t = rocket ? smooth(SPACE_START, SPACE_FULL, Math.max(player.y, camera.position.y)) : 0;
  spaceT = t;
  S.group.visible = rocket && player.y > 1200;
  S.stars.visible = S.earth.visible = t > 0.001;
  S.stars.position.copy(camera.position); S.stars.material.opacity = t;
  sky.position.copy(camera.position);   // the sky dome travels with the camera so you never fly out of it
  skyMat.color.setScalar(1 - t * 0.97);
  scene.fog.near = lerp(MAP.fogNear, 1e8, t * t); scene.fog.far = lerp(MAP.fogFar, 2e8, t * t);
  scene.fog.color.copy(MAP._fogC || (MAP._fogC = col(MAP.fog))).lerp(_spaceBlack, t);
  hemi.intensity = (gfxHigh() ? 0.72 : 0.95) - t * 0.35;
  if (mapGroup.userData.far) mapGroup.userData.far.visible = t < 0.15;
  if (!S.group.visible) return;
  S.iss.a += dt * 0.02;
  const I = S.iss; I.b.x = Math.cos(I.a) * I.R; I.b.z = Math.sin(I.a) * I.R; I.b.y = I.y;
  I.g.position.set(I.b.x, I.b.y, I.b.z); I.g.rotation.y = -I.a;
  for (const s2 of S.sats) {
    s2.a += dt * s2.spd;
    s2.b.x = Math.cos(s2.a) * s2.R; s2.b.z = Math.sin(s2.a) * s2.R; s2.b.y = s2.y + Math.sin(s2.a) * s2.R * s2.tilt;
    s2.g.position.set(s2.b.x, s2.b.y, s2.b.z); s2.g.rotation.y = -s2.a; s2.g.rotation.z = time * 0.2;
  }
  S.bodies[0].mesh.rotation.y += dt * 0.004;
}
const _spaceBlack = new THREE.Color(0x02030a);

/* ---------- sonic boom: a vapor cone that flashes around the plane ---------- */
const vaporGeo = new THREE.ConeGeometry(1, 1.6, 28, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 0.3);
function vaporCone(b) {
  const ud = b.mesh.userData;
  if (!ud.vapor) { ud.vapor = new THREE.Mesh(vaporGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })); b.mesh.add(ud.vapor); }
  ud.vaporT = 0.9; ud.vapor.visible = true;
}
function animateVapor(b, dt) {
  const ud = b.mesh.userData; if (!ud.vapor || !ud.vapor.visible) return;
  ud.vaporT -= dt; const f = clamp(ud.vaporT / 0.9, 0, 1), sc = 4 + (1 - f) * 6;
  ud.vapor.scale.set(sc, sc, sc * 1.2); ud.vapor.material.opacity = 0.7 * f;
  if (ud.vaporT <= 0) ud.vapor.visible = false;
}

/* ---------- alien spectators: little green fans in saucers along the course ----------
   They hover beside the race line just above gate height, bob and turn, and when you fly past
   they jump, spin fast and bleep. Scenery only: you can fly through them. */
let alienFans = [];
const ALIEN_GREEN = '#7be36a';
function makeSaucer(scale, withAlien, prop) {
  const g = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.SphereGeometry(6, 20, 8), lam('#b9c3cf')); disc.scale.y = 0.26; g.add(disc);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.45, 6, 28), new THREE.MeshBasicMaterial({ color: 0xfff07a })); rim.rotation.x = Math.PI / 2; rim.position.y = -0.3; g.add(rim);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(2.6, 14, 8, 0, TAU, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: col('#bff6ff'), transparent: true, opacity: 0.45, depthWrite: false }));
  dome.position.y = 1.1; g.add(dome);
  const ud = { rim, alien: null };
  if (withAlien) {
    const a = new THREE.Group(); a.position.y = 1.1; g.add(a);
    const skin = lam(ALIEN_GREEN), eye = lam('#101418');
    const head = new THREE.Mesh(new THREE.SphereGeometry(1.05, 12, 10), skin); head.scale.set(1, 1.15, 1); head.position.y = 1.3; a.add(head);
    for (const sx of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), eye); e.scale.set(1, 1.5, 0.6); e.position.set(sx * 0.42, 1.4, 0.88); e.rotation.z = sx * 0.4; a.add(e);
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.1, 5), skin); st.position.set(sx * 0.45, 2.6, 0); st.rotation.z = -sx * 0.35; a.add(st);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff5ad1 })); ball.position.set(sx * 0.66, 3.15, 0); a.add(ball);
    }
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.6, 0.3).translate(0, 0.8, 0), skin); arm.position.set(1.0, 0.4, 0.4); a.add(arm);
    ud.alien = a; ud.arm = arm;
    if (prop) { prop.position.set(0.15, 1.5, 0); arm.add(prop); }
  }
  g.userData = ud; g.scale.setScalar(scale);
  return g;
}
const signTex = canvasTex(256, 128, (g, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); g.strokeStyle = RED; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10); g.fillStyle = NAVY; g.font = '46px Anton, Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('GO', w / 2, 38); g.fillText('EARTHLING!', w / 2, 88); }, true);
function buildAlienFans(rnd) {
  alienFans = [];
  const n = 8, P = {};
  for (let i = 0; i < n; i++) {
    const s0 = (i + 0.5 + (rnd() - 0.5) * 0.4) / n * path.L, side = rnd() < 0.5 ? -1 : 1;
    pathAt(s0, P);
    const off = 70 + rnd() * 30, x = P.x - P.tz * off * side, z = P.z + P.tx * off * side;
    const y = Math.max(P.y + 22 + rnd() * 18, floorAt(x, z) + 25);
    if (solidHit(x, y, z, 15)) continue;
    let prop = null;
    if (i % 3 === 0) { prop = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), new THREE.MeshLambertMaterial({ map: signTex, side: THREE.DoubleSide })); }
    else if (i % 3 === 1) { prop = new THREE.Group(); const pole = new THREE.Mesh(unitBox, lam('#ddd')); pole.scale.set(0.08, 1.8, 0.08); prop.add(pole); const f = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.95).translate(0.8, 0, 0), new THREE.MeshLambertMaterial({ map: flagTex, side: THREE.DoubleSide })); f.position.y = 1.4; prop.add(f); }
    const m = makeSaucer(1.4, true, prop);
    m.position.set(x, y, z); mapGroup.add(m);
    alienFans.push({ m, x, y, z, ph: rnd() * TAU, face: Math.atan2(P.x - x, P.z - z), cheer: 0, cool: 0 });
  }
}
function updateAlienFans(dt) {
  for (const a of alienFans) {
    const ud = a.m.userData;
    a.cool -= dt;
    if (player && a.cool <= 0 && Math.hypot(player.x - a.x, player.y - a.y, player.z - a.z) < 140 && state !== 'menu') { a.cheer = 2.5; a.cool = 6; if (Math.random() < 0.6) sfx('bleep'); }
    a.cheer = Math.max(0, a.cheer - dt);
    const ex = a.cheer > 0 ? 1 : 0;
    a.m.position.y = a.y + Math.sin(time * 1.3 + a.ph) * 1.5 + ex * Math.abs(Math.sin(time * 9)) * 3;
    a.m.rotation.y = a.face + (ex ? time * 6 : Math.sin(time * 0.5 + a.ph) * 0.4);
    a.m.rotation.z = Math.sin(time * 0.9 + a.ph) * 0.06;
    if (ud.rim) ud.rim.material.color.setHSL((time * 0.3 + a.ph) % 1, 1, 0.65);
    if (ud.arm) ud.arm.rotation.z = -0.4 + Math.sin(time * (ex ? 14 : 3) + a.ph) * (ex ? 0.8 : 0.35);
    if (ud.alien) ud.alien.position.y = 1.1 + ex * Math.abs(Math.sin(time * 12)) * 0.6;
  }
}

/* ---------- fun surprises ----------
   Now and then something unexpected shows up ahead of you for a few seconds. Each surprise is
   built once per map, hidden, and moved into place when it starts. */
let surprises = {}, surprise = null, surpriseT = 25;
function pigMesh() {
  const g = new THREE.Group(), pink = lam('#f7a7c0'), dark = lam('#d9798f');
  const b = new THREE.Mesh(new THREE.SphereGeometry(1.4, 12, 10), pink); b.scale.set(1, 0.9, 1.4); g.add(b);
  const h = new THREE.Mesh(new THREE.SphereGeometry(0.95, 12, 10), pink); h.position.set(0, 0.3, -1.8); g.add(h);
  const sn = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.3, 12), dark); sn.rotation.x = Math.PI / 2; sn.position.set(0, 0.15, -2.75); g.add(sn);
  for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.6, 6), dark); e.position.set(sx * 0.55, 1.15, -1.7); g.add(e); for (const lz of [-0.8, 0.8]) { const l = new THREE.Mesh(unitBox, pink); l.scale.set(0.3, 0.8, 0.3); l.position.set(sx * 0.6, -1.6, lz); g.add(l); } }
  const wings = [];
  for (const sx of [-1, 1]) { const w = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.1, 1.2).translate(sx * 1.2, 0, 0), lam('#ffffff')); w.position.set(sx * 0.9, 0.7, -0.2); g.add(w); wings.push(w); }
  const tail = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.08, 4, 10, Math.PI * 1.5), dark); tail.position.set(0, 0.5, 1.9); g.add(tail);
  g.userData.wings = wings; return g;
}
function buildSurprises(rnd) {
  surprises = {}; surprise = null; surpriseT = 22 + rnd() * 10;
  const hide = g => { g.visible = false; mapGroup.add(g); return g; };
  // flying pigs
  const pigs = new THREE.Group(); const pl = [];
  for (let i = 0; i < 5; i++) { const pg = pigMesh(); pg.position.set((i - 2) * 9, Math.sin(i) * 4, Math.abs(i - 2) * 8); pigs.add(pg); pl.push(pg); }
  pigs.scale.setScalar(1.6); surprises.pigs = { g: hide(pigs), list: pl, name: 'Look! Pigs are flying!', sound: 'oink' };
  // Santa's sleigh and reindeer
  const sl = new THREE.Group(), red = lam(RED), gold = lam(GOLD), brown = lam('#7a4b2a');
  const box = new THREE.Mesh(unitBox, red); box.scale.set(3, 2, 5); sl.add(box);
  for (const sx of [-1.6, 1.6]) { const r = new THREE.Mesh(unitBox, gold); r.scale.set(0.25, 0.25, 6.5); r.position.set(sx, -0.4, -0.3); sl.add(r); }
  const santa = new THREE.Mesh(new THREE.SphereGeometry(1.1, 10, 8), red); santa.position.set(0, 2.6, 0.8); sl.add(santa);
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), lam('#f1c7a5')); face.position.set(0, 3.9, 0.5); sl.add(face);
  const beard = new THREE.Mesh(new THREE.SphereGeometry(0.6, 10, 8), lam('#ffffff')); beard.position.set(0, 3.5, 0.15); sl.add(beard);
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.2, 10), red); hat.position.set(0, 4.7, 0.5); sl.add(hat);
  const sack = new THREE.Mesh(new THREE.SphereGeometry(1.2, 10, 8), brown); sack.position.set(0, 2.4, 2.4); sl.add(sack);
  const deer = [];
  for (let k = 0; k < 4; k++) for (const sx of [-1, 1]) {
    if (k === 3 && sx === 1) continue;
    const d = new THREE.Group(); d.position.set(k === 3 ? 0 : sx * 1.4, 0.8, -7 - k * 4);
    const b = new THREE.Mesh(unitBox, brown); b.scale.set(1, 1, 2.4); d.add(b);
    const hd = new THREE.Mesh(unitBox, brown); hd.scale.set(0.7, 0.7, 0.9); hd.position.set(0, 1.1, -1.4); d.add(hd);
    for (const ax of [-0.3, 0.3]) { const an = new THREE.Mesh(unitBox, lam('#e8d6b0')); an.scale.set(0.1, 0.9, 0.1); an.position.set(ax, 1.8, -1.4); an.rotation.z = ax; d.add(an); }
    if (k === 3) { const nose = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2020 })); nose.position.set(0, 1.4, -1.9); d.add(nose); }
    sl.add(d); deer.push(d);
  }
  sl.scale.setScalar(2.2); surprises.santa = { g: hide(sl), deer, name: 'Ho ho ho! Santa is flying by!', sound: 'jingle' };
  // the alien mothership
  const ms = makeSaucer(22, false); ms.userData.rim.material = new THREE.MeshBasicMaterial({ color: 0x7affd0 });
  const beam = new THREE.Mesh(new THREE.ConeGeometry(4.5, 14, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0x9dffb0, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
  beam.position.y = -7.2; ms.add(beam); ms.userData.beam = beam;
  surprises.mother = { g: hide(ms), name: 'Whoa! An alien mothership!', sound: 'ufo' };
  // free flying: a golden balloon full of coins
  const gb = new THREE.Group(); const gbb = new THREE.Mesh(new THREE.SphereGeometry(6, 16, 12), new THREE.MeshLambertMaterial({ color: col(GOLD), emissive: col('#5a3a00') })); gbb.scale.y = 1.2; gb.add(gbb);
  const gbs = new THREE.Mesh(unitBox, lam('#eee')); gbs.scale.set(0.15, 8, 0.15); gbs.position.y = -15; gb.add(gbs);
  surprises.coinball = { g: hide(gb), name: 'A golden balloon! Pop it!', sound: 'got', free: true };
  // one special per map
  if (MAP.id === 'canyon') {
    const dk = new THREE.Group(), y = lam('#ffd21f');
    const b = new THREE.Mesh(new THREE.SphereGeometry(8, 16, 12), y); b.scale.set(1, 0.75, 1.3); dk.add(b);
    const h = new THREE.Mesh(new THREE.SphereGeometry(5, 14, 10), y); h.position.set(0, 7, -6); dk.add(h);
    const bill = new THREE.Mesh(new THREE.BoxGeometry(4, 1.2, 3.5), lam('#ff8a1f')); bill.position.set(0, 6.4, -10.5); dk.add(bill);
    for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 6), lam('#111')); e.position.set(sx * 2.2, 8.4, -9.5); dk.add(e); }
    const tl = new THREE.Mesh(new THREE.ConeGeometry(2.5, 5, 8), y); tl.position.set(0, 3, 10); tl.rotation.x = -0.9; dk.add(tl);
    surprises.special = { kind: 'duck', g: hide(dk), name: 'A giant rubber duck in the river!', sound: 'quack' };
  } else if (MAP.id === 'harbor') {
    const wh = new THREE.Group(), bodyM = lam('#3b4f6b'), belly = lam('#e8edf2');
    const b = new THREE.Mesh(new THREE.SphereGeometry(6, 16, 12), bodyM); b.scale.set(1, 0.85, 3.2); wh.add(b);
    const bl = new THREE.Mesh(new THREE.SphereGeometry(5.2, 14, 10), belly); bl.scale.set(0.9, 0.6, 2.9); bl.position.y = -1.6; wh.add(bl);
    for (const sx of [-1, 1]) { const fl = new THREE.Mesh(new THREE.BoxGeometry(7, 0.6, 3), bodyM); fl.position.set(sx * 7.5, -1.5, -6); fl.rotation.z = sx * 0.5; wh.add(fl); const fk = new THREE.Mesh(new THREE.BoxGeometry(6, 0.5, 3), bodyM); fk.position.set(sx * 3, 0, 20); fk.rotation.y = sx * 0.5; wh.add(fk); }
    surprises.special = { kind: 'whale', g: hide(wh), name: 'A whale jumped out of the harbor!', sound: 'splash' };
  } else if (MAP.id === 'farm') {
    const ab = new THREE.Group(); const sc = makeSaucer(3.2, true); ab.add(sc);
    const beam = new THREE.Mesh(new THREE.ConeGeometry(14, 60, 20, 1, true).translate(0, -30, 0), new THREE.MeshBasicMaterial({ color: 0x9dffb0, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false })); ab.add(beam);
    const cow = new THREE.Group(); const cb = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2, 4), lam('#f4f4ef')); cow.add(cb);
    for (const [sx, sz] of [[-0.7, 1.2], [0.6, -0.4]]) { const sp = new THREE.Mesh(new THREE.BoxGeometry(2.25, 1, 1.2), lam('#222')); sp.position.set(0, 0.3, sz); cow.add(sp); }
    const ch = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.3, 1.6), lam('#f4f4ef')); ch.position.set(0, 0.8, -2.6); cow.add(ch);
    for (const lx of [-0.8, 0.8]) for (const lz of [-1.4, 1.4]) { const l = new THREE.Mesh(unitBox, lam('#f4f4ef')); l.scale.set(0.4, 1.6, 0.4); l.position.set(lx, -2.6, lz); cow.add(l); }
    cow.scale.setScalar(1.6); ab.add(cow);
    surprises.special = { kind: 'cow', g: hide(ab), cow, beam, name: 'An alien is beaming up a cow!', sound: 'ufo' };
  } else if (MAP.id === 'lake') {
    const ls = new THREE.Group(), skin = lam('#3e8a5e'), segs = [];
    for (let k = 0; k < 7; k++) { const sg = new THREE.Mesh(new THREE.SphereGeometry(3.2 - k * 0.25, 10, 8), skin); ls.add(sg); segs.push(sg); }
    const hd = new THREE.Mesh(new THREE.SphereGeometry(3, 12, 10), skin); hd.scale.set(1, 0.8, 1.6); ls.add(hd);
    for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), lam('#ffe86a')); e.position.set(sx * 1.4, 1.2, -2.6); hd.add(e); }
    for (let k = 0; k < 3; k++) { const hump = new THREE.Mesh(new THREE.SphereGeometry(4, 10, 8, 0, TAU, 0, Math.PI / 2), skin); hump.position.set(0, 0, 14 + k * 10); ls.add(hump); }
    surprises.special = { kind: 'monster', g: hide(ls), segs, head: hd, name: 'The Pinecrest Lake monster!', sound: 'roar' };
  }
}
// start a surprise ahead of the player (in view), picked at random from what fits right now
function startSurprise() {
  const p = player; if (!p) return;
  const opts = ['pigs', 'santa', 'mother'];
  if (surprises.special) opts.push('special', 'special');
  if (mode === 'free' && save.kart) opts.push('coinball');
  const key = opts[Math.floor(Math.random() * opts.length)], S = surprises[key]; if (!S) return;
  const fx = p.fx, fz = p.fz, hl = Math.hypot(fx, fz) || 1, ux = fx / hl, uz = fz / hl;   // flat forward
  const rx = -uz, rz = ux;   // flat right
  const A = { x: p.x + ux * 380, z: p.z + uz * 380 };
  S.t = 0; S.g.visible = true;
  if (key === 'special') {
    const sp = S;
    if (sp.kind === 'duck' || sp.kind === 'whale' || sp.kind === 'monster') {
      // needs water ahead: search along the course ahead of the player for a wet spot
      let spot = null;
      const n = nearestPath(p.x, p.z);
      for (let d = 250; d < 900 && !spot; d += 40) { pathAt(n.k * path.ds + d, PP); for (const off of [0, -60, 60]) { const x = PP.x - PP.tz * off, z = PP.z + PP.tx * off; if (groundAt(x, z) < waterAt(x, z) - 3) { spot = { x, z, tx: PP.tx, tz: PP.tz }; break; } } }
      if (!spot) { S.g.visible = false; return; }
      S.x = spot.x; S.z = spot.z; S.w = waterAt(spot.x, spot.z); S.yaw = Math.atan2(-spot.tx, -spot.tz) + (sp.kind === 'whale' ? Math.PI / 2 : 0);
    } else { S.x = A.x; S.z = A.z; S.ground = floorAt(A.x, A.z); }
  } else if (key === 'pigs' || key === 'santa') {
    S.from = { x: A.x - rx * 260, z: A.z - rz * 260 }; S.dir = { x: rx, z: rz };
    S.y = Math.max(p.y + (key === 'santa' ? 60 : 25), floorAt(A.x, A.z) + 60);
  } else if (key === 'mother') {
    S.from = { x: A.x - rx * 600, z: A.z - rz * 600 }; S.dir = { x: rx, z: rz }; S.y = Math.max(p.y + 230, floorAt(A.x, A.z) + 260);
  } else if (key === 'coinball') {
    S.x = A.x; S.z = A.z; S.y = Math.max(p.y + 10, floorAt(A.x, A.z) + 40); S.popped = false;
  }
  S.key = key; surprise = S;
  toast(S.name, '', 2.4); sfx(S.sound); S.close = false;
}
function updateSurprises(dt) {
  if (state === 'menu' || state === 'countdown') { if (surprise) { surprise.g.visible = false; surprise = null; } return; }
  if (!surprise) { surpriseT -= dt; if (surpriseT <= 0) { surpriseT = 30 + Math.random() * 25; startSurprise(); } return; }
  const S = surprise, g = S.g; S.t += dt; const t = S.t;
  let done = false;
  if (S.key === 'pigs') {
    g.position.set(S.from.x + S.dir.x * t * 32, S.y + Math.sin(t * 2) * 3, S.from.z + S.dir.z * t * 32); g.rotation.y = Math.atan2(-S.dir.x, -S.dir.z);
    S.list.forEach((pg, i) => { for (const w of pg.userData.wings) w.rotation.z = Math.sin(time * 16 + i) * 0.6 * (w.position.x > 0 ? 1 : -1); pg.position.y = Math.sin(time * 3 + i) * 2; });
    if (t > 0.8 && Math.random() < dt * 0.8) sfx('oink');
    done = t > 16;
  } else if (S.key === 'santa') {
    g.position.set(S.from.x + S.dir.x * t * 38, S.y + Math.sin(t * 1.5) * 4, S.from.z + S.dir.z * t * 38); g.rotation.y = Math.atan2(-S.dir.x, -S.dir.z);
    S.deer.forEach((d, i) => { d.position.y = 0.8 + Math.sin(time * 8 + i) * 0.4; });
    if (Math.random() < dt * 20) { V.a.set(0, 0, 6 * 2.2).applyEuler(g.rotation); emit(sparkP, g.position.x + V.a.x, g.position.y + V.a.y, g.position.z + V.a.z, (Math.random() - 0.5) * 3, -2, (Math.random() - 0.5) * 3, 2, 0, 1.6, Math.random() < 0.5 ? GOLD : '#ffffff', 1); }
    if (t > 1 && Math.random() < dt * 0.4) sfx('jingle');
    done = t > 15;
  } else if (S.key === 'mother') {
    g.position.set(S.from.x + S.dir.x * t * 75, S.y, S.from.z + S.dir.z * t * 75); g.rotation.y = time * 0.3;
    g.userData.rim.material.color.setHSL((time * 0.5) % 1, 1, 0.6); g.userData.beam.material.opacity = 0.12 + 0.12 * Math.abs(Math.sin(time * 2));
    done = t > 16;
  } else if (S.key === 'coinball') {
    g.position.set(S.x, S.y + Math.sin(time * 1.5) * 2, S.z); g.rotation.y = time;
    if (!S.popped && player && Math.hypot(player.x - S.x, player.y - S.y, player.z - S.z) < 20) {
      S.popped = true; g.visible = false; bankCoins(15); coinsRide += 15; sfx('pop'); sfx('mega');
      for (let k = 0; k < 60; k++) emit(sparkP, S.x, S.y, S.z, (Math.random() - 0.5) * 40, (Math.random() - 0.2) * 30, (Math.random() - 0.5) * 40, 3, 0, 1.4, GOLD, 1, 12);
      toast('+15 coins!', 'You popped the golden balloon', 2);
    }
    done = S.popped || t > 20;
  } else if (S.kind === 'duck') {
    g.position.set(S.x, S.w + Math.sin(time * 1.2) * 0.6, S.z); g.rotation.set(Math.sin(time) * 0.05, S.yaw, Math.sin(time * 0.8) * 0.06);
    S.x += Math.sin(S.yaw) * -dt * 3; S.z += Math.cos(S.yaw) * -dt * 3;
    if (Math.random() < dt * 0.5) sfx('quack');
    done = t > 18;
  } else if (S.kind === 'whale') {
    // a leap: up out of the water in an arc, a splash going in and coming down
    const k = clamp(t / 3.2, 0, 1), h = Math.sin(k * Math.PI) * 40;
    g.position.set(S.x + Math.sin(S.yaw) * (k - 0.5) * -60, S.w - 12 + h + (k >= 1 ? -40 : 0), S.z + Math.cos(S.yaw) * (k - 0.5) * -60);
    g.rotation.set(Math.cos(k * Math.PI) * -0.9, S.yaw, 0);
    if ((t > 0.05 && t < 0.15) || (t > 3.0 && t < 3.1)) { for (let q = 0; q < 12; q++) emit(smokeP, S.x + (Math.random() - 0.5) * 20, S.w + 1, S.z + (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 12, 8 + Math.random() * 14, (Math.random() - 0.5) * 12, 3, 4, 1.6, '#ffffff', 0.8); if (t > 3) sfx('splash'); }
    done = t > 4.5;
  } else if (S.kind === 'cow') {
    // saucer hovers over the field, the beam lifts the cow up into it, then it zips away
    const yg = S.ground + 70;
    g.position.set(S.x + (t > 9 ? (t - 9) ** 2 * 50 : 0), yg + (t > 9 ? (t - 9) ** 2 * 30 : Math.sin(t * 2) * 2), S.z);
    S.cow.position.y = -60 + Math.min(1, t / 7) * 56; S.cow.rotation.y = t * 1.5; S.cow.visible = t < 7.2;
    S.beam.visible = t < 7.5; S.beam.material.opacity = 0.2 + 0.1 * Math.sin(time * 8);
    if (t > 7.2 && t < 7.3) sfx('moo');
    done = t > 12;
  } else if (S.kind === 'monster') {
    // the neck rises out of the water, the head looks around, then it sinks again
    const up = t < 2 ? t / 2 : t < 8 ? 1 : Math.max(0, 1 - (t - 8) / 2);
    g.position.set(S.x, S.w - 2, S.z); g.rotation.y = S.yaw + Math.PI / 2;
    S.segs.forEach((sg, i) => sg.position.set(0, (i * 4.2) * up - 3, -i * 1.4 * up));
    S.head.position.set(0, 7 * 4.2 * up, -12 * up); S.head.rotation.y = Math.sin(time * 1.2) * 0.8;
    if (t > 2 && t < 2.1) sfx('roar');
    done = t > 10.5;
  }
  // free flying: fly close for a bonus
  if (!S.close && mode === 'free' && player && g.visible && Math.hypot(player.x - g.position.x, player.y - g.position.y, player.z - g.position.z) < 90) { S.close = true; trickDone('Close encounter', 100); }
  if (done) { g.visible = false; surprise = null; }
}

/* ---------- loading a map ---------- */
function loadMap(i) {
  mapIdx = i; MAP = MAPS[i];
  buildPath(MAP);
  buildTerrain(MAP);
  scene.remove(mapGroup); disposeTree(mapGroup);
  mapGroup = new THREE.Group(); scene.add(mapGroup);
  clearSolids(); anims = []; flags = []; traffic = []; secret = null; crowd.mesh = null; rockets = [];
  smokeP.list.length = 0; sparkP.list.length = 0;
  const rnd = rng(MAP.seed);
  paintSky(MAP.sky);
  scene.fog.color.copy(col(MAP.fog)); scene.fog.near = MAP.fogNear; scene.fog.far = MAP.fogFar;
  sun.color.copy(col(MAP.sun));
  buildTerrainMesh(); buildWater(); buildClouds(rnd);
  ({ canyon: buildCanyon, harbor: buildHarbor, farm: buildFarm, lake: buildLake })[MAP.id](rnd);
  buildGrandstand(rnd);
  buildGates();
  buildBalloons(rnd);
  buildTraffic(rnd);
  buildAlienFans(rnd);
  buildSurprises(rnd);
  buildCollectibles(rnd);
  shadowFlags(mapGroup);
  if (coinMesh) coinMesh.castShadow = false;
  hints = {};
}
let hints = {};
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, !gfxHigh() ? 1.25 : touchMode() ? 1.5 : 2);   // phones and Low graphics: fewer pixels keeps the frame rate up
  vw = innerWidth; vh = innerHeight;
  renderer.setPixelRatio(dpr); renderer.setSize(vw, vh, false);
  camera.aspect = vw / vh; camera.updateProjectionMatrix();
  smokeP.mat.uniforms.uScale.value = sparkP.mat.uniforms.uScale.value = vh * dpr / (2 * Math.tan(camera.fov * Math.PI / 360));
  sizeMini();
  layoutHud();
}
addEventListener('resize', resize);

/* ---------- phone screen layout ----------
   On a phone the HUD and thumb controls cover the top and bottom of the screen. layoutHud()
   measures the open sky left between them, then:
   - shifts the camera's view so the player's plane sits in the middle of that open area
     instead of the middle of the screen (where the gauge would cover it), and
   - publishes the area as CSS variables (--free-top, --free-mid, --free-bottom) so pop-ups,
     the countdown and the gate arrow land in open sky, not on top of buttons.
   Desktops and tablets have room to spare and keep the plain, centered view. */
const hudFree = { top: 0, bottom: 0, active: false };
const isPhone = () => Math.min(innerWidth, innerHeight) < 600;
function layoutHud() {
  if (!camera) return;
  const phone = touchMode() && isPhone();
  document.body.classList.toggle('phone', phone);
  const flying = typeof state === 'undefined' || state !== 'menu';   // the menu's background scene keeps the plain centred view
  const B = document.body.style;
  hudFree.active = false;
  const chip = $('gchip'), bot = document.querySelector('.bottom');
  chip.style.bottom = ''; bot.style.paddingBottom = '';
  if (phone && innerHeight > innerWidth) {   // upright: the gauge stacks right above whichever thumb control is tallest (free flying adds an Item button)
    let ctop = innerHeight;
    for (const s of ['.tleft', '.tright']) { const e = document.querySelector(s), r = e && e.getBoundingClientRect(); if (r && r.height) ctop = Math.min(ctop, r.top); }
    if (ctop < innerHeight) bot.style.paddingBottom = Math.round(innerHeight - ctop + 6) + 'px';
  }
  if (phone) {   // the gate label sits right on top of the gauge, so the two read as one panel
    const gr = document.querySelector('.gauge').getBoundingClientRect();
    if (gr.height) chip.style.bottom = Math.round(innerHeight - gr.top + 4) + 'px';
  }
  if (phone) {
    const H = innerHeight, rect = sel => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? r : null; };
    let top = 0, bottom = H;
    for (const s of ['.stats.raceonly', '.stats.freeonly', '#mini', '.sbtns']) { const r = rect(s); if (r && r.top < H / 2) top = Math.max(top, r.bottom); }
    const gr = rect('.gauge');
    if (gr) bottom = Math.min(bottom, gr.top - 4 - (chip.offsetHeight || 26));   // room for the gate label even while it's hidden
    if (H > innerWidth) for (const s of ['.tleft', '.tright']) { const r = rect(s); if (r) bottom = Math.min(bottom, r.top); }
    if (flying && bottom - top > 80) { hudFree.top = top + 6; hudFree.bottom = bottom - 6; hudFree.active = true; }
  }
  if (hudFree.active) {
    B.setProperty('--free-top', hudFree.top + 'px'); B.setProperty('--free-bottom', hudFree.bottom + 'px');
    B.setProperty('--free-mid', ((hudFree.top + hudFree.bottom) / 2) + 'px');
    B.setProperty('--free-gap', (innerHeight - hudFree.bottom) + 'px');   // distance from the bottom of the open sky to the bottom of the screen
    // landscape: tips use the gap between the race stats and the buttons at the top; measure how wide it is
    const st = document.querySelector('.stats.raceonly').getBoundingClientRect(), fr = document.querySelector('.stats.freeonly').getBoundingClientRect(), sd = document.querySelector('.sbtns').getBoundingClientRect();
    const leftEdge = Math.max(st.right, fr.right), gap = sd.left - leftEdge - 12;
    B.setProperty('--top-gap', Math.max(90, gap) + 'px');
    B.setProperty('--top-mid', Math.round((leftEdge + sd.left) / 2) + 'px');   // centre of that gap (not the screen) on narrow phones
    const cy = (hudFree.top + hudFree.bottom) / 2, s = Math.max(0, vh / 2 - cy);
    if (s > 2) { camera.setViewOffset(vw, vh + 2 * s, 0, 2 * s, vw, vh); camera.aspect = vw / (vh + 2 * s); }
    else { camera.clearViewOffset(); camera.aspect = vw / vh; }
  } else {
    B.removeProperty('--free-top'); B.removeProperty('--free-bottom'); B.removeProperty('--free-mid'); B.removeProperty('--free-gap'); B.removeProperty('--top-gap'); B.removeProperty('--top-mid');
    camera.clearViewOffset(); camera.aspect = vw / vh;
  }
  camera.fov = cameraFov(camFovGoal); camera.updateProjectionMatrix();
}
/* The game picks a field of view for the open area (fovFree). Turn it into the camera's
   full-frame fov: a tall, narrow open area (phone held upright) gets a wider view so the
   sides of the course stay visible, and the view offset above makes the full frame taller. */
let camFovGoal = 66;
function cameraFov(fovFree) {
  if (!hudFree.active) return fovFree;
  const freeH = hudFree.bottom - hudFree.top, aspect = vw / freeH, rad = Math.PI / 180;
  // a phone screen is small, so a slightly narrower view keeps the plane and gates big enough to read;
  // a tall, narrow open area (Home Screen app held upright) widens a little so the turns stay in view
  let f = fovFree * 0.9;
  if (aspect < 1) f = clamp(2 * Math.atan(Math.tan(f * 0.82 * rad / 2) / aspect) / rad, f, f * 1.12);
  const halfFull = vh - (hudFree.top + hudFree.bottom) / 2;   // the frame reaches this far below the open area's middle, and as far above it
  return 2 * Math.atan(Math.tan(f * rad / 2) * (2 * halfFull / freeH)) / rad;
}
