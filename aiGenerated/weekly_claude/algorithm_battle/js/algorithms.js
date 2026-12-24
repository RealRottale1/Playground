'use strict';

// Each algorithm: init(unit, ctx) sets up its memory; step(unit, ctx) returns the ONE empty cell it
// takes this turn, or -1 if it has no move. Walking over its own (or a teammate's) tiles is free.
// ctx is the Engine: owner[], grid, rng(), ri(n), isTeam/isEnemy, frontier(team), anchor(team) ...
const ALGOS = [];
const ALGO_BY_KEY = {};
function defAlgo(a) { ALGOS.push(a); ALGO_BY_KEY[a.key] = a; }

// Ray stepping for the "straight line at any angle" algorithms (Prism, Lightning, Six Rays).
// Walks from (x, y) until it leaves cell `cur`; returns the cell entered (-1 = off the board)
// and leaves the entry point in PX, PY.
let PX = 0, PY = 0;
function probe(g, x, y, vx, vy, cur) {
  for (let i = 0; i < 80; i++) {
    x += vx; y += vy;
    const c = g.cellAt(x, y);
    if (c !== cur) { PX = x; PY = y; return c; }
  }
  PX = x; PY = y;
  return -1;
}

// Last resort so a clever strategy never ends the game early while the team still has room.
function fallback(u, ctx) { const a = ctx.anchor(u.team); return a ? a.to : -1; }

function angleTo(g, a, b) { return Math.atan2(g.cy[b] - g.cy[a], g.cx[b] - g.cx[a]); }

/* ---------------- BFS ---------------- */
defAlgo({
  key: 'bfs', name: 'BFS',
  desc: 'Breadth-First Search explores in rings: every tile 1 step away, then every tile 2 steps away, and so on. It keeps a queue (first in, first out). Grows as a smooth, round blob.',
  init(u) { u.q = [u.start]; u.h = 0; },
  ally(u, c) { u.q.push(c); },
  step(u, ctx) {
    const nb = ctx.grid.nbrs;
    if (u.h > 4096) { u.q = u.q.slice(u.h); u.h = 0; }
    for (let pass = 0; pass < 2; pass++) {
      while (u.h < u.q.length) {
        const c = u.q[u.h];
        if (ctx.isTeam(c, u.team)) for (const n of nb[c]) if (ctx.owner[n] === -1) { u.q.push(n); return n; }
        u.h++;
      }
      u.q = ctx.frontierSources(u.team); u.h = 0;
    }
    return -1;
  },
});

/* ---------------- DFS ---------------- */
defAlgo({
  key: 'dfs', name: 'DFS',
  desc: 'Depth-First Search dives down one path as far as it can, then backs up to the last fork (a stack: last in, first out). It picks a random direction at each step, so it carves maze-like corridors.',
  init(u) { u.s = [u.start]; },
  step(u, ctx) {
    for (let k = 0; k < 2; k++) {
      while (u.s.length) {
        const c = u.s[u.s.length - 1];
        if (ctx.isTeam(c, u.team)) {
          const e = ctx.emptyNbrs(c);
          if (e.length) { const n = e[ctx.ri(e.length)]; u.s.push(n); return n; }
        }
        u.s.pop();
      }
      const a = ctx.anchor(u.team);
      if (!a) return -1;
      u.s.push(a.from);
    }
    return -1;
  },
});

/* ---------------- Bidirectional BFS ---------------- */
function biGrow(u, ctx, s) {
  const nb = ctx.grid.nbrs, q = s === 1 ? u.qa : u.qb;
  let h = s === 1 ? u.ha : u.hb, res = -1;
  while (h < q.length) {
    const c = q[h];
    if (ctx.isTeam(c, u.team)) for (const n of nb[c]) if (ctx.owner[n] === -1) { res = n; break; }
    if (res >= 0) break;
    h++;
  }
  if (s === 1) u.ha = h; else u.hb = h;
  if (res < 0) return -1;
  u.side[res] = s; q.push(res);
  for (const m of nb[res]) if (u.side[m] === 3 - s && ctx.isTeam(m, u.team)) { biMerge(u); u.needEnd = true; break; }
  return res;
}
function biMerge(u) {
  for (const c of u.qb) { u.side[c] = 1; u.qa.push(c); }
  u.qb = []; u.hb = 0;
}
// Can the start side still reach the end side through empty tiles?
function biPathOk(u, ctx) {
  const nb = ctx.grid.nbrs, m = ctx._bMark, s = ++ctx._bS, q = ctx._q;
  let qt = 0;
  for (let i = u.ha; i < u.qa.length; i++) for (const n of nb[u.qa[i]]) {
    if (u.side[n] === 2) return true;
    if (ctx.owner[n] === -1 && m[n] !== s) { m[n] = s; q[qt++] = n; }
  }
  for (let h = 0; h < qt; h++) for (const n of nb[q[h]]) {
    if (u.side[n] === 2 && ctx.isTeam(n, u.team)) return true;
    if (ctx.owner[n] === -1 && m[n] !== s) { m[n] = s; q[qt++] = n; }
  }
  return false;
}
function biStep(u, ctx, depth) {
  if (u.needEnd) {
    u.needEnd = false;
    const r = ctx.reachable(u.team);
    if (r.length) { const e = r[ctx.ri(r.length)]; u.side[e] = 2; u.qb = [e]; u.hb = 0; u.since = 0; return e; }
  }
  if (u.qb.length && ++u.since % 25 === 0 && !biPathOk(u, ctx)) {
    biMerge(u); u.needEnd = true;
    if (depth < 2) return biStep(u, ctx, depth + 1);
  }
  u.turn ^= 1;
  let n = biGrow(u, ctx, u.qb.length && u.turn ? 2 : 1);
  if (n >= 0) return n;
  if (u.qb.length) { // one side is boxed in, so the ends can never meet: new end
    biMerge(u); u.needEnd = true;
    if (depth < 2) return biStep(u, ctx, depth + 1);
  }
  n = biGrow(u, ctx, 1);
  if (n >= 0) return n;
  const f = ctx.frontierSources(u.team);
  if (!f.length) return -1;
  for (const c of f) u.side[c] = 1;
  u.qa = f; u.ha = 0;
  return biGrow(u, ctx, 1);
}
defAlgo({
  key: 'bibfs', name: 'Bidirectional BFS',
  desc: 'Runs two breadth-first searches at once: one from its start and one from a random empty "end" tile anywhere on the board. The two take turns. When they meet, or a path between them becomes impossible, it picks a new end. Real pathfinders use this to find routes faster.',
  init(u, ctx) {
    u.side = new Uint8Array(ctx.grid.n); u.side[u.start] = 1;
    u.qa = [u.start]; u.ha = 0; u.qb = []; u.hb = 0; u.needEnd = true; u.turn = 0; u.since = 0;
  },
  ally(u, c) { u.side[c] = 1; u.qa.push(c); },
  step(u, ctx) { return biStep(u, ctx, 0); },
});

/* ---------------- Maze runners ---------------- */
function mazeRunner(key, name, sign, desc) {
  defAlgo({
    key, name, desc,
    init(u, ctx) { u.path = [u.start]; u.d = ctx.ri(ctx.grid.dirs.length); },
    step(u, ctx) {
      const g = ctx.grid, D = g.dirs.length;
      for (let guard = 0; guard < 2 * g.n + 4; guard++) {
        if (!u.path.length) { const a = ctx.anchor(u.team); if (!a) return -1; u.path.push(a.from); }
        const c = u.path[u.path.length - 1];
        if (ctx.isTeam(c, u.team)) {
          for (let k = 0; k < D; k++) {
            const d = (((u.d + sign * k) % D) + D) % D, n = g.moveDir(c, d);
            if (n >= 0 && ctx.owner[n] === -1) { u.d = d; u.path.push(n); return n; }
          }
        }
        u.path.pop(); // stuck: walk back along its own trail (free)
      }
      return fallback(u, ctx);
    },
  });
}
mazeRunner('rightmaze', 'Right Maze Runner', 1,
  'Walks in a straight line. When blocked it turns right and tries again; when completely stuck it walks back along its own trail until it can move. This is the "keep your right hand on the wall" rule for solving simple labyrinths.');
mazeRunner('leftmaze', 'Left Maze Runner', -1,
  'The mirror image of the right maze runner: walks straight, turns LEFT when blocked, and backtracks along its trail when stuck. Same "hand on the wall" maze trick, other hand.');

/* ---------------- Random ---------------- */
defAlgo({
  key: 'random', name: 'Random',
  desc: 'No plan at all: every turn it picks a random empty tile touching its territory. A useful baseline to compare the clever algorithms against. Grows like fuzzy coral.',
  init() {},
  step(u, ctx) { const f = ctx.frontier(u.team); return f.length ? f[ctx.ri(f.length)] : -1; },
});

/* ---------------- Lightning ---------------- */
// Every live tip ("leader") takes turns growing one tile, zig-zagging around its heading.
// Forking gets likelier the farther a tip is from the strike point: one strand at the base, many at the edge.
// Strands stay thin: a step may only touch the tile it came from, not other parts of the bolt.
function boltTouches(ctx, u, c, from) {
  for (const n of ctx.grid.nbrs[c]) if (n !== from && ctx.isTeam(n, u.team)) return true;
  return false;
}
function boltStrike(u, ctx, c, heading) { u.tips = [{ cur: c, h: heading, d: 0 }]; u.ti = 0; }
defAlgo({
  key: 'lightning', name: 'Lightning',
  desc: 'Strikes out as a single jagged strand from where you place it, then forks more and more the farther it gets, until it spreads into a web of branches. Every live branch tip grows one tile in turn. When every tip is blocked it strikes again from the edge of its territory.',
  init(u, ctx) {
    const g = ctx.grid, dx = (g.x0 + g.x1) / 2 - g.cx[u.start], dy = (g.y0 + g.y1) / 2 - g.cy[u.start];
    // Aim at the board centre (most room), or anywhere if it starts in the middle.
    boltStrike(u, ctx, u.start, Math.hypot(dx, dy) > 2 * g.spacing ? Math.atan2(dy, dx) : ctx.rng() * TAU);
  },
  step(u, ctx) {
    const g = ctx.grid, sp = g.spacing * 0.15;
    let restrikes = 0;
    for (let guard = 0; guard < 500; guard++) {
      if (!u.tips.length) {
        const an = ctx.anchor(u.team);
        if (!an) return -1;
        const h = angleTo(g, an.from, an.to);
        if (++restrikes > 2) { boltStrike(u, ctx, an.to, h); return an.to; }
        boltStrike(u, ctx, an.from, h);
        continue;
      }
      u.ti %= u.tips.length;
      const tip = u.tips[u.ti];
      if (!ctx.isTeam(tip.cur, u.team)) { u.tips.splice(u.ti, 1); continue; } // tip was blown up
      for (let tries = 0; tries < 8; tries++) {
        const a = tip.h + (ctx.rng() - 0.5) * 2 * (tries < 4 ? 30 : 70) * DEG; // jagged zig-zag
        const c = probe(g, g.cx[tip.cur], g.cy[tip.cur], Math.cos(a) * sp, Math.sin(a) * sp, tip.cur);
        if (c < 0 || ctx.owner[c] !== -1 || boltTouches(ctx, u, c, tip.cur)) continue;
        tip.cur = c; tip.d++;
        tip.h += (ctx.rng() - 0.5) * 8 * DEG;
        if (ctx.rng() < Math.min(0.14, 0.01 + tip.d * 0.005)) {
          const side = ctx.rng() < 0.5 ? -1 : 1;
          u.tips.push({ cur: c, h: tip.h + side * (25 + ctx.rng() * 25) * DEG, d: tip.d });
          tip.h -= side * 10 * DEG;
        }
        u.ti++;
        return c;
      }
      u.tips.splice(u.ti, 1); // this tip is boxed in
    }
    return fallback(u, ctx);
  },
});

/* ---------------- Prism ---------------- */
// Avoids flat 0/45/90-degree shots so the bounces look interesting.
function niceAngle(a, ctx) {
  const s = Math.PI / 4, lim = 12 * DEG, m = ((a % s) + s) % s;
  if (m < lim) return a + (lim - m) + ctx.rng() * 6 * DEG;
  if (m > s - lim) return a - (m - (s - lim)) - ctx.rng() * 6 * DEG;
  return a;
}
function prismAim(u, ctx, c) {
  const g = ctx.grid, e = ctx.emptyNbrs(c);
  u.cur = c; u.x = g.cx[c]; u.y = g.cy[c]; u.bounce = 0;
  let a = e.length ? angleTo(g, c, e[ctx.ri(e.length)]) : ctx.rng() * TAU;
  a = niceAngle(a + (ctx.rng() - 0.5) * 20 * DEG, ctx);
  const sp = g.spacing * 0.15;
  u.vx = Math.cos(a) * sp; u.vy = Math.sin(a) * sp;
}
function prismBlocked(ctx, c) { return c < 0 || ctx.owner[c] !== -1; }
defAlgo({
  key: 'prism', name: 'Prism',
  desc: 'Fires off at an angle and keeps going straight, bouncing off walls and other tiles like a Pong ball (hit a side wall and x flips; hit the floor and y flips; hit a corner and both flip). When boxed in it slides back along its own trail to a spot with room and fires again.',
  init(u, ctx) { u.trail = [u.start]; prismAim(u, ctx, u.start); },
  step(u, ctx) {
    const g = ctx.grid;
    for (let it = 0; it < 3000; it++) {
      const c = probe(g, u.x, u.y, u.vx, u.vy, u.cur);
      if (c >= 0 && ctx.owner[c] === -1) { u.x = PX; u.y = PY; u.cur = c; u.trail.push(c); u.bounce = 0; return c; }
      if (++u.bounce > 8) { // trapped: back down its own trail
        while (u.trail.length) {
          const t = u.trail[u.trail.length - 1];
          if (ctx.isTeam(t, u.team) && ctx.hasEmptyNbr(t)) break;
          u.trail.pop();
        }
        if (!u.trail.length) { const a = ctx.anchor(u.team); if (!a) return -1; u.trail.push(a.from); }
        prismAim(u, ctx, u.trail[u.trail.length - 1]);
        continue;
      }
      const hx = u.vx !== 0 && prismBlocked(ctx, probe(g, u.x, u.y, u.vx, 0, u.cur));
      const hy = u.vy !== 0 && prismBlocked(ctx, probe(g, u.x, u.y, 0, u.vy, u.cur));
      if (hx) u.vx = -u.vx;
      if (hy) u.vy = -u.vy;
      if (!hx && !hy) { u.vx = -u.vx; u.vy = -u.vy; }
    }
    return fallback(u, ctx);
  },
});

/* ---------------- Langton's Ant ---------------- */
defAlgo({
  key: 'langton', name: "Langton's Ant",
  desc: "A famous cellular automaton. An ant walks a grid of off/on tiles: on an off tile it turns right, on an on tile it turns left, flips the tile, and steps forward. Simple rules, chaotic patterns, and after ~10,000 steps a straight \"highway\". The ant runs its own hidden on/off world and claims each new tile it steps onto. It stops when cut off.",
  init(u, ctx) { u.ant = u.start; u.d = ctx.ri(ctx.grid.dirs.length); u.virt = new Uint8Array(ctx.grid.n); u.dead = false; },
  step(u, ctx) {
    if (u.dead) return -1;
    const g = ctx.grid, D = g.dirs.length;
    for (let it = 0; it < 30000; it++) {
      const a = u.ant;
      u.d = u.virt[a] ? (u.d + D - 1) % D : (u.d + 1) % D;
      u.virt[a] ^= 1;
      let n = -1;
      for (let k = 0; k < D; k++) { // walls and enemy tiles act like walls: keep turning right
        const m = g.moveDir(a, (u.d + k) % D);
        if (m >= 0 && (ctx.owner[m] === -1 || ctx.isTeam(m, u.team))) { n = m; u.d = (u.d + k) % D; break; }
      }
      if (n < 0) break;
      u.ant = n;
      if (ctx.owner[n] === -1) return n;
    }
    u.dead = true;
    return -1;
  },
});

/* ---------------- RRT ---------------- */
defAlgo({
  key: 'rrt', name: 'RRT',
  desc: 'Rapidly-exploring Random Tree, used in robot motion planning. Picks a random empty tile it can reach and grows toward it from its closest tile, one step per turn. When it arrives, or the target gets walled off, it picks a new one. Makes long, branching reaches.',
  init(u) { u.target = -1; u.since = 0; },
  step(u, ctx) {
    const g = ctx.grid, fr = ctx.frontier(u.team);
    if (!fr.length) return -1;
    let need = u.target < 0 || ctx.owner[u.target] !== -1;
    if (!need && ++u.since >= 40) { u.since = 0; ctx.reachable(u.team); need = !ctx.inReach(u.target); }
    if (need) { const r = ctx.reachable(u.team); u.target = r[ctx.ri(r.length)]; u.since = 0; }
    const tx = g.cx[u.target], ty = g.cy[u.target];
    let best = fr[0], bd = Infinity;
    for (const c of fr) { const dx = g.cx[c] - tx, dy = g.cy[c] - ty, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = c; } }
    if (best === u.target) u.target = -1;
    return best;
  },
});

/* ---------------- Hunter ---------------- */
defAlgo({
  key: 'hunter', name: 'Hunter',
  desc: 'Goes after enemies. It finds the nearest empty tile next to an enemy and heads straight there, then grabs the tiles the enemy needs to grow, choking it off. It never targets teammates.',
  init() {},
  step(u, ctx) {
    const nb = ctx.grid.nbrs, own = ctx.owner, units = ctx.units, t = u.team;
    const fr = ctx.frontier(t);
    if (!fr.length) return -1;
    const m = ctx._bMark, s = ++ctx._bS, q = ctx._q, par = ctx._par;
    let qt = 0;
    for (const c of fr) { m[c] = s; par[c] = -1; q[qt++] = c; }
    for (let h = 0; h < qt; h++) {
      const c = q[h];
      for (const n of nb[c]) {
        const o = own[n];
        if (o >= 0 && units[o].team !== t) { let x = c; while (par[x] >= 0) x = par[x]; return x; }
      }
      for (const n of nb[c]) if (own[n] === -1 && m[n] !== s) { m[n] = s; par[n] = c; q[qt++] = n; }
    }
    return fr[ctx.ri(fr.length)]; // no enemy in reach: just spread
  },
});

/* ---------------- IDS ---------------- */
function idsRestart(u, L) { u.L = L; u.stamp++; u.stack = [u.start, 0]; u.st[u.start] = u.stamp; u.best[u.start] = 0; u.claimed = false; u.cut = false; u.cutE = Infinity; }
defAlgo({
  key: 'ids', name: 'IDS',
  desc: 'Iterative Deepening Search: a depth-first search with a depth limit that grows by one every round (1, 2, 3...). It mixes DFS\'s low memory with BFS\'s level-by-level order. Re-walking its own tiles each round is free; it claims the new tiles at the edge of each new limit.',
  init(u, ctx) {
    u.L = 0; u.stamp = 0; u.best = new Int32Array(ctx.grid.n); u.st = new Uint32Array(ctx.grid.n);
    idsRestart(u, 1);
  },
  step(u, ctx) {
    const nb = ctx.grid.nbrs, t = u.team;
    const open = (c) => ctx.owner[c] === -1 || ctx.isTeam(c, t);
    for (;;) {
      while (u.stack.length) {
        const d = u.stack.pop(), c = u.stack.pop();
        if (!open(c) || u.best[c] < d) continue;
        const l = nb[c];
        for (let i = l.length - 1; i >= 0; i--) {
          const n = l[i], nd = d + 1;
          if (!open(n)) continue;
          if (nd > u.L) { u.cut = true; if (ctx.owner[n] === -1) u.cutE = Math.min(u.cutE, nd); continue; }
          if (u.st[n] !== u.stamp || u.best[n] > nd) { u.st[n] = u.stamp; u.best[n] = nd; u.stack.push(n, nd); }
        }
        if (ctx.owner[c] === -1) { u.claimed = true; return c; }
      }
      if (!u.claimed && !u.cut) return ctx.isTeam(u.start, t) ? -1 : fallback(u, ctx);
      // A round that claimed nothing jumps straight to the depth where empty tiles were cut off
      // (or doubles), instead of re-walking the whole territory once per extra step of depth.
      idsRestart(u, u.claimed ? u.L + 1 : u.cutE < Infinity ? u.cutE : u.L * 2);
    }
  },
});

/* ---------------- Scanners ---------------- */
function scanner(key, name, kind, desc) {
  defAlgo({
    key, name, desc,
    init(u, ctx) { u.ord = ctx.grid.order(kind); u.p = u.ord.pos[u.start]; },
    step(u, ctx) {
      const l = u.ord.list, N = l.length;
      for (let k = 0; k < N; k++) { u.p = (u.p + 1) % N; if (ctx.owner[l[u.p]] === -1) return l[u.p]; }
      return -1;
    },
  });
}
scanner('morton', 'Morton Scan', 'morton',
  'Visits tiles in Z-order (Morton order): the zig-zag curve computers use to store 2D data so nearby points stay near each other in memory. It claims the next empty tile in that order, anywhere on the board, starting from where you place it.');

/* ---------------- A* ---------------- */
function astarGoal(u, ctx) {
  const g = ctx.grid, r = ctx.reachable(u.team);
  if (!r.length) { u.goal = -1; return false; }
  u.goal = r[ctx.ri(r.length)];
  u.stamp++; u.heap = new MinHeap();
  const gx = g.cx[u.goal], gy = g.cy[u.goal];
  ctx.teamCells(u.team, (c) => { u.st[c] = u.stamp; u.gs[c] = 0; u.heap.push(Math.hypot(g.cx[c] - gx, g.cy[c] - gy) / g.spacing, c); });
  return true;
}
defAlgo({
  key: 'astar', name: 'A*',
  desc: 'A* ("A-star"), the classic pathfinder in games and maps. It picks a random goal and always expands the tile with the lowest (steps travelled + straight-line guess of steps left). The guess pulls the search toward the goal, so it grows like a teardrop. New goal on arrival.',
  init(u, ctx) { u.goal = -1; u.heap = null; u.stamp = 0; u.gs = new Float32Array(ctx.grid.n); u.st = new Uint32Array(ctx.grid.n); u.cl = new Uint32Array(ctx.grid.n); },
  step(u, ctx) {
    const g = ctx.grid, t = u.team;
    for (let tries = 0; tries < 3; tries++) {
      if (u.goal < 0 || ctx.owner[u.goal] !== -1) { if (!astarGoal(u, ctx)) return -1; }
      const gx = g.cx[u.goal], gy = g.cy[u.goal];
      while (u.heap.size) {
        const c = u.heap.pop();
        if (u.cl[c] === u.stamp) continue;
        const empty = ctx.owner[c] === -1;
        if (!empty && !ctx.isTeam(c, t)) continue;
        u.cl[c] = u.stamp;
        const gc = u.gs[c];
        for (const n of g.nbrs[c]) {
          if (u.cl[n] === u.stamp) continue;
          const nEmpty = ctx.owner[n] === -1;
          if (!nEmpty && !ctx.isTeam(n, t)) continue;
          const ng = nEmpty ? gc + 1 : gc;
          if (u.st[n] !== u.stamp || ng < u.gs[n]) {
            u.st[n] = u.stamp; u.gs[n] = ng;
            u.heap.push(ng + Math.hypot(g.cx[n] - gx, g.cy[n] - gy) / g.spacing, n);
          }
        }
        if (empty) { if (c === u.goal) u.goal = -1; return c; }
      }
      u.goal = -1; // goal walled off: pick another
    }
    return fallback(u, ctx);
  },
});

/* ---------------- Ridge Seeker ---------------- */
defAlgo({
  key: 'ridge', name: 'Ridge Seeker',
  desc: 'Loves edges. It always takes the tile touching the most walls or enemy tiles, and heads for the board border when nothing is nearby. It ends up tracing outlines and ridges.',
  init() {},
  step(u, ctx) {
    const g = ctx.grid, fr = ctx.frontier(u.team), ed = g.edgeDist;
    let best = -1, bs = -Infinity;
    for (const c of fr) {
      let b = g.maxN - g.nbrs[c].length;
      for (const n of g.nbrs[c]) if (ctx.isEnemy(n, u.team)) b++;
      const s = b * 4 - ed[c] + ctx.rng() * 0.5;
      if (s > bs) { bs = s; best = c; }
    }
    return best;
  },
});

/* ---------------- Six Rays ---------------- */
function sixFire(u, ctx, c) {
  const g = ctx.grid, a0 = ctx.rng() * TAU / 6, sp = g.spacing * 0.15;
  u.rays = [];
  for (let k = 0; k < 6; k++) { const a = a0 + k * TAU / 6; u.rays.push({ x: g.cx[c], y: g.cy[c], vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, cur: c, alive: true }); }
  u.ri = 0;
}
defAlgo({
  key: 'sixrays', name: 'Six Rays',
  desc: 'Shoots six straight rays 60 degrees apart from one point and extends them in turn. When every ray is blocked it fires six new rays from a random tile it owns. Looks like starbursts.',
  init(u, ctx) { sixFire(u, ctx, u.start); },
  step(u, ctx) {
    const g = ctx.grid;
    for (let guard = 0; guard < 3; guard++) {
      for (let k = 0; k < 6; k++) {
        const r = u.rays[(u.ri + k) % 6];
        if (!r.alive) continue;
        const c = probe(g, r.x, r.y, r.vx, r.vy, r.cur);
        if (c >= 0 && ctx.owner[c] === -1) { r.x = PX; r.y = PY; r.cur = c; u.ri = (u.ri + k + 1) % 6; return c; }
        r.alive = false;
      }
      const a = ctx.anchor(u.team);
      if (!a) return -1;
      if (guard === 2) { sixFire(u, ctx, a.to); return a.to; }
      sixFire(u, ctx, a.from);
    }
    return fallback(u, ctx);
  },
});

scanner('bitrev', 'Bit Reverse', 'bitrev',
  'Visits tile numbers in bit-reversed order (0, half, a quarter, three quarters...). The same trick powers the Fast Fourier Transform and some dithering patterns. It spreads its claims evenly across the whole board.');

/* ---------------- Lookahead ---------------- */
defAlgo({
  key: 'lookahead', name: 'Lookahead',
  desc: 'Thinks a few moves ahead: for each tile it could take, it counts how much open space lies within 4 steps and takes the one with the most room. That keeps it from boxing itself in.',
  init() {},
  step(u, ctx) {
    const fr = ctx.frontier(u.team);
    if (!fr.length) return -1;
    let cand = fr;
    if (fr.length > 40) { ctx.shuffle(fr); cand = fr.slice(0, 40); }
    let best = -1, bs = -1;
    for (const c of cand) { const s = ctx.openness(c, 4) + ctx.rng() * 0.5; if (s > bs) { bs = s; best = c; } }
    return best;
  },
});

/* ---------------- Overmind ---------------- */
defAlgo({
  key: 'overmind', name: 'Overmind',
  desc: 'Combines the best tricks. It measures how soon each enemy can reach every empty tile (predicting their next moves), grabs the most contested tiles first, chokes enemies it touches, and saves safe tiles for later. If it is ever trapped it drops a new seed in the biggest open area.',
  init() {},
  step(u, ctx) {
    const g = ctx.grid, t = u.team, fr = ctx.frontier(t), ed = ctx.enemyDist(t);
    if (!fr.length) return ctx.bestSeed(ed);
    let best = -1, bs = -Infinity;
    for (const c of fr) {
      const d = ed[c];
      let s;
      if (d < 0) s = -1e6; // enemies can never reach it: it's ours whenever we want, so take it last
      else { s = -10 * d; for (const n of g.nbrs[c]) if (ctx.isEnemy(n, t)) s += 3; }
      s += ctx.rng() * 0.5;
      if (s > bs) { bs = s; best = c; }
    }
    return best;
  },
});
