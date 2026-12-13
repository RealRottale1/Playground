// Apple Fork Visualizer: rendering + editor UI. Classic script that pulls ES modules in through the import map,
// so the page also works straight from file://.
(async () => {
const THREE = await import('three');
const { OrbitControls } = await import('three/addons/controls/OrbitControls.js');
const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
const CANNON = await import('cannon-es');
const { G, DEG, FORK_TYPES, FRUITS, SURFACES, TRAY, layout, sphereHits, makeSim } = createForkPhysics(CANNON);

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const r1 = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

// ---------- design model ----------
// state = { fruitDefs: {apple, orange} (UI units), fruits: [{x, y, z (m), type}], forks: [{fruit, az, el, tilt (deg), depth (m), type}],
//           surface, dropH (m), push: {fruit, local: [x, y, z] (m, in that fruit's frame)} | null }
const fleshFrom = (key) => { const f = FRUITS[key]; return { mass: f.mass * 1000, diam: f.diameter * 100, strength: f.yieldStress / 1e6, E: f.E / 1e6, grip: f.sleeveFriction / 100, cut: f.tipForce }; };
const defaultDefs = () => ({ apple: fleshFrom('apple'), orange: fleshFrom('orange') });
const radiusOf = (st, type) => st.fruitDefs[type].diam / 200;
const evenForks = (n, el, tilt, depth, type, fruit = 0, az0 = 90) => Array.from({ length: n }, (_, i) => ({ fruit, az: Math.round(((az0 + i * 360 / n) % 360 + 360) % 360), el, tilt, depth, type }));
const HANDLE_DEPTH = 0.025; // how far a handle is pushed into the next fruit when connecting

// Fork from fruit A aimed straight at point C (tines in A, tilt 0).
function forkToward(st, a, C, type, depth = 0.03) {
  const A = st.fruits[a], dx = C[0] - A.x, dy = C[1] - A.y, dz = C[2] - A.z, r = Math.hypot(dx, dy, dz);
  return { fruit: a, az: r1(((Math.atan2(dz, dx) / DEG) % 360 + 360) % 360, 2), el: r1(Math.asin(clamp(dy / r, -1, 1)) / DEG, 2), tilt: 0, depth, type };
}
// Where fruit B's centre must be so a fork from A along unit dir d reaches HANDLE_DEPTH into it.
const reachDistance = (st, a, bType, type, depth = 0.03) => radiusOf(st, st.fruits[a].type) - depth + FORK_TYPES[type].length - HANDLE_DEPTH + radiusOf(st, bType);

const PRESETS = {
  bouncy: { name: 'Bouncy apple', note: '3 plastic forks, tines into the bottom', build: () => single('apple', 'wood', 3, -55, -15, 0.03, 'plastic') },
  steel: { name: 'Steel tripod', note: 'Rigid legs, hardly any spring', build: () => single('apple', 'wood', 3, -20, 30, 0.03, 'steel') },
  spider: { name: 'Orange spider', note: '6 plastic legs, soft flesh', build: () => single('orange', 'wood', 6, -40, -5, 0.025, 'plastic') },
  glass: { name: 'Splits on glass', note: 'Wide legs, slippery table', build: () => single('apple', 'glass', 3, -35, 35, 0.03, 'plastic') },
  tower: { name: 'Two-storey tower', note: 'A fork straight up into a second apple', build: () => {
    const st = single('apple', 'wood', 3, -55, -15, 0.03, 'plastic');
    st.fruits.push({ x: 0, y: reachDistance(st, 0, 'apple', 'plastic'), z: 0, type: 'apple' });
    st.forks.push({ fruit: 0, az: 0, el: 90, tilt: 0, depth: 0.03, type: 'plastic' });
    st.push = { fruit: 1, local: [0, radiusOf(st, 'apple'), 0] };
    return st;
  } },
  bridge: { name: 'Apple bridge', note: 'Two tripods joined by a fork', build: () => {
    const st = single('apple', 'wood', 0, 0, 0, 0, 'plastic');
    const D = reachDistance(st, 0, 'apple', 'plastic');
    st.fruits.push({ x: D, y: 0, z: 0, type: 'apple' });
    st.forks.push({ fruit: 0, az: 0, el: 0, tilt: 0, depth: 0.03, type: 'plastic' });
    for (const az of [120, 240]) st.forks.push({ fruit: 0, az, el: -55, tilt: -15, depth: 0.03, type: 'plastic' });
    for (const az of [300, 60]) st.forks.push({ fruit: 1, az, el: -55, tilt: -15, depth: 0.03, type: 'plastic' });
    for (const f of [0, 1]) st.forks.push({ fruit: f, az: 0, el: -90, tilt: 0, depth: 0.03, type: 'plastic' }); // a leg straight down under each
    st.push = { fruit: 1, local: [0, radiusOf(st, 'apple'), 0] };
    return st;
  } },
  pyramid: { name: 'Apple pyramid', note: '4 apples, 6 forks, a tetrahedron', build: () => {
    const st = single('apple', 'wood', 0, 0, 0, 0, 'plastic');
    st.fruits = [];
    const D = reachDistance({ ...st, fruits: [{ type: 'apple' }] }, 0, 'apple', 'plastic'), rc = D / Math.sqrt(3);
    for (let k = 0; k < 3; k++) st.fruits.push({ x: rc * Math.cos(k * 2 * Math.PI / 3 + Math.PI / 2), y: 0, z: rc * Math.sin(k * 2 * Math.PI / 3 + Math.PI / 2), type: 'apple' });
    st.fruits.push({ x: 0, y: D * Math.sqrt(2 / 3), z: 0, type: 'apple' });
    for (const [a, b] of [[0, 1], [1, 2], [2, 0], [0, 3], [1, 3], [2, 3]]) { const B = st.fruits[b]; st.forks.push(forkToward(st, a, [B.x, B.y, B.z], 'plastic')); }
    st.push = { fruit: 3, local: [0, radiusOf(st, 'apple'), 0] };
    return st;
  } },
};
PRESETS.tray = { name: 'Tray table', note: 'A styrofoam lunch tray on 3 bouncy apples. The floor bends; press the middle past ~10 N and the finger punches through', build: () => {
  const st = single('apple', 'wood', 0, 0, 0, 0, 'plastic'), R = radiusOf(st, 'apple'), rc = 0.075;
  st.fruits = [0, 1, 2].map((k) => ({ x: r1(rc * Math.cos(k * 2 * Math.PI / 3 + Math.PI / 2), 4), y: 0, z: r1(rc * Math.sin(k * 2 * Math.PI / 3 + Math.PI / 2), 4), type: 'apple' }));
  st.fruits.forEach((f, i) => st.forks.push(...evenForks(3, -55, -15, 0.03, 'plastic', i, 90 + i * 40)));
  st.trays = [{ x: 0, y: R + 0.001, z: 0, rot: 0 }];
  st.push = { tray: 0, local: [0, TRAY.base, 0] };
  return st;
} };
function single(type, surface, n, el, tilt, depth, forkType) {
  return { fruitDefs: defaultDefs(), fruits: [{ x: 0, y: 0, z: 0, type }], forks: evenForks(n, el, tilt, depth, forkType), trays: [], surface, dropH: 0, push: null };
}

// Imported/stored designs are untrusted: rebuild them field by field with clamped numbers. Also upgrades the old single-fruit format.
function sanitizeDesign(o) {
  if (!o || typeof o !== 'object') throw new Error('not a design');
  const num = (v, a, b, def) => (Number.isFinite(+v) ? clamp(+v, a, b) : def);
  if (!Array.isArray(o.forks)) throw new Error('no forks list');
  if (!Array.isArray(o.fruits)) { // version 1: one fruit
    const key = FRUITS[o.fruitKey] ? o.fruitKey : 'apple';
    o = { ...o, fruitDefs: { ...defaultDefs(), [key]: o.fruit || {} }, fruits: [{ x: 0, y: 0, z: 0, type: key }], forks: o.forks.map((f) => ({ ...f, fruit: 0 })) };
  }
  const defs = defaultDefs();
  for (const k of Object.keys(defs)) {
    const d = defs[k], i = o.fruitDefs?.[k] || {};
    defs[k] = { mass: num(i.mass, 50, 400, d.mass), diam: num(i.diam, 5, 11, d.diam), strength: num(i.strength, 0.02, 2, d.strength), E: num(i.E, 0.1, 20, d.E), grip: num(i.grip, 0.1, 10, d.grip), cut: num(i.cut, 0, 30, d.cut) };
  }
  const fruits = o.fruits.slice(0, 12).filter((f) => f && typeof f === 'object').map((f) => ({ x: num(f.x, -1, 1, 0), y: num(f.y, -1, 1, 0), z: num(f.z, -1, 1, 0), type: FRUITS[f.type] ? f.type : 'apple' }));
  if (!fruits.length) throw new Error('no fruit');
  const forks = o.forks.slice(0, 40).filter((f) => f && typeof f === 'object' && Number.isInteger(+f.fruit) && +f.fruit >= 0 && +f.fruit < fruits.length)
    .map((f) => ({ fruit: +f.fruit, az: num(f.az, 0, 360, 0), el: num(f.el, -90, 90, -40), tilt: num(f.tilt, -60, 70, 0), depth: num(f.depth, 0.005, 0.06, 0.03), type: FORK_TYPES[f.type] ? f.type : 'plastic' }));
  const trays = (Array.isArray(o.trays) ? o.trays : []).slice(0, 8).filter((t) => t && typeof t === 'object')
    .map((t) => ({ x: num(t.x, -1, 1, 0), y: num(t.y, -1, 1, 0), z: num(t.z, -1, 1, 0), rot: num(t.rot, 0, 360, 0) }));
  const p = o.push, ok = (i, n) => Number.isInteger(+i) && +i >= 0 && +i < n;
  const push = p && Array.isArray(p.local) && p.local.length === 3 && (p.tray !== undefined ? ok(p.tray, trays.length) : ok(p.fruit, fruits.length))
    ? { ...(p.tray !== undefined ? { tray: +p.tray } : { fruit: +p.fruit }), local: p.local.map((v) => num(v, -0.2, 0.2, 0)) } : null;
  return { fruitDefs: defs, fruits, forks, trays, surface: SURFACES[o.surface] ? o.surface : 'wood', dropH: num(o.dropH, 0, 0.1, 0), push };
}
let state;
try { state = sanitizeDesign(JSON.parse(localStorage.getItem('appleFork.design'))); } catch { state = PRESETS.bouncy.build(); }
const save = () => { try { localStorage.setItem('appleFork.design', JSON.stringify(state)); } catch { /* storage full or blocked: designs just won't persist */ } };

// ---------- three.js scene (1 unit = 1 m) ----------
const main = $('main');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.domElement.id = 'view';
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
main.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.7;
const camera = new THREE.PerspectiveCamera(38, 1, 0.005, 20);
camera.position.set(0.36, 0.24, 0.40);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.07, 0);
controls.enableDamping = true;
controls.minDistance = 0.01; controls.maxDistance = 6;
controls.zoomToCursor = true;
controls.update();
const sun = new THREE.DirectionalLight(0xfff4e5, 2.4);
sun.position.set(0.45, 0.9, 0.25);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.radius = 4; sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.002;
Object.assign(sun.shadow.camera, { left: -0.6, right: 0.6, top: 0.6, bottom: -0.6, near: 0.2, far: 3 });
scene.add(sun, new THREE.HemisphereLight(0xdfe8ff, 0x3a2a1f, 0.35));

// procedural textures
function canvasTex(w, h, paint, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const rand = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
const woodTex = canvasTex(1024, 1024, (g, w, h) => {
  g.fillStyle = '#8f5d37'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) { // grain lines
    const y0 = rand() * h, amp = 4 + rand() * 14, f = 0.002 + rand() * 0.006, ph = rand() * 6;
    g.strokeStyle = `rgba(${rand() < 0.5 ? '60,32,15' : '190,130,80'},${0.06 + rand() * 0.14})`;
    g.lineWidth = 0.6 + rand() * 2.2; g.beginPath();
    for (let x = 0; x <= w; x += 8) g.lineTo(x, y0 + Math.sin(x * f + ph) * amp + Math.sin(x * f * 3.1) * amp * 0.3);
    g.stroke();
  }
  for (let i = 0; i < 6; i++) { // knots
    const x = rand() * w, y = rand() * h;
    for (let r = 26; r > 2; r -= 3) { g.strokeStyle = `rgba(70,38,18,${0.1 + (26 - r) / 120})`; g.beginPath(); g.ellipse(x, y, r * 1.8, r * 0.7, 0, 0, Math.PI * 2); g.stroke(); }
  }
});
woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping; woodTex.repeat.set(2.6, 2.6);
const rubberTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#2b2d30'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(255,255,255,${rand() * 0.05})`; g.fillRect(rand() * w, rand() * h, 1, 1); }
});
rubberTex.wrapS = rubberTex.wrapT = THREE.RepeatWrapping; rubberTex.repeat.set(8, 8);
const TABLE_MATS = {
  wood: new THREE.MeshPhysicalMaterial({ map: woodTex, roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.35 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0xd8eef2, roughness: 0.04, transmission: 0.92, thickness: 0.02, ior: 1.5, transparent: true, opacity: 0.9 }),
  rubber: new THREE.MeshStandardMaterial({ map: rubberTex, roughness: 0.95 }),
};
const table = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.025, 128), TABLE_MATS.wood);
table.position.y = -0.0125; table.receiveShadow = true;
scene.add(table);
const shadowCatcher = new THREE.Mesh(new THREE.CircleGeometry(0.9, 96), new THREE.ShadowMaterial({ opacity: 0.35 }));
shadowCatcher.rotation.x = -Math.PI / 2; shadowCatcher.position.y = 0.0003; shadowCatcher.receiveShadow = true; shadowCatcher.visible = false;
scene.add(shadowCatcher);
const legStand = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.6, 32), new THREE.MeshStandardMaterial({ color: 0x2b2f38, metalness: 0.6, roughness: 0.4 }));
legStand.position.y = -0.325; scene.add(legStand);

// ---- fruit meshes ----
const appleTex = canvasTex(1024, 512, (g, w, h) => { // u: around, v: bottom (0) to top (1); canvas y is flipped
  const grad = g.createLinearGradient(0, h, 0, 0);
  grad.addColorStop(0, '#c9a23a'); grad.addColorStop(0.12, '#c4452a'); grad.addColorStop(0.5, '#a8141b'); grad.addColorStop(0.88, '#86101a'); grad.addColorStop(0.97, '#9a7a2c'); grad.addColorStop(1, '#6f6a2a');
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) { // streaks
    const x = rand() * w, y0 = h * (0.05 + rand() * 0.3), len = h * (0.3 + rand() * 0.5);
    g.strokeStyle = rand() < 0.55 ? `rgba(255,190,90,${0.04 + rand() * 0.07})` : `rgba(70,0,10,${0.05 + rand() * 0.08})`;
    g.lineWidth = 1 + rand() * 4; g.beginPath(); g.moveTo(x, y0);
    g.bezierCurveTo(x + (rand() - 0.5) * 20, y0 + len / 3, x + (rand() - 0.5) * 20, y0 + 2 * len / 3, x + (rand() - 0.5) * 10, y0 + len); g.stroke();
  }
  for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(255,235,190,${0.25 + rand() * 0.35})`; g.beginPath(); g.arc(rand() * w, rand() * h, 0.6 + rand() * 1.1, 0, 7); g.fill(); }
});
const orangeTex = canvasTex(1024, 512, (g, w, h) => {
  g.fillStyle = '#f0861a'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${rand() < 0.5 ? '255,170,60' : '210,90,10'},${0.06 + rand() * 0.08})`; g.beginPath(); g.arc(rand() * w, rand() * h, 10 + rand() * 40, 0, 7); g.fill(); }
});
const orangeBump = canvasTex(1024, 512, (g, w, h) => {
  g.fillStyle = '#888'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 22000; i++) { g.fillStyle = `rgba(0,0,0,${0.15 + rand() * 0.3})`; g.beginPath(); g.arc(rand() * w, rand() * h, 0.8 + rand() * 1.6, 0, 7); g.fill(); }
}, false);
function leafGeometry() {
  const s = new THREE.Shape(); s.moveTo(0, 0); s.quadraticCurveTo(0.012, 0.009, 0.03, 0); s.quadraticCurveTo(0.012, -0.009, 0, 0);
  const g = new THREE.ShapeGeometry(s, 12); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, 0.12 * p.getX(i) * p.getX(i) / 0.03 + Math.abs(p.getZ(i)) * 0.25);
  g.computeVertexNormals(); return g;
}
function fruitMesh(key, R) {
  const grp = new THREE.Group();
  let body;
  if (key === 'apple') {
    const pts = [];
    for (let i = 0; i <= 64; i++) { // apple profile: wider shoulders, dimples at stem and calyx
      const t = i / 64 * Math.PI;
      const x = R * Math.sin(t) * (1 - 0.045 * Math.cos(t));
      const y = -R * Math.cos(t) - 0.22 * R * Math.exp(-(((Math.PI - t) / 0.32) ** 2)) + 0.12 * R * Math.exp(-((t / 0.3) ** 2));
      pts.push(new THREE.Vector2(Math.max(x, 1e-4), y));
    }
    body = new THREE.Mesh(new THREE.LatheGeometry(pts, 96), new THREE.MeshPhysicalMaterial({ map: appleTex, roughness: 0.38, clearcoat: 0.55, clearcoatRoughness: 0.25, sheen: 0.3, sheenColor: new THREE.Color(0xffb0a0) }));
    const stemCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.76 * R, 0), new THREE.Vector3(0.001, 0.95 * R, 0), new THREE.Vector3(0.004, 1.15 * R, 0.001)]);
    const stem = new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 12, 0.0016, 8), new THREE.MeshStandardMaterial({ color: 0x5a3b22, roughness: 0.8 }));
    const leaf = new THREE.Mesh(leafGeometry(), new THREE.MeshStandardMaterial({ color: 0x4a9a32, roughness: 0.5, side: THREE.DoubleSide }));
    leaf.position.set(0.002, 0.98 * R, 0); leaf.rotation.set(0.1, 0.6, 0.35);
    grp.add(body, stem, leaf);
  } else {
    body = new THREE.Mesh(new THREE.SphereGeometry(R, 96, 64), new THREE.MeshPhysicalMaterial({ map: orangeTex, bumpMap: orangeBump, bumpScale: 1.5, roughness: 0.62, clearcoat: 0.2, clearcoatRoughness: 0.5 }));
    const calyx = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.005, 0.003, 10), new THREE.MeshStandardMaterial({ color: 0x5f7a2a, roughness: 0.8 }));
    calyx.position.y = R;
    grp.add(body, calyx);
  }
  body.name = 'fruitBody';
  grp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return grp;
}

// ---- fork meshes: extruded outline, skinned to two bones (root piece + leg) so the handle bends smoothly ----
const forkGeoCache = {};
function forkGeometry(type) {
  if (forkGeoCache[type]) return forkGeoCache[type];
  const s = FORK_TYPES[type], H = s.headW / 2, tw = s.headW * 0.17, gap = (s.headW - 4 * tw) / 3;
  const neckEnd = s.headLen + 0.022, endR = s.handleW / 2, endX = s.length - endR;
  const half = (x) => x <= s.headLen ? H * (x < 0.006 ? 0.97 : 1)
    : x <= neckEnd ? H + (s.handleW * 0.33 - H) * (1 - Math.cos(Math.PI * (x - s.headLen) / (neckEnd - s.headLen))) / 2
      : s.handleW * 0.33 + (endR - s.handleW * 0.33) * Math.sin(Math.PI / 2 * (x - neckEnd) / (endX - neckEnd));
  const pts = [], step = 0.0025, tipX = 0.004;
  for (let x = tipX; x < endX; x += step) pts.push([x, -half(x)]);
  for (let a = -Math.PI / 2; a <= Math.PI / 2 + 1e-9; a += Math.PI / 12) pts.push([endX + endR * Math.cos(a), endR * Math.sin(a)]);
  for (let x = endX - step; x > tipX; x -= step) pts.push([x, half(x)]);
  for (let k = 0; k < 4; k++) { // zig-zag through the tines, top to bottom
    const top = H - k * (tw + gap), bot = top - tw;
    pts.push([tipX, top], [0, (top + bot) / 2], [tipX, bot]);
    if (k < 3) for (let x = tipX + step; x <= s.tineLen; x += step) pts.push([x, bot]);
    if (k < 3) pts.push([s.tineLen + 0.002, bot - gap / 2]);
    if (k < 3) for (let x = s.tineLen; x > tipX; x -= step) pts.push([x, bot - gap]);
  }
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const th = s.handleTh * 0.8;
  const geo = new THREE.ExtrudeGeometry(shape, { depth: th, bevelEnabled: true, bevelThickness: th * 0.2, bevelSize: th * 0.2, bevelSegments: 2, curveSegments: 4 });
  geo.translate(0, 0, -th / 2);
  geo.rotateX(Math.PI / 2); // outline width -> local z, thickness -> local y
  geo.computeVertexNormals();
  return (forkGeoCache[type] = geo.index ? geo.toNonIndexed() : geo); // snapSkin relies on 3 vertices per triangle
}
const forkMats = {
  plastic: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.28, clearcoat: 0.6, clearcoatRoughness: 0.2, vertexColors: true }),
  steel: new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: 0.16, vertexColors: true }),
};
// Styrofoam lunch tray: matte white foam. One group per physics panel (the tray bends and cracks along the seams between them).
const trayMat = new THREE.MeshStandardMaterial({ color: 0xf6f4ee, roughness: 0.95, metalness: 0 });
function trayMesh(tr, i) {
  const g = new THREE.Group(), m = trayMat.clone();
  g.userData = { tray: i, mat: m, parts: tr.panels.map((p) => {
    const pg = new THREE.Group();
    for (const [hx, hy, hz, x, y, z] of p.boxes) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(2 * hx, 2 * hy, 2 * hz), m); b.position.set(x, y, z);
      b.castShadow = b.receiveShadow = true; b.name = 'trayPart'; b.userData = { tray: i, body: p.body }; pg.add(b);
    }
    g.add(pg); return { pg, body: p.body };
  }) };
  return g;
}
const BASE_COL = { plastic: [0.95, 0.95, 0.93], steel: [0.82, 0.84, 0.87] };
const heat = (u, base, out) => { // white/steel -> yellow -> orange -> red
  const stops = [[0, base], [0.45, [1, 0.83, 0.3]], [0.75, [1, 0.48, 0.1]], [1, [0.91, 0.14, 0.1]]];
  u = clamp(u, 0, 1);
  for (let i = 1; i < stops.length; i++) if (u <= stops[i][0]) {
    const [a, ca] = stops[i - 1], [b, cb] = stops[i], t = (u - a) / (b - a);
    for (let k = 0; k < 3; k++) out[k] = ca[k] + (cb[k] - ca[k]) * t;
    return out;
  }
  return out;
};
// Skinned fork: one bone per physics piece (2 for a leg, 3 for a fork clamped at both ends) so the handle bends smoothly.
function forkVisual(f, type) {
  const base = forkGeometry(type), geo = base.clone(), pos = geo.attributes.position, n = pos.count;
  const xs = new Float32Array(n), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), col = new Float32Array(n * 3);
  const g = f.geom, s = f.spec, two = f.pieces.length === 3, xB = g.end ? g.end.x : s.length, mid = two ? (f.cuts[0] + f.cuts[1]) / 2 : 0;
  for (let i = 0; i < n; i++) {
    const x = xs[i] = pos.getX(i);
    let a = 0, b = 1, w;
    if (!two) w = smooth(g.depth, f.cuts[0] + 0.5 * (s.length - f.cuts[0]), x);
    else if (x < mid) w = smooth(g.depth, mid, x);
    else { a = 1; b = 2; w = smooth(mid, xB, x); }
    si[i * 4] = a; si[i * 4 + 1] = b; sw[i * 4] = 1 - w; sw[i * 4 + 1] = w;
    col.set(BASE_COL[type], i * 3);
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.SkinnedMesh(geo, forkMats[type]);
  const bones = f.pieces.map(() => new THREE.Bone());
  const sync = () => f.pieces.forEach(({ body }, i) => { bones[i].position.copy(body.position); bones[i].quaternion.copy(body.quaternion); bones[i].updateMatrixWorld(true); });
  sync();
  const first = f.pieces[0]; // bind pose: geometry (tip coordinates) placed in the world by the first piece
  const m = new THREE.Matrix4().compose(new THREE.Vector3().copy(first.body.position), new THREE.Quaternion().copy(first.body.quaternion), new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(m.multiply(new THREE.Matrix4().makeTranslation(-first.p.comX, 0, 0)));
  const skeleton = new THREE.Skeleton(bones);
  skeleton.calculateInverses();
  mesh.bind(skeleton, new THREE.Matrix4());
  mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.userData = { f, bones, xs, sync, type, broken: false };
  return mesh;
}
function setForkStress(mesh) {
  const { f, xs, type } = mesh.userData, col = mesh.geometry.attributes.color, base = BASE_COL[type], c = [0, 0, 0];
  const lim = f.spec.Mlimit, x0 = f.geom.depth, [h0, h1] = f.hinges;
  const MA = h0.broken ? 0 : h0.moment, MB = h1 ? (h1.broken ? 0 : h1.moment) : 0, xB = f.geom.end ? f.geom.end.x : f.spec.length;
  for (let i = 0; i < xs.length; i++) { // bending moment varies linearly along a beam loaded only at its ends
    const t = clamp((xs[i] - x0) / (xB - x0), 0, 1), M = h1 ? MA + (MB - MA) * t : MA * (1 - t);
    heat(showStress ? Math.abs(M) / lim : 0, base, c); col.setXYZ(i, c[0], c[1], c[2]);
  }
  col.needsUpdate = true;
}
function snapSkin(mesh) { // after a break, give each whole triangle to one piece so nothing stretches across the crack
  const { f, xs } = mesh.userData, si = mesh.geometry.attributes.skinIndex, sw = mesh.geometry.attributes.skinWeight; // non-indexed: 3 vertices per triangle
  for (let i = 0; i + 2 < xs.length; i += 3) {
    const cx = (xs[i] + xs[i + 1] + xs[i + 2]) / 3, k = f.cuts.filter((c) => c < cx).length;
    for (let v = i; v < i + 3; v++) { si.setXY(v, k, k); sw.setXY(v, 1, 0); }
  }
  si.needsUpdate = sw.needsUpdate = true; mesh.userData.broken = true;
}

// finger that does the pushing, and a marker for where it will press
const finger = new THREE.Group();
{
  const skin = new THREE.MeshPhysicalMaterial({ color: 0xe2a786, roughness: 0.55, sheen: 0.5, sheenColor: new THREE.Color(0xffd0c0) });
  const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095, 0.07, 8, 24), skin); f.position.y = 0.0445;
  const nail = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 20, 12), new THREE.MeshPhysicalMaterial({ color: 0xf4d3c6, roughness: 0.25, clearcoat: 1 }));
  nail.scale.set(1, 1.6, 0.45); nail.position.set(0, 0.012, 0.007);
  finger.add(f, nail); finger.rotation.y = 0.6;
  finger.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  finger.visible = false; scene.add(finger);
}
const pushMark = new THREE.Group();
{
  const m = new THREE.MeshBasicMaterial({ color: 0xff4d4d, depthTest: false, transparent: true, opacity: 0.9 });
  pushMark.add(new THREE.Mesh(new THREE.RingGeometry(0.005, 0.0068, 32), m));
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0015, 12), m); pushMark.add(dot);
  pushMark.renderOrder = 10; pushMark.children.forEach((c) => (c.renderOrder = 10));
  scene.add(pushMark);
}
const selRing = new THREE.Mesh(new THREE.TorusGeometry(0.007, 0.0012, 8, 32), new THREE.MeshBasicMaterial({ color: 0x7aa2ff }));
scene.add(selRing);

// ---------- snap effects: shards + a crack sound ----------
const shards = [], shardGeo = new THREE.BoxGeometry(0.005, 0.0015, 0.0025);
function spawnShards(at, type) {
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(shardGeo, forkMats[type].clone()); m.material.vertexColors = false; m.material.color.setRGB(...BASE_COL[type]);
    m.position.set(at.x, at.y, at.z); m.rotation.set(rand() * 6, rand() * 6, rand() * 6); m.castShadow = true;
    const a = rand() * Math.PI * 2, sp = 0.4 + rand() * 0.9;
    shards.push({ m, v: new THREE.Vector3(Math.cos(a) * sp, 0.6 + rand() * 1.2, Math.sin(a) * sp), w: new THREE.Vector3(rand() * 30, rand() * 30, rand() * 30), life: 1.2 });
    scene.add(m);
  }
}
function updateShards(dt) {
  for (let i = shards.length - 1; i >= 0; i--) {
    const s = shards[i];
    s.v.y -= G * dt; s.m.position.addScaledVector(s.v, dt);
    if (s.m.position.y < 0.001) { s.m.position.y = 0.001; s.v.multiplyScalar(0.3); s.v.y = Math.abs(s.v.y); s.w.multiplyScalar(0.5); }
    s.m.rotation.x += s.w.x * dt; s.m.rotation.y += s.w.y * dt; s.m.rotation.z += s.w.z * dt;
    s.life -= dt;
    if (s.life < 0.3) s.m.scale.setScalar(Math.max(0.01, s.life / 0.3));
    if (s.life <= 0) { scene.remove(s.m); s.m.material.dispose(); shards.splice(i, 1); }
  }
}
let actx = null;
addEventListener('pointerdown', () => { if (!actx) try { actx = new AudioContext(); } catch { /* no audio: effects stay silent */ } }, { capture: true });
function crack() { // short filtered noise burst, like a plastic fork snapping
  if (!actx) return;
  const len = 0.12, buf = actx.createBuffer(1, actx.sampleRate * len, actx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (actx.sampleRate * 0.012));
  const src = actx.createBufferSource(), hp = actx.createBiquadFilter(), gain = actx.createGain();
  src.buffer = buf; hp.type = 'highpass'; hp.frequency.value = 1800; gain.gain.value = 0.6;
  src.connect(hp).connect(gain).connect(actx.destination); src.start();
}

// ---------- app state ----------
let sim, fruitObjs = [], trayObjs = [], forkMeshes = [], arrows = [], marks = [], mode = 'edit', pushHeld = false, pushNow = 0, acc = 0;
let sel = null, tool = 'select', connectFrom = -1;
let showStress = true, showForces = true, showFlesh = true;
let samples = [], sampleT = 0, restGap = null, springK = null;
const isSel = (kind, i) => sel?.kind === kind && sel.i === i;

function simCfg(st = state) {
  const fruitDefs = Object.fromEntries(Object.entries(st.fruitDefs).map(([k, d]) => [k, { ...FRUITS[k], mass: d.mass / 1000, diameter: d.diam / 100, yieldStress: d.strength * 1e6, E: d.E * 1e6, sleeveFriction: d.grip * 100, tipForce: d.cut }]));
  return { fruitDefs, fruits: st.fruits, forks: st.forks, trays: st.trays, surface: st.surface, dropH: st.dropH };
}
const pushTarget = () => (state.push && (state.push.tray !== undefined ? state.trays[state.push.tray] : state.fruits[state.push.fruit]) ? state.push : { fruit: 0, local: [0, radiusOf(state, state.fruits[0].type), 0] });
const pushFruit = () => sim.pushInfo(pushTarget()); // { body, local, R, up }: a tray point lands on the panel under it (R = 0)
const pushName = () => { const t = pushTarget(); return t.tray !== undefined ? `tray ${t.tray + 1}` : `fruit ${t.fruit + 1}`; };
function clearScene() {
  for (const o of [...fruitObjs, ...trayObjs, ...forkMeshes, ...arrows]) scene.remove(o);
  for (const m of forkMeshes) { m.geometry.dispose(); m.userData.bones.forEach((b) => scene.remove(b)); }
  for (const o of [...fruitObjs, ...trayObjs]) o.traverse((c) => { if (c.isMesh) { c.geometry.dispose(); } });
}
function rebuild(listToo = true) {
  clearScene();
  sim = makeSim(simCfg());
  fruitObjs = sim.fruits.map((fr, i) => {
    const o = fruitMesh(state.fruits[i].type, fr.R);
    o.position.copy(fr.body.position); o.userData.fruit = i;
    o.getObjectByName('fruitBody').userData.fruit = i;
    scene.add(o); o.updateMatrixWorld(true);
    return o;
  });
  // a tray resting on a fruit flattens its stem and leaf: hide them so they don't poke through the floor
  fruitObjs.forEach((o, i) => {
    const f = state.fruits[i], top = f.y + sim.fruits[i].R;
    const under = state.trays.some((t) => { const c = Math.cos(t.rot * DEG), sn = Math.sin(t.rot * DEG), dx = f.x - t.x, dz = f.z - t.z;
      return Math.abs(dx * c - dz * sn) < TRAY.w / 2 && Math.abs(dx * sn + dz * c) < TRAY.d / 2 && t.y > top - 0.01 && t.y < top + 0.02; });
    o.children.forEach((c) => { if (c.name !== 'fruitBody' && c.isMesh) c.visible = !under; });
  });
  trayObjs = sim.trays.map((t, i) => {
    const o = trayMesh(t, i); scene.add(o);
    return o;
  });
  marks = [];
  const probe = new THREE.Raycaster();
  sim.forks.forEach((f) => f.joints.forEach((j, n) => { // a slot where the fork goes in, and a red glow for how hard the flesh is loaded
    const fi = n === 0 ? f.fruit : f.endFruit, obj = fruitObjs[fi], skin = obj.getObjectByName('fruitBody');
    const P = n === 0 ? f.geom.P : f.geom.end.P, C = state.fruits[fi];
    const dir = new THREE.Vector3(P[0] - C.x, P[1] - C.y, P[2] - C.z).normalize();
    probe.set(obj.position, dir);
    const hit = probe.intersectObject(skin)[0]; // sit on the visible skin (an apple isn't a perfect sphere)
    const at = hit ? hit.point.clone().sub(obj.position) : dir.clone().multiplyScalar(sim.fruits[fi].R);
    const nrm = hit ? hit.face.normal.clone() : dir, w = n === 0 ? f.spec.headW : f.spec.handleW;
    const xA = new THREE.Vector3(...f.geom.t).projectOnPlane(nrm).normalize(), yA = new THREE.Vector3().crossVectors(nrm, xA);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xA, yA, nrm));
    const glow = new THREE.Mesh(new THREE.CircleGeometry(w * 0.75, 32), new THREE.MeshBasicMaterial({ color: 0xff3b1f, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    glow.scale.y = n === 0 ? 0.45 : 0.6;
    const slot = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.04, n === 0 ? 0.0028 : f.spec.handleTh * 1.4), new THREE.MeshBasicMaterial({ color: 0x2a1206, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    for (const o of [glow, slot]) { o.position.copy(at).addScaledVector(nrm, 0.0004); o.quaternion.copy(q); obj.add(o); }
    marks.push({ glow, j });
  }));
  forkMeshes = sim.forks.map((f, i) => { const m = forkVisual(f, state.forks[i].type); m.userData.bones.forEach((b) => scene.add(b)); scene.add(m); return m; });
  arrows = sim.forks.map(() => { const a = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 0.05, 0xffc531, 0.012, 0.008); a.visible = false; scene.add(a); return a; });
  table.material = TABLE_MATS[state.surface]; shadowCatcher.visible = state.surface === 'glass';
  mode = 'edit'; pushNow = 0; acc = 0; samples = []; sampleT = 0; restGap = null; springK = null;
  if (sel && !({ fork: state.forks, fruit: state.fruits, tray: state.trays }[sel.kind] || [])[sel.i]) sel = null;
  if (connectFrom >= state.fruits.length) connectFrom = -1;
  save(); sync(); if (listToo) renderLists(); else refreshNotes(); updateHud(true);
}
let pending = 0;
const rebuildSoon = () => { if (!pending) pending = requestAnimationFrame(() => { pending = 0; rebuild(false); }); };

const SEL_COL = new THREE.Color(0x2a4a9a), CONNECT_COL = new THREE.Color(0x1f7a3a), NO_COL = new THREE.Color(0);
function sync() {
  sim.fruits.forEach((fr, i) => {
    const o = fruitObjs[i]; o.position.copy(fr.body.position); o.quaternion.copy(fr.body.quaternion);
    const m = o.getObjectByName('fruitBody').material;
    m.emissive.copy(i === connectFrom ? CONNECT_COL : isSel('fruit', i) ? SEL_COL : NO_COL);
  });
  sim.trays.forEach((t, i) => {
    const o = trayObjs[i];
    for (const { pg, body } of o.userData.parts) { pg.position.copy(body.position); pg.quaternion.copy(body.quaternion); }
    o.userData.mat.emissive.copy(isSel('tray', i) ? SEL_COL : NO_COL);
  });
  const tf = showForces && mode !== 'edit' ? sim.tableForces() : null;
  sim.forks.forEach((f, i) => {
    const m = forkMeshes[i];
    m.userData.sync();
    if (f.hinge.broken && !m.userData.broken) snapSkin(m);
    setForkStress(m);
    const a = arrows[i], o = tf?.get(f);
    if (o && o.n && o.F.length() > 0.02) {
      const F = new THREE.Vector3(o.F.x, o.F.y, o.F.z), len = clamp(F.length() * 0.02, 0.012, 0.16);
      a.visible = true; a.setDirection(F.clone().normalize()); a.setLength(len, Math.min(0.012, len * 0.4), 0.008);
      a.position.set(o.at.x, Math.max(o.at.y, 0.0005), o.at.z);
      f.tableN = o.F.y; f.tableFt = Math.hypot(o.F.x, o.F.z); f.mu = o.mu;
    } else { a.visible = false; f.tableN = 0; f.tableFt = 0; }
  });
  for (const { glow, j } of marks) { // red glow with flesh load; stays brown where the flesh has been crushed
    const u = j.attached ? clamp(j.torque / (j.Mcap || 1), 0, 1) : 0;
    glow.visible = showFlesh;
    glow.material.color.setRGB(j.crushed > 1 ? 0.45 : 1, j.crushed > 1 ? 0.22 : 0.23 - 0.1 * u, 0.1);
    glow.material.opacity = Math.max(u * 0.85, j.crushed > 1 ? 0.6 : 0);
  }
  const sf = sel?.kind === 'fork' && sim.forks[sel.i];
  selRing.visible = !!sf && mode === 'edit';
  if (sf) { const P = sf.joint.fruitBody.pointToWorldFrame(sf.joint.c.pivotA), n = sf.geom.n; selRing.position.set(P.x, P.y, P.z); selRing.lookAt(P.x + n[0], P.y + n[1], P.z + n[2]); }
  // push point marker + finger
  const pi = pushFruit(), fb = pi?.body;
  if (fb) { // marker faces out of the skin; on a tray, straight up out of the floor
    const P = fb.pointToWorldFrame(new CANNON.Vec3(...pi.local)), N = fb.vectorToWorldFrame(pi.up ? new CANNON.Vec3(0, 1, 0) : new CANNON.Vec3(...pi.local)).unit();
    pushMark.visible = !finger.visible || pushNow < 0.05;
    pushMark.position.set(P.x + N.x * 0.0008, P.y + N.y * 0.0008, P.z + N.z * 0.0008);
    pushMark.lookAt(P.x + N.x, P.y + N.y, P.z + N.z);
    finger.visible = pushNow > 0.05;
    finger.position.set(P.x, P.y, P.z);
  }
}

// ---------- design edits ----------
function toast(msg, ms = 1800) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), ms); }
const newForkType = () => $('newType').value, newFruitType = () => $('newFruitType').value;
const overlapsAny = (C, R, skip = -1) => state.fruits.findIndex((f, i) => i !== skip && Math.hypot(f.x - C[0], f.y - C[1], f.z - C[2]) < R + radiusOf(state, f.type) - 0.001);
function addFork(fruit = sel?.kind === 'fruit' ? sel.i : 0, az, el) {
  if (state.forks.length >= 40) { toast('40 forks is the limit'); return; }
  if (az === undefined) { // the emptiest direction around that fruit
    let best = 0, bestGap = -1;
    const mine = state.forks.filter((f) => f.fruit === fruit);
    for (let a = 0; a < 360; a += 5) {
      const gap = Math.min(360, ...mine.map((f) => Math.abs(((a - f.az) % 360 + 540) % 360 - 180)));
      if (gap > bestGap) { bestGap = gap; best = a; }
    }
    az = best; el = mine[0]?.el ?? -55;
  }
  const tilt = el < -10 ? clamp(Math.round(el + 40), -60, 70) : 0; // low on the fruit: aim it like a leg; otherwise straight out
  state.forks.push({ fruit, az: Math.round(az), el: Math.round(el), tilt, depth: 0.03, type: newForkType() });
  sel = { kind: 'fork', i: state.forks.length - 1 };
  rebuild();
}
function removeFork(i) { state.forks.splice(i, 1); sel = null; rebuild(); }
function removeFruit(i) {
  if (state.fruits.length <= 1) { toast('Keep at least one fruit'); return; }
  state.fruits.splice(i, 1);
  state.forks = state.forks.filter((f) => f.fruit !== i).map((f) => ({ ...f, fruit: f.fruit > i ? f.fruit - 1 : f.fruit }));
  if (state.push?.fruit !== undefined) { if (state.push.fruit === i) state.push = null; else if (state.push.fruit > i) state.push.fruit--; }
  if (connectFrom === i) connectFrom = -1;
  sel = null; rebuild();
}
function addFruitAt(C, type = newFruitType()) {
  if (state.fruits.length >= 12) { toast('12 fruits is the limit'); return false; }
  const R = radiusOf(state, type), hit = overlapsAny(C, R);
  if (hit >= 0) { toast(`That spot overlaps fruit ${hit + 1}`); return false; }
  state.fruits.push({ x: C[0], y: C[1], z: C[2], type });
  sel = { kind: 'fruit', i: state.fruits.length - 1 };
  rebuild(); return true;
}
function addTrayAt(C) {
  if (state.trays.length >= 8) { toast('8 trays is the limit'); return; }
  state.trays.push({ x: r1(C[0], 4), y: r1(C[1], 4), z: r1(C[2], 4), rot: 0 });
  sel = { kind: 'tray', i: state.trays.length - 1 };
  rebuild();
}
function removeTray(i) {
  state.trays.splice(i, 1);
  if (state.push?.tray !== undefined) { if (state.push.tray === i) state.push = null; else if (state.push.tray > i) state.push.tray--; }
  sel = null; rebuild();
}
// A tray laid on top of a fruit: centred over it, its floor resting on the top of the skin
const trayOnFruit = (i) => { const f = state.fruits[i]; addTrayAt([f.x, f.y + radiusOf(state, f.type) + 0.001, f.z]); toast(`Tray laid on fruit ${i + 1}. Drag it or use its sliders to centre it over your structure.`, 2600); };
function fruitOnHandle(i) {
  const g = layout(simCfg()).forks[i];
  if (g.end) { toast(`Its handle is already in fruit ${g.end.fruit + 1}`); return; }
  const type = newFruitType(), R = radiusOf(state, type);
  if (addFruitAt(add3(g.tip, g.d, g.spec.length - HANDLE_DEPTH + R), type)) toast(`Fruit ${state.fruits.length} pushed onto fork ${i + 1}'s handle`);
}
const add3 = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
// New fork from fruit a straight at fruit b. If b is out of reach, slide b along the line (unless other handles already hold it).
function connect(a, b) {
  const type = newForkType(), A = state.fruits[a], B = state.fruits[b];
  const want = reachDistance(state, a, B.type, type), dist = Math.hypot(B.x - A.x, B.y - A.y, B.z - A.z);
  const dB = FORK_TYPES[type].length - 0.03 - (dist - radiusOf(state, A.type) - radiusOf(state, B.type));
  let moved = false;
  if (dB < 0.01 || dB > Math.min(0.05, 1.4 * radiusOf(state, B.type))) {
    const held = layout(simCfg()).forks.some((g) => g.end?.fruit === b) || state.forks.some((f) => f.fruit === b && state.fruits.length > 2 && layout(simCfg()).forks[state.forks.indexOf(f)]?.end);
    if (held) { toast(`Fruit ${b + 1} is ${r1((dist - want) * 100)} cm from where one ${FORK_TYPES[type].label.toLowerCase()} fork reaches. Move it first.`, 3200); return; }
    const k = want / dist, C = [A.x + (B.x - A.x) * k, A.y + (B.y - A.y) * k, A.z + (B.z - A.z) * k];
    const hit = overlapsAny(C, radiusOf(state, B.type), b);
    if (hit >= 0) { toast(`Moving fruit ${b + 1} into reach would hit fruit ${hit + 1}`); return; }
    Object.assign(B, { x: C[0], y: C[1], z: C[2] }); moved = true;
  }
  state.forks.push(forkToward(state, a, [B.x, B.y, B.z], type));
  sel = { kind: 'fork', i: state.forks.length - 1 };
  rebuild();
  toast(sim.forks.at(-1).endFruit === b ? `Fruit ${a + 1} and fruit ${b + 1} joined${moved ? ` (moved fruit ${b + 1} so the fork reaches)` : ''}` : 'The fork could not reach. Try moving the fruits closer.', 2600);
}

// ---------- panel ----------
// Slider with a number box beside it: drag or type, both stay in sync. onValue gets a clamped number.
function sliderRow(name, min, max, step, value, unit, onValue, aria = name) {
  const row = document.createElement('div'); row.className = 'row sl';
  row.innerHTML = `<span>${name}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${value}" aria-label="${aria}"><input type="number" min="${min}" max="${max}" step="${step}" value="${value}" aria-label="${aria} (type a value)"><span class="unit">${unit}</span>`;
  const [r, n] = row.querySelectorAll('input');
  r.addEventListener('input', () => { n.value = r.value; onValue(+r.value); });
  const typed = () => {
    const v = +n.value;
    if (n.value === '' || !Number.isFinite(v)) { n.value = r.value; return; }
    const cv = clamp(v, min, max); n.value = cv; r.value = cv; onValue(cv);
  };
  n.addEventListener('change', typed);
  n.addEventListener('keydown', (e) => { if (e.key === 'Enter') { typed(); n.blur(); } });
  row.setValue = (v) => { r.value = v; n.value = v; };
  return row;
}
const arrangeSet = { n: 3, el: -55, tilt: -15, depth: 3 };
$('arrangeRows').append(
  sliderRow('Amount', 1, 10, 1, arrangeSet.n, '', (v) => (arrangeSet.n = v)),
  sliderRow('Placement', -90, 90, 1, arrangeSet.el, '°', (v) => (arrangeSet.el = v)),
  sliderRow('Angle', -60, 70, 1, arrangeSet.tilt, '°', (v) => (arrangeSet.tilt = v)),
  sliderRow('Depth', 0.5, 6, 0.1, arrangeSet.depth, 'cm', (v) => (arrangeSet.depth = v)));
const dropRow = sliderRow('Drop height', 0, 10, 0.5, 0, 'cm', (v) => { state.dropH = v / 100; rebuildSoon(); });
$('dropRow').append(dropRow);
for (const [k, p] of Object.entries(PRESETS)) {
  const b = document.createElement('button'); b.className = 'preset'; b.innerHTML = `<b>${p.name}</b><small>${p.note}</small>`;
  b.addEventListener('click', () => { state = p.build(); sel = null; connectFrom = -1; syncInputs(); rebuild(); toast(p.name + ' loaded'); });
  $('presets').append(b);
}
for (const [k, s] of Object.entries(SURFACES)) $('surfSel').add(new Option(s.label, k));
for (const [k, s] of Object.entries(FORK_TYPES)) $('newType').add(new Option(s.label + ' forks', k));
for (const [k, f] of Object.entries(FRUITS)) { $('newFruitType').add(new Option(f.label + 's', k)); $('defType').add(new Option(f.label, k)); }
const DEF_FIELDS = [['mass', 'fMass'], ['diam', 'fDiam'], ['strength', 'fStrength'], ['E', 'fE'], ['grip', 'fGrip'], ['cut', 'fCut']];
for (const [key, id] of DEF_FIELDS) $(id).addEventListener('change', (e) => {
  const el = e.target, v = +el.value, d = state.fruitDefs[$('defType').value];
  if (Number.isFinite(v) && v >= +el.min && v <= +el.max) d[key] = v; else el.value = d[key];
  rebuild();
});
$('defType').addEventListener('change', syncInputs);
$('defReset').addEventListener('click', () => { const k = $('defType').value; state.fruitDefs[k] = fleshFrom(k); syncInputs(); rebuild(); });
function syncInputs() {
  $('surfSel').value = state.surface;
  const d = state.fruitDefs[$('defType').value];
  for (const [key, id] of DEF_FIELDS) $(id).value = d[key];
  const mu = SURFACES[state.surface].mu; $('muLbl').textContent = `μ ${mu.plastic}/${mu.steel}`; $('muLbl').title = 'friction: plastic / steel';
  dropRow.setValue(r1(state.dropH * 100));
}
$('surfSel').addEventListener('change', (e) => { state.surface = e.target.value; syncInputs(); rebuild(); });
$('arrange').addEventListener('click', () => {
  const fi = sel?.kind === 'fruit' ? sel.i : sel?.kind === 'fork' ? state.forks[sel.i].fruit : 0;
  const lay = layout(simCfg()), keep = state.forks.filter((f, i) => f.fruit !== fi || lay.forks[i].end); // keep forks that join fruits
  state.forks = [...keep, ...evenForks(arrangeSet.n, arrangeSet.el, arrangeSet.tilt, arrangeSet.depth / 100, newForkType(), fi)];
  sel = { kind: 'fruit', i: fi }; rebuild(); toast(`Fruit ${fi + 1} now has ${arrangeSet.n} evenly spaced legs`);
});
$('addFork').addEventListener('click', () => addFork());
$('addFruit').addEventListener('click', () => { // beside the structure, resting on the table
  const R = radiusOf(state, newFruitType()); let x = Math.max(...state.fruits.map((f) => f.x + radiusOf(state, f.type))) + R + 0.03;
  addFruitAt([x, R - sim.offsetY, 0]);
});
$('addTray').addEventListener('click', () => { // on top of the highest fruit
  const top = state.fruits.reduce((b, f, i) => (f.y + radiusOf(state, f.type) > state.fruits[b].y + radiusOf(state, state.fruits[b].type) ? i : b), 0);
  trayOnFruit(top);
});
$('clearAll').addEventListener('click', () => { state = { ...state, fruits: [{ x: 0, y: 0, z: 0, type: newFruitType() }], forks: [], trays: [], push: null }; sel = null; rebuild(); });
for (const [id, set] of [['showStress', (v) => (showStress = v)], ['showForces', (v) => (showForces = v)], ['showFlesh', (v) => (showFlesh = v)]])
  $(id).addEventListener('change', (e) => set(e.target.checked));
$('exportBtn').addEventListener('click', async () => {
  const txt = JSON.stringify(state);
  try { await navigator.clipboard.writeText(txt); toast('Design copied to the clipboard'); } catch { prompt('Copy this design:', txt); }
});
$('importBtn').addEventListener('click', () => {
  const txt = prompt('Paste a design:'); if (!txt) return;
  try { state = sanitizeDesign(JSON.parse(txt)); sel = null; syncInputs(); rebuild(); toast('Design loaded'); }
  catch (e) { toast('That is not a valid design (' + e.message + ')'); }
});

const FIELDS = [['az', 'Around', 0, 360, 1, '°'], ['el', 'Placement', -90, 90, 1, '°'], ['tilt', 'Angle', -60, 70, 1, '°'], ['depth', 'Depth', 0.5, 6, 0.1, 'cm']];
const forkColor = (i) => `hsl(${(i * 67) % 360} 70% 62%)`;
const fruitColor = (i) => `hsl(${(i * 97 + 20) % 360} 60% 58%)`;
function renderLists() {
  const fl = $('fruitList'), kl = $('forkList'), tl = $('trayList');
  fl.innerHTML = ''; kl.innerHTML = ''; tl.innerHTML = '';
  state.trays.forEach((t, i) => {
    const box = document.createElement('details');
    box.className = 'fork' + (isSel('tray', i) ? ' sel' : ''); box.open = isSel('tray', i);
    box.innerHTML = `<summary><span class="sw" style="background:#f6f4ee"></span>Tray ${i + 1}<span class="ends">styrofoam, ${(TRAY.mass * 1000).toFixed(0)} g</span><button aria-label="Remove tray ${i + 1}" title="Remove" style="margin-left:auto">✕</button></summary>`;
    box.rows = {};
    for (const [key, name, min, max, step, unit] of [['x', 'Left/right', -60, 60, 0.5, 'cm'], ['y', 'Height', -60, 60, 0.1, 'cm'], ['z', 'Front/back', -60, 60, 0.5, 'cm'], ['rot', 'Turn', 0, 360, 1, '°']]) {
      const val = key === 'rot' ? t.rot : r1(t[key] * 100);
      const row = sliderRow(name, min, max, step, val, unit, (v) => { t[key] = key === 'rot' ? v : v / 100; selectItem('tray', i, false); rebuildSoon(); }, `Tray ${i + 1} ${name}`);
      box.rows[key] = row; box.append(row);
    }
    const acts = document.createElement('div'); acts.className = 'btns';
    acts.innerHTML = `<button>Press the middle</button>`;
    acts.querySelector('button').addEventListener('click', () => { state.push = { tray: i, local: [0, TRAY.base, 0] }; save(); toast(`Pushing on the middle of tray ${i + 1}`); });
    box.append(acts);
    box.querySelector('summary button').addEventListener('click', (e) => { e.preventDefault(); removeTray(i); });
    tl.append(box);
  });
  $('trayHead').style.display = state.trays.length ? '' : 'none';
  $('counts').textContent = `${state.fruits.length} fruit${state.fruits.length > 1 ? 's' : ''} · ${state.forks.length} fork${state.forks.length === 1 ? '' : 's'}`;
  state.fruits.forEach((fr, i) => {
    const box = document.createElement('details');
    box.className = 'fork' + (isSel('fruit', i) ? ' sel' : ''); box.open = isSel('fruit', i);
    box.innerHTML = `<summary><span class="sw" style="background:${fruitColor(i)}"></span>Fruit ${i + 1}<select aria-label="Fruit ${i + 1} type">${Object.entries(FRUITS).map(([k, f]) => `<option value="${k}" ${k === fr.type ? 'selected' : ''}>${f.label}</option>`).join('')}</select><button aria-label="Remove fruit ${i + 1}" title="Remove (and its forks)">✕</button></summary>`;
    box.rows = {};
    for (const [key, name] of [['x', 'Left/right'], ['y', 'Height'], ['z', 'Front/back']]) {
      const row = sliderRow(name, -60, 60, 0.5, r1(fr[key] * 100), 'cm', (v) => { fr[key] = v / 100; selectItem('fruit', i, false); rebuildSoon(); }, `Fruit ${i + 1} ${name}`);
      box.rows[key] = row; box.append(row);
    }
    const acts = document.createElement('div'); acts.className = 'btns';
    acts.innerHTML = `<button data-a="fork">+ Fork here</button><button data-a="push">Press here</button>`;
    acts.querySelector('[data-a=fork]').addEventListener('click', () => addFork(i));
    acts.querySelector('[data-a=push]').addEventListener('click', () => { state.push = { fruit: i, local: [0, radiusOf(state, fr.type), 0] }; save(); toast(`Pushing on top of fruit ${i + 1}`); });
    box.append(acts);
    box.querySelector('select').addEventListener('change', (e) => { fr.type = e.target.value; rebuild(); });
    box.querySelector('select').addEventListener('click', (e) => e.stopPropagation());
    box.querySelector('summary button').addEventListener('click', (e) => { e.preventDefault(); removeFruit(i); });
    fl.append(box);
  });
  state.forks.forEach((f, i) => {
    const box = document.createElement('details');
    box.className = 'fork' + (isSel('fork', i) ? ' sel' : ''); box.open = isSel('fork', i);
    box.innerHTML = `<summary><span class="sw" style="background:${forkColor(i)}"></span>Fork ${i + 1}<span class="ends"></span><select aria-label="Fork ${i + 1} material">${Object.entries(FORK_TYPES).map(([k, s]) => `<option value="${k}" ${k === f.type ? 'selected' : ''}>${s.label}</option>`).join('')}</select><button aria-label="Remove fork ${i + 1}" title="Remove">✕</button></summary>`;
    box.rows = {};
    const fruitRow = document.createElement('div'); fruitRow.className = 'row';
    fruitRow.innerHTML = `<span>Tines in</span><select aria-label="Fork ${i + 1} fruit">${state.fruits.map((_, k) => `<option value="${k}" ${k === f.fruit ? 'selected' : ''}>Fruit ${k + 1}</option>`).join('')}</select><span></span>`;
    fruitRow.querySelector('select').addEventListener('change', (e) => { f.fruit = +e.target.value; rebuild(); });
    box.append(fruitRow);
    for (const [key, name, min, max, step, unit] of FIELDS) {
      const val = key === 'depth' ? r1(f.depth * 100) : r1(f[key]);
      const row = sliderRow(name, min, max, step, val, unit, (v) => { f[key] = key === 'depth' ? v / 100 : v; selectItem('fork', i, false); rebuildSoon(); }, `Fork ${i + 1} ${name}`);
      box.rows[key] = row; box.append(row);
    }
    const note = document.createElement('div'); note.className = 'note'; box.append(note);
    const acts = document.createElement('div'); acts.className = 'btns';
    acts.innerHTML = `<button data-a="fruit">Put a fruit on the handle</button>`;
    acts.querySelector('button').addEventListener('click', () => fruitOnHandle(i));
    box.append(acts);
    box.querySelector('summary select').addEventListener('change', (e) => { f.type = e.target.value; rebuild(); });
    box.querySelector('summary select').addEventListener('click', (e) => e.stopPropagation());
    box.querySelector('summary button').addEventListener('click', (e) => { e.preventDefault(); removeFork(i); });
    kl.append(box);
  });
  refreshNotes();
}
function refreshNotes() {
  document.querySelectorAll('#forkList .fork').forEach((box, i) => {
    const f = sim.forks[i], sf = state.forks[i]; if (!f) return;
    box.querySelector('.ends').textContent = f.endFruit >= 0 ? `F${f.fruit + 1} → F${f.endFruit + 1}` : `in F${f.fruit + 1}`;
    box.querySelector('[data-a=fruit]').style.display = f.endFruit >= 0 ? 'none' : '';
    const msgs = [];
    if (f.geom.depth < sf.depth - 1e-6) msgs.push(`Depth capped at ${r1(f.geom.depth * 100)} cm, or the tines would poke out the far side.`);
    if (f.endFruit >= 0) msgs.push(`Handle is ${r1(f.geom.end.depth * 100)} cm into fruit ${f.endFruit + 1}.`);
    const close = state.forks.findIndex((o, k) => k !== i && o.fruit === sf.fruit && Math.hypot(((o.az - sf.az + 540) % 360 - 180) * Math.cos(sf.el * DEG), o.el - sf.el) < 12);
    if (close >= 0) msgs.push(`Very close to fork ${close + 1}: real tines would hit each other.`);
    box.querySelector('.note').textContent = msgs.join(' ');
  });
  document.querySelectorAll('#fruitList .fork').forEach((box, i) => { const fr = state.fruits[i]; if (box.rows) for (const k of ['x', 'y', 'z']) box.rows[k].setValue(r1(fr[k] * 100)); });
  document.querySelectorAll('#trayList .fork').forEach((box, i) => { const t = state.trays[i]; if (box.rows) for (const k of ['x', 'y', 'z']) box.rows[k].setValue(r1(t[k] * 100)); });
  $('counts').textContent = `${state.fruits.length} fruit${state.fruits.length > 1 ? 's' : ''} · ${state.forks.length} fork${state.forks.length === 1 ? '' : 's'}`;
}
function selectItem(kind, i, scroll = true) {
  sel = i < 0 ? null : { kind, i };
  for (const [listId, k] of [['fruitList', 'fruit'], ['forkList', 'fork'], ['trayList', 'tray']])
    document.querySelectorAll(`#${listId} .fork`).forEach((b, n) => { const on = k === kind && n === i; b.classList.toggle('sel', on); if (on) { b.open = true; if (scroll) b.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } });
}

// ---------- tools ----------
const TOOLS = {
  select: { key: '1', hint: '<b>Click</b> a fruit, fork or tray to select it · <b>drag a fruit or tray</b> to move it (hold <b>Shift</b> to move it up/down) · <b>drag a fork</b> to aim it · <b>Delete</b> removes the selection' },
  fork: { key: '2', hint: '<b>Click a fruit</b> to stick a fork in that spot. Low on the fruit it becomes a leg; elsewhere it points straight out.' },
  connect: { key: '3', hint: '<b>Click one fruit, then another</b> to join them with a fork (tines in the first, handle in the second). The second fruit slides into reach if needed.' },
  fruit: { key: '4', hint: '<b>Click a fork</b> to push a fruit onto its handle, or <b>click the table</b> to set a fruit down there.' },
  push: { key: '5', hint: '<b>Click anywhere on a fruit or tray</b> to choose where the finger presses. Then hold <b>Push</b> or <b>Space</b>.' },
  tray: { key: '6', hint: '<b>Click a fruit</b> to lay a styrofoam lunch tray on top of it, or <b>click the table</b> to set one down. Drag it (Select tool) to centre it.' },
};
function setTool(t) {
  tool = t; connectFrom = -1;
  document.querySelectorAll('#tools [data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
  $('toolHint').innerHTML = TOOLS[t].hint;
  renderer.domElement.style.cursor = t === 'select' ? '' : 'crosshair';
}
document.querySelectorAll('#tools [data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));

// ---------- 3D picking ----------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
let down = null;
function setRay(e) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
}
function pick(e) {
  setRay(e);
  scene.updateMatrixWorld(); // meshes rebuilt since the last frame have stale matrices
  for (const h of ray.intersectObjects([...forkMeshes, ...fruitObjs, ...trayObjs], true)) {
    const fi = forkMeshes.indexOf(h.object);
    if (fi >= 0) return { fork: fi, point: h.point };
    if (h.object.name === 'trayPart') return { tray: h.object.userData.tray, body: h.object.userData.body, point: h.point };
    if (h.object.name === 'fruitBody') return { fruit: h.object.userData.fruit, point: h.point };
  }
  const p = ray.ray.intersectPlane(tablePlane, new THREE.Vector3());
  return p && Math.hypot(p.x, p.z) < 0.88 ? { table: p } : null;
}
// a world point on a fruit, in that fruit's own (design) frame
const bodyLocal = (b, p) => { const v = b.pointToLocalFrame(new CANNON.Vec3(p.x, p.y, p.z)); return [v.x, v.y, v.z]; };
const fruitLocal = (i, p) => { const b = sim.fruits[i].body, v = b.pointToLocalFrame(new CANNON.Vec3(p.x, p.y, p.z)); return [v.x, v.y, v.z]; };
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const hit = pick(e);
  down = { x: e.clientX, y: e.clientY, hit, moved: false };
  if (tool !== 'select' || !hit) return;
  if (hit.fork !== undefined) {
    selectItem('fork', hit.fork); const f = state.forks[hit.fork];
    down.aim = { az: f.az, tilt: f.tilt };
  } else if (hit.fruit !== undefined || hit.tray !== undefined) {
    const kind = hit.tray !== undefined ? 'tray' : 'fruit', i = hit[kind], fr = (kind === 'tray' ? state.trays : state.fruits)[i];
    selectItem(kind, i);
    const n = e.shiftKey ? new THREE.Vector3().copy(camera.position).sub(controls.target).setY(0).normalize() : new THREE.Vector3(0, 1, 0);
    down.move = { item: fr, start: [fr.x, fr.y, fr.z], plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, hit.point), from: hit.point.clone(), vertical: e.shiftKey };
  } else return;
  controls.enabled = false;
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!down) {
    const h = pick(e);
    if (tool === 'select') renderer.domElement.style.cursor = h?.fork !== undefined || h?.fruit !== undefined || h?.tray !== undefined ? 'grab' : '';
    return;
  }
  const dx = e.clientX - down.x, dy = e.clientY - down.y;
  if (Math.hypot(dx, dy) > 4) down.moved = true;
  if (!down.moved) return;
  if (down.aim) { // drag a fork: sideways = around the fruit, up/down = angle
    const i = down.hit.fork, f = state.forks[i];
    f.az = Math.round(((down.aim.az + dx * 0.5) % 360 + 360) % 360);
    f.tilt = clamp(Math.round(down.aim.tilt + dy * 0.35), -60, 70);
    const box = document.querySelectorAll('#forkList .fork')[i]; box?.rows.az.setValue(f.az); box?.rows.tilt.setValue(f.tilt);
    rebuildSoon();
  } else if (down.move) { // drag a fruit across the table (Shift: up and down)
    setRay(e);
    const p = ray.ray.intersectPlane(down.move.plane, new THREE.Vector3()); if (!p) return;
    const d = p.sub(down.move.from), fr = down.move.item, [x, y, z] = down.move.start;
    if (down.move.vertical) fr.y = clamp(y + d.y, -1, 1); else { fr.x = clamp(x + d.x, -1, 1); fr.z = clamp(z + d.z, -1, 1); }
    rebuildSoon();
  }
});
renderer.domElement.addEventListener('pointerup', (e) => {
  if (e.button !== 0) return;
  const d = down; down = null; controls.enabled = true;
  if (!d) return;
  if (d.moved) { if (d.aim || d.move) renderLists(); return; }
  const h = d.hit;
  if (tool === 'select') { if (!h || h.table) selectItem(null, -1); return; }
  if (tool === 'fork') {
    if (h?.fruit === undefined) { toast('Click on a fruit to stick a fork in it'); return; }
    const p = fruitLocal(h.fruit, h.point), r = Math.hypot(...p);
    addFork(h.fruit, Math.atan2(p[2], p[0]) / DEG, Math.asin(clamp(p[1] / r, -1, 1)) / DEG);
  } else if (tool === 'connect') {
    if (h?.fruit === undefined) { toast('Click a fruit'); return; }
    if (connectFrom < 0) { connectFrom = h.fruit; toast(`Fruit ${h.fruit + 1} picked. Now click the fruit to join it to.`, 2400); }
    else if (connectFrom === h.fruit) { connectFrom = -1; toast('Cancelled'); }
    else { const a = connectFrom; connectFrom = -1; connect(a, h.fruit); }
  } else if (tool === 'fruit') {
    if (h?.fork !== undefined) fruitOnHandle(h.fork);
    else if (h?.table) { const R = radiusOf(state, newFruitType()); addFruitAt([h.table.x, R - sim.offsetY, h.table.z]); }
    else toast('Click a fork (to put a fruit on its handle) or the table');
  } else if (tool === 'tray') {
    if (h?.fruit !== undefined) trayOnFruit(h.fruit);
    else if (h?.table) addTrayAt([h.table.x, -sim.offsetY + 0.001, h.table.z]);
    else toast('Click a fruit (to lay a tray on it) or the table');
  } else if (tool === 'push') {
    if (h?.tray !== undefined) { state.push = { tray: h.tray, local: sim.trayLocal(h.tray, h.body, new CANNON.Vec3(h.point.x, h.point.y, h.point.z)) }; save(); toast(`The finger will press here on tray ${h.tray + 1}`); return; }
    if (h?.fruit === undefined) { toast('Click a fruit or tray to press on'); return; }
    state.push = { fruit: h.fruit, local: fruitLocal(h.fruit, h.point) }; save();
    toast(`The finger will press here on fruit ${h.fruit + 1}`);
  }
});

// ---------- run / push ----------
$('runBtn').addEventListener('click', () => { if (mode === 'run') mode = 'paused'; else mode = 'run'; updateHud(true); });
$('resetBtn').addEventListener('click', () => rebuild());
const setPush = (on) => { pushHeld = on; $('pushBtn').classList.toggle('on', on); if (on && mode !== 'run') mode = 'run'; };
$('pushBtn').addEventListener('pointerdown', (e) => { e.target.setPointerCapture(e.pointerId); setPush(true); });
$('pushBtn').addEventListener('pointerup', () => setPush(false));
$('pushBtn').addEventListener('pointercancel', () => setPush(false));
const typing = () => ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName) && document.activeElement.type !== 'range' && document.activeElement.type !== 'checkbox';
const flyKeys = new Set();
const FLY = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'];
addEventListener('blur', () => flyKeys.clear());
addEventListener('keyup', (e) => flyKeys.delete(e.code));
addEventListener('keydown', (e) => {
  if (typing()) return;
  if (FLY.includes(e.code) && !(e.code.startsWith('Arrow') && document.activeElement.type === 'range')) { flyKeys.add(e.code); if (e.code.startsWith('Arrow')) e.preventDefault(); }
  const t = Object.entries(TOOLS).find(([, v]) => v.key === e.key); if (t) setTool(t[0]);
  if (e.key === 'Escape') { connectFrom = -1; selectItem(null, -1); setTool('select'); }
  if (e.code === 'Space' && !e.repeat) { e.preventDefault(); setPush(true); }
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); ({ fork: removeFork, fruit: removeFruit, tray: removeTray })[sel.kind](sel.i); }
  if (e.key === 'r' || e.key === 'R') rebuild();
});
addEventListener('keyup', (e) => { if (e.code === 'Space') setPush(false); });

// ---------- HUD ----------
let hudT = 0;
const pctBar = (u) => { const p = clamp(u * 100, 0, 100); return `<div class="bar"><i style="width:${p}%;background:${p > 95 ? 'var(--bad)' : p > 65 ? 'var(--warn)' : 'var(--ok)'}"></i></div>`; };
function updateHud(force) {
  const now = performance.now();
  if (!force && now - hudT < 100) return;
  hudT = now;
  const st = sim.status(), m = sim.fruits.reduce((t, f) => t + f.def.mass, 0) + sim.forks.reduce((t, f) => t + f.spec.mass, 0) + sim.trays.length * TRAY.mass;
  const ov = sim.layout.overlaps;
  const pf = pushFruit(), pgap = pf ? pf.body.position.y - pf.R : 0;
  $('status').className = mode === 'edit' ? (ov.length ? 'warn' : '') : st.level;
  const txt = st.level === 'ok' && pushNow > 0.05 ? `Holding under a ${pushNow.toFixed(1)} N push` : st.text;
  $('status').textContent = mode === 'edit' ? (ov.length ? `Fruits ${ov[0][0] + 1} and ${ov[0][1] + 1} overlap: move them apart` : 'Editing: press Run to put it on the table') : (mode === 'paused' ? '⏸ ' : '') + txt;
  $('runBtn').textContent = mode === 'run' ? '⏸ Pause' : '▶ Run';
  $('info').textContent = `${sim.fruits.length} fruit · ${sim.forks.length} forks${sim.trays.length ? ` · ${sim.trays.length} tray${sim.trays.length > 1 ? 's' : ''}` : ''} · ${(m * 1000).toFixed(0)} g (${(m * G).toFixed(2)} N) · pressing ${pushName()}, ${(pgap * 100).toFixed(2)} cm up · push ${pushNow.toFixed(1)} N`;
  const fHz = springK ? Math.sqrt(springK * 100 / m) / (2 * Math.PI) : null;
  $('spring').innerHTML = springK ? `Acts like a spring of <b>${springK.toFixed(1)} N/cm</b> (sinks ${(pushNow / springK).toFixed(2)} cm under ${pushNow.toFixed(0)} N) → bounces at about <b>${fHz.toFixed(1)} Hz</b>`
    : mode === 'edit' ? '' : 'Hold Push to measure its spring rate, then let go to watch it bounce.';
  $('clock').textContent = 't = ' + sim.time.toFixed(2) + ' s';
  $('forkHud').innerHTML = sim.forks.map((f, i) => {
    const hu = f.hinge.broken ? 1 : Math.abs(f.hinge.moment) / f.spec.Mlimit;
    const ju = Math.max(0, ...f.joints.map((j) => (j.attached ? j.torque / (j.Mcap || 1) : 0)));
    const out = f.joints.find((j) => !j.attached), working = f.joints.find((j) => j.state !== 'holding');
    const stt = f.hinge.broken ? 'snapped' : out ? (out.end === 'handle' ? 'handle came out' : 'fell out') : f.hinge.yielded > 1 ? `bent ${f.hinge.yielded.toFixed(0)}°` : working ? working.state : 'holding';
    const cls = stt === 'holding' ? 'ok' : (stt === 'snapped' || stt.includes('out')) ? 'bad' : 'warn';
    const slip = f.tableN > 0.01 ? f.tableFt / (f.mu * f.tableN) : 0;
    return `<tr class="${isSel('fork', i) ? 'sel' : ''}"><td><span style="color:${forkColor(i)}">●</span>${i + 1}<small class="ends"> ${f.endFruit >= 0 ? `F${f.fruit + 1}–F${f.endFruit + 1}` : `F${f.fruit + 1}`}</small></td>`
      + `<td>${f.hinge.broken ? '—' : (Math.abs(f.hinge.moment) * 100).toFixed(1) + ' N·cm'}${pctBar(hu)}</td>`
      + `<td>${(ju * 100).toFixed(0)}%${pctBar(ju)}</td>`
      + `<td title="friction used: ${(slip * 100).toFixed(0)}% of the limit">${(f.tableN || 0).toFixed(2)} N${slip > 0.9 ? ' <span class="warn">slip</span>' : ''}</td>`
      + `<td class="${cls}">${stt}</td></tr>`;
  }).join('') || '<tr><td colspan="5">No forks yet. Pick the fork tool (2) and click a fruit.</td></tr>';
  drawGraph();
}
const gctx = $('graph').getContext('2d');
function drawGraph() {
  const c = $('graph'), w = c.clientWidth * devicePixelRatio, h = c.clientHeight * devicePixelRatio;
  if (c.width !== w) { c.width = w; c.height = h; }
  gctx.clearRect(0, 0, w, h);
  if (samples.length < 2) { gctx.fillStyle = '#6b7280'; gctx.font = `${11 * devicePixelRatio}px system-ui`; gctx.fillText('Run the simulation to see the bounce graph', 10 * devicePixelRatio, h / 2); return; }
  const t1 = samples[samples.length - 1].t, t0 = t1 - 4;
  const hs = samples.map((s) => s.h), hMin = Math.min(...hs), hMax = Math.max(...hs), pad = Math.max(0.05, (hMax - hMin) * 0.15);
  const fMax = Math.max(5, ...samples.map((s) => Math.max(s.F, s.N)));
  const X = (t) => (t - t0) / 4 * w, Yh = (v) => h - 6 - (v - hMin + pad) / (hMax - hMin + 2 * pad) * (h - 12), Yf = (v) => h - 6 - v / fMax * (h - 12);
  gctx.strokeStyle = 'rgba(255,255,255,.06)'; gctx.lineWidth = 1;
  for (let k = Math.ceil(t0); k <= t1; k++) { gctx.beginPath(); gctx.moveTo(X(k), 0); gctx.lineTo(X(k), h); gctx.stroke(); }
  const line = (col, f) => { gctx.strokeStyle = col; gctx.lineWidth = 1.6 * devicePixelRatio; gctx.beginPath(); samples.forEach((s, i) => (i ? gctx.lineTo : gctx.moveTo).call(gctx, X(s.t), f(s))); gctx.stroke(); };
  line('#f0b429', (s) => Yf(s.N)); line('#ef4e4e', (s) => Yf(s.F)); line('#7aa2ff', (s) => Yh(s.h));
  gctx.fillStyle = '#9aa1ad'; gctx.font = `${10 * devicePixelRatio}px system-ui`;
  gctx.fillText(`${hMax.toFixed(2)} cm`, 4, 12 * devicePixelRatio); gctx.fillText(`${hMin.toFixed(2)} cm`, 4, h - 4);
  gctx.textAlign = 'right'; gctx.fillText(`${fMax.toFixed(0)} N`, w - 4, 12 * devicePixelRatio); gctx.textAlign = 'left';
}

// ---------- loop ----------
function resize() { const w = main.clientWidth, h = main.clientHeight; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);
resize(); syncInputs(); setTool('select'); rebuild();
let last = performance.now(), slow = 1, slowAvg = 1;
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const speed = +$('speed').value;
  if (mode === 'run') {
    const target = pushHeld ? clamp(+$('push').value || 0, 0, 300) : 0, t0 = performance.now();
    acc += dt * speed;
    let n = 0;
    while (acc >= sim.h && n < 60 && performance.now() - t0 < 24) { // a finger presses in over ~0.15 s and lets go in ~0.02 s
      const rate = (target > pushNow ? Math.max(target, 10) / 0.15 : Math.max(pushNow, 10) / 0.02) * sim.h;
      pushNow += clamp(target - pushNow, -rate, rate);
      sim.step(pushNow, pushTarget());
      acc -= sim.h; n++;
      if (sim.time - sampleT >= 0.004) {
        sampleT = sim.time;
        let N = 0; for (const o of sim.tableForces().values()) N += o.F.y;
        const pf = pushFruit();
        samples.push({ t: sim.time, h: (pf.body.position.y - pf.R) * 100, F: pushNow, N });
        while (samples.length && samples[0].t < sim.time - 4) samples.shift();
      }
    }
    slow = acc > sim.h * 2 ? Math.min(1, n * sim.h / (dt * speed)) : 1;
    if (acc > sim.h * 2) acc = 0; // device too slow for real time: run slower rather than spiral
    slowAvg += (slow - slowAvg) * 0.05; // smoothed, so the note doesn't flicker frame to frame
    $('slow').textContent = slowAvg < 0.85 ? `running at ${Math.round(slowAvg * 20) * 5}% speed (big structure)` : '';
    // spring rate at the pressed fruit: rest height with no push, then the sag under a steady push
    const pf = pushFruit(), v = pf.body.velocity.length(), gap = pf.body.position.y - pf.R;
    // thresholds sit above the µm-scale chatter of feet resting right at their friction limit, far below any real motion
    if (pushNow === 0 && v < 0.02) restGap = gap;
    if (restGap !== null && pushHeld && Math.abs(pushNow - target) < 1e-6 && pushNow > 0 && v < 0.03 && restGap - gap > 1e-4) springK = pushNow / ((restGap - gap) * 100);
    while (sim.events.length) {
      const ev = sim.events.shift();
      if (ev.type === 'snap') { crack(); spawnShards(ev.at, state.forks[ev.fork].type); toast(`💥 Fork ${ev.fork + 1} snapped!`, 2200); $('hud').classList.remove('flash'); void $('hud').offsetWidth; $('hud').classList.add('flash'); }
      else if (ev.type === 'out') toast(`Fork ${ev.fork + 1} came out of the fruit`);
      else if (ev.type === 'crack') { crack(); spawnShards(ev.at, 'plastic'); toast(`💥 Tray ${ev.tray + 1} cracked!`, 2200); }
      else if (ev.type === 'punch') { crack(); spawnShards(ev.at, 'plastic'); toast(`💥 The finger punched through tray ${ev.tray + 1}`, 2400); }
    }
  }
  updateShards(dt * (mode === 'run' ? speed : 1));
  if (flyKeys.size) { // free-fly: move the camera and its orbit point together
    const fast = flyKeys.has('ShiftLeft') || flyKeys.has('ShiftRight') ? 3 : 1, sp = 0.35 * fast * dt;
    const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
    const right = new THREE.Vector3().crossVectors(fwd, camera.up).normalize(), mv = new THREE.Vector3();
    const k = (a, b) => (flyKeys.has(a) || flyKeys.has(b) ? 1 : 0);
    mv.addScaledVector(fwd, k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'));
    mv.addScaledVector(right, k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft'));
    mv.y += (flyKeys.has('KeyE') ? 1 : 0) - (flyKeys.has('KeyQ') ? 1 : 0);
    if (mv.lengthSq()) { mv.normalize().multiplyScalar(sp); camera.position.add(mv); controls.target.add(mv); }
  }
  sync();
  controls.update();
  renderer.render(scene, camera);
  updateHud();
});
// Hook for the browser test (test/ui.test.mjs).
window.__app = {
  get sim() { return sim; }, get state() { return state; }, get mode() { return mode; }, camera, controls, get samples() { return samples; },
  get springK() { return springK; }, get tool() { return tool; }, setTool, shards,
  screenOf(p) { const v = new THREE.Vector3(p.x, p.y, p.z).project(camera), r = renderer.domElement.getBoundingClientRect(); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height }; },
};
})().catch((e) => { document.body.insertAdjacentHTML('beforeend', `<div style="position:fixed;inset:auto 0 0 0;background:#b00020;color:#fff;padding:10px">Failed to start: ${e.message}. The page needs an internet connection to load three.js and cannon-es.</div>`); console.error(e); });
