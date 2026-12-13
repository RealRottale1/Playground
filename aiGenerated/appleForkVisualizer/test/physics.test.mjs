// Physics checks against textbook results. Run: npm i && npm test
import * as CANNON from 'cannon-es';
import fs from 'fs';
import vm from 'vm';

vm.runInThisContext(fs.readFileSync(new URL('../solver.wasm.js', import.meta.url), 'utf8'));
vm.runInThisContext(fs.readFileSync(new URL('../physics.js', import.meta.url), 'utf8'));
const P = globalThis.createForkPhysics(CANNON);
const { FRUITS, FORK_TYPES, makeSim, G } = P;

let fails = 0;
const check = (ok, msg) => { console.log((ok ? '  PASS ' : '  FAIL ') + msg); if (!ok) fails++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol * Math.abs(b);
const even = (n, el, tilt, depth, type) => Array.from({ length: n }, (_, i) => ({ az: 90 + i * 360 / n, el, tilt, depth, type }));
const cfg = (forks, o = {}) => ({ fruit: FRUITS[o.fruit || 'apple'], surface: o.surface || 'wood', forks, dropH: o.dropH || 0 });
const run = (sim, secs, push = () => 0) => { const n = Math.round(secs / sim.h); for (let i = 0; i < n; i++) sim.step(push(sim.time)); return sim; };
const gap = (sim) => sim.fruit.position.y - sim.R;
const bouncy = (type = 'plastic', fruit = 'apple') => cfg(even(3, -55, -15, 0.03, type), { fruit });

console.log('Free fall');
{
  const s = makeSim(cfg([]));
  s.fruit.position.y = 1 + s.R;
  while (gap(s) > 0.0005 && s.time < 2) s.step();
  check(near(s.time, Math.sqrt(2 / G), 0.01), `1 m drop takes ${s.time.toFixed(4)} s (theory ${Math.sqrt(2 / G).toFixed(4)} s)`);
}

console.log('Fork stiffness vs beam theory (tip load on a horizontal fork, fruit held still)');
for (const type of ['plastic', 'steel']) {
  const s = makeSim(cfg([{ az: 0, el: 0, tilt: 0, depth: 0.03, type }]));
  const f = s.forks[0], spec = FORK_TYPES[type];
  s.world.gravity.set(0, 0, 0);
  s.fruit.type = CANNON.Body.STATIC; s.fruit.mass = 0; s.fruit.updateMassProperties(); s.fruit.velocity.setZero();
  for (const b of [f.root, f.leg]) { b.linearDamping = 0.6; b.angularDamping = 0.6; }
  const endLocal = new CANNON.Vec3(spec.length - f.legP.comX, 0, 0);
  const y0 = f.leg.pointToWorldFrame(endLocal).y;
  const F = type === 'plastic' ? 0.1 : 2; // small enough to stay linear
  run(s, 1.5, () => { const p = f.leg.pointToWorldFrame(endLocal); f.leg.applyForce(new CANNON.Vec3(0, -F, 0), p.vsub(f.leg.position)); return 0; });
  const delta = y0 - f.leg.pointToWorldFrame(endLocal).y;
  const L = spec.length - f.geom.depth, kFlesh = FRUITS.apple.E * f.geom.depth ** 3 / 3;
  const theory = F * L ** 3 / (3 * spec.EIweak) + F * L * L / kFlesh;
  check(near(delta, theory, 0.05), `${type}: tip moves ${(delta * 1000).toFixed(3)} mm under ${F} N (beam theory + flesh ${(theory * 1000).toFixed(3)} mm)`);
  check(near(Math.abs(f.hinge.moment), F * L, 0.06), `${type}: root bending moment ${Math.abs(f.hinge.moment).toFixed(4)} N·m (statics F·L = ${(F * L).toFixed(4)})`);
}

console.log('Fork vibration (pluck a horizontal plastic fork, fruit held still)');
{
  const s = makeSim(cfg([{ az: 0, el: 0, tilt: 0, depth: 0.03, type: 'plastic' }]));
  const f = s.forks[0], spec = FORK_TYPES.plastic;
  s.world.gravity.set(0, 0, 0);
  s.fruit.type = CANNON.Body.STATIC; s.fruit.mass = 0; s.fruit.updateMassProperties();
  f.leg.angularVelocity.set(0, 0, 2); // flick the handle
  const tr = []; run(s, 0.6, () => { tr.push([s.time, f.hinge.moment]); return 0; });
  const ups = []; for (let i = 1; i < tr.length; i++) if (tr[i - 1][1] < 0 && tr[i][1] >= 0) ups.push(tr[i][0]);
  const fMeas = (ups.length - 1) / (ups.at(-1) - ups[0]);
  const L = spec.length - f.geom.depth, K = 0.85 * 2.65 * spec.EIweak / L;
  const hingeX = f.hingeX, d = f.legP.comX - hingeX, I = f.leg.inertia.z + f.leg.mass * d * d;
  const fModel = Math.sqrt(K / I) / (2 * Math.PI);
  const fEB = 1.875 ** 2 / (2 * Math.PI) * Math.sqrt(spec.EIweak * L / ((spec.mass * (spec.length - spec.headLen) / spec.length) * L ** 4)); // uniform cantilever, first mode
  check(near(fMeas, fModel, 0.08), `rings at ${fMeas.toFixed(1)} Hz; lumped model √(K/I)/2π = ${fModel.toFixed(1)} Hz (continuous beam ≈ ${fEB.toFixed(0)} Hz)`);
  const amp = (t0) => Math.max(...tr.filter(([t]) => t > t0 && t < t0 + 0.1).map(([, m]) => Math.abs(m)));
  const zeta = Math.log(amp(0) / amp(0.45)) / (2 * Math.PI * fMeas * 0.45);
  check(near(zeta, 0.015, 0.25), `rings down like polystyrene: damping ratio ${zeta.toFixed(4)} (material η/2 = 0.015)`);
}

console.log('Bouncy apple (3 plastic forks)');
{
  const s = run(makeSim(bouncy()), 2);
  const st = s.status(), rest = gap(s);
  check(st.level === 'ok', `stands on its own: ${st.text}, fruit ${(rest * 100).toFixed(2)} cm up`);
  let N = 0; run(s, 0.5, () => { for (const o of s.tableForces().values()) N += o.F.y / 500; return 0; }); // contacts chatter: average 0.5 s
  const W = (s.fruit.mass + s.forks.reduce((t, f) => t + f.spec.mass, 0)) * G;
  check(near(N, W, 0.02), `table pushes up ${N.toFixed(3)} N = total weight ${W.toFixed(3)} N`);
  // steady push -> sag gives spring rate; release -> it springs back past rest and oscillates
  const F = 5;
  run(s, 1.5, () => F);
  const sag = rest - gap(s), k = F / sag;
  check(sag > 0.001 && s.status().level !== 'bad', `5 N push squashes it ${(sag * 100).toFixed(2)} cm without breaking (spring rate ${(k / 100).toFixed(2)} N/cm)`);
  const trace = []; run(s, 1.5, () => { trace.push([s.time, gap(s)]); return 0; });
  const peak = Math.max(...trace.map(([, g]) => g));
  check(peak > rest + 0.01, `after letting go it pops up to ${(peak * 100).toFixed(2)} cm, above its rest height ${(rest * 100).toFixed(2)} cm`);
  check(Math.abs(gap(s) - rest) < 0.002, `settles back to rest (${(gap(s) * 100).toFixed(2)} cm)`);
}

console.log('Breaking');
{
  const p = run(makeSim(bouncy('plastic')), 3, (t) => (t > 1 ? 60 : 0));
  check(p.forks.some((f) => f.hinge.broken), `60 N on plastic forks: ${p.status().text}`);
  const st = run(makeSim(bouncy('steel')), 3, (t) => (t > 1 ? 60 : 0));
  check(!st.forks.some((f) => f.hinge.broken), `60 N on steel forks: none snap (${st.status().text})`);
  const sp = run(makeSim(bouncy('plastic')), 2), ss = run(makeSim(bouncy('steel')), 2);
  const sag = (sim) => { const r = gap(sim); run(sim, 1, () => 5); return r - gap(sim); };
  check(sag(ss) < sag(sp) / 3, 'steel forks are much stiffer than plastic');
}

console.log('Flesh: orange gives way before apple (steel forks so the flesh is the weak link)');
{
  const threshold = (fruit) => { for (let F = 5; F <= 250; F += 5) { const s = run(makeSim(cfg(even(3, -20, 30, 0.03, 'steel'), { fruit })), 2.5, (t) => (t > 1 ? F : 0)); if (gap(s) < 0.01 || s.status().level === 'bad') return F; } return Infinity; };
  const a = threshold('apple'), o = threshold('orange');
  check(o < a, `collapse push: orange ${o} N < apple ${a} N`);
}

console.log('Friction');
{ // same contraption and push: legs should skid outward far more on glass than on a rubber mat
  const slide = (surface) => {
    const s = run(makeSim(cfg(even(3, -40, 0, 0.03, 'plastic'), { surface })), 1);
    const end = (f) => f.leg.pointToWorldFrame(new CANNON.Vec3(f.spec.length - f.legP.comX, 0, 0));
    const r0 = s.forks.map((f) => Math.hypot(end(f).x, end(f).z));
    const t0 = s.time; run(s, 1.5, (t) => 6 * Math.min(1, (t - t0) / 0.15)); // finger ramps up over 0.15 s
    return s.forks.reduce((t, f, i) => t + Math.hypot(end(f).x, end(f).z) - r0[i], 0) / s.forks.length;
  };
  const g = slide('glass'), r = slide('rubber');
  check(g > r * 2 && g > 0.002, `under 6 N the feet skid out ${(g * 1000).toFixed(1)} mm on glass vs ${(r * 1000).toFixed(1)} mm on rubber`);
}

console.log('Stability');
{
  const s = run(makeSim(cfg(even(1, -55, -15, 0.03, 'plastic'))), 2);
  check(gap(s) < 0.002, `one fork can't hold it up: ${s.status().text}`);
  const d = run(makeSim({ ...bouncy(), dropH: 0.05 }), 3);
  check(d.status().level !== 'bad' || d.forks.some((f) => f.hinge.broken), `5 cm drop: ${d.status().text}`);
  const ok = [d, s].every((x) => [x.fruit, ...x.forks.flatMap((f) => [f.root, f.leg])].every((b) => Number.isFinite(b.position.y) && b.position.y > -0.01));
  check(ok, 'no NaNs, nothing falls through the table');
}

console.log('Structures (fruits as joints, forks as sticks)');
const defs = { apple: FRUITS.apple, orange: FRUITS.orange };
const R = FRUITS.apple.diameter / 2, PL = FORK_TYPES.plastic.length;
// fork from fruit 0 along +x, handle 2.5 cm deep in fruit 1
const bridgeX = R - 0.03 + PL - 0.025 + R;
{
  const lay = P.layout({ fruitDefs: defs, fruits: [{ x: 0, y: 0, z: 0, type: 'apple' }, { x: bridgeX, y: 0, z: 0, type: 'apple' }], forks: [{ fruit: 0, az: 0, el: 0, tilt: 0, depth: 0.03, type: 'plastic' }] });
  check(lay.forks[0].end?.fruit === 1 && Math.abs(lay.forks[0].end.depth - 0.025) < 1e-6, `a handle ending inside another fruit is clamped there (depth ${(lay.forks[0].end?.depth * 100).toFixed(2)} cm)`);
  const lay2 = P.layout({ fruitDefs: defs, fruits: [{ x: 0, y: 0, z: 0, type: 'apple' }, { x: bridgeX + 0.05, y: 0, z: 0, type: 'apple' }], forks: [{ fruit: 0, az: 0, el: 0, tilt: 0, depth: 0.03, type: 'plastic' }] });
  check(!lay2.forks[0].end, 'a handle that stops short of a fruit stays free');
}
{ // fixed-guided beam: fruit 0 held, fruit 1 may slide but not turn; sideways force on fruit 1
  for (const type of ['plastic', 'steel']) {
    const s = makeSim({ fruitDefs: defs, surface: 'wood', fruits: [{ x: 0, y: 0, z: 0, type: 'apple' }, { x: R - 0.03 + FORK_TYPES[type].length - 0.025 + R, y: 0, z: 0, type: 'apple' }],
      forks: [{ fruit: 0, az: 0, el: 0, tilt: 0, depth: 0.03, type }], dropH: 0.1 }); // well clear of the table
    s.world.gravity.set(0, 0, 0);
    const [A, B] = s.fruits.map((f) => f.body);
    A.type = CANNON.Body.STATIC; A.mass = 0; A.updateMassProperties();
    B.fixedRotation = true; B.updateMassProperties(); B.linearDamping = 0.6; // guided end: slides but can't turn
    for (const p of s.forks[0].pieces) { p.body.linearDamping = 0.6; p.body.angularDamping = 0.6; }
    const y0 = B.position.y, F = type === 'plastic' ? 0.2 : 4;
    run(s, 6, () => { B.applyForce(new CANNON.Vec3(0, -F, 0), new CANNON.Vec3()); return 0; });
    const delta = y0 - B.position.y, L = s.forks[0].L, spec = FORK_TYPES[type];
    const kA = FRUITS.apple.E * 0.03 ** 3 / 3, kB = FRUITS.apple.E * 0.025 ** 3 / 3;
    // beam clamped through flesh springs kA, kB: end moment M0 from compatibility, then integrate the slope
    // (rigid clamps give the textbook F·L³/12EI)
    const EI = spec.EIweak, M0 = (F * L * L / (2 * EI) + F * L / kB) / (1 / kA + L / EI + 1 / kB);
    const theory = M0 * L / kA + (M0 * L * L / 2 - F * L ** 3 / 6) / EI;
    check(near(delta, theory, 0.15), `${type} fork clamped in two fruits: moves ${(delta * 1000).toFixed(3)} mm under ${F} N (fixed-guided beam ${(theory * 1000).toFixed(3)} mm)`);
  }
}
{ // two-storey tower: bouncy tripod with a fork straight up into a second apple
  const up = { fruit: 0, az: 0, el: 90, tilt: 0, depth: 0.03, type: 'plastic' };
  const topY = R - 0.03 + PL - 0.03 + R;
  const design = { fruitDefs: defs, surface: 'wood', fruits: [{ x: 0, y: 0, z: 0, type: 'apple' }, { x: 0, y: topY, z: 0, type: 'apple' }],
    forks: [...even(3, -55, -15, 0.03, 'plastic').map((f) => ({ fruit: 0, ...f })), up] };
  const s = run(makeSim(design), 2);
  check(s.forks[3].endFruit === 1 && s.status().level !== 'bad' && s.fruits[1].body.position.y > s.fruits[0].body.position.y + 0.1, `two-storey tower stands: ${s.status().text}`);
  let N = 0; run(s, 0.5, () => { for (const o of s.tableForces().values()) N += o.F.y / 500; return 0; });
  const W = (2 * FRUITS.apple.mass + 4 * FORK_TYPES.plastic.mass) * G;
  check(near(N, W, 0.03), `table carries the whole tower: ${N.toFixed(3)} N vs weight ${W.toFixed(3)} N`);
  const top = s.fruits[1].body, y0 = top.position.y;
  run(s, 1, () => 3); // press on the top apple
  check(top.position.y < y0 - 0.001, `pressing the top apple squashes the tower ${((y0 - top.position.y) * 100).toFixed(2)} cm`);
}
{ // snap events
  const s = run(makeSim(bouncy('plastic')), 2.5, (t) => (t > 1 ? 80 : 0));
  check(s.events.some((e) => e.type === 'snap'), `snaps are reported as events (${s.events.filter((e) => e.type === 'snap').length} snap events)`);
}
{ // push point: pressing above fork 0's side loads that leg most
  const az = 90 * Math.PI / 180, local = [Math.cos(az) * R * 0.7, R * 0.7, Math.sin(az) * R * 0.7], F = 3;
  const s = run(makeSim(bouncy('steel')), 1), Ns = [0, 0, 0];
  for (let i = 0; i < 2000; i++) { s.step(F, { fruit: 0, local }); if (i >= 1000) s.forks.forEach((f, k) => { Ns[k] += s.tableForces().get(f).F.y / 1000; }); }
  const e = Math.hypot(local[0], local[2]), r = Math.hypot(s.forks[0].leg.position.x - s.fruit.position.x, s.forks[0].leg.position.z - s.fruit.position.z) / (s.forks[0].legP.comX - s.forks[0].hingeX) * (FORK_TYPES.steel.length - s.forks[0].hingeX);
  const foot = (f) => f.leg.pointToWorldFrame(new CANNON.Vec3(FORK_TYPES.steel.length - f.legP.comX, 0, 0));
  const rf = Math.hypot(foot(s.forks[0]).x - s.fruit.position.x, foot(s.forks[0]).z - s.fruit.position.z);
  const extra = Ns[0] - (Ns[1] + Ns[2]) / 2, statics = F * e / rf;
  check(near(extra, statics, 0.3), `pressing over fork 1 loads its leg ${extra.toFixed(2)} N more than the others (statics F·e/r = ${statics.toFixed(2)} N)`);
}

{ // a finger grips the skin, so a crushed tripod stays under it instead of rolling away
  const s = run(makeSim(bouncy()), 0.5);
  for (let i = 0; i < 1500; i++) s.step(Math.min(120, i * 0.8));
  const p = s.fruit.position;
  check(s.forks.some((f) => f.hinge.broken) && Math.hypot(p.x, p.z) < 0.03, `under a 120 N finger the forks snap and the apple stays under the finger (moved ${(Math.hypot(p.x, p.z) * 100).toFixed(1)} cm)`);
}

console.log('Stability of closed structures');
{ // four apples, six forks (a tetrahedron, as in the app's pyramid preset): it used to wobble apart on its own and explode
  const R = FRUITS.apple.diameter / 2, D = R - 0.03 + FORK_TYPES.plastic.length - 0.025 + R, rc = D / Math.sqrt(3);
  const fruits = [0, 1, 2].map((k) => ({ x: rc * Math.cos(k * 2 * Math.PI / 3 + Math.PI / 2), y: 0, z: rc * Math.sin(k * 2 * Math.PI / 3 + Math.PI / 2), type: 'apple' }));
  fruits.push({ x: 0, y: D * Math.sqrt(2 / 3), z: 0, type: 'apple' });
  const pyramid = (type) => ({ fruitDefs: { apple: FRUITS.apple }, fruits, surface: 'wood', dropH: 0, forks: [[0, 1], [1, 2], [2, 0], [0, 3], [1, 3], [2, 3]].map(([a, b]) => {
    const A = fruits[a], B = fruits[b], dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z;
    return { fruit: a, az: Math.atan2(dz, dx) * 180 / Math.PI, el: Math.asin(dy / Math.hypot(dx, dy, dz)) * 180 / Math.PI, tilt: 0, depth: 0.03, type };
  }) });
  const top = { fruit: 3, local: [0, R, 0] }, fastest = (s) => Math.max(...s.world.bodies.map((b) => b.velocity.length()));
  for (const [type, F] of [['plastic', 30], ['steel', 60]]) {
    const s = makeSim(pyramid(type));
    let vRest = 0; for (let i = 0; i < 1000; i++) { s.step(0); if (i > 200) vRest = Math.max(vRest, fastest(s)); }
    const y0 = s.fruits[3].body.position.y;
    for (let i = 0; i < 1000; i++) s.step(Math.min(F, i * F / 150), top);
    const sag = y0 - s.fruits[3].body.position.y;
    let vAfter = 0; for (let i = 0; i < 1500; i++) { s.step(0); vAfter = Math.max(vAfter, ...s.fruits.map((f) => f.body.velocity.length())); }
    const ok = s.forks.every((f) => !f.hinge.broken && f.joints.every((j) => j.attached));
    check(vRest < 0.01 && ok && sag > 0 && sag < 0.03 && vAfter < Math.sqrt(F * sag / FRUITS.apple.mass) && Math.abs(s.fruits[3].body.position.y - y0) < 0.005,
      `${type} pyramid stays still (${vRest.toFixed(4)} m/s), sags ${(sag * 100).toFixed(2)} cm under ${F} N and springs back no faster than its stored energy allows (${vAfter.toFixed(2)} ≤ ${Math.sqrt(F * sag / FRUITS.apple.mass).toFixed(2)} m/s), then settles`);
  }
  const s = makeSim(cfg(even(3, -20, 30, 0.03, 'steel'))); // steel tripod overloaded: forks may be driven in, never launched
  let v = 0; for (let i = 0; i < 4000; i++) { s.step(i > 500 && i < 1700 ? Math.min(60, (i - 500) * 0.4) : 0); v = Math.max(v, ...s.world.bodies.map((b) => b.velocity.length())); }
  check(v < 20 && s.forks.every((f) => f.joints.every((j) => j.depth <= 0.08)), `overloaded steel tripod fails without exploding (fastest part ${v.toFixed(1)} m/s, forks stop at the far skin)`);
}

console.log('Styrofoam lunch tray');
{ // a tray on three bouncy apples shares a push between them, and the table carries everything
  const R = FRUITS.apple.diameter / 2, rc = 0.075, fruits = [0, 1, 2].map((k) => ({ x: rc * Math.cos(k * 2 * Math.PI / 3 + Math.PI / 2), y: 0, z: rc * Math.sin(k * 2 * Math.PI / 3 + Math.PI / 2), type: 'apple' }));
  const forks = fruits.flatMap((f, i) => [0, 1, 2].map((a) => ({ fruit: i, az: 90 + a * 120 + i * 40, el: -55, tilt: -15, depth: 0.03, type: 'plastic' })));
  const s = makeSim({ fruitDefs: { apple: FRUITS.apple }, fruits, forks, surface: 'wood', dropH: 0, trays: [{ x: 0, y: R + 0.001, z: 0 }] });
  run(s, 1);
  const g0 = s.fruits.map((f) => f.body.position.y), W = (3 * FRUITS.apple.mass + 9 * FORK_TYPES.plastic.mass + P.TRAY.mass) * G;
  let N = 0; for (let i = 0; i < 300; i++) { s.step(0); for (const o of s.tableForces().values()) N += o.F.y / 300; }
  check(near(N, W, 0.05), `the table carries apples + forks + tray: ${N.toFixed(3)} N vs weight ${W.toFixed(3)} N`);
  const mid = { tray: 0, local: [0, P.TRAY.base, 0] };
  for (let i = 0; i < 1500; i++) s.step(Math.min(6, i * 0.1), mid);
  const sinks = s.fruits.map((f, i) => g0[i] - f.body.position.y), mean = sinks.reduce((a, b) => a + b) / 3;
  check(mean > 0.003 && sinks.every((d) => near(d, mean, 0.15)) && !s.trays[0].punctured, `6 N on the middle of the tray sinks all three apples alike (${sinks.map((d) => (d * 100).toFixed(2)).join(', ')} cm)`);
  // keep pressing harder: the 3 mm foam floor between the apples punches through (clamped plate under a point load)
  let Fpunch = null, a = 0;
  for (let i = 0; i < 1500 && Fpunch === null; i++) {
    const F = 6 + i * 0.01; s.step(F, mid);
    if (s.events.some((e) => e.type === 'punch')) Fpunch = F;
  }
  const T = P.TRAY, Mcap = T.strength * T.base ** 2 / 6, theory = Mcap * 4 * Math.PI / ((1 + T.nu) * Math.log(0.075 / T.finger));
  check(Fpunch !== null && near(Fpunch, theory, 0.3), `the finger punches through the floor at ${Fpunch?.toFixed(1)} N (plate theory with supports 7.5 cm away: ${theory.toFixed(1)} N)`);
}
{ // a fork pushed up through a tray floor is held by the foam hole and the tray stays put
  const R = FRUITS.apple.diameter / 2, forks = [...even(3, -55, -15, 0.03, 'plastic').map((f) => ({ ...f, fruit: 0 })), { fruit: 0, az: 0, el: 60, tilt: 0, depth: 0.03, type: 'plastic' }];
  const s = makeSim({ fruitDefs: { apple: FRUITS.apple }, fruits: [{ x: 0, y: 0, z: 0, type: 'apple' }], forks, surface: 'wood', dropH: 0, trays: [{ x: 0, y: R + 0.001, z: 0 }] });
  run(s, 0.3); const p0 = s.trays[0].body.position.clone(); run(s, 1);
  check(s.forks[3].pierces.length === 1 && s.forks[3].pierces[0].attached && s.trays[0].body.position.distanceTo(p0) < 0.005, `a fork through the tray floor holds it (moved ${(s.trays[0].body.position.distanceTo(p0) * 1000).toFixed(1)} mm in 1 s)`);
}

console.log(fails ? `\n${fails} check(s) failed` : '\nAll checks passed');
process.exitCode = fails ? 1 : 0;
