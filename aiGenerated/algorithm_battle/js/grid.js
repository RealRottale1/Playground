'use strict';

const GRID_TYPES = [['square', 'Square'], ['circle', 'Circle'], ['triangle', 'Triangle'], ['hexagon', 'Hexagon']];

// A board is a list of cells (center + polygon) and which cells share an edge.
// Every algorithm only talks to this, so all of them work on all four board types.
function buildGrid(type, size) {
  const cx = [], cy = [], poly = [], nb = [];
  let dirs, tol, maxN, spacing;

  if (type === 'square' || type === 'circle') {
    const id = new Int32Array(size * size).fill(-1), R = size / 2;
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      if (type === 'circle') { const dx = c + 0.5 - R, dy = r + 0.5 - R; if (dx * dx + dy * dy > R * R) continue; }
      id[r * size + c] = cx.length;
      cx.push(c + 0.5); cy.push(r + 0.5); poly.push([c, r, c + 1, r, c + 1, r + 1, c, r + 1]);
    }
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      const i = id[r * size + c];
      if (i < 0) continue;
      const l = [];
      for (const [dc, dr] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const c2 = c + dc, r2 = r + dr;
        if (c2 >= 0 && c2 < size && r2 >= 0 && r2 < size && id[r2 * size + c2] >= 0) l.push(id[r2 * size + c2]);
      }
      nb[i] = l;
    }
    dirs = [0, 90, 180, 270]; tol = 10; maxN = 4; spacing = 1;
  } else if (type === 'hexagon') {
    // Hexagon-shaped board of pointy-top hexagons, axial coordinates (q, r).
    const R = Math.max(1, Math.floor((size - 1) / 2)), S3 = Math.sqrt(3), key = new Map(), qr = [];
    for (let r = -R; r <= R; r++) for (let q = -R; q <= R; q++) {
      if (Math.abs(q + r) > R) continue;
      const x = S3 * (q + r / 2), y = 1.5 * r, p = [];
      for (let k = 0; k < 6; k++) { const a = (60 * k - 90) * DEG; p.push(x + Math.cos(a), y + Math.sin(a)); }
      key.set(q + ',' + r, cx.length); qr.push([q, r]);
      cx.push(x); cy.push(y); poly.push(p);
    }
    for (let i = 0; i < qr.length; i++) {
      const [q, r] = qr[i], l = [];
      for (const [dq, dr] of [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]]) {
        const j = key.get((q + dq) + ',' + (r + dr));
        if (j !== undefined) l.push(j);
      }
      nb[i] = l;
    }
    dirs = [0, 60, 120, 180, 240, 300]; tol = 10; maxN = 6; spacing = S3;
  } else {
    // Triangle-shaped board: row r holds 2r+1 triangles, alternating point-up / point-down.
    const h = Math.sqrt(3) / 2;
    for (let r = 0; r < size; r++) for (let i = 0; i <= 2 * r; i++) {
      const k = i >> 1;
      const p = i % 2 === 0
        ? [-r / 2 + k, r * h, -(r + 1) / 2 + k + 1, (r + 1) * h, -(r + 1) / 2 + k, (r + 1) * h]
        : [-r / 2 + k, r * h, -r / 2 + k + 1, r * h, -r / 2 + k + 0.5, (r + 1) * h];
      cx.push((p[0] + p[2] + p[4]) / 3); cy.push((p[1] + p[3] + p[5]) / 3); poly.push(p);
    }
    for (let r = 0; r < size; r++) for (let i = 0; i <= 2 * r; i++) {
      const idx = r * r + i, l = [];
      if (i > 0) l.push(idx - 1);
      if (i < 2 * r) l.push(idx + 1);
      if (i % 2 === 0) { if (r + 1 < size) l.push((r + 1) * (r + 1) + i + 1); } else l.push((r - 1) * (r - 1) + i - 1);
      nb[idx] = l;
    }
    // Six headings: on triangles "straight" zig-zags between the two neighbours closest to the heading.
    dirs = [0, 60, 120, 180, 240, 300]; tol = 31; maxN = 3; spacing = 1 / Math.sqrt(3);
  }
  return new Grid(type, size, cx, cy, poly, nb, dirs.map((d) => d * DEG), tol * DEG, maxN, spacing);
}

class Grid {
  constructor(type, size, cx, cy, poly, nb, dirs, tol, maxN, spacing) {
    Object.assign(this, { type, size, poly, nbrs: nb, dirs, tol, maxN, spacing });
    this.n = cx.length;
    this.cx = Float64Array.from(cx);
    this.cy = Float64Array.from(cy);
    this.nang = nb.map((l, i) => l.map((j) => Math.atan2(cy[j] - cy[i], cx[j] - cx[i])));
    this._orders = {};

    // Spatial hash so cellAt(x, y) only tests a few polygons.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, md = 0;
    for (const p of poly) {
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); c = Math.max(c, p[i]); b = Math.min(b, p[i + 1]); d = Math.max(d, p[i + 1]); }
      x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d);
      md = Math.max(md, c - a, d - b);
    }
    Object.assign(this, { x0, y0, x1, y1, bs: md });
    this.bw = Math.floor((x1 - x0) / md) + 1;
    this.bh = Math.floor((y1 - y0) / md) + 1;
    this.buckets = Array.from({ length: this.bw * this.bh }, () => []);
    poly.forEach((p, i) => {
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (let k = 0; k < p.length; k += 2) { a = Math.min(a, p[k]); c = Math.max(c, p[k]); b = Math.min(b, p[k + 1]); d = Math.max(d, p[k + 1]); }
      const bx0 = Math.floor((a - x0) / md), bx1 = Math.min(this.bw - 1, Math.floor((c - x0) / md));
      const by0 = Math.floor((b - y0) / md), by1 = Math.min(this.bh - 1, Math.floor((d - y0) / md));
      for (let by = by0; by <= by1; by++) for (let bx = bx0; bx <= bx1; bx++) this.buckets[by * this.bw + bx].push(i);
    });
  }

  cellAt(x, y) {
    const bx = Math.floor((x - this.x0) / this.bs), by = Math.floor((y - this.y0) / this.bs);
    if (bx < 0 || by < 0 || bx >= this.bw || by >= this.bh) return -1;
    for (const i of this.buckets[by * this.bw + bx]) {
      const p = this.poly[i];
      let inside = false;
      for (let a = 0, b = p.length - 2; a < p.length; b = a, a += 2) {
        if ((p[a + 1] > y) !== (p[b + 1] > y) && x < ((p[b] - p[a]) * (y - p[a + 1])) / (p[b + 1] - p[a + 1]) + p[a]) inside = !inside;
      }
      if (inside) return i;
    }
    return -1;
  }

  // Neighbour of c in heading index d, or -1.
  moveDir(c, d) {
    const a = this.dirs[d], l = this.nbrs[c], an = this.nang[c];
    let best = -1, bd = this.tol;
    for (let i = 0; i < l.length; i++) { const df = angDiff(an[i], a); if (df <= bd) { bd = df; best = l[i]; } }
    return best;
  }

  // edgeNbrs[c][i] = cell across polygon edge i (from vertex i to i+1), or -1 at the border.
  get edgeNbrs() {
    if (this._en) return this._en;
    return (this._en = this.poly.map((p, c) => {
      const k = p.length / 2, out = [];
      for (let i = 0; i < k; i++) {
        const j = (i + 1) % k, mx = (p[2 * i] + p[2 * j]) / 2, my = (p[2 * i + 1] + p[2 * j + 1]) / 2;
        const n = this.cellAt(mx + (mx - this.cx[c]) * 0.15, my + (my - this.cy[c]) * 0.15);
        out.push(n === c ? -1 : n);
      }
      return out;
    }));
  }

  // Steps from each cell to the board border (used by Ridge Seeker).
  get edgeDist() {
    if (this._edge) return this._edge;
    const d = new Int32Array(this.n).fill(-1), q = new Int32Array(this.n);
    let qt = 0;
    for (let i = 0; i < this.n; i++) if (this.nbrs[i].length < this.maxN) { d[i] = 0; q[qt++] = i; }
    for (let h = 0; h < qt; h++) for (const m of this.nbrs[q[h]]) if (d[m] < 0) { d[m] = d[q[h]] + 1; q[qt++] = m; }
    return (this._edge = d);
  }

  // Cell visiting orders for the scanning algorithms: {list, pos}.
  order(kind) {
    if (this._orders[kind]) return this._orders[kind];
    let list;
    if (kind === 'morton') {
      let qx = Infinity, qy = Infinity;
      for (let i = 0; i < this.n; i++) for (const j of this.nbrs[i]) {
        const dx = Math.abs(this.cx[j] - this.cx[i]), dy = Math.abs(this.cy[j] - this.cy[i]);
        if (dx > 1e-6) qx = Math.min(qx, dx);
        if (dy > 1e-6) qy = Math.min(qy, dy);
      }
      const part = (v) => { v &= 0xffff; v = (v | (v << 8)) & 0x00ff00ff; v = (v | (v << 4)) & 0x0f0f0f0f; v = (v | (v << 2)) & 0x33333333; return (v | (v << 1)) & 0x55555555; };
      const code = new Float64Array(this.n);
      for (let i = 0; i < this.n; i++) {
        const ix = Math.round((this.cx[i] - this.x0) / qx), iy = Math.round((this.cy[i] - this.y0) / qy);
        code[i] = (part(ix) | (part(iy) << 1)) >>> 0;
      }
      list = Int32Array.from({ length: this.n }, (_, i) => i).sort((a, b) => code[a] - code[b]);
    } else {
      let bits = 0;
      while ((1 << bits) < this.n) bits++;
      const out = [];
      for (let i = 0; i < (1 << bits); i++) {
        let r = 0;
        for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
        if (r < this.n) out.push(r);
      }
      list = Int32Array.from(out);
    }
    const pos = new Int32Array(this.n);
    list.forEach((c, k) => { pos[c] = k; });
    return (this._orders[kind] = { list, pos });
  }
}
