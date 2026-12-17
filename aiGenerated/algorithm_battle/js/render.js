'use strict';

// Tiles are painted once into an off-screen "layer" canvas (only new claims are added each frame);
// every frame that layer is drawn rotated and scaled, with glows and highlights on top.
class Renderer {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.layer = document.createElement('canvas');
    this.lctx = this.layer.getContext('2d');
    this.rot = 0;
    this.zoom = 1; this.panX = 0; this.panY = 0; // zoom on top of the fit-to-view scale; pan in CSS px
    this.W = 1; this.H = 1; this.dpr = 1;
    this.full = true; this.drawnFrame = -1; this.drawnLog = 0;
    this.paths = new Map();
    this.shakeUntil = 0; this.shakeMag = 0;
  }

  shake(px, ms) { // a weaker shake never cuts a stronger one short
    const now = performance.now(), cur = now < this.shakeUntil ? this.shakeMag * (this.shakeUntil - now) / this.shakeDur : 0;
    if (cur > px) return;
    this.shakeMag = px; this.shakeDur = ms; this.shakeUntil = now + ms;
  }
  // How long a laser takes to cut from its start to its end: longer beams burn longer.
  static laserMs(z, sp) { return Math.max(500, Math.min(1800, (Math.hypot(z.x1 - z.x0, z.y1 - z.y0) / sp) * 35)); }

  setGrid(g) {
    this.g = g;
    this.bw = g.x1 - g.x0; this.bh = g.y1 - g.y0;
    this.mx = (g.x0 + g.x1) / 2; this.my = (g.y0 + g.y1) / 2;
    this.resize();
  }

  resize() {
    const r = this.cv.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.W = Math.max(1, r.width); this.H = Math.max(1, r.height);
    this.cv.width = Math.round(this.W * this.dpr); this.cv.height = Math.round(this.H * this.dpr);
    if (!this.g) return;
    // Paint the layer sharper than fit-to-view so zooming in stays crisp (capped to keep redraws fast).
    const fit = Math.min(this.W / this.bw, this.H / this.bh) * this.dpr, big = Math.max(this.bw, this.bh);
    this.ls = Math.max(1, Math.min(Math.max(fit, 3072 / big), 4096 / big, fit * Renderer.ZOOM_MAX));
    this.layer.width = Math.ceil(this.bw * this.ls); this.layer.height = Math.ceil(this.bh * this.ls);
    this.invalidate();
  }

  invalidate() { this.full = true; this.paths.clear(); }

  // CSS pixels per board unit: fit-to-view (shrinks while rotated so nothing clips) times zoom.
  fitScale() {
    const c = Math.abs(Math.cos(this.rot)), s = Math.abs(Math.sin(this.rot));
    return 0.94 * Math.min(this.W / (this.bw * c + this.bh * s), this.H / (this.bw * s + this.bh * c));
  }
  scale() { return this.fitScale() * this.zoom; }

  // Zoom so the board point under screen point (px, py) stays put.
  zoomAt(px, py, z) {
    z = Math.max(1, Math.min(Renderer.ZOOM_MAX, z));
    const f = z / this.zoom, ox = px - this.W / 2, oy = py - this.H / 2;
    this.panX = ox - (ox - this.panX) * f;
    this.panY = oy - (oy - this.panY) * f;
    this.zoom = z;
    if (z === 1) { this.panX = 0; this.panY = 0; } // fully zoomed out = centred again
  }

  _poly(ctx, c, k, ox, oy, shrink) {
    const p = this.g.poly[c], cx = this.g.cx[c], cy = this.g.cy[c];
    ctx.moveTo((cx + (p[0] - cx) * shrink - ox) * k, (cy + (p[1] - cy) * shrink - oy) * k);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo((cx + (p[i] - cx) * shrink - ox) * k, (cy + (p[i + 1] - cy) * shrink - oy) * k);
    ctx.closePath();
  }

  // Bring the layer up to frame vf. colorOf(unitId) gives a tile's colour at that frame.
  syncLayer(engine, vf, colorOf) {
    const L = this.lctx, k = this.ls, g = this.g, ox = g.x0, oy = g.y0;
    const shrink = g.spacing * k > 6 ? 0.9 : 1;
    const end = engine.frameEnd[vf];
    if (!this.full && vf >= this.drawnFrame && this.drawnLog <= end) {
      // Batched: one wipe and one fill per colour, however many tiles changed (a wall changes thousands at once).
      const last = new Map();
      for (let i = this.drawnLog; i < end; i++) last.set(engine.logCell[i], engine.logUnit[i]);
      const wipe = [], groups = new Map();
      for (const [c, v] of last) {
        if (v < 0) wipe.push(c); // destroyed or walled: clear the old colour's anti-aliased edge first
        const col = v === WALL_LOG ? WALL_COLOR : v < 0 ? EMPTY_COLOR : colorOf(v);
        let a = groups.get(col);
        if (!a) groups.set(col, (a = []));
        a.push(c);
      }
      if (wipe.length) {
        L.save(); L.globalCompositeOperation = 'destination-out';
        L.beginPath(); for (const c of wipe) this._poly(L, c, k, ox, oy, 1); L.fill(); L.restore();
      }
      for (const [col, cells] of groups) {
        L.beginPath(); for (const c of cells) this._poly(L, c, k, ox, oy, shrink);
        L.fillStyle = col; L.fill();
      }
    } else {
      const own = engine.ownerAt(vf), groups = new Map();
      for (let c = 0; c < g.n; c++) {
        const col = own[c] === WALL ? WALL_COLOR : own[c] < 0 ? EMPTY_COLOR : colorOf(own[c]);
        let a = groups.get(col);
        if (!a) groups.set(col, (a = []));
        a.push(c);
      }
      L.clearRect(0, 0, this.layer.width, this.layer.height);
      for (const [col, cells] of groups) {
        L.beginPath();
        for (const c of cells) this._poly(L, c, k, ox, oy, shrink);
        L.fillStyle = col; L.fill();
      }
      this.full = false;
    }
    this.drawnFrame = vf; this.drawnLog = end;
  }

  _teamPath(key, owner, tu, t) {
    let p = this.paths.get(key);
    if (p) return p;
    p = new Path2D();
    for (let c = 0; c < owner.length; c++) if (owner[c] >= 0 && tu[owner[c]] === t) this._poly(p, c, 1, 0, 0, 1);
    if (this.paths.size > 24) this.paths.clear();
    this.paths.set(key, p);
    return p;
  }

  // st: { owner, tu (unit -> team), color(team), recent [{c, t, age}], glow, highlight, winners, key, time }
  render(st) {
    const c = this.ctx, d = this.dpr, k = this.scale(), g = this.g;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.cv.width, this.cv.height);
    if (!g) return;
    c.setTransform(d, 0, 0, d, 0, 0);
    if (st.time < this.shakeUntil) { // shake after an explosion, dying down
      const m = this.shakeMag * (this.shakeUntil - st.time) / this.shakeDur;
      c.translate((Math.random() * 2 - 1) * m, (Math.random() * 2 - 1) * m);
    }
    c.translate(this.W / 2 + this.panX, this.H / 2 + this.panY);
    c.rotate(this.rot);
    c.scale(k, k);
    c.translate(-this.mx, -this.my);
    // Zoomed past the layer's resolution: draw just the on-screen tiles as shapes so they stay sharp.
    const vector = k * d > this.ls * 1.25;
    if (vector) this._drawVisible(c, st, k);
    else c.drawImage(this.layer, g.x0, g.y0, this.layer.width / this.ls, this.layer.height / this.ls);

    // Newest tiles grow in: cover the full tile with empty, then draw it at its current size.
    const grow = st.grow;
    if (grow) {
      const s0 = g.spacing * (vector ? k : this.ls) > 6 ? 0.9 : 1, s = Math.max(0.02, s0 * grow.p);
      c.fillStyle = EMPTY_COLOR;
      c.beginPath(); for (const i of grow.cells) this._poly(c, i, 1, 0, 0, Math.min(1, s0 + 0.015)); c.fill();
      for (const i of grow.cells) { c.fillStyle = st.color(st.tu[st.owner[i]]); c.beginPath(); this._poly(c, i, 1, 0, 0, s); c.fill(); }
    }

    // The newest 10 tiles of each team glow, newest brightest.
    // A team that stops claiming fades its glow out (st.glow: team -> 0..1).
    c.save();
    c.shadowBlur = 10 * d;
    for (const r of st.recent) {
      const col = st.color(r.t), lvl = st.glow.get(r.t) || 0;
      if (lvl <= 0) continue;
      c.globalAlpha = (1 - r.age / 11) * lvl;
      c.fillStyle = lighten(col, 0.6);
      c.shadowColor = col;
      c.beginPath(); this._poly(c, r.c, 1, 0, 0, grow && grow.cells.has(r.c) ? Math.max(0.02, grow.p) : 1); c.fill();
    }
    c.restore();

    if (st.winners.length) {
      const pulse = 0.25 + 0.2 * Math.sin(st.time / 300);
      c.save();
      c.shadowBlur = 18 * d;
      for (const t of st.winners) {
        c.globalAlpha = pulse;
        c.fillStyle = lighten(st.color(t), 0.7);
        c.shadowColor = st.color(t);
        c.fill(this._teamPath(st.key + ':' + t, st.owner, st.tu, t));
      }
      c.restore();
    }

    if (st.fx) this._fx(c, st.fx, k, st.time, st);

    // Hover: outline the team's region (no dimming).
    if (st.highlight >= 0) {
      const p = this._outline(st.key + ':o' + st.highlight, st.owner, st.tu, st.highlight);
      c.save();
      c.lineJoin = 'round';
      c.shadowBlur = 8 * d; c.shadowColor = st.color(st.highlight);
      c.strokeStyle = '#ffffff';
      c.lineWidth = 2 / k;
      c.stroke(p);
      c.restore();
    }
  }

  // Path of the edges where team t's tiles meet anything that isn't team t.
  _outline(key, owner, tu, t) {
    let p = this.paths.get(key);
    if (p) return p;
    p = new Path2D();
    const g = this.g, en = g.edgeNbrs;
    for (let c = 0; c < owner.length; c++) {
      if (owner[c] < 0 || tu[owner[c]] !== t) continue;
      const poly = g.poly[c], k = poly.length / 2;
      for (let i = 0; i < k; i++) {
        const n = en[c][i];
        if (n >= 0 && owner[n] >= 0 && tu[owner[n]] === t) continue;
        const j = (i + 1) % k;
        p.moveTo(poly[2 * i], poly[2 * i + 1]); p.lineTo(poly[2 * j], poly[2 * j + 1]);
      }
    }
    if (this.paths.size > 24) this.paths.clear();
    this.paths.set(key, p);
    return p;
  }

  // Weapons: armed bombs, explosions, laser beams and aiming previews (all in board coordinates).
  _fx(c, fx, k, now, st) {
    const g = this.g, d = this.dpr, sp = g.spacing;
    c.save();
    for (const b of fx.bombs) {
      const x = g.cx[b.cell], y = g.cy[b.cell], R = b.r * sp, rr = Math.max(sp * 0.6, 7 / k);
      c.setLineDash([4 / k, 4 / k]); c.lineWidth = 1 / k; c.strokeStyle = 'rgba(224,108,108,0.7)';
      c.beginPath(); c.arc(x, y, R, 0, TAU); c.stroke(); c.setLineDash([]);
      const blink = b.left <= 3 && Math.floor(now / (b.left <= 1 ? 70 : 150)) % 2 === 0; // flashes faster near zero
      c.shadowBlur = blink ? 16 * d : 6 * d; c.shadowColor = '#e06c6c';
      c.fillStyle = blink ? '#ffffff' : '#e06c6c';
      c.beginPath(); c.arc(x, y, rr, 0, TAU); c.fill();
      c.shadowBlur = 0;
      c.fillStyle = blink ? '#e06c6c' : '#ffffff';
      c.font = `600 ${rr * 1.1}px -apple-system, "Segoe UI", sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(String(b.left), x, y + rr * 0.05);
    }
    for (const b of fx.blasts) {
      const t = now - b.t0, x = g.cx[b.cell], y = g.cy[b.cell], R = Math.max(b.r * sp, sp);
      if (t < 350) { // white-hot flash
        const gr = c.createRadialGradient(x, y, 0, x, y, R * 1.15);
        gr.addColorStop(0, `rgba(255,255,255,${1 - t / 350})`);
        gr.addColorStop(0.45, `rgba(255,211,77,${0.85 * (1 - t / 350)})`);
        gr.addColorStop(1, 'rgba(224,108,108,0)');
        c.fillStyle = gr; c.beginPath(); c.arc(x, y, R * 1.15, 0, TAU); c.fill();
      }
      const p = t / 700;
      if (p < 1) { // shockwave ring
        c.shadowBlur = 12 * d; c.shadowColor = '#ffd34d';
        c.strokeStyle = `rgba(255,220,150,${1 - p})`; c.lineWidth = (6 / k) * (1 - p) + 0.5 / k;
        c.beginPath(); c.arc(x, y, R * (0.3 + 1.2 * p), 0, TAU); c.stroke();
        c.shadowBlur = 0;
      }
    }
    // Lasers: a square-ended beam grows from the start and burns tiles as its head reaches them.
    // The engine already emptied them; until the head arrives they are drawn in their old colour.
    const shrink = sp * k > 6 ? 0.9 : 1;
    for (const z of fx.zaps) {
      const t = now - z.t0, p = Math.min(1, t / z.dur), dx = z.x1 - z.x0, dy = z.y1 - z.y0, L = Math.hypot(dx, dy) || 1e-9;
      const W = z.w * sp, a = t < z.dur ? 1 : Math.max(0, 1 - (t - z.dur) / 600), fl = a * (0.8 + 0.2 * Math.sin(t / 16));
      // Batched by colour / burn stage so a big beam is a handful of fills, not one per tile.
      const doomed = new Map(), burn = [[], [], [], []];
      for (const [cell, o, tc] of z.hit) {
        if (st.owner[cell] !== -1) continue; // someone already re-took it
        if (tc > p) { // not reached yet
          const col = st.color(st.tu[o]);
          if (!doomed.has(col)) doomed.set(col, []);
          doomed.get(col).push(cell);
          continue;
        }
        const burnt = (p - tc) * z.dur; // ms since the head passed
        if (burnt < 260) burn[Math.floor(burnt / 65)].push(cell);
      }
      for (const [col, cells] of doomed) { c.fillStyle = col; c.beginPath(); for (const i of cells) this._poly(c, i, 1, 0, 0, shrink); c.fill(); }
      c.shadowBlur = 14 * d; c.shadowColor = '#ff9b3d';
      burn.forEach((cells, b) => {
        if (!cells.length) return;
        c.globalAlpha = 1 - b / 4; c.fillStyle = b === 0 ? '#ffffff' : '#ffb35a';
        c.beginPath(); for (const i of cells) this._poly(c, i, 1, 0, 0, shrink); c.fill();
      });
      c.globalAlpha = 1; c.shadowBlur = 0;
      if (a <= 0) continue;
      c.save();
      c.translate(z.x0, z.y0); c.rotate(Math.atan2(dy, dx));
      const h = L * p;
      c.shadowBlur = 24 * d; c.shadowColor = '#5ac8ff';
      c.fillStyle = `rgba(90,200,255,${0.5 * fl})`; c.fillRect(0, -W / 2, h, W);
      c.fillStyle = `rgba(190,235,255,${0.7 * fl})`; c.fillRect(0, -W * 0.3, h, W * 0.6);
      c.fillStyle = `rgba(255,255,255,${fl})`; c.fillRect(0, -Math.max(W * 0.12, 0.8 / k), h, Math.max(W * 0.24, 1.6 / k));
      if (t < z.dur) { // cutting head: a white-hot square with sparks
        c.shadowColor = '#ffffff'; c.shadowBlur = 30 * d;
        c.fillStyle = '#ffffff'; c.fillRect(h - W * 0.25, -W * 0.6, W * 0.5, W * 1.2);
        c.shadowBlur = 0; c.strokeStyle = 'rgba(255,200,120,0.9)'; c.lineWidth = 1.2 / k;
        c.beginPath();
        for (let i = 0; i < 6; i++) {
          const ang = Math.PI * (Math.random() - 0.5) * 1.6 + Math.PI, r = W * (0.6 + Math.random() * 1.4);
          c.moveTo(h, (Math.random() - 0.5) * W); c.lineTo(h + Math.cos(ang) * r, Math.sin(ang) * r);
        }
        c.stroke();
      }
      c.restore();
    }
    // Frozen teams: an icy sheet over their tiles that shimmers.
    for (const [t] of fx.frozen) {
      const path = this._teamPath(st.key + ':' + t, st.owner, st.tu, t), sh = 0.38 + 0.08 * Math.sin(now / 260 + t);
      c.fillStyle = `rgba(185,230,255,${sh})`; c.fill(path);
      c.strokeStyle = 'rgba(235,250,255,0.75)'; c.lineWidth = 1 / k; c.stroke(path);
    }
    // Walls rise along the line from where the drag started, with a puff of dust per tile.
    for (const z of fx.walls) {
      const p = Math.min(1, (now - z.t0) / z.dur), hidden = [], puff = [[], [], [], []];
      for (const [cell, , tc] of z.hit) {
        if (st.owner[cell] !== WALL) continue;
        if (tc > p) { hidden.push(cell); continue; }
        const q = ((p - tc) * z.dur) / 300;
        if (q < 1) puff[Math.floor(q * 4)].push(cell);
      }
      if (hidden.length) { c.fillStyle = EMPTY_COLOR; c.beginPath(); for (const i of hidden) this._poly(c, i, 1, 0, 0, 1); c.fill(); }
      c.fillStyle = '#e6ebf5';
      puff.forEach((cells, b) => {
        if (!cells.length) return;
        c.globalAlpha = 1 - b / 4;
        c.beginPath(); for (const i of cells) this._poly(c, i, 1, 0, 0, 1 + 0.12 * b); c.fill();
      });
      c.globalAlpha = 1;
    }
    // Lightning: strands crawl outward over 260 ms (arcs are stored in growth order), then flicker away.
    for (const z of fx.bolts) {
      const t = now - z.t0, shown = Math.ceil(z.arcs.length * Math.min(1, t / 260)), a = t < 260 ? 1 : Math.max(0, 1 - (t - 260) / 520);
      if (a <= 0) continue;
      const fl = a * (Math.random() < 0.15 ? 0.4 : 1);
      if (t < 120) { // white flash at the strike point
        const x = g.cx[z.cell], y = g.cy[z.cell], R = sp * 4;
        const gr = c.createRadialGradient(x, y, 0, x, y, R);
        gr.addColorStop(0, `rgba(255,255,255,${0.9 * (1 - t / 120)})`); gr.addColorStop(1, 'rgba(180,140,255,0)');
        c.fillStyle = gr; c.beginPath(); c.arc(x, y, R, 0, TAU); c.fill();
      }
      c.lineJoin = 'round'; c.shadowBlur = 16 * d; c.shadowColor = '#b48cff';
      for (const [w, col] of [[3 / k, `rgba(180,140,255,${0.8 * fl})`], [1.2 / k, `rgba(255,255,255,${fl})`]]) {
        c.lineWidth = w; c.strokeStyle = col; c.beginPath();
        for (let i = 0; i < shown; i++) {
          const [f, to] = z.arcs[i], x0 = g.cx[f], y0 = g.cy[f], x1 = g.cx[to], y1 = g.cy[to];
          const j = (Math.random() - 0.5) * sp * 0.7; // jagged: kink the middle sideways
          c.moveTo(x0, y0); c.lineTo((x0 + x1) / 2 + j * (y0 - y1) / sp, (y0 + y1) / 2 + j * (x1 - x0) / sp); c.lineTo(x1, y1);
        }
        c.stroke();
      }
      c.shadowBlur = 0;
    }
    // Freeze cast: an icy ring bursts out from the clicked tile.
    for (const z of fx.frosts) {
      const p = (now - z.t0) / 900, x = g.cx[z.cell], y = g.cy[z.cell];
      c.shadowBlur = 14 * d; c.shadowColor = '#9ad9ff';
      c.strokeStyle = `rgba(200,240,255,${1 - p})`; c.lineWidth = (5 / k) * (1 - p) + 0.5 / k;
      c.beginPath(); c.arc(x, y, sp * (1 + 7 * p), 0, TAU); c.stroke();
      c.fillStyle = `rgba(220,245,255,${1 - p})`; c.font = `${sp * 2.2}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('❄', x, y - sp * 3 * p);
      c.shadowBlur = 0;
    }
    const pv = fx.preview;
    if (pv && pv.type === 'bomb') {
      c.setLineDash([4 / k, 4 / k]); c.lineWidth = 1.5 / k; c.strokeStyle = 'rgba(224,108,108,0.9)';
      c.fillStyle = 'rgba(224,108,108,0.12)';
      c.beginPath(); c.arc(pv.x, pv.y, pv.r * sp, 0, TAU); c.fill(); c.stroke();
    } else if (pv && (pv.type === 'laser' || pv.type === 'wall')) {
      const rgb = pv.type === 'wall' ? '190,198,215' : '90,200,255';
      c.lineCap = 'butt'; c.strokeStyle = `rgba(${rgb},0.25)`; c.lineWidth = pv.w * sp;
      c.beginPath(); c.moveTo(pv.x0, pv.y0); c.lineTo(pv.x1, pv.y1); c.stroke();
      c.setLineDash([4 / k, 4 / k]); c.lineWidth = 1.5 / k; c.strokeStyle = `rgba(${rgb},0.9)`;
      c.beginPath(); c.moveTo(pv.x0, pv.y0); c.lineTo(pv.x1, pv.y1); c.stroke();
    }
    c.restore();
  }

  _drawVisible(c, st, k) {
    const g = this.g, m = g.spacing * 1.5, shrink = g.spacing * k > 6 ? 0.9 : 1;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [px, py] of [[0, 0], [this.W, 0], [0, this.H], [this.W, this.H]]) {
      const [x, y] = this.toBoard(px, py);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const groups = new Map();
    for (let i = 0; i < g.n; i++) {
      if (g.cx[i] < x0 - m || g.cx[i] > x1 + m || g.cy[i] < y0 - m || g.cy[i] > y1 + m) continue;
      const o = st.owner[i], col = o === WALL ? WALL_COLOR : o < 0 ? EMPTY_COLOR : st.color(st.tu[o]);
      let a = groups.get(col);
      if (!a) groups.set(col, (a = []));
      a.push(i);
    }
    for (const [col, cells] of groups) {
      c.beginPath();
      for (const i of cells) this._poly(c, i, 1, 0, 0, shrink);
      c.fillStyle = col; c.fill();
    }
  }

  // Screen (CSS px relative to canvas) -> board coordinates.
  toBoard(px, py) {
    const k = this.scale(), x = (px - this.W / 2 - this.panX) / k, y = (py - this.H / 2 - this.panY) / k;
    const cs = Math.cos(-this.rot), sn = Math.sin(-this.rot);
    return [x * cs - y * sn + this.mx, x * sn + y * cs + this.my];
  }
  cellAt(px, py) { return this.g ? this.g.cellAt(...this.toBoard(px, py)) : -1; }
}
Renderer.ZOOM_MAX = 20;
