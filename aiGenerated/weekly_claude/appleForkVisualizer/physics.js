// Apple Fork Visualizer physics: real-unit rigid bodies + springy forks + plastic flesh.
// Classic script (not a module) so index.html still works when opened from file://.
// Usage: const P = createForkPhysics(CANNON); const sim = P.makeSim(cfg); sim.step(pushN);
globalThis.createForkPhysics = function (CANNON) {
  const G = 9.81;
  const DEG = Math.PI / 180;
  const PRBM = { gamma: 0.85, Ktheta: 2.65 }; // Howell's pseudo-rigid-body model of an end-loaded cantilever

  // x runs along the fork from the tine tip (0) to the handle end (length). EI and GJ in N·m², Mlimit in N·m.
  const FORK_TYPES = {
    plastic: { label: 'Plastic', length: 0.165, mass: 0.0035, tineLen: 0.035, headLen: 0.05, headW: 0.024, headTh: 0.0016, handleW: 0.010, handleTh: 0.002, bearingW: 0.012,
      EIweak: 0.06, EIstrong: 0.5, GJ: 0.0135, Mlimit: 0.8, brittle: true, loss: 0.03 },
    steel: { label: 'Steel', length: 0.19, mass: 0.045, tineLen: 0.04, headLen: 0.06, headW: 0.025, headTh: 0.0025, handleW: 0.013, handleTh: 0.0025, bearingW: 0.014,
      EIweak: 3.1, EIstrong: 72, GJ: 4.8, Mlimit: 5.6, brittle: false, loss: 0.002 },
  };
  for (const s of Object.values(FORK_TYPES)) {
    const vH = s.headLen * s.headW * s.headTh, vB = (s.length - s.headLen) * s.handleW * s.handleTh;
    const mH = s.mass * vH / (vH + vB);
    s.boxes = [[mH, 0, s.headLen, s.headTh / 2, s.headW / 2], [s.mass - mH, s.headLen, s.length, s.handleTh / 2, s.handleW / 2]]; // [mass, x0, x1, half thickness, half width]
  }

  // Mass, centre of mass, inertia and box parts of the slice x0..x1 of a fork.
  function forkPiece(s, x0, x1) {
    const parts = [];
    for (const [m, a, b, hy, hz] of s.boxes) {
      const lo = Math.max(a, x0), hi = Math.min(b, x1);
      if (hi - lo > 1e-6) parts.push({ m: m * (hi - lo) / (b - a), cx: (lo + hi) / 2, he: [(hi - lo) / 2, hy, hz] });
    }
    const mass = parts.reduce((t, p) => t + p.m, 0);
    const comX = parts.reduce((t, p) => t + p.m * p.cx, 0) / mass;
    const I = [0, 0, 0];
    for (const { m, cx, he: [a, b, c] } of parts) {
      const dx = cx - comX;
      I[0] += m / 3 * (b * b + c * c);
      I[1] += m / 3 * (a * a + c * c) + m * dx * dx;
      I[2] += m / 3 * (a * a + b * b) + m * dx * dx;
    }
    return { mass, comX, inertia: I, parts };
  }

  const FRUITS = {
    // yieldStress: flesh crushing strength (Pa); E: flesh Young's modulus (Pa); sleeveFriction: grip on the tines (N per m of depth); tipForce: force to cut deeper (N)
    apple:  { label: 'Apple',  mass: 0.18, diameter: 0.078, yieldStress: 3.0e5, E: 3e6, sleeveFriction: 200, tipForce: 6, tableFriction: 0.6, loss: 0.15 },
    orange: { label: 'Orange', mass: 0.20, diameter: 0.075, yieldStress: 1.2e5, E: 1e6, sleeveFriction: 120, tipForce: 3, tableFriction: 0.7, loss: 0.2 },
  };
  const SURFACES = {
    wood:   { label: 'Wooden table', mu: { steel: 0.35, plastic: 0.4 }, e: 0.3 },
    glass:  { label: 'Glass table',  mu: { steel: 0.2,  plastic: 0.3 }, e: 0.4 },
    rubber: { label: 'Rubber mat',   mu: { steel: 0.8,  plastic: 0.9 }, e: 0.1 },
  };
  const GROUP = { GROUND: 1, FRUIT: 2, FORK: 4, TRAY: 8 };
  // Polystyrene-foam (styrofoam) lunch tray: about 26 × 21 cm, 2.5 cm deep, 3 mm foam, 12 g (≈ 60 kg/m³).
  // Foam properties from Gibson–Ashby scaling of solid polystyrene (E 3.2 GPa) to that density, allowing for the denser
  // skin of thermoformed tray sheet: E ≈ 60 MPa, bending strength ≈ 1.5 MPa, crushing strength ≈ 0.4 MPa (approximate).
  // The tray is a strip of rigid panels along its length, joined by springy seams that bend like the foam cross-section
  // there (floor plus both rim walls) and crack when the foam's bending strength is exceeded. A finger pressing the thin
  // floor can also punch through: plate bending under a point load (Timoshenko, clamped since the floor carries on past
  // its supports), M = (1+ν)·F/4π·ln(a/r₀) per unit width, with a the distance to the nearest support and r₀ the
  // fingertip radius, cracks the floor at σ·t²/6.
  const TRAY = { label: 'Styrofoam lunch tray', w: 0.264, d: 0.216, depth: 0.025, wall: 0.004, base: 0.003, mass: 0.012,
    E: 60e6, strength: 1.5e6, crush: 0.4e6, loss: 0.05, grip: 1, cols: 3, rows: 1, finger: 0.008, nu: 0.3,
    mu: { fruit: 0.55, fork: 0.4, table: 0.5, tray: 0.6 } };
  // tray frame <-> design/world (a tray is only turned about the vertical)
  const trayTo = (t, p) => { const c = Math.cos(t.rot * DEG), sn = Math.sin(t.rot * DEG), dx = p[0] - t.x, dz = p[2] - t.z; return [dx * c - dz * sn, p[1] - t.y, dx * sn + dz * c]; };
  const trayFrom = (t, l) => { const c = Math.cos(t.rot * DEG), sn = Math.sin(t.rot * DEG); return [t.x + l[0] * c + l[2] * sn, t.y + l[1], t.z - l[0] * sn + l[2] * c]; };

  const v3 = (a) => new CANNON.Vec3(a[0], a[1], a[2]);
  const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];

  // Fork pose relative to the fruit centre. f = { az, el, tilt (deg), depth (m) }
  function forkGeom(R, f, s) {
    const az = f.az * DEG, el = f.el * DEG, de = (f.el - f.tilt) * DEG;
    const n = [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)];
    const d = [Math.cos(de) * Math.cos(az), Math.sin(de), Math.cos(de) * Math.sin(az)]; // outward along the fork
    const t = [-Math.sin(az), 0, Math.cos(az)];                                          // fork width axis, horizontal
    const y = [t[1] * d[2] - t[2] * d[1], t[2] * d[0] - t[0] * d[2], t[0] * d[1] - t[1] * d[0]];
    const P = n.map((c) => c * R);
    const maxDepth = Math.max(0.005, 0.9 * 2 * R * Math.cos(f.tilt * DEG)); // keep the tip inside the fruit
    const depth = Math.min(f.depth, maxDepth, s.length - 0.04);
    return { P, n, d, y, t, depth, maxDepth, tip: add(P, d, -depth), spec: s };
  }

  function basisQuat(x, y, z) { // rotation whose columns are x, y, z
    const m00 = x[0], m01 = y[0], m02 = z[0], m10 = x[1], m11 = y[1], m12 = z[1], m20 = x[2], m21 = y[2], m22 = z[2];
    const tr = m00 + m11 + m22; let qw, qx, qy, qz;
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; qw = s / 4; qx = (m21 - m12) / s; qy = (m02 - m20) / s; qz = (m10 - m01) / s; }
    else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; qw = (m21 - m12) / s; qx = s / 4; qy = (m01 + m10) / s; qz = (m02 + m20) / s; }
    else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; qw = (m02 - m20) / s; qx = (m01 + m10) / s; qy = s / 4; qz = (m12 + m21) / s; }
    else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; qw = (m10 - m01) / s; qx = (m02 + m20) / s; qy = (m12 + m21) / s; qz = s / 4; }
    return new CANNON.Quaternion(qx, qy, qz, qw);
  }

  // cannon-es caps friction at μ·g·(reduced mass), so it does not grow with load. This swaps in Coulomb friction, |f| ≤ μ·N, inside the solver.
  // Bodies in world.anchorBodies (the fork feet) instead get positional static friction: while a foot sticks it is held
  // to an anchor point by a stiff spring, limited to the friction cone |F| ≤ μN; when the cone saturates it slides and re-anchors.
  // (Velocity-only friction lets tiny unconverged slips add up, so loaded feet would creep outward.)
  // The Gauss-Seidel inner loop runs in WebAssembly (solver/solver.c, embedded by solver.wasm.js): flat arrays instead of
  // thousands of small JS objects per step make it several times faster.
  const S = (() => {
    const b64 = globalThis.FORK_SOLVER_WASM;
    if (!b64) throw new Error('solver.wasm.js must be loaded before physics.js');
    const bytes = typeof atob === 'function' ? Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)) : Buffer.from(b64, 'base64');
    const x = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports, mem = x.memory.buffer;
    x._initialize?.();
    const f64 = (p, n) => new Float64Array(mem, p, n), i32 = (p, n) => new Int32Array(mem, p, n), E = x.maxE(), B = x.maxB(), C = x.maxC();
    return { solve: x.solve, maxE: E, maxB: B, maxC: C, J: f64(x.pJ(), E * 12), MJ: f64(x.pMJ(), E * 12), B: f64(x.pB(), E), invC: f64(x.pInvC(), E),
      eps: f64(x.pEps(), E), lo: f64(x.pLo(), E), hi: f64(x.pHi(), E), mu: f64(x.pMu(), E), lam: f64(x.pLam(), E), vl: f64(x.pVl(), B * 6),
      ia: i32(x.pIa(), E), ib: i32(x.pIb(), E), kind: i32(x.pKind(), E), ci: i32(x.pCi(), E), pi: i32(x.pPi(), E), cOff: i32(x.pCOff(), E),
      cCnt: i32(x.pCCnt(), E), cis: i32(x.pCis(), C), ord: i32(x.pOrd(), 2 * E), inner: i32(x.pInner(), E) };
  })();
  function useCoulombFriction(world) {
    const np = world.narrowphase, orig = np.createFrictionEquationsFromContact.bind(np);
    np.createFrictionEquationsFromContact = (c, out) => {
      const ok = orig(c, out);
      if (ok) for (const f of out.slice(-2)) { f.contact = c; f.mu = np.currentContactMaterial.friction; }
      return ok;
    };
    const foot = new CANNON.Vec3();
    world.anchorBodies = [];
    const rank = (e) => (e.anchor ? 2 : e instanceof CANNON.FrictionEquation ? 1 : 0), TRAY_PASSES = 12;
    world.solver.solve = function (h, w) {
      const eqs = this.equations.slice(), bodies = w.bodies, ground = w.groundBody;
      for (const b of w.anchorBodies) { b.anchor.contacts = []; b.anchor.r.setZero(); }
      for (const e of eqs) { // foot-on-table contacts, gathered in one pass
        if (!(e instanceof CANNON.ContactEquation)) continue;
        const b = e.bi === ground ? e.bj : e.bj === ground ? e.bi : null;
        if (b?.anchor) { b.anchor.contacts.push(e); b.anchor.r.vadd(e.bi === b ? e.ri : e.rj, b.anchor.r); }
      }
      for (const b of w.anchorBodies) {
        const A = b.anchor;
        A.active = A.contacts.length > 0;
        if (!A.active) { A.point = null; continue; }
        A.r.scale(1 / A.contacts.length, A.r);
        b.position.vadd(A.r, foot);
        if (!A.point) A.point = foot.clone();
        for (const e of A.eqs) { e.ri.set(A.point.x - ground.position.x, foot.y - ground.position.y, A.point.z - ground.position.z); e.rj.copy(A.r); }
        eqs.push(...A.eqs);
      }
      const N = eqs.length, NB = bodies.length;
      if (!N) return 0;
      if (N > S.maxE || NB > S.maxB) throw new Error(`structure too big for the solver (${N} equations, ${NB} bodies)`);
      bodies.forEach((b, i) => { b.updateSolveMassProperties(); b.solveIndex = i; });
      eqs.forEach((e, i) => (e.solveIndex = i));
      // Flatten every equation into the WebAssembly solver's arrays (layout documented in solver/solver.c).
      let nc = 0;
      for (let i = 0; i < N; i++) {
        const c = eqs[i], A = c.jacobianElementA, B = c.jacobianElementB, bi = c.bi, bj = c.bj, o = i * 12;
        S.B[i] = c.computeB(h); // first: contact/friction equations fill in their Jacobian here
        S.J.set([A.spatial.x, A.spatial.y, A.spatial.z, A.rotational.x, A.rotational.y, A.rotational.z, B.spatial.x, B.spatial.y, B.spatial.z, B.rotational.x, B.rotational.y, B.rotational.z], o);
        const ma = bi.invMassSolve, mb = bj.invMassSolve, Ia = bi.invInertiaWorldSolve.elements, Ib = bj.invInertiaWorldSolve.elements, J = S.J, M = S.MJ;
        M[o] = ma * J[o]; M[o + 1] = ma * J[o + 1]; M[o + 2] = ma * J[o + 2];
        for (let r = 0; r < 3; r++) M[o + 3 + r] = Ia[r * 3] * J[o + 3] + Ia[r * 3 + 1] * J[o + 4] + Ia[r * 3 + 2] * J[o + 5];
        M[o + 6] = mb * J[o + 6]; M[o + 7] = mb * J[o + 7]; M[o + 8] = mb * J[o + 8];
        for (let r = 0; r < 3; r++) M[o + 9 + r] = Ib[r * 3] * J[o + 9] + Ib[r * 3 + 1] * J[o + 10] + Ib[r * 3 + 2] * J[o + 11];
        let gmg = 0; for (let k = 0; k < 12; k++) gmg += J[o + k] * M[o + k];
        S.invC[i] = 1 / (gmg + c.eps); S.eps[i] = c.eps;
        S.lo[i] = c.minForce; S.hi[i] = c.maxForce; S.ia[i] = bi.solveIndex; S.ib[i] = bj.solveIndex;
        const ci = c.contact && c.contact.solveIndex !== undefined && eqs[c.contact.solveIndex] === c.contact ? c.contact.solveIndex : -1;
        if (c.anchor) {
          S.kind[i] = 2; S.mu[i] = c.anchor.mu; S.pi[i] = c.partner ? c.partner.solveIndex : -1;
          S.cOff[i] = nc; S.cCnt[i] = c.anchor.contacts.length;
          for (const e of c.anchor.contacts) S.cis[nc++] = e.solveIndex;
          if (nc > S.maxC) throw new Error('too many foot contacts for the solver');
        } else if (ci >= 0) { S.kind[i] = 1; S.mu[i] = c.mu; S.ci[i] = ci; S.pi[i] = -1; }
        else { S.kind[i] = 0; S.pi[i] = -1; }
      }
      // Joint/hinge springs are swept forward then backward (symmetric Gauss-Seidel): forward-only sweeps barely converge on
      // heavy-light-heavy chains (apple, 1 g fork pieces, apple) closed through the table, and the leftover error grew until
      // structures exploded. Contacts, then friction, then foot anchors always go first in that order: friction limits read the normals.
      const springs = [], surf = [];
      for (let i = 0; i < N; i++) (eqs[i] instanceof CANNON.ContactEquation || eqs[i] instanceof CANNON.FrictionEquation || eqs[i].anchor ? surf : springs).push(i);
      surf.sort((a, b) => rank(eqs[a]) - rank(eqs[b]) || a - b);
      S.ord.set(surf, 0); S.ord.set(springs, surf.length); S.ord.set(surf, N); S.ord.set(springs.reverse(), N + surf.length);
      // Tray panels are light and joined in closed loops: their equations (seams and anything touching a panel) get extra passes.
      let ni = 0;
      for (let i = 0; i < N; i++) if (eqs[i].bi.trayId !== undefined || eqs[i].bj.trayId !== undefined) S.inner[ni++] = i;
      const iter = S.solve(N, NB, this.iterations, this.tolerance * this.tolerance, ni, ni ? TRAY_PASSES : 0);
      for (let i = 0; i < NB; i++) {
        const b = bodies[i], v = S.vl, o = i * 6;
        b.vlambda.set(v[o], v[o + 1], v[o + 2]); b.wlambda.set(v[o + 3], v[o + 4], v[o + 5]);
        b.vlambda.vmul(b.linearFactor, b.vlambda); b.velocity.vadd(b.vlambda, b.velocity);
        b.wlambda.vmul(b.angularFactor, b.wlambda); b.angularVelocity.vadd(b.wlambda, b.angularVelocity);
      }
      const lambda = S.lam;
      for (let i = 0; i < N; i++) eqs[i].multiplier = lambda[i] / h; // impulse -> force (N) or torque (N·m)
      for (const b of w.anchorBodies) {
        const A = b.anchor; if (!A.active) continue;
        let n = 0; for (const e of A.contacts) n += Math.max(0, e.multiplier);
        A.slipping = Math.hypot(A.eqs[0].multiplier, A.eqs[1].multiplier) >= 0.98 * A.mu * n;
        if (A.slipping) A.point = null; // sliding: re-anchor where the foot ends up
      }
      return iter;
    };
  }
  function addAnchor(world, body, mu, h) {
    const ground = world.groundBody, eqs = [X, Z].map((axis) => {
      const e = new CANNON.ContactEquation(ground, body);
      e.ni.copy(axis); e.restitution = 0; e.setSpookParams(1e8, 3, h);
      return e;
    });
    body.anchor = { mu, eqs, r: new CANNON.Vec3(), point: null, active: false, contacts: [], slipping: false };
    for (const e of eqs) e.anchor = body.anchor;
    eqs[1].partner = eqs[0];
    world.anchorBodies.push(body);
  }

  const X = new CANNON.Vec3(1, 0, 0), Y = new CANNON.Vec3(0, 1, 0), Z = new CANNON.Vec3(0, 0, 1);
  // SPOOK relaxation d gives damping c = d·k·h, i.e. ζ = d·h·ω/2 (checked numerically). A material with loss factor η
  // has ζ = η/2 in its own mode ω = √(k/I), so d = η/(ω·h).
  const relax = (eta, h, k, I) => Math.min(4, eta / (Math.sqrt(k / I) * h));

  // Rotation spring about one world axis, measured as a true angle (valid to ±180°, unlike cannon's
  // RotationalEquation which only keeps two axes perpendicular and can flip). Stiffness comes from setSpookParams.
  class AngleEquation extends CANNON.Equation {
    constructor(bi, bj) { super(bi, bj, -1e6, 1e6); this.axis = new CANNON.Vec3(); this.angle = 0; }
    computeB(h) {
      const GA = this.jacobianElementA, GB = this.jacobianElementB;
      GA.spatial.setZero(); GB.spatial.setZero();
      this.axis.negate(GA.rotational); GB.rotational.copy(this.axis);
      return -this.angle * this.a - this.computeGW() * this.b - h * this.computeGiMf();
    }
  }

  // Joint at world point P: a stiff point constraint plus three angle springs about the given world axes [x, y, z]
  // (equations 3, 4, 5 resist rotation about x, y, z).
  function springJoint(world, A, B, P, axes, h) {
    const c = new CANNON.PointToPointConstraint(A, A.pointToLocalFrame(v3(P)), B, B.pointToLocalFrame(v3(P)), 1e6);
    c.collideConnected = false;
    const axesA = axes.map((a) => A.vectorToLocalFrame(v3(a)));
    const ang = axes.map(() => new AngleEquation(A, B));
    c.equations.push(...ang);
    for (const e of c.equations) e.setSpookParams(1e7, 4, h);
    let q0 = A.quaternion.conjugate().mult(B.quaternion);
    const qe = new CANNON.Quaternion(), phi = new CANNON.Vec3();
    const baseUpdate = c.update.bind(c);
    c.update = () => {
      baseUpdate();
      A.quaternion.conjugate().mult(B.quaternion).mult(q0.conjugate(), qe); // deviation from rest, in A's frame
      if (qe.w < 0) { qe.x = -qe.x; qe.y = -qe.y; qe.z = -qe.z; qe.w = -qe.w; }
      const sn = Math.hypot(qe.x, qe.y, qe.z), k = sn < 1e-9 ? 2 : 2 * Math.atan2(sn, qe.w) / sn;
      A.vectorToWorldFrame(new CANNON.Vec3(qe.x * k, qe.y * k, qe.z * k), phi);
      ang.forEach((e, i) => { A.vectorToWorldFrame(axesA[i], e.axis); e.angle = phi.dot(e.axis); });
    };
    c.reanchor = () => { q0 = A.quaternion.conjugate().mult(B.quaternion); }; // accept the current bend (plastic deformation)
    world.addConstraint(c);
    return c;
  }
  const relAngle = (A, B, q0) => {
    const q = A.quaternion.conjugate().mult(B.quaternion);
    return 2 * Math.acos(Math.min(1, Math.abs(q.x * q0.x + q.y * q0.y + q.z * q0.z + q.w * q0.w))) / DEG;
  };

  // A fork end buried in flesh: elastic (Winkler foundation) until the flesh crushes, then rigid-plastic; can slide in or out.
  // end = 'tines' (buried part is x < depth) or 'handle' (buried part is x > length - depth, pushed into a second fruit).
  // shortcut: perfect plasticity (crushed flesh keeps its strength); add softening if real tests show forks tearing out faster.
  function fleshJoint(world, fruitBody, piece, comX, P, g, fr, h, chord, end = 'tines', room = Infinity) {
    const s = g.spec, tines = end === 'tines';
    const c = springJoint(world, fruitBody, piece, P, [g.d, g.y, g.t], h);
    const [ex, ey, ez, r1, r2, r3] = c.equations, rot = [r1, r2, r3];
    const baseUpdate = c.update.bind(c);
    c.update = () => { // point equations act along the fork axes, so axial slip can be limited by itself
      baseUpdate();
      piece.vectorToWorldFrame(X, ex.ni); piece.vectorToWorldFrame(Y, ey.ni); piece.vectorToWorldFrame(Z, ez.ni);
    };
    const q0 = fruitBody.quaternion.conjugate().mult(piece.quaternion);
    const dP = piece.pointToLocalFrame(v3(P)).length(), Ip = piece.inertia.z + piece.mass * dP * dP; // about the hole
    const bearing = tines ? s.bearingW : s.handleW, cut = tines ? fr.tipForce : 2 * fr.tipForce; // a blunt handle end is harder to push in
    const depthNow = () => (tines ? c.pivotB.x + comX : s.length - (c.pivotB.x + comX));
    // Hard stop: past the far skin the wide neck jams, and the joint must stay on its own piece (5 mm short of the hinge).
    const maxIn = Math.max(depthNow(), Math.min(chord, room - 0.005));
    const setDepth = (d) => { c.pivotB.x = tines ? d - comX : s.length - d - comX; };
    const j = { c, end, fruitBody, state: 'holding', attached: true, depth: 0, Mcap: 0, torque: 0, axial: 0, bendDeg: 0, slip: 0, crushed: 0 };
    j.pre = () => {
      if (!j.attached) return;
      j.depth = depthNow();
      const d = Math.min(j.depth, chord); // flesh only exists across the fruit
      const k = fr.E * d ** 3 / 3;
      j.Mcap = fr.yieldStress * bearing * d * d / 4;
      j.Fin = j.depth >= maxIn - 1e-4 ? Infinity : fr.sleeveFriction * d + cut;
      j.Fout = fr.sleeveFriction * j.depth;
      for (const r of rot) { r.setSpookParams(k, relax(fr.loss, h, k, Ip), h); r.maxForce = j.Mcap * h; r.minForce = -j.Mcap * h; }
      // λ > 0 pushes the fork piece toward its handle end: out of the fruit for tines, deeper in for a handle
      if (tines) { ex.maxForce = j.Fin * h; ex.minForce = -j.Fout * h; } else { ex.maxForce = j.Fout * h; ex.minForce = -j.Fin * h; }
    };
    j.post = () => {
      if (!j.attached) return;
      j.torque = Math.hypot(r1.multiplier, r2.multiplier, r3.multiplier);
      j.axial = tines ? ex.multiplier : -ex.multiplier; // > 0: the fruit pushes back against the fork going deeper
      const bending = rot.some((r) => Math.abs(r.multiplier) > 0.97 * j.Mcap);
      const slidingIn = j.axial > 0.97 * j.Fin, slidingOut = j.axial < -0.97 * j.Fout;
      if (bending) c.reanchor();
      if (slidingIn || slidingOut) {
        const pa = fruitBody.pointToWorldFrame(c.pivotA), pb = piece.pointToWorldFrame(c.pivotB);
        const gap = pb.vsub(pa).dot(piece.vectorToWorldFrame(X));
        c.pivotB.x -= gap; j.slip -= gap;
        if (depthNow() > maxIn) { j.slip += (tines ? 1 : -1) * (depthNow() - maxIn); setDepth(maxIn); }
      }
      j.bendDeg = relAngle(fruitBody, piece, q0);
      if (bending) j.crushed = Math.max(j.crushed, j.bendDeg);
      j.state = slidingOut ? 'pulling out' : slidingIn ? 'sliding in' : bending ? 'flesh crushing' : 'holding';
      if (depthNow() < 0.003 || j.crushed > 80) { // a fork levered this far round tears out of the flesh
        world.removeConstraint(c); j.attached = false; j.state = 'fell out';
        piece.collisionFilterMask |= GROUP.FRUIT;
      }
    };
    return j;
  }

  // A fork pushed through a tray floor. The foam hole holds it sideways until the foam crushes (σc·w·t, then the hole
  // tears and follows the fork), grips it along its length with about 1 N, and barely resists tilting (3 mm of foam).
  function pierceJoint(world, panel, piece, comX, P, g, h) {
    const s = g.spec, c = springJoint(world, panel, piece, P, [g.d, g.y, g.t], h);
    const [ex, ey, ez, r1, r2, r3] = c.equations, rot = [r1, r2, r3];
    const baseUpdate = c.update.bind(c);
    c.update = () => { baseUpdate(); piece.vectorToWorldFrame(X, ex.ni); piece.vectorToWorldFrame(Y, ey.ni); piece.vectorToWorldFrame(Z, ez.ni); };
    const t = TRAY.base, w = s.handleW, k = TRAY.E * w * t * t / 3, Mcap = TRAY.crush * w * t * t / 4, Fbear = TRAY.crush * w * t;
    const dP = piece.pointToLocalFrame(v3(P)).length(), Ip = piece.inertia.z + piece.mass * dP * dP;
    for (const r of rot) { r.setSpookParams(k, relax(TRAY.loss, h, k, Ip), h); r.maxForce = Mcap * h; r.minForce = -Mcap * h; }
    ex.maxForce = TRAY.grip * h; ex.minForce = -TRAY.grip * h;
    for (const e of [ey, ez]) { e.maxForce = Fbear * h; e.minForce = -Fbear * h; }
    const j = { c, attached: true, state: 'holding' };
    j.post = () => {
      if (!j.attached) return;
      const sliding = Math.abs(ex.multiplier) > 0.97 * TRAY.grip, tearing = Math.hypot(ey.multiplier, ez.multiplier) > 0.97 * Fbear;
      if (sliding) { // the fork slides through the hole
        const pa = panel.pointToWorldFrame(c.pivotA), pb = piece.pointToWorldFrame(c.pivotB);
        c.pivotB.x -= pb.vsub(pa).dot(piece.vectorToWorldFrame(X));
      }
      if (tearing) panel.pointToLocalFrame(piece.pointToWorldFrame(c.pivotB), c.pivotA); // the hole tears along with the fork
      if (rot.some((r) => Math.abs(r.multiplier) > 0.97 * Mcap)) c.reanchor(); // foam round the hole crushes: it stays tilted
      j.state = tearing ? 'tearing' : sliding ? 'sliding' : 'holding';
      const x = c.pivotB.x + comX;
      if (x < 0.002 || x > s.length - 0.002) { world.removeConstraint(c); j.attached = false; j.state = 'slid out'; }
    };
    return j;
  }

  // One PRBM torsion spring of a fork. K = γ·K_Θ/L_seg, where L_seg is the free length for a cantilever (one end in fruit)
  // or half of it for a fork clamped at both ends (fixed-guided: two hinges, each half acts as a cantilever).
  // The angle springs are rotation vectors, which flip at 180°: keep plastic bends well short of that.
  const MAX_FOLD = 120;
  function forkHinge(world, A, B, H, g, Kper, h) {
    const s = g.spec, c = springJoint(world, A, B, H, [g.d, g.y, g.t], h);
    const [, , , rx, ry, rz] = c.equations; // rz: weak-axis bending (the springy one), rx: twist, ry: edgewise bending
    const dH = B.pointToLocalFrame(v3(H)).length(), md2 = B.mass * dH * dH; // inertia about the hinge
    rz.setSpookParams(Kper * s.EIweak, relax(s.loss, h, Kper * s.EIweak, B.inertia.z + md2), h);
    ry.setSpookParams(Kper * s.EIstrong, relax(s.loss, h, Kper * s.EIstrong, B.inertia.y + md2), h);
    rx.setSpookParams(s.GJ * Kper / (PRBM.gamma * PRBM.Ktheta), relax(s.loss, h, s.GJ * Kper / (PRBM.gamma * PRBM.Ktheta), B.inertia.x), h);
    const Mw = PRBM.gamma * s.Mlimit, Ms = Mw * s.handleW / s.handleTh; // hinge sits where the moment is γ of the clamp moment
    rz.maxForce = Mw * h; rz.minForce = -Mw * h;
    ry.maxForce = Ms * h; ry.minForce = -Ms * h;
    const q0 = A.quaternion.conjugate().mult(B.quaternion);
    const k = { c, broken: false, yielded: 0, moment: 0, util: 0, bendDeg: 0, stiffness: Kper * s.EIweak, at: H };
    k.post = () => {
      if (k.broken) return false;
      k.moment = rz.multiplier / PRBM.gamma; // bending moment at the clamp (N·m)
      k.util = Math.max(Math.abs(rz.multiplier) / Mw, Math.abs(ry.multiplier) / Ms);
      k.bendDeg = relAngle(A, B, q0);
      if (k.util > 0.97) {
        if (s.brittle) { world.removeConstraint(c); k.broken = true; k.util = 0; k.moment = 0; return true; }
        if (k.bendDeg < MAX_FOLD) { c.reanchor(); k.yielded = Math.max(k.yielded, k.bendDeg); }
        else if (!k.folded) { k.folded = true; rz.maxForce = ry.maxForce = Infinity; rz.minForce = ry.minForce = -Infinity; } // folded flat: stops yielding
      }
      return false;
    };
    return k;
  }

  // Ray along the fork from its tip: where it enters and leaves a sphere (distances along the fork), or null.
  function sphereHits(tip, d, C, R) {
    const o = [tip[0] - C[0], tip[1] - C[1], tip[2] - C[2]];
    const b = o[0] * d[0] + o[1] * d[1] + o[2] * d[2], c = o[0] ** 2 + o[1] ** 2 + o[2] ** 2 - R * R, disc = b * b - c;
    if (disc <= 0) return null;
    return [-b - Math.sqrt(disc), -b + Math.sqrt(disc)];
  }

  // Lay out a design without simulating: fork poses and which fruit (if any) each handle end is stuck in.
  // design: { fruitDefs: {type: {diameter, ...}}, fruits: [{x, y, z, type}], forks: [{fruit, az, el, tilt, depth, type}] }
  function layout(design) {
    const fruits = design.fruits.map((f) => ({ ...f, R: design.fruitDefs[f.type].diameter / 2, C: [f.x, f.y, f.z] }));
    const forks = design.forks.map((f) => {
      const A = fruits[f.fruit], s = FORK_TYPES[f.type] || FORK_TYPES.plastic, g0 = forkGeom(A.R, f, s);
      const g = { ...g0, P: add(g0.P, A.C), tip: add(g0.tip, A.C), fruit: f.fruit, end: null };
      fruits.forEach((B, j) => { // handle end inside another fruit -> clamped there too
        if (j === f.fruit) return;
        const hit = sphereHits(g.tip, g.d, B.C, B.R);
        if (!hit) return;
        const [xin, xout] = hit;
        if (xin > g.depth + 0.01 && xin < s.length - 0.005 && xout > s.length && (!g.end || s.length - xin > g.end.depth))
          g.end = { fruit: j, depth: s.length - xin, x: xin, P: add(g.tip, g.d, xin), chord: xout - xin };
      });
      g.L = (g.end ? g.end.x : s.length) - g.depth; // free length between the clamps
      const off = (1 - PRBM.gamma) * (g.end ? g.L / 2 : g.L);
      g.cuts = g.end ? [g.depth + off, g.end.x - off] : [g.depth + off];
      return g;
    });
    const overlaps = [];
    for (let i = 0; i < fruits.length; i++) for (let j = i + 1; j < fruits.length; j++) {
      const a = fruits[i], b = fruits[j];
      if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < a.R + b.R - 0.001) overlaps.push([i, j]);
    }
    let minY = Infinity;
    for (const f of fruits) minY = Math.min(minY, f.y - f.R);
    const trays = (design.trays || []).map((t) => ({ x: t.x, y: t.y, z: t.z, rot: t.rot || 0 }));
    for (const t of trays) minY = Math.min(minY, t.y);
    // A fork whose path crosses a tray floor goes through it (after leaving its fruit, before any fruit its handle is in).
    for (const g of forks) {
      g.pierces = [];
      if (Math.abs(g.d[1]) < 1e-6) continue;
      trays.forEach((t, ti) => {
        const x = (t.y + TRAY.base / 2 - g.tip[1]) / g.d[1], P = add(g.tip, g.d, x), l = trayTo(t, P);
        if (x > g.depth + 0.003 && x < (g.end ? g.end.x : g.spec.length) - 0.003 && Math.abs(l[0]) < TRAY.w / 2 - TRAY.wall && Math.abs(l[2]) < TRAY.d / 2 - TRAY.wall)
          g.pierces.push({ tray: ti, x, P });
      });
    }
    for (const g of forks) for (const [, x0, x1, hy, hz] of g.spec.boxes)
      for (const x of [x0, x1]) for (const sy of [-1, 1]) for (const sz of [-1, 1])
        minY = Math.min(minY, add(add(add(g.tip, g.d, x), g.y, sy * hy), g.t, sz * hz)[1]);
    return { fruits, forks, trays, overlaps, minY };
  }

  // Old single-fruit configs { fruit, forks } still work.
  function normalize(cfg) {
    if (cfg.fruits) return cfg;
    const type = '_';
    return { ...cfg, fruitDefs: { [type]: cfg.fruit }, fruits: [{ x: 0, y: 0, z: 0, type }], forks: cfg.forks.map((f) => ({ fruit: 0, ...f })) };
  }

  // cfg: { fruitDefs, fruits: [{x, y, z, type}], forks: [{fruit, az, el, tilt, depth (m), type}], surface, dropH (m) }
  function makeSim(cfg0, h = 1 / 1000) {
    const cfg = normalize(cfg0), surf = SURFACES[cfg.surface];
    const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -G, 0) });
    world.allowSleep = false;
    world.solver.iterations = 80; world.solver.tolerance = 1e-10;
    useCoulombFriction(world);
    const mTable = new CANNON.Material('table'), mFruit = new CANNON.Material('fruit');
    const mForks = Object.fromEntries(Object.keys(FORK_TYPES).map((k) => [k, new CANNON.Material(k)]));
    const cm = (a, b, mu, e, k = 1e8) => world.addContactMaterial(new CANNON.ContactMaterial(a, b, { friction: mu, restitution: e, contactEquationStiffness: k, contactEquationRelaxation: 3, frictionEquationStiffness: k }));
    for (const m of Object.values(mForks)) { cm(mTable, m, 0, surf.e); cm(m, mFruit, 0.4, 0.1); } // fork-table friction: anchors below
    cm(mTable, mFruit, Math.max(...Object.values(cfg.fruitDefs).map((d) => d.tableFriction ?? 0.6)), 0.1);
    cm(mFruit, mFruit, 0.5, 0.2);
    const mTray = new CANNON.Material('tray');
    // foam dents where something presses on it: contact stiffness ≈ 2·E·a for a ~5 mm patch (also keeps light panels calm)
    const kFoam = 2 * TRAY.E * 0.005;
    cm(mTray, mFruit, TRAY.mu.fruit, 0.1, kFoam); cm(mTray, mTable, TRAY.mu.table, 0.1, kFoam); cm(mTray, mTray, TRAY.mu.tray, 0.1, kFoam);
    for (const m of Object.values(mForks)) cm(mTray, m, TRAY.mu.fork, 0.1, kFoam);

    const ground = new CANNON.Body({ mass: 0, material: mTable, collisionFilterGroup: GROUP.GROUND, collisionFilterMask: GROUP.FRUIT | GROUP.FORK | GROUP.TRAY });
    ground.addShape(new CANNON.Plane());
    ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    world.addBody(ground);
    world.groundBody = ground;

    const lay = layout(cfg);
    const cy = -lay.minY + 0.001 + (cfg.dropH || 0); // lowest point 1 mm above the table (+ drop height)
    const off = [0, cy, 0];
    const fruitMask = GROUP.GROUND | GROUP.TRAY | (lay.overlaps.length ? 0 : GROUP.FRUIT); // overlapping fruits would fly apart: skip fruit-fruit contact then

    const fruits = lay.fruits.map((lf) => {
      const def = cfg.fruitDefs[lf.type], R = lf.R;
      const body = new CANNON.Body({ mass: def.mass, material: mFruit, collisionFilterGroup: GROUP.FRUIT, collisionFilterMask: fruitMask, position: v3(add(lf.C, off)) });
      body.addShape(new CANNON.Sphere(R));
      const I = 0.4 * def.mass * R * R;
      body.inertia.set(I, I, I); body.invInertia.set(1 / I, 1 / I, 1 / I);
      body.updateInertiaWorld(true);
      world.addBody(body);
      return { body, R, def, type: lf.type, initGap: lf.y + cy - R };
    });

    const events = [];
    // panels of one tray touch along their seams and corners: they must not collide with each other, only bend at the seams
    const needPair = world.broadphase.needBroadphaseCollision.bind(world.broadphase);
    world.broadphase.needBroadphaseCollision = (a, b) => (a.trayId === undefined || a.trayId !== b.trayId) && needPair(a, b);
    // Trays: GRID × GRID panels. Each panel body's origin is the middle of its underside; off = that point in the tray's frame.
    const trays = lay.trays.map((t, ti) => {
      const { w, d, depth, wall, base, cols: nx, rows: nz } = TRAY, pw = w / nx, pd = d / nz, q = new CANNON.Quaternion().setFromEuler(0, -t.rot * DEG, 0);
      const vol = (sx, sy, sz) => sx * sy * sz;
      const parts = [];
      for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
        const boxes = [[pw / 2, base / 2, pd / 2, 0, base / 2, 0]]; // floor, then any rim walls on this panel
        if (i === 0) boxes.push([wall / 2, depth / 2, pd / 2, -(pw - wall) / 2, depth / 2, 0]);
        if (i === nx - 1) boxes.push([wall / 2, depth / 2, pd / 2, (pw - wall) / 2, depth / 2, 0]);
        if (k === 0) boxes.push([pw / 2, depth / 2, wall / 2, 0, depth / 2, -(pd - wall) / 2]);
        if (k === nz - 1) boxes.push([pw / 2, depth / 2, wall / 2, 0, depth / 2, (pd - wall) / 2]);
        parts.push({ i, k, off: [-w / 2 + pw * (i + 0.5), 0, -d / 2 + pd * (k + 0.5)], boxes, v: boxes.reduce((a, b) => a + vol(2 * b[0], 2 * b[1], 2 * b[2]), 0) });
      }
      const vTot = parts.reduce((a, p) => a + p.v, 0);
      const panels = parts.map((p) => {
        const body = new CANNON.Body({ mass: TRAY.mass * p.v / vTot, material: mTray, collisionFilterGroup: GROUP.TRAY, collisionFilterMask: GROUP.GROUND | GROUP.FRUIT | GROUP.FORK | GROUP.TRAY, position: v3(add(trayFrom(t, p.off), off)) });
        for (const [hx, hy, hz, x, y, z] of p.boxes) body.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)), new CANNON.Vec3(x, y, z));
        body.quaternion.copy(q); body.trayId = ti;
        body.updateMassProperties();
        world.addBody(body);
        return { body, off: p.off, i: p.i, k: p.k, boxes: p.boxes };
      });
      const at = (i, k) => panels[i * nz + k];
      // Seams: neighbours joined at the seam's neutral axis. Bending stiffness E·I/ℓ of the foam section across the seam.
      const seams = [];
      for (const [di, dk] of [[1, 0], [0, 1]]) for (let i = 0; i + di < nx; i++) for (let k = 0; k + dk < nz; k++) {
        const A = at(i, k), B = at(i + di, k + dk), alongX = di === 0; // seam line runs along x when the neighbours differ in k
        const b = alongX ? pw : pd, l = alongX ? pd : pw; // seam length, and the distance between the panel centres
        const walls = alongX ? (i === 0) + (i === nx - 1) : (k === 0) + (k === nz - 1); // rim walls running across this seam
        const secs = [[b * base, base / 2, b * base ** 3 / 12]]; // [area, centroid height, own I]
        for (let q = 0; q < walls; q++) secs.push([wall * depth, depth / 2, wall * depth ** 3 / 12]);
        const Atot = secs.reduce((a, s) => a + s[0], 0), yb = secs.reduce((a, s) => a + s[0] * s[1], 0) / Atot;
        const I = secs.reduce((a, s) => a + s[2] + s[0] * (s[1] - yb) ** 2, 0), cmax = Math.max(yb, (walls ? depth : base) - yb);
        const Iin = base * b ** 3 / 12 + walls * depth * wall * (b / 2) ** 2, Jt = b * base ** 3 / 3 + walls * depth * wall ** 3 / 3;
        const mid = [(A.off[0] + B.off[0]) / 2, yb, (A.off[2] + B.off[2]) / 2], Pw = add(trayFrom(t, mid), off);
        const dirS = alongX ? [1, 0, 0] : [0, 0, 1], dirU = alongX ? [0, 0, 1] : [1, 0, 0];
        const toW = (v) => { const r = q.vmult(v3(v)); return [r.x, r.y, r.z]; };
        const c = springJoint(world, A.body, B.body, Pw, [toW(dirS), [0, 1, 0], toW(dirU)], h);
        const [, , , rs, rn, ru] = c.equations, E = TRAY.E, G = E / 2.6;
        rs.setSpookParams(E * I / l, relax(TRAY.loss, h, E * I / l, B.body.mass * (l / 2) ** 2 + B.body.inertia.z), h);
        // in-plane bending (rn) stays a rigid constraint: its true stiffness rings far faster than the 1 ms step can follow
        ru.setSpookParams(G * Jt / l, relax(TRAY.loss, h, G * Jt / l, B.body.inertia.x), h);
        seams.push({ c, rs, rn, Mb: TRAY.strength * I / cmax, Min: TRAY.strength * Iin / (b / 2), broken: false, util: 0, at: Pw });
      }
      const centre = panels[Math.floor(panels.length / 2)];
      const panelAt = (l) => panels.reduce((best, p) => (Math.hypot(l[0] - p.off[0], l[2] - p.off[2]) < Math.hypot(l[0] - best.off[0], l[2] - best.off[2]) ? p : best), panels[0]);
      const tray = { panels, seams, body: centre.body, R: 0, cracks: 0, punctured: false, panelAt, frame: t };
      tray.post = () => seams.forEach((sm, si) => {
        if (sm.broken) return;
        sm.util = Math.max(Math.abs(sm.rs.multiplier) / sm.Mb, Math.abs(sm.rn.multiplier) / sm.Min);
        if (sm.util > 1) { world.removeConstraint(sm.c); sm.broken = true; tray.cracks++; events.push({ type: 'crack', tray: ti, seam: si, at: sm.c.bodyA.pointToWorldFrame(sm.c.pivotA) }); }
      });
      return tray;
    });

    const forks = lay.forks.map((g, i) => {
      const s = g.spec, q = basisQuat(g.d, g.y, g.t), type = cfg.forks[i].type;
      const xs = [0, ...g.cuts, s.length];
      const pieces = xs.slice(0, -1).map((x0, k) => {
        const p = forkPiece(s, x0, xs[k + 1]);
        const b = new CANNON.Body({ mass: p.mass, material: mForks[type] || mForks.plastic, collisionFilterGroup: GROUP.FORK, collisionFilterMask: GROUP.GROUND | GROUP.TRAY });
        for (const part of p.parts) b.addShape(new CANNON.Box(v3(part.he)), new CANNON.Vec3(part.cx - p.comX, 0, 0));
        // Twist inertia floor: a thin piece's own twist mode (>1 kHz) is too fast for a 1 ms step and blew up steel forks.
        // Raising it to 10% of the bending inertia only slows that invisible twist vibration.
        const I = [Math.max(p.inertia[0], 0.1 * Math.max(p.inertia[1], p.inertia[2])), p.inertia[1], p.inertia[2]];
        b.inertia.set(...I); b.invInertia.set(...I.map((v) => 1 / v));
        b.position.copy(v3(add(add(g.tip, g.d, p.comX), off)));
        b.quaternion.copy(q);
        b.updateInertiaWorld(true);
        world.addBody(b);
        addAnchor(world, b, surf.mu[type] ?? surf.mu.plastic, h);
        return { body: b, p, x0, x1: xs[k + 1] };
      });
      const first = pieces[0], last = pieces.at(-1), A = fruits[g.fruit];
      const joints = [fleshJoint(world, A.body, first.body, first.p.comX, add(g.P, off), g, A.def, h, g.maxDepth / 0.9, 'tines', first.x1)];
      if (g.end) { const B = fruits[g.end.fruit]; joints.push(fleshJoint(world, B.body, last.body, last.p.comX, add(g.end.P, off), g, B.def, h, g.end.chord, 'handle', s.length - last.x0)); }
      const Kper = PRBM.gamma * PRBM.Ktheta / (g.end ? g.L / 2 : g.L);
      const hinges = g.cuts.map((x, k) => forkHinge(world, pieces[k].body, pieces[k + 1].body, add(add(g.tip, g.d, x), off), g, Kper, h));
      const pierces = g.pierces.map((pc) => {
        const piece = pieces.find((p) => pc.x >= p.x0 && pc.x <= p.x1) || last, tr = lay.trays[pc.tray];
        return Object.assign(pierceJoint(world, trays[pc.tray].panelAt(trayTo(tr, pc.P)).body, piece.body, piece.p.comX, add(pc.P, off), g, h), { tray: pc.tray });
      });
      const f = { index: i, geom: g, spec: s, L: g.L, pieces, joints, hinges, pierces, hingeX: g.cuts[0], cuts: g.cuts, fruit: g.fruit, endFruit: g.end?.fruit ?? -1,
        root: first.body, rootP: first.p, leg: last.body, legP: last.p, joint: joints[0] };
      // summary of the most loaded hinge, for the HUD and colours
      f.hinge = { broken: false, moment: 0, util: 0, yielded: 0, bendDeg: 0 };
      f.post = () => {
        for (const j of joints) j.post();
        for (const j of pierces) j.post();
        hinges.forEach((k, n) => { if (k.post()) events.push({ type: 'snap', fork: i, hinge: n, at: k.c.bodyA.pointToWorldFrame(k.c.pivotA) }); });
        const live = hinges.filter((k) => !k.broken), top = live.reduce((a, k) => (!a || Math.abs(k.moment) > Math.abs(a.moment) ? k : a), null);
        Object.assign(f.hinge, { broken: hinges.some((k) => k.broken), moment: top?.moment ?? 0, util: top?.util ?? 0,
          yielded: Math.max(0, ...hinges.map((k) => k.yielded)), bendDeg: Math.max(0, ...hinges.map((k) => k.bendDeg)) });
        for (const j of joints) if (j.state === 'fell out' && !j.reported) { j.reported = true; events.push({ type: 'out', fork: i }); }
      };
      for (const j of joints) j.pre();
      return f;
    });

    const sim = { world, fruits, forks, trays, events, layout: lay, offsetY: cy, h, time: 0, push: 0, fruit: fruits[0]?.body, R: fruits[0]?.R };
    // pushTarget: { fruit | tray, local: [x, y, z] } point on that fruit's skin (or the tray) in its own frame; default: top of the first fruit
    const FINGER_K = 2000, FINGER_MU = 0.6; // fingertip shear stiffness (N/m) and skin-on-skin friction
    let finger = null;
    // Which body a push lands on, and the spot in that body's frame. A tray point (in the tray's frame) goes to the panel under it.
    sim.pushInfo = (target) => {
      if (target?.tray !== undefined && trays[target.tray]) {
        const tr = trays[target.tray], p = tr.panelAt(target.local);
        return { body: p.body, local: [target.local[0] - p.off[0], target.local[1], target.local[2] - p.off[2]], R: 0, up: true, tray: tr };
      }
      const t = target && fruits[target.fruit] ? target : { fruit: 0, local: [0, fruits[0].R, 0] };
      return { body: fruits[t.fruit].body, local: t.local, R: fruits[t.fruit].R, up: false };
    };
    // A world point on a tray panel, in the tray's own frame (for picking a push point).
    sim.trayLocal = (ti, panelBody, P) => { const p = trays[ti].panels.find((q) => q.body === panelBody), v = panelBody.pointToLocalFrame(P); return [v.x + p.off[0], v.y, v.z + p.off[2]]; };
    // Floor punch-through under the finger: a = distance (in the tray's plane) to the nearest thing holding the tray up
    // (contacts from the last step, forks through it) or to the stiff rim, whichever is closer.
    function punchCheck(tr, ti, P, F) {
      const bodies = new Set(tr.panels.map((p) => p.body)), lP = trayTo(tr.frame, [P.x, P.y - cy, P.z]);
      const inner = [TRAY.w / 2 - TRAY.wall, TRAY.d / 2 - TRAY.wall];
      if (Math.abs(lP[0]) > inner[0] || Math.abs(lP[2]) > inner[1]) return; // pressing the rim itself
      let a = Math.min(inner[0] - Math.abs(lP[0]), inner[1] - Math.abs(lP[2]));
      for (const e of world.contacts) {
        const mine = bodies.has(e.bi) ? e.bi : bodies.has(e.bj) ? e.bj : null;
        if (!mine || e.multiplier <= 0) continue;
        const at = mine.position.vadd(mine === e.bi ? e.ri : e.rj), l = trayTo(tr.frame, [at.x, at.y - cy, at.z]);
        a = Math.min(a, Math.hypot(l[0] - lP[0], l[2] - lP[2]));
      }
      for (const f of forks) for (const j of f.pierces) if (j.attached && j.tray === ti) {
        const at = j.c.bodyA.pointToWorldFrame(j.c.pivotA), l = trayTo(tr.frame, [at.x, at.y - cy, at.z]);
        a = Math.min(a, Math.hypot(l[0] - lP[0], l[2] - lP[2]));
      }
      const r0 = TRAY.finger, m = a > r0 ? (1 + TRAY.nu) * F / (4 * Math.PI) * Math.log(a / r0) : 0;
      tr.punchUtil = m / (TRAY.strength * TRAY.base ** 2 / 6);
      if (tr.punchUtil > 1) { tr.punctured = true; events.push({ type: 'punch', tray: ti, at: P.clone() }); }
    }
    sim.step = (pushN = 0, pushTarget = null) => {
      sim.push = pushN;
      for (const f of forks) for (const j of f.joints) j.pre();
      if (pushN > 0 && fruits.length) {
        const info = sim.pushInfo(pushTarget), { body: b, local } = info, r = b.quaternion.vmult(v3(local)), P = b.position.vadd(r);
        if (info.tray && !info.tray.punctured) punchCheck(info.tray, pushTarget.tray, P, pushN);
        if (info.tray?.punctured) { finger = null; pushN = 0; } // the finger has gone through the floor: nothing left to press
        // the fingertip grips the skin: it holds the touched spot where it first landed (sideways) up to skin friction μ·push
        if (!finger || finger.body !== b) finger = { body: b, x: P.x, z: P.z };
        // the grip spring is applied explicitly, so keep it slow enough for the step on light bodies (ω·h ≤ 0.3, e.g. a tray panel)
        const v = b.velocity.vadd(b.angularVelocity.cross(r)), m = b.mass, K = Math.min(FINGER_K, m * (0.3 / h) ** 2), cd = 2 * Math.sqrt(K * m);
        let fx = -K * (P.x - finger.x) - cd * v.x, fz = -K * (P.z - finger.z) - cd * v.z;
        const cap = FINGER_MU * pushN, fh = Math.hypot(fx, fz);
        if (fh > cap) { fx *= cap / fh; fz *= cap / fh; finger.x = P.x + fx / K; finger.z = P.z + fz / K; } // slipping: the finger slides along
        if (pushN > 0) b.applyForce(new CANNON.Vec3(fx, -pushN, fz), r); // a finger pressing straight down on that spot
      } else finger = null;
      world.step(h);
      for (const f of forks) f.post();
      for (const t of trays) t.post();
      sim.time += h;
    };
    // Force from the table on each fork (N, world vector) and where it acts.
    sim.tableForces = () => {
      const out = new Map(forks.map((f) => [f, { F: new CANNON.Vec3(), at: new CANNON.Vec3(), n: 0, N: 0, mu: surf.mu[cfg.forks[f.index].type] ?? surf.mu.plastic }]));
      const byBody = new Map(); for (const f of forks) for (const p of f.pieces) byBody.set(p.body, f);
      const tmp = new CANNON.Vec3();
      for (const e of [...world.contacts, ...world.frictionEquations]) {
        const f = byBody.get(e.bj) || byBody.get(e.bi); if (!f) continue;
        if (e.bi !== ground && e.bj !== ground) continue;
        const sign = byBody.has(e.bj) ? 1 : -1, dir = e.ni || e.t;
        dir.scale(sign * e.multiplier, tmp);
        const o = out.get(f); o.F.vadd(tmp, o.F);
        if (e.ni) { // contact point on the fork
          const body = sign > 0 ? e.bj : e.bi, r = sign > 0 ? e.rj : e.ri;
          o.at.vadd(body.position.vadd(r), o.at); o.n++; o.N += e.multiplier;
        }
      }
      for (const f of forks) for (const { body } of f.pieces) if (body.anchor.active) {
        const [ex, ez] = body.anchor.eqs, o = out.get(f);
        o.F.x += ex.multiplier; o.F.z += ez.multiplier;
      }
      for (const o of out.values()) if (o.n) o.at.scale(1 / o.n, o.at);
      return out;
    };
    sim.status = () => {
      const gap = fruits.length ? fruits[0].body.position.y - fruits[0].R : 0;
      const down = fruits.filter((f) => f.initGap > 0.005 && f.body.position.y - f.R < 0.002).length;
      const out = forks.filter((f) => f.joints.some((j) => !j.attached)).length, snapped = forks.filter((f) => f.hinge.broken).length;
      const speed = Math.max(0, ...fruits.map((f) => f.body.velocity.length()));
      if (down) return { level: 'bad', text: fruits.length === 1 ? 'Collapsed: the fruit is on the table' : `Collapsed: ${down} fruit${down > 1 ? 's' : ''} hit the table`, gap, speed };
      if (snapped) return { level: 'bad', text: `${snapped} fork${snapped > 1 ? 's' : ''} snapped`, gap, speed };
      if (trays.some((t) => t.punctured)) return { level: 'bad', text: 'The finger punched through the tray floor', gap, speed };
      const cracked = trays.filter((t) => t.cracks).length;
      if (cracked) return { level: 'bad', text: `${cracked === 1 && trays.length === 1 ? 'The tray' : cracked + ' tray' + (cracked > 1 ? 's' : '')} cracked`, gap, speed };
      if (out) return { level: 'bad', text: `${out} fork${out > 1 ? 's' : ''} came out`, gap, speed };
      if (speed > 0.01) return { level: 'warn', text: 'Bouncing…', gap, speed };
      if (forks.some((f) => f.joints.some((j) => j.state !== 'holding'))) return { level: 'warn', text: 'Flesh is giving way', gap, speed };
      return { level: 'ok', text: 'Standing', gap, speed };
    };
    return sim;
  }

  return { G, DEG, PRBM, FORK_TYPES, FRUITS, SURFACES, TRAY, trayTo, trayFrom, forkGeom, forkPiece, layout, sphereHits, makeSim };
};
