'use strict';

// The game state. owner[cell] = id of the unit (placed algorithm) holding it, or -1.
// The log records every change: logUnit[i] >= 0 is a claim by that unit; logUnit[i] = -1 - u means
// unit u lost the tile (bomb or laser).
// Everything the user does is an event stamped with its frame; with the seeded RNG that makes
// the whole game replayable, which is how rewinding and "continue from here" work.
class Engine {
  constructor(grid, seed) {
    const n = grid.n;
    this.grid = grid;
    this.owner = new Int32Array(n);
    this._view = new Int32Array(n);
    this._fMark = new Uint32Array(n); this._fS = 0;
    this._bMark = new Uint32Array(n); this._bS = 0;
    this._q = new Int32Array(n); this._par = new Int32Array(n); this._dist = new Int32Array(n);
    this.events = [];
    this.seed = seed === undefined ? newSeed() : seed;
    this.minFrame = 0;
    this._reset();
  }

  _reset() {
    this.owner.fill(-1);
    this.units = [];
    this.logCell = []; this.logUnit = [];
    this.frameEnd = [0];
    this.frame = 0;
    this.ended = false;
    this.sizeOrder = true;
    this.bombs = [];   // armed: { cell, r, at } (detonates at the start of turn `at`)
    this.blasts = [];  // detonated: { f, cell, r }   (the UI plays effects for new entries)
    this.zaps = [];    // lasers fired: { f, x0, y0, x1, y1, w, hit }
    this.walls = [];   // walls built: { f, x0, y0, x1, y1, w, hit }
    this.bolts = [];   // lightning strikes: { f, cell, arcs: [[from, to], ...] }
    this.freezes = []; // active: { team, until } (the team skips turns until frame `until` has passed)
    this.frosts = [];  // freezes cast: { f, cell, team }
    this._rand = mulberry32(this.seed);
    this._vf = -1;
  }

  /* ---------- randomness (always through here so replays match) ---------- */
  rng() { return this._rand(); }
  ri(n) { return Math.floor(this._rand() * n); }
  shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = this.ri(i + 1); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  /* ---------- user actions (at the live frame) ---------- */
  place(algo, cell, team) {
    if (cell < 0 || this.owner[cell] !== -1 || !ALGO_BY_KEY[algo]) return false;
    this._event({ f: this.frame, type: 'place', unit: this.units.length, algo, cell, team });
    this.ended = false;
    return true;
  }
  setTeam(unit, team) { this._event({ f: this.frame, type: 'team', unit, team }); this.ended = false; }
  setOrder(v) { this._event({ f: this.frame, type: 'order', v }); }
  // Weapons. r and w are in tiles; laser ends are board coordinates.
  bomb(cell, r, fuse) { this._event({ f: this.frame, type: 'bomb', cell, r, fuse }); this.ended = false; }
  laser(x0, y0, x1, y1, w) { this._event({ f: this.frame, type: 'laser', x0, y0, x1, y1, w }); this.ended = false; }
  wall(x0, y0, x1, y1, w) { this._event({ f: this.frame, type: 'wall', x0, y0, x1, y1, w }); }
  // Freeze needs an algorithm's tile to aim at; lightning can strike anywhere but a wall.
  bolt(cell, n) { if (cell < 0 || this.owner[cell] === WALL) return false; this._event({ f: this.frame, type: 'bolt', cell, n }); return true; }
  freeze(cell, turns) {
    const o = this.owner[cell];
    if (o < 0) return false;
    this._event({ f: this.frame, type: 'freeze', cell, team: this.units[o].team, turns }); this.ended = false;
    return true;
  }
  removeUnit(id) { // only before the game starts
    this.events = this.events.filter((e) => e.unit !== id).map((e) => (e.unit > id ? { ...e, unit: e.unit - 1 } : e));
    this.syncTo(0);
  }
  _event(e) { this.events.push(e); this._apply(e); this.frameEnd[this.frame] = this.logCell.length; }

  _apply(e) {
    if (e.type === 'place') {
      const u = { id: e.unit, key: e.algo, algo: ALGO_BY_KEY[e.algo], team: e.team, start: e.cell, cells: [], placed: this.frame, teamHist: [[this.frame, e.team]], dead: false };
      this.units[e.unit] = u;
      this._claim(u, e.cell);
      u.algo.init(u, this);
    } else if (e.type === 'team') {
      const u = this.units[e.unit];
      u.team = e.team; u.teamHist.push([this.frame, e.team]);
    } else if (e.type === 'order') this.sizeOrder = e.v;
    else if (e.type === 'bomb') this.bombs.push({ cell: e.cell, r: e.r, at: this.frame + e.fuse });
    else if (e.type === 'laser') {
      const [inBeam, along] = this._beam(e);
      const hit = this._kill(inBeam);
      // hit: [cell, previous owner, position along the beam 0..1] so the UI can burn them in order
      this.zaps.push({ f: this.frame, x0: e.x0, y0: e.y0, x1: e.x1, y1: e.y1, w: e.w, hit: hit.map(([c, o]) => [c, o, along(c)]) });
    } else if (e.type === 'wall') { // crushes whatever is under it
      const [inBeam, along] = this._beam(e);
      this._kill(inBeam);
      const hit = [];
      for (let c = 0; c < this.grid.n; c++) {
        if (this.owner[c] !== -1 || !inBeam(c)) continue;
        this.owner[c] = WALL; this.logCell.push(c); this.logUnit.push(WALL_LOG);
        hit.push([c, -1, along(c)]);
      }
      this.walls.push({ f: this.frame, x0: e.x0, y0: e.y0, x1: e.x1, y1: e.y1, w: e.w, hit });
    } else if (e.type === 'bolt') {
      // A few main strands shoot outward from the strike in random directions, each step moving farther out,
      // with short side forks. Every algorithm tile a strand crosses is destroyed. Walls stop it.
      const g = this.grid, ox = g.cx[e.cell], oy = g.cy[e.cell], dist = (c) => Math.hypot(g.cx[c] - ox, g.cy[c] - oy);
      const hit = new Set([e.cell]), arcs = [], strands = [], k = 3 + this.ri(3), a0 = this.rng() * TAU;
      for (let i = 0; i < k; i++) strands.push({ c: e.cell, h: a0 + (i * TAU) / k + (this.rng() - 0.5) * 0.8, life: Infinity });
      let si = 0;
      while (hit.size < e.n && strands.length) {
        si %= strands.length;
        const s = strands[si], want = s.h + (this.rng() - 0.5) * 1.2;
        let best = -1, bd = Infinity;
        for (const n of g.nbrs[s.c]) {
          if (hit.has(n) || this.owner[n] === WALL || dist(n) <= dist(s.c)) continue;
          const dd = Math.abs(angDiff(Math.atan2(g.cy[n] - g.cy[s.c], g.cx[n] - g.cx[s.c]), want));
          if (dd < bd) { bd = dd; best = n; }
        }
        if (best < 0 || --s.life < 0) { strands.splice(si, 1); continue; }
        hit.add(best); arcs.push([s.c, best]); s.c = best;
        s.h += (this.rng() - 0.5) * 0.3; // slow drift keeps it crooked
        if (strands.length < 14 && this.rng() < 0.12) // side fork: short-lived, angled off
          strands.push({ c: best, h: s.h + (this.rng() < 0.5 ? -1 : 1) * (0.5 + this.rng() * 0.6), life: 2 + this.ri(Math.max(2, e.n >> 3)) });
        si++;
      }
      this._kill((c) => hit.has(c));
      this.bolts.push({ f: this.frame, cell: e.cell, arcs });
    } else if (e.type === 'freeze') {
      this.freezes.push({ team: e.team, until: this.frame + e.turns });
      this.frosts.push({ f: this.frame, cell: e.cell, team: e.team });
    }
  }

  // A rectangle along (x0,y0)-(x1,y1), w tiles wide: [contains(cell), position along it 0..1].
  _beam(e) {
    const g = this.grid, half = (e.w * g.spacing) / 2, dx = e.x1 - e.x0, dy = e.y1 - e.y0, L2 = dx * dx + dy * dy || 1;
    const along = (c) => ((g.cx[c] - e.x0) * dx + (g.cy[c] - e.y0) * dy) / L2;
    // Hit: centre inside the band, or the centre line crosses the tile (so thin walls have no gaps).
    const cross = (ax, ay, bx, by) => (bx - ax) * (e.y0 - ay) - (by - ay) * (e.x0 - ax);
    const crosses = (c) => {
      const p = g.poly[c], m = p.length;
      for (let i = 0; i < m; i += 2) {
        const ax = p[i], ay = p[i + 1], bx = p[(i + 2) % m], by = p[(i + 3) % m];
        const d1 = (e.x1 - e.x0) * (ay - e.y0) - (e.y1 - e.y0) * (ax - e.x0), d2 = (e.x1 - e.x0) * (by - e.y0) - (e.y1 - e.y0) * (bx - e.x0);
        const d3 = cross(ax, ay, bx, by), d4 = (bx - ax) * (e.y1 - ay) - (by - ay) * (e.x1 - ax);
        if (d1 * d2 <= 0 && d3 * d4 <= 0) return true;
      }
      return false;
    };
    const inBeam = (c) => {
      const t = Math.max(0, Math.min(1, along(c))), d = Math.hypot(g.cx[c] - e.x0 - t * dx, g.cy[c] - e.y0 - t * dy);
      if (d > half + 2 * g.spacing) return false;
      const tu = along(c);
      return (tu >= 0 && tu <= 1 && d <= half) || crosses(c);
    };
    return [inBeam, along];
  }

  // Empty every owned tile matching hit(cell). Returns [[cell, previous owner], ...].
  _kill(hit) {
    const touched = new Set(), out = [];
    for (let c = 0; c < this.grid.n; c++) {
      const o = this.owner[c];
      if (o < 0 || !hit(c)) continue;
      this.owner[c] = -1;
      this.logCell.push(c); this.logUnit.push(-1 - o);
      touched.add(this.units[o]); out.push([c, o]);
    }
    for (const u of touched) u.cells = u.cells.filter((c) => this.owner[c] === u.id);
    return out;
  }

  _claim(u, c) {
    this.owner[c] = u.id;
    u.cells.push(c);
    this.logCell.push(c); this.logUnit.push(u.id);
    for (const v of this.units) if (v !== u && v.team === u.team && v.algo.ally) v.algo.ally(v, c, this);
  }

  // One turn: every unit takes at most one empty tile. Returns how many were taken.
  tick() {
    this.frame++;
    const g = this.grid;
    for (const b of this.bombs.filter((b) => b.at === this.frame)) {
      const R = b.r * g.spacing + 1e-6, x = g.cx[b.cell], y = g.cy[b.cell];
      this._kill((c) => Math.hypot(g.cx[c] - x, g.cy[c] - y) <= R);
      this.blasts.push({ f: this.frame, cell: b.cell, r: b.r });
    }
    this.bombs = this.bombs.filter((b) => b.at > this.frame);
    const list = this.shuffle(this.units.slice());
    if (this.sizeOrder) { // biggest team moves first; ties stay in the random order (sort is stable)
      const cnt = new Map();
      for (const u of list) cnt.set(u.team, (cnt.get(u.team) || 0) + u.cells.length);
      list.sort((a, b) => cnt.get(b.team) - cnt.get(a.team));
    }
    const frozen = new Set(this.freezes.map((z) => z.team));
    this.freezes = this.freezes.filter((z) => z.until > this.frame);
    let claimed = 0;
    for (const u of list) {
      if (u.dead || frozen.has(u.team)) continue;
      const c = u.algo.step(u, this);
      if (c < 0) continue;
      if (this.owner[c] !== -1) { console.warn('illegal move ignored', u.key, c); continue; }
      this._claim(u, c);
      claimed++;
    }
    this.frameEnd[this.frame] = this.logCell.length;
    this.ended = claimed === 0 && !this.bombs.length && !this.freezes.length && !frozen.size; // a team frozen this turn may move next turn
    return claimed;
  }

  // Rebuild the game up to frame f by replaying events; everything after f is dropped.
  syncTo(f) {
    this.rev = (this.rev || 0) + 1; // lets the UI drop anything it cached about the old timeline
    this.events = this.events.filter((e) => e.f <= f);
    this._reset();
    let ei = 0;
    for (let g = 0; g <= f; g++) {
      if (g > 0) this.tick();
      while (ei < this.events.length && this.events[ei].f === g) this._apply(this.events[ei++]);
      this.frameEnd[g] = this.logCell.length;
    }
    this.ended = false;
    this.minFrame = Math.min(this.minFrame, f);
  }

  /* ---------- viewing past frames ---------- */
  ownerAt(f) {
    if (f >= this.frame) return this.owner;
    const end = this.frameEnd[f];
    if (this._vf === f && this._vLen === this.logCell.length) return this._view;
    const v = this._view;
    v.fill(-1);
    for (let i = 0; i < end; i++) v[this.logCell[i]] = this.logUnit[i] === WALL_LOG ? WALL : this.logUnit[i] < 0 ? -1 : this.logUnit[i];
    this._vf = f; this._vLen = this.logCell.length;
    return v;
  }
  unitTeamAt(u, f) {
    for (let i = u.teamHist.length - 1; i >= 0; i--) if (u.teamHist[i][0] <= f) return u.teamHist[i][1];
    return u.teamHist[0][1];
  }

  /* ---------- helpers algorithms use ---------- */
  isTeam(c, t) { const o = this.owner[c]; return o >= 0 && this.units[o].team === t; }
  isEnemy(c, t) { const o = this.owner[c]; return o >= 0 && this.units[o].team !== t; }
  hasEmptyNbr(c) { for (const n of this.grid.nbrs[c]) if (this.owner[n] === -1) return true; return false; }
  emptyNbrs(c) { const out = []; for (const n of this.grid.nbrs[c]) if (this.owner[n] === -1) out.push(n); return out; }
  teamCells(t, fn) { for (const u of this.units) if (u.team === t) for (const c of u.cells) fn(c); }

  // Empty tiles touching team t.
  frontier(t) {
    const s = ++this._fS, m = this._fMark, nb = this.grid.nbrs, own = this.owner, out = [];
    for (const u of this.units) {
      if (u.team !== t) continue;
      for (const c of u.cells) if (own[c] === u.id) for (const n of nb[c]) if (own[n] === -1 && m[n] !== s) { m[n] = s; out.push(n); }
    }
    return out;
  }
  // Team t's tiles that still have an empty neighbour.
  frontierSources(t) {
    const out = [];
    this.teamCells(t, (c) => { if (this.hasEmptyNbr(c)) out.push(c); });
    return out;
  }
  // A random team tile with room, and a random empty neighbour of it.
  anchor(t) {
    const src = this.frontierSources(t);
    if (!src.length) return null;
    const from = src[this.ri(src.length)], e = this.emptyNbrs(from);
    return { from, to: e[this.ri(e.length)] };
  }
  // Every empty tile team t could eventually reach. inReach(c) is valid until the next flood.
  reachable(t) {
    const q = this.frontier(t), m = this._bMark, s = ++this._bS, nb = this.grid.nbrs;
    for (const c of q) m[c] = s;
    for (let h = 0; h < q.length; h++) for (const n of nb[q[h]]) if (this.owner[n] === -1 && m[n] !== s) { m[n] = s; q.push(n); }
    return q;
  }
  inReach(c) { return this._bMark[c] === this._bS; }
  // How many empty tiles lie within `depth` steps of empty tile c.
  openness(c, depth) {
    const m = this._bMark, s = ++this._bS, q = this._q, dd = this._par, nb = this.grid.nbrs;
    let qt = 0;
    m[c] = s; dd[c] = 0; q[qt++] = c;
    for (let h = 0; h < qt; h++) {
      const x = q[h];
      if (dd[x] >= depth) continue;
      for (const n of nb[x]) if (this.owner[n] === -1 && m[n] !== s) { m[n] = s; dd[n] = dd[x] + 1; q[qt++] = n; }
    }
    return qt;
  }
  // Steps for the nearest enemy to reach each empty tile (1 = touching an enemy, -1 = never).
  enemyDist(t) {
    const d = this._dist, q = this._q, nb = this.grid.nbrs, own = this.owner;
    d.fill(-1);
    let qt = 0;
    for (const v of this.units) {
      if (v.team === t) continue;
      for (const c of v.cells) if (own[c] === v.id) for (const n of nb[c]) if (own[n] === -1 && d[n] < 0) { d[n] = 1; q[qt++] = n; }
    }
    for (let h = 0; h < qt; h++) for (const n of nb[q[h]]) if (own[n] === -1 && d[n] < 0) { d[n] = d[q[h]] + 1; q[qt++] = n; }
    return d;
  }
  // The tile in the biggest empty region that is farthest from enemies (for jumping when trapped).
  bestSeed(ed) {
    const m = this._bMark, s = ++this._bS, q = this._q, nb = this.grid.nbrs, n = this.grid.n;
    let qt = 0, bestA = 0, bestB = 0;
    for (let c = 0; c < n; c++) {
      if (this.owner[c] !== -1 || m[c] === s) continue;
      const a = qt;
      m[c] = s; q[qt++] = c;
      for (let h = a; h < qt; h++) for (const x of nb[q[h]]) if (this.owner[x] === -1 && m[x] !== s) { m[x] = s; q[qt++] = x; }
      if (qt - a > bestB - bestA) { bestA = a; bestB = qt; }
    }
    if (bestB === bestA) return -1;
    let best = q[bestA + this.ri(bestB - bestA)], bd = ed[best];
    for (let i = bestA; i < bestB; i++) if (ed[q[i]] > bd) { bd = ed[q[i]]; best = q[i]; }
    return best;
  }
}
