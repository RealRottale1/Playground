'use strict';
// Pixel storage, compositing, painting primitives and undo history. No DOM in this file.
//
// A layer is a sparse Map of 128x128 tiles. A missing tile is transparent. Tiles are
// copy-on-write: history snapshots share every tile that did not change, and areas of one
// colour share one tile, so a 16384x16384 canvas only costs memory where it has detail.
// Pixels are uint32 0xAABBGGRR, which is ImageData's byte order; 0 is transparent.

const TILE = 128, SHIFT = 7, MASK = TILE - 1, AREA = TILE * TILE;
const MAX_DIM = 16384, COLS = MAX_DIM / TILE;
const MAX_UNDO = 60;
const FULL = new Uint8Array(AREA).fill(1); // shared "every pixel" mask, never written

const tileKey = (tx, ty) => ty * COLS + tx;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------- colour ----------
const rgba = (r, g, b, a) => (a ? ((a << 24) | (b << 16) | (g << 8) | r) >>> 0 : 0);

function over(s, d) {
  const sa = s >>> 24, da = d >>> 24;
  if (sa === 255 || !da) return s;
  if (!sa) return d;
  const k = da * (255 - sa) / 255, a = sa + k;
  const ch = (sh) => Math.round((((s >>> sh) & 255) * sa + ((d >>> sh) & 255) * k) / a);
  return rgba(ch(0), ch(8), ch(16), Math.round(a));
}

function fade(c, f) {
  return rgba(c & 255, (c >>> 8) & 255, (c >>> 16) & 255, Math.round((c >>> 24) * f));
}

// Mix weighted by alpha, so fading to transparent never passes through black.
function mix(a, b, t) {
  const wa = (a >>> 24) * (1 - t), wb = (b >>> 24) * t, w = wa + wb;
  if (!w) return 0;
  const ch = (sh) => Math.round((((a >>> sh) & 255) * wa + ((b >>> sh) & 255) * wb) / w);
  return rgba(ch(0), ch(8), ch(16), Math.round(w));
}

// ---------- tiles ----------
const solids = new Map();
function solidTile(c) {
  let t = solids.get(c);
  if (!t) { t = new Uint32Array(AREA).fill(c); t.solid = c; solids.set(c, t); }
  return t;
}
// The single colour of a tile, or undefined if it has (or may have) detail.
const uniform = (t) => (t ? t.solid : 0);
function setSolid(tiles, k, c) { if (c) tiles.set(k, solidTile(c)); else tiles.delete(k); }

// Store a tile, collapsing it if it is one flat colour.
function putTile(tiles, k, t) {
  if (t.solid === undefined && t.every((v) => v === t[0])) setSolid(tiles, k, t[0]);
  else tiles.set(k, t);
}

function getPx(tiles, x, y) {
  const t = tiles.get(tileKey(x >> SHIFT, y >> SHIFT));
  return t ? t[((y & MASK) << SHIFT) | (x & MASK)] : 0;
}

// Calls cb(key, x0, y0, x1, y1) for the part of each tile inside the inclusive rect and canvas.
function eachTile(x0, y0, x1, y1, w, h, cb) {
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(w - 1, x1); y1 = Math.min(h - 1, y1);
  if (x0 > x1 || y0 > y1) return;
  for (let ty = y0 >> SHIFT; ty <= y1 >> SHIFT; ty++) {
    for (let tx = x0 >> SHIFT; tx <= x1 >> SHIFT; tx++) {
      cb(tileKey(tx, ty), Math.max(x0, tx * TILE), Math.max(y0, ty * TILE),
        Math.min(x1, tx * TILE + MASK), Math.min(y1, ty * TILE + MASK));
    }
  }
}
const isWhole = (x0, y0, x1, y1) => x1 - x0 === MASK && y1 - y0 === MASK;

// ---------- document + history ----------
let nextId = 1;
const newLayer = (name, tiles = new Map()) => ({ id: nextId++, name, visible: true, opacity: 1, tiles });

// layers run bottom to top. Layer and selection objects are replaced, never mutated, once committed.
const doc = { w: 32, h: 32, layers: [], active: [], sel: null };
const undoStack = [], redoStack = [];
let tx = null;
let dirty = null;           // [x0,y0,x1,y1] of pixels changed since the view last looked
let onCommit = () => {};

function markDirty(x0, y0, x1, y1) {
  dirty = dirty
    ? [Math.min(dirty[0], x0), Math.min(dirty[1], y0), Math.max(dirty[2], x1), Math.max(dirty[3], y1)]
    : [x0, y0, x1, y1];
}
const markAll = () => markDirty(0, 0, MAX_DIM, MAX_DIM);

const layerById = (id) => doc.layers.find((l) => l.id === id);
function patchLayer(id, patch) {
  doc.layers = doc.layers.map((l) => (l.id === id ? { ...l, ...patch } : l));
}
const snapshot = () => ({ ...doc });
function restore(s) { Object.assign(doc, s); markAll(); }

function begin() { tx = { before: snapshot(), edited: new Set(), owned: new WeakSet() }; }
function cancel() { if (tx) { restore(tx.before); tx = null; } }

// Give a layer its own tile map for this transaction and return the layer.
function edit(id) {
  if (!tx.edited.has(id)) {
    patchLayer(id, { tiles: new Map(layerById(id).tiles) });
    tx.edited.add(id);
  }
  return layerById(id);
}
function writable(layer, k) {
  const t = layer.tiles.get(k);
  if (t && tx.owned.has(t)) return t;
  const n = t ? t.slice() : new Uint32Array(AREA);
  tx.owned.add(n);
  layer.tiles.set(k, n);
  return n;
}

// Finish the transaction. Returns false, leaving history alone, if no pixel changed (unless forced).
function commit(force = false) {
  let changed = force;
  for (const id of tx.edited) {
    const l = layerById(id), old = tx.before.layers.find((b) => b.id === id);
    const was = old ? old.tiles : new Map();
    if (!l) continue;
    for (const [k, t] of [...l.tiles]) {
      const o = was.get(k);
      if (t === o) continue;
      if (o && t.every((v, i) => v === o[i])) { l.tiles.set(k, o); continue; }
      putTile(l.tiles, k, t);
      if (l.tiles.get(k) !== o) changed = true; // both missing means it was painted with nothing
    }
    for (const k of was.keys()) if (!l.tiles.has(k)) { changed = true; break; }
  }
  if (!changed) { cancel(); return false; }
  undoStack.push(tx.before);
  if (undoStack.length > MAX_UNDO) undoStack.shift();
  redoStack.length = 0;
  tx = null;
  onCommit();
  return true;
}
function step(from, to) {
  if (tx || !from.length) return false;
  to.push(snapshot());
  restore(from.pop());
  onCommit();
  return true;
}
const undo = () => step(undoStack, redoStack);
const redo = () => step(redoStack, undoStack);

// ---------- compositing ----------
// Samples the visible stack at every (xs[i], ys[j]); xs and ys must be ascending.
function composite(layers, xs, ys, out = new Uint32Array(xs.length * ys.length)) {
  const runs = (a) => {
    const r = [];
    for (let i = 0; i < a.length;) {
      const t = a[i] >> SHIFT, s = i;
      while (i < a.length && a[i] >> SHIFT === t) i++;
      r.push([t, s, i]);
    }
    return r;
  };
  const rx = runs(xs), ry = runs(ys), n = xs.length;
  for (const l of layers) {
    if (!l.visible || !l.opacity) continue;
    for (const [ty, j0, j1] of ry) for (const [tx_, i0, i1] of rx) {
      const t = l.tiles.get(tileKey(tx_, ty));
      if (!t) continue;
      for (let j = j0; j < j1; j++) {
        const row = (ys[j] & MASK) << SHIFT;
        for (let i = i0, o = j * n + i0; i < i1; i++, o++) {
          let s = t[row | (xs[i] & MASK)];
          if (!s) continue;
          if (l.opacity < 1) s = fade(s, l.opacity);
          out[o] = s >>> 24 === 255 || !out[o] ? s : over(s, out[o]);
        }
      }
    }
  }
  return out;
}
const range = (from, count, by = 1) => Int32Array.from({ length: count }, (_, i) => from + i * by);

// Flatten layers (bottom to top) into one tile map; the upper layer wins.
function mergeTiles(layers) {
  const out = new Map(), keys = new Set(layers.flatMap((l) => [...l.tiles.keys()]));
  for (const k of keys) {
    const parts = layers.filter((l) => l.tiles.has(k) && l.opacity);
    if (!parts.length) continue;
    if (parts.every((l) => uniform(l.tiles.get(k)) !== undefined)) {
      setSolid(out, k, parts.reduce((d, l) => over(fade(uniform(l.tiles.get(k)), l.opacity), d), 0));
      continue;
    }
    const n = new Uint32Array(AREA);
    for (const l of parts) {
      const t = l.tiles.get(k);
      for (let i = 0; i < AREA; i++) if (t[i]) n[i] = over(fade(t[i], l.opacity), n[i]);
    }
    putTile(out, k, n);
  }
  return out;
}

// ---------- strokes: every pixel is painted at most once per stroke ----------
// st = { ids, color (null erases), mirrors: [[flipX, flipY]...], mask, box }
function newStroke(ids, color, mirrors) {
  begin();
  ids.forEach(edit);
  return { ids, color, mirrors, mask: new Map(), box: null };
}
// Put the canvas back to how it was before the stroke, for tools that redraw as you drag.
function resetStroke(st) {
  for (const id of st.ids) {
    layerById(id).tiles = new Map(tx.before.layers.find((l) => l.id === id).tiles);
  }
  st.mask = new Map();
  if (st.box) markDirty(...st.box);
  st.box = null;
}
function strokeRect(st, x0, y0, x1, y1) {
  for (const [mx, my] of st.mirrors) {
    fillRect(st, mx ? doc.w - 1 - x1 : x0, my ? doc.h - 1 - y1 : y0,
      mx ? doc.w - 1 - x0 : x1, my ? doc.h - 1 - y0 : y1);
  }
}
function fillRect(st, x0, y0, x1, y1) {
  markDirty(x0, y0, x1, y1);
  const b = st.box;
  st.box = b ? [Math.min(b[0], x0), Math.min(b[1], y0), Math.max(b[2], x1), Math.max(b[3], y1)] : [x0, y0, x1, y1];
  const layers = st.ids.map(layerById);
  eachTile(x0, y0, x1, y1, doc.w, doc.h, (k, ax, ay, bx, by) => {
    let m = st.mask.get(k);
    if (m === FULL) return;
    if (!m && isWhole(ax, ay, bx, by)) {
      st.mask.set(k, FULL);
      for (const l of layers) paintMask(l, k, FULL, st.color);
      return;
    }
    if (!m) st.mask.set(k, m = new Uint8Array(AREA));
    const ts = layers.filter((l) => st.color !== null || l.tiles.has(k)).map((l) => writable(l, k));
    for (let y = ay; y <= by; y++) {
      for (let i = ((y & MASK) << SHIFT) | (ax & MASK), e = i + bx - ax; i <= e; i++) {
        if (m[i]) continue;
        m[i] = 1;
        for (const t of ts) t[i] = st.color === null ? 0 : over(st.color, t[i]);
      }
    }
  });
}
// Paint the masked pixels of one tile. color null erases; replace ignores what was there.
function paintMask(layer, k, m, color, replace = false) {
  const u = uniform(layer.tiles.get(k));
  const flat = color === null || replace || color >>> 24 === 255;
  if (m === FULL && (flat || u !== undefined)) {
    setSolid(layer.tiles, k, color === null ? 0 : flat ? color : over(color, u));
    return;
  }
  if (color === null && u === 0) return;
  const t = writable(layer, k);
  for (let i = 0; i < AREA; i++) if (m[i]) t[i] = color === null ? 0 : flat ? color : over(color, t[i]);
}

// Square brush of size n centred on (x, y).
function brushRect(x, y, n) { const o = (n - 1) >> 1; return [x - o, y - o, x - o + n - 1, y - o + n - 1]; }

function linePoints(x0, y0, x1, y1, cb) {
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let e = dx + dy, mx = 0, my = 0;
  for (;;) {
    cb(x0, y0, mx, my);
    if (x0 === x1 && y0 === y1) return;
    const e2 = 2 * e;
    mx = my = 0;
    if (e2 >= dy) { e += dy; x0 += sx; mx = sx; }
    if (e2 <= dx) { e += dx; y0 += sy; my = sy; }
  }
}
function strokeLine(st, x0, y0, x1, y1, n) {
  linePoints(x0, y0, x1, y1, (x, y, mx, my) => {
    const [l, t, r, b] = brushRect(x, y, n);
    if (!mx && !my) return strokeRect(st, l, t, r, b);
    // After the first stamp only the leading edges are new.
    if (mx) strokeRect(st, mx > 0 ? r : l, t, mx > 0 ? r : l, b);
    if (my) strokeRect(st, l, my > 0 ? b : t, r, my > 0 ? b : t);
  });
}

// Bounds of a dragged shape. o = where the drag started, m = the mouse.
function shapeRect(kind, o, m, center) {
  const dx = m.x - o.x, dy = m.y - o.y;
  if (kind === 'box' && !center) {
    return [Math.min(o.x, m.x), Math.min(o.y, m.y), Math.max(o.x, m.x), Math.max(o.y, m.y)];
  }
  const d = Math.max(Math.abs(dx), Math.abs(dy)); // equal sides
  let x0, y0;
  if (center) { // centred halfway between the start and the mouse
    x0 = Math.floor((o.x + m.x - d) / 2); y0 = Math.floor((o.y + m.y - d) / 2);
  } else {
    x0 = dx < 0 ? o.x - d : o.x; y0 = dy < 0 ? o.y - d : o.y;
  }
  return [x0, y0, x0 + d, y0 + d];
}
function strokeBox(st, [x0, y0, x1, y1], size, fill) {
  if (fill || size * 2 >= Math.min(x1 - x0, y1 - y0) + 1) return strokeRect(st, x0, y0, x1, y1);
  strokeRect(st, x0, y0, x1, y0 + size - 1);
  strokeRect(st, x0, y1 - size + 1, x1, y1);
  strokeRect(st, x0, y0 + size, x0 + size - 1, y1 - size);
  strokeRect(st, x1 - size + 1, y0 + size, x1, y1 - size);
}

// Left edge of each row of a circle filling [x0..x0+d-1]; the right edge mirrors it.
function circleEdges(x0, d) {
  const c = d / 2, r = d === 3 ? 1.4 : c, e = new Int32Array(d);
  for (let i = 0; i < d; i++) {
    const v = i + 0.5 - c;
    e[i] = x0 + Math.ceil(c - Math.sqrt(Math.max(0, r * r - v * v)) - 0.5);
  }
  return e;
}
function strokeCircle(st, [x0, y0, x1], size, fill) {
  const d = x1 - x0 + 1, e = circleEdges(x0, d), sum = x0 + x1;
  if (fill || size * 2 >= d) {
    for (let i = 0; i < d;) { // whole tile rows at a time, so big discs stay quick
      const n = Math.min(d - i, TILE - ((y0 + i) & MASK));
      let l = x0;
      for (let j = i; j < i + n; j++) l = Math.max(l, e[j]);
      if (l <= sum - l) strokeRect(st, l, y0 + i, sum - l, y0 + i + n - 1);
      for (let j = i; j < i + n; j++) {
        if (e[j] < l) { strokeRect(st, e[j], y0 + j, l - 1, y0 + j); strokeRect(st, sum - l + 1, y0 + j, sum - e[j], y0 + j); }
      }
      i += n;
    }
    return;
  }
  const inner = size > 1 ? circleEdges(x0 + size, d - size * 2) : null;
  for (let i = 0; i < d; i++) {
    const l = e[i], up = i ? e[i - 1] : Infinity, dn = i < d - 1 ? e[i + 1] : Infinity;
    let r = Math.max(l, Math.min(sum >> 1, Math.max(up, dn) - 1)); // pixels with nothing above or below
    if (inner) {
      const j = i - size;
      r = Math.max(r, j < 0 || j >= inner.length ? sum >> 1 : Math.min(sum >> 1, inner[j] - 1));
    }
    strokeRect(st, l, y0 + i, r, y0 + i);
    strokeRect(st, sum - r, y0 + i, sum - l, y0 + i);
  }
}

// ---------- regions: Map of tile key -> pixel mask ----------
// Adds the pixels connected to (x, y) by their sides that share its colour.
function flood(tiles, x, y, w, h, region = new Map()) {
  if (x < 0 || y < 0 || x >= w || y >= h) return region;
  const target = getPx(tiles, x, y), stack = [y * MAX_DIM + x];
  while (stack.length) {
    const p = stack.pop(), px = p % MAX_DIM, py = (p - px) / MAX_DIM;
    const tx_ = px >> SHIFT, ty = py >> SHIFT, k = tileKey(tx_, ty), t = tiles.get(k);
    let m = region.get(k);
    if (m === FULL) continue;
    const X = tx_ * TILE, Y = ty * TILE;
    if (!m && uniform(t) === target && X + TILE <= w && Y + TILE <= h) {
      region.set(k, FULL); // one flat tile: take it whole, then look along each side
      for (const [ox, oy, sx, sy] of [[-1, 0, 0, 1], [TILE, 0, 0, 1], [0, -1, 1, 0], [0, TILE, 1, 0]]) {
        const ax = X + ox, ay = Y + oy;
        if (ax < 0 || ay < 0 || ax >= w || ay >= h) continue;
        const nk = tileKey(ax >> SHIFT, ay >> SHIFT), nm = region.get(nk);
        if (nm === FULL) continue;
        const nt = tiles.get(nk), u = uniform(nt);
        if (u !== undefined && u !== target) continue;
        for (let i = 0; i < TILE; i++) {
          const qx = ax + sx * i, qy = ay + sy * i, qi = ((qy & MASK) << SHIFT) | (qx & MASK);
          if (qx >= w || qy >= h) break;
          if ((nt ? nt[qi] : 0) !== target || (nm && nm[qi])) continue;
          stack.push(qy * MAX_DIM + qx);
          if (u !== undefined) break; // flat neighbour: one way in reaches all of it
        }
      }
      continue;
    }
    const i = ((py & MASK) << SHIFT) | (px & MASK);
    if ((m && m[i]) || (t ? t[i] : 0) !== target) continue;
    if (!m) region.set(k, m = new Uint8Array(AREA));
    m[i] = 1;
    if (px > 0) stack.push(p - 1);
    if (px < w - 1) stack.push(p + 1);
    if (py > 0) stack.push(p - MAX_DIM);
    if (py < h - 1) stack.push(p + MAX_DIM);
  }
  return region;
}
// Adds every pixel of one colour, connected or not.
function everyPixel(tiles, target, w, h, region = new Map()) {
  eachTile(0, 0, w - 1, h - 1, w, h, (k, x0, y0, x1, y1) => {
    const t = tiles.get(k), u = uniform(t);
    if (region.get(k) === FULL || (u !== undefined && u !== target)) return;
    if (u === target && isWhole(x0, y0, x1, y1)) { region.set(k, FULL); return; }
    const m = region.get(k) || new Uint8Array(AREA);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = ((y & MASK) << SHIFT) | (x & MASK);
      if ((t ? t[i] : 0) === target) m[i] = 1;
    }
    region.set(k, m);
  });
  return region;
}
// Every pixel of the canvas.
function wholeRegion(w, h) {
  const region = new Map();
  eachTile(0, 0, w - 1, h - 1, w, h, (k, x0, y0, x1, y1) => {
    if (isWhole(x0, y0, x1, y1)) { region.set(k, FULL); return; }
    const m = new Uint8Array(AREA);
    for (let y = y0; y <= y1; y++) m.fill(1, ((y & MASK) << SHIFT) | (x0 & MASK), (((y & MASK) << SHIFT) | (x1 & MASK)) + 1);
    region.set(k, m);
  });
  return region;
}
const hasPx = (region, x, y) => {
  const m = region.get(tileKey(x >> SHIFT, y >> SHIFT));
  return !!m && !!m[((y & MASK) << SHIFT) | (x & MASK)];
};
function paintRegion(layer, region, color, replace) {
  for (const [k, m] of region) paintMask(layer, k, m, color, replace);
  markAll();
}
// Linear gradient across a region: `from` at a (and behind it) to `to` at b (and past it).
// `onTop` lays it over the pixels already there instead of replacing them.
function gradientRegion(layer, region, from, to, a, b, onTop = false) {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy, N = 1023;
  const lut = Uint32Array.from({ length: N + 1 }, (_, i) => mix(from, to, i / N));
  for (const [k, m] of region) {
    const X = (k % COLS) * TILE, Y = Math.floor(k / COLS) * TILE, t = writable(layer, k);
    for (let y = 0, i = 0; y < TILE; y++) for (let x = 0; x < TILE; x++, i++) {
      if (!m[i]) continue;
      const c = lut[Math.round(clamp(((X + x - a.x) * dx + (Y + y - a.y) * dy) / len, 0, 1) * N)];
      t[i] = onTop ? over(c, t[i]) : c;
    }
  }
  markAll();
}

// ---------- resize ----------
// Build tiles where new pixel (x, y) comes from (xmap[x], ymap[y]); -1 means empty. Maps ascend.
function resample(tiles, xmap, ymap) {
  const out = new Map(), nw = xmap.length, nh = ymap.length;
  const span = (map, a, b) => { // first and last real source index, and whether any are empty
    let lo = -1, hi = -1, gap = b - a < MASK;
    for (let i = a; i <= b; i++) if (map[i] < 0) gap = true; else { if (lo < 0) lo = map[i]; hi = map[i]; }
    return { lo, hi, gap };
  };
  eachTile(0, 0, nw - 1, nh - 1, nw, nh, (k, x0, y0, x1, y1) => {
    const sx = span(xmap, x0, x1), sy = span(ymap, y0, y1);
    if (sx.lo < 0 || sy.lo < 0) return;
    let any = false, same = true, u;
    for (let ty = sy.lo >> SHIFT; ty <= sy.hi >> SHIFT; ty++) for (let tx_ = sx.lo >> SHIFT; tx_ <= sx.hi >> SHIFT; tx_++) {
      const t = tiles.get(tileKey(tx_, ty)), c = uniform(t);
      if (t) any = true;
      if (u === undefined) u = c;
      if (c === undefined || c !== u) same = false;
    }
    if (!any) return;
    if (same && !sx.gap && !sy.gap) { setSolid(out, k, u); return; }
    const n = new Uint32Array(AREA);
    for (let y = y0; y <= y1; y++) {
      if (ymap[y] < 0) continue;
      for (let x = x0; x <= x1; x++) {
        if (xmap[x] >= 0) n[((y & MASK) << SHIFT) | (x & MASK)] = getPx(tiles, xmap[x], ymap[y]);
      }
    }
    putTile(out, k, n);
  });
  return out;
}
const scaleMap = (from, to) => Int32Array.from({ length: to }, (_, i) => Math.min(from - 1, Math.floor((i + 0.5) * from / to)));
const shiftMap = (from, to, off) => Int32Array.from({ length: to }, (_, i) => (i - off >= 0 && i - off < from ? i - off : -1));

// mode 'scale' stretches the art; 'crop' keeps every pixel its size. ax, ay (0, 0.5, 1) anchor a crop.
function resizeDoc(w, h, mode, ax = 0.5, ay = 0.5) {
  begin();
  const { w: ow, h: oh } = doc;
  const xm = mode === 'scale' ? scaleMap(ow, w) : shiftMap(ow, w, Math.floor((w - ow) * ax));
  const ym = mode === 'scale' ? scaleMap(oh, h) : shiftMap(oh, h, Math.floor((h - oh) * ay));
  doc.layers = doc.layers.map((l) => ({ ...l, tiles: resample(l.tiles, xm, ym) }));
  doc.sel = null; doc.w = w; doc.h = h;
  markAll();
  return commit(w !== ow || h !== oh);
}

// ---------- flat pixel blocks (selections, imports) ----------
// Copy a rect out of a layer into a flat array; mask (optional) picks pixels.
// shortcut: selections are flat arrays, move them to tiles if selecting all of a 16384 canvas is too slow.
function extract(tiles, x, y, w, h, mask) {
  const px = new Uint32Array(w * h);
  eachTile(x, y, x + w - 1, y + h - 1, doc.w, doc.h, (k, x0, y0, x1, y1) => {
    const t = tiles.get(k);
    if (!t) return;
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
      const o = (yy - y) * w + xx - x;
      if (!mask || mask[o]) px[o] = t[((yy & MASK) << SHIFT) | (xx & MASK)];
    }
  });
  return px;
}
function clearArea(layer, x, y, w, h, mask) {
  eachTile(x, y, x + w - 1, y + h - 1, doc.w, doc.h, (k, x0, y0, x1, y1) => {
    if (!layer.tiles.has(k)) return;
    const t = writable(layer, k);
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
      if (!mask || mask[(yy - y) * w + xx - x]) t[((yy & MASK) << SHIFT) | (xx & MASK)] = 0;
    }
  });
  markDirty(x, y, x + w - 1, y + h - 1);
}
// Draw a flat sw x sh block scaled into the rect (x, y, w, h).
function stamp(layer, px, sw, sh, x, y, w, h) {
  const sx = scaleMap(sw, w), sy = scaleMap(sh, h);
  eachTile(x, y, x + w - 1, y + h - 1, doc.w, doc.h, (k, x0, y0, x1, y1) => {
    let t = null;
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0, r = sy[yy - y] * sw; xx <= x1; xx++) {
      const c = px[r + sx[xx - x]];
      if (!c) continue;
      if (!t) t = writable(layer, k);
      const i = ((yy & MASK) << SHIFT) | (xx & MASK);
      t[i] = over(c, t[i]);
    }
  });
  markDirty(x, y, x + w - 1, y + h - 1);
}
function flipFlat(px, w, h, horizontal) {
  const out = new px.constructor(px.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    out[y * w + x] = horizontal ? px[y * w + w - 1 - x] : px[(h - 1 - y) * w + x];
  }
  return out;
}

// Selection mask for a freehand outline: the drawn pixels plus everything they enclose.
function lassoMask(pts, w, h) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(w - 1, x1); y1 = Math.min(h - 1, y1);
  if (x0 > x1 || y0 > y1) return null;
  const mw = x1 - x0 + 1, mh = y1 - y0 + 1, mask = new Uint8Array(mw * mh);
  const cross = Array.from({ length: mh }, () => []);
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length];
    linePoints(a.x, a.y, b.x, b.y, (x, y) => {
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) mask[(y - y0) * mw + x - x0] = 1;
    });
    const [t, u, dir] = a.y < b.y ? [a, b, 1] : [b, a, -1];
    for (let y = Math.max(y0, t.y); y < Math.min(u.y, y1 + 1); y++) {
      cross[y - y0].push([t.x + (y - t.y) * (u.x - t.x) / (u.y - t.y), dir]);
    }
  });
  cross.forEach((c, y) => {
    c.sort((p, q) => p[0] - q[0]);
    let wind = 0;
    for (let i = 0; i < c.length - 1; i++) {
      wind += c[i][1];
      if (!wind) continue;
      for (let x = Math.max(x0, Math.ceil(c[i][0])); x <= Math.min(x1, c[i + 1][0]); x++) mask[y * mw + x - x0] = 1;
    }
  });
  return { x: x0, y: y0, w: mw, h: mh, mask };
}

// Shrink an image by averaging the pixels that land in each new pixel (exact for upscaled pixel art).
function boxShrink(px, sw, sh, dw, dh) {
  const out = new Uint32Array(dw * dh);
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor(y * sh / dh), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sh / dh));
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor(x * sw / dw), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sw / dw));
      let r = 0, g = 0, b = 0, a = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
        const c = px[yy * sw + xx], ca = c >>> 24;
        r += (c & 255) * ca; g += ((c >>> 8) & 255) * ca; b += ((c >>> 16) & 255) * ca; a += ca;
      }
      if (a) out[y * dw + x] = rgba(Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round(a / ((y1 - y0) * (x1 - x0))));
    }
  }
  return out;
}
