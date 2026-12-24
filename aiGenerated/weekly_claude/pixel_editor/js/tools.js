'use strict';
// Tool behaviour: what a press, drag and release do on the canvas.

const opts = {
  tool: 'pen', size: 1, opacity: 1, hex: '#000000',
  mirrorX: false, mirrorY: false, fill: false, center: false, swapAll: false, wholeLayer: false,
};
const SELECT = { select: true, lasso: true };
const SIZED = { pen: true, eraser: true, line: true, box: true, circle: true };
const PREVIEW_TILES = 256; // blends over more tiles than this are drawn on release, not live

let notify = () => {};      // ui: show a message
let onPick = () => {};      // ui: eyedropper chose (hex, opacity)
let onUse = () => {};       // ui: the current colour was painted with
let onSelChange = () => {}; // ui: selection appeared or went away
let drag = null;            // the press in progress
let hover = null;
let clip = null;            // copied pixels

const parseHex = (hex, a) => rgba(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), Math.round(a * 255));
const color = () => parseHex(opts.hex, opts.opacity);
const mirrors = () => [[0, 0], [1, 0], [0, 1], [1, 1]].filter(([x, y]) => (!x || opts.mirrorX) && (!y || opts.mirrorY));
const mirrorPt = (p, [mx, my]) => ({ x: mx ? doc.w - 1 - p.x : p.x, y: my ? doc.h - 1 - p.y : p.y });

// Layers the next edit applies to, bottom to top. Hidden ones are left alone.
function targets() {
  const ids = doc.layers.filter((l) => doc.active.includes(l.id) && l.visible).map((l) => l.id);
  if (!ids.length) notify('The selected layer is hidden. Show it to edit it.');
  return ids;
}

// Run an edit; if memory runs out, put everything back instead of leaving it half done.
function attempt(fn) {
  try { return fn(); } catch (e) {
    cancel(); drag = null; requestRender();
    notify(e instanceof RangeError ? 'Not enough memory for that. Nothing was changed.' : 'That did not work: ' + e.message);
    if (!(e instanceof RangeError)) console.error(e);
    return undefined;
  }
}
function finish(force) { const ok = commit(force); requestRender(); return ok; }

// ---------- one-click fills ----------
function fillAt(p, erase, ids) {
  const swap = opts.tool === 'swap', c = erase ? null : color();
  begin();
  for (const id of ids) {
    const l = edit(id), region = new Map();
    for (const m of mirrors()) {
      const q = mirrorPt(p, m);
      if (hasPx(region, q.x, q.y)) continue;
      if (swap && opts.swapAll) everyPixel(l.tiles, getPx(l.tiles, q.x, q.y), doc.w, doc.h, region);
      else flood(l.tiles, q.x, q.y, doc.w, doc.h, region);
    }
    paintRegion(l, region, c, swap);
  }
  if (finish() && !erase) onUse();
}

function pickAt(p) {
  const c = composite(doc.layers, [p.x], [p.y])[0];
  if (c) onPick(toHex(c), (c >>> 24) / 255);
}

// ---------- blend ----------
function startBlend(p, ids) {
  begin();
  const jobs = [], onTop = opts.wholeLayer; // on top: fade the colour out to nothing over the whole layer
  for (const id of ids) {
    const l = edit(id);
    for (const m of mirrors()) {
      const q = mirrorPt(p, m);
      if (jobs.some((j) => j.id === id && hasPx(j.region, q.x, q.y))) continue;
      const region = onTop ? wholeRegion(doc.w, doc.h) : flood(l.tiles, q.x, q.y, doc.w, doc.h);
      const under = onTop ? 0 : getPx(l.tiles, q.x, q.y);
      jobs.push({ id, m, region, under, onTop, from: over(color(), under) });
    }
  }
  const tiles = jobs.reduce((n, j) => n + j.region.size, 0);
  return { jobs, base: new Map(ids.map((id) => [id, layerById(id).tiles])), live: tiles <= PREVIEW_TILES };
}
function drawBlend(b, from, to) {
  for (const [id, tiles] of b.base) layerById(id).tiles = new Map(tiles);
  if (from.x === to.x && from.y === to.y) return markAll();
  for (const j of b.jobs) gradientRegion(layerById(j.id), j.region, j.from, j.under, mirrorPt(from, j.m), mirrorPt(to, j.m), j.onTop);
}

// ---------- selection ----------
// doc.sel = { x, y, w, h, sw, sh, mask, float }. (x,y,w,h) is where it sits now, sw x sh its real
// size. float = { items: [{ id, px, base }] } once lifted; base is the layer without it.
function setSel(sel) { doc.sel = sel; onSelChange(); requestRender(); }
const dropSel = () => { if (doc.sel) setSel(null); };

function lift(ids) {
  const s = doc.sel;
  if (s.float) return;
  const items = ids.map((id) => {
    const l = edit(id), px = extract(l.tiles, s.x, s.y, s.w, s.h, s.mask);
    clearArea(l, s.x, s.y, s.w, s.h, s.mask);
    return { id, px, base: l.tiles };
  });
  tx.owned = new WeakSet(); // the cut tiles are now the base, so stamping must copy them
  doc.sel = { ...s, float: { items } };
}
function placeFloat(next) {
  const s = doc.sel;
  markDirty(s.x, s.y, s.x + s.w - 1, s.y + s.h - 1);
  for (const it of next.float.items) {
    const l = edit(it.id);
    l.tiles = new Map(it.base);
    stamp(l, it.px, next.sw, next.sh, next.x, next.y, next.w, next.h);
  }
  doc.sel = next;
}
// Lift the selection if needed and place it as change(sel) says, as one undo step.
function transformSel(change) {
  if (!doc.sel || drag) return;
  const ids = doc.sel.float ? [] : targets();
  if (!doc.sel.float && !ids.length) return;
  attempt(() => { begin(); lift(ids); placeFloat(change(doc.sel)); finish(true); onSelChange(); });
}
function flipSel(horizontal) {
  transformSel((s) => ({
    ...s,
    mask: s.mask && flipFlat(s.mask, s.sw, s.sh, horizontal),
    float: { items: s.float.items.map((it) => ({ ...it, px: flipFlat(it.px, s.sw, s.sh, horizontal) })) },
  }));
}
function deleteSel() {
  const s = doc.sel;
  if (!s || drag) return;
  const ids = s.float ? s.float.items.map((it) => it.id) : targets();
  if (!ids.length) return;
  attempt(() => {
    begin();
    for (const id of ids) {
      const l = edit(id);
      if (s.float) l.tiles = new Map(s.float.items.find((it) => it.id === id).base);
      else clearArea(l, s.x, s.y, s.w, s.h, s.mask);
    }
    markAll(); doc.sel = null;
    finish(true); onSelChange();
  });
}
function copySel() {
  const s = doc.sel;
  if (!s || drag) return false;
  const ids = s.float ? null : targets();
  if (ids && !ids.length) return false;
  return !!attempt(() => {
    const blocks = s.float ? s.float.items.map((it) => it.px) : ids.map((id) => extract(layerById(id).tiles, s.x, s.y, s.w, s.h, s.mask));
    clip = { x: s.x, y: s.y, w: s.w, h: s.h, sw: s.sw, sh: s.sh, mask: s.mask, blocks };
    onSelChange();
    return true;
  });
}
function pasteClip() {
  if (!clip || drag) return;
  const ids = targets();
  if (!ids.length) return;
  attempt(() => {
    // Same number of layers: paste one to one. Otherwise paste the flattened picture into each.
    let blocks = clip.blocks;
    if (blocks.length !== ids.length) {
      const flat = blocks[0].slice();
      for (const b of blocks.slice(1)) for (let i = 0; i < b.length; i++) if (b[i]) flat[i] = over(b[i], flat[i]);
      blocks = ids.map(() => flat);
    }
    if (!SELECT[opts.tool]) setTool('select');
    begin();
    const { sw, sh, w, h, mask } = clip;
    const x = clamp(clip.x, 1 - w, doc.w - 1), y = clamp(clip.y, 1 - h, doc.h - 1);
    const items = ids.map((id, i) => ({ id, px: blocks[i], base: edit(id).tiles }));
    doc.sel = { x, y, w, h, sw, sh, mask, float: { items } };
    placeFloat(doc.sel);
    finish(true); onSelChange();
  });
}
function selectAll() {
  if (drag) return;
  if (!SELECT[opts.tool]) setTool('select');
  setSel({ x: 0, y: 0, w: doc.w, h: doc.h, sw: doc.w, sh: doc.h, mask: null, float: null });
}

const HANDLES = [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5]];
const CURSORS = ['nwse', 'ns', 'nesw', 'ew', 'nwse', 'ns', 'nesw', 'ew'];
const PAD = 5; // handles sit just outside the selection so small ones can still be dragged
function handlePos([hx, hy]) {
  const s = doc.sel, z = view.zoom;
  return [view.x + s.x * z - PAD + hx * (s.w * z + 2 * PAD), view.y + s.y * z - PAD + hy * (s.h * z + 2 * PAD)];
}
// What is under the mouse: a handle index, 'move', or null.
function hitSel(mx, my) {
  const s = doc.sel;
  if (!s || !SELECT[opts.tool]) return null;
  for (let i = 0; i < 8; i++) {
    const [x, y] = handlePos(HANDLES[i]);
    if (Math.abs(mx - x) <= 6 && Math.abs(my - y) <= 6) return i;
  }
  const p = toPixel(mx, my), x = p.x - s.x, y = p.y - s.y;
  if (x < 0 || y < 0 || x >= s.w || y >= s.h) return null;
  if (!s.mask) return 'move';
  return s.mask[Math.floor(y * s.sh / s.h) * s.sw + Math.floor(x * s.sw / s.w)] ? 'move' : null;
}
function dragSel(d, p) {
  const o = d.origin, dx = p.x - d.start.x, dy = p.y - d.start.y;
  if (!tx) {
    if (!dx && !dy) return;
    begin(); lift(d.ids);
  }
  let { x, y, w, h } = o;
  if (d.hit === 'move') { x += dx; y += dy; } else {
    const [hx, hy] = HANDLES[d.hit];
    if (hx === 0) { w = clamp(o.w - dx, 1, MAX_DIM); x = o.x + o.w - w; } else if (hx === 1) w = clamp(o.w + dx, 1, MAX_DIM);
    if (hy === 0) { h = clamp(o.h - dy, 1, MAX_DIM); y = o.y + o.h - h; } else if (hy === 1) h = clamp(o.h + dy, 1, MAX_DIM);
  }
  placeFloat({ ...doc.sel, x, y, w, h });
}

// ---------- press / drag / release ----------
function setTool(t) {
  if (drag) return;
  opts.tool = t;
  if (!SELECT[t]) dropSel();
  onToolChange();
  requestRender();
}
let onToolChange = () => {};

function press(e) {
  if (drag) return;
  const mx = e.offsetX, my = e.offsetY, p = toPixel(mx, my), t = opts.tool;
  const right = e.button === 2 || (e.button === 0 && e.ctrlKey); // ctrl+click is right-click on a Mac
  if (e.button === 1) return;
  const hit = right ? null : hitSel(mx, my);
  if (hit !== null) {
    const ids = doc.sel.float ? [] : targets();
    if (doc.sel.float || ids.length) drag = { kind: 'sel', hit, start: p, last: p, origin: doc.sel, ids };
    return;
  }
  if (!inDoc(p)) { drag = { kind: 'pan', mx, my }; return; }
  if (t === 'picker') { if (!right) { drag = { kind: 'pick' }; pickAt(p); } return; }
  if (SELECT[t]) { if (!right) { dropSel(); drag = { kind: t, start: p, last: p, pts: [p], moved: false }; } return; }
  if (t === 'blend' && right) return;
  const ids = targets();
  if (!ids.length) return;
  attempt(() => {
    if (t === 'bucket' || t === 'swap') return fillAt(p, right, ids);
    if (t === 'blend') { drag = { kind: 'blend', start: p, last: p, blend: startBlend(p, ids) }; return undefined; }
    const erase = right || t === 'eraser';
    const st = newStroke(ids, erase ? null : color(), mirrors());
    drag = { kind: t === 'eraser' ? 'pen' : t, start: p, last: p, erase, st, stale: true };
    if (drag.kind === 'pen') { strokeLine(st, p.x, p.y, p.x, p.y, opts.size); drag.stale = false; }
    return undefined;
  });
  requestRender();
}
function move(e) {
  const mx = e.offsetX, my = e.offsetY, p = toPixel(mx, my);
  hover = { mx, my, p };
  requestRender();
  if (!drag) return;
  if (drag.kind === 'pan') { panBy(mx - drag.mx, my - drag.my); drag.mx = mx; drag.my = my; return; }
  if (drag.kind === 'pick') { if (inDoc(p)) pickAt(p); return; }
  if (p.x === drag.last.x && p.y === drag.last.y) return;
  if (drag.kind === 'pen') {
    const from = drag.last;
    attempt(() => strokeLine(drag.st, from.x, from.y, p.x, p.y, opts.size));
  }
  if (!drag) return;
  if (drag.kind === 'lasso') drag.pts.push(p);
  drag.last = p; drag.moved = true; drag.stale = true;
}
// Redraw the shape being dragged. Runs once per frame however many mouse events arrive.
function refresh(final) {
  if (!drag || !drag.stale) return;
  drag.stale = false;
  const { kind, st, start, last } = drag;
  if (kind === 'line' || kind === 'box' || kind === 'circle') {
    resetStroke(st);
    if (kind === 'line') strokeLine(st, start.x, start.y, last.x, last.y, opts.size);
    else (kind === 'box' ? strokeBox : strokeCircle)(st, shapeRect(kind, start, last, opts.center), opts.size, opts.fill);
  } else if (kind === 'blend' && (drag.blend.live || final)) drawBlend(drag.blend, start, last);
  else if (kind === 'sel') dragSel(drag, last);
}
function release() {
  if (!drag) return;
  attempt(() => {
    refresh(true);
    const d = drag;
    drag = null;
    if (d.st || d.blend) { if (finish() && !d.erase) onUse(); }
    else if (d.kind === 'sel') { if (tx) { finish(true); onSelChange(); } }
    else if (d.kind === 'select' && d.moved) {
      const x0 = clamp(Math.min(d.start.x, d.last.x), 0, doc.w - 1), x1 = clamp(Math.max(d.start.x, d.last.x), 0, doc.w - 1);
      const y0 = clamp(Math.min(d.start.y, d.last.y), 0, doc.h - 1), y1 = clamp(Math.max(d.start.y, d.last.y), 0, doc.h - 1);
      const w = x1 - x0 + 1, h = y1 - y0 + 1;
      setSel({ x: x0, y: y0, w, h, sw: w, sh: h, mask: null, float: null });
    } else if (d.kind === 'lasso' && d.moved) {
      const m = lassoMask(d.pts, doc.w, doc.h);
      if (m) setSel({ ...m, sw: m.w, sh: m.h, float: null });
    }
  });
  requestRender();
}
function abortDrag() {
  if (!drag) return false;
  drag = null; cancel(); onSelChange(); requestRender();
  return true;
}
onFrame = () => attempt(() => refresh(false));

// ---------- overlay: brush outline, selection, guides ----------
const outlines = new WeakMap(); // lasso mask -> its edge, in mask pixels
function maskOutline(mask, w, h) {
  let path = outlines.get(mask);
  if (path) return path;
  path = new Path2D();
  const on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x];
  const trace = (n, m, edge, add) => {
    for (let a = 0; a <= n; a++) for (let b = 0; b < m;) {
      if (!edge(a, b)) { b++; continue; }
      const s = b;
      while (b < m && edge(a, b)) b++;
      add(a, s, b);
    }
  };
  trace(w, h, (x, y) => !on(x - 1, y) !== !on(x, y), (x, s, e) => { path.moveTo(x, s); path.lineTo(x, e); });
  trace(h, w, (y, x) => !on(x, y - 1) !== !on(x, y), (y, s, e) => { path.moveTo(s, y); path.lineTo(e, y); });
  outlines.set(mask, path);
  return path;
}
function dashed(path) {
  ctx.lineWidth = 1;
  ctx.setLineDash([]); ctx.strokeStyle = '#fff'; ctx.stroke(path);
  ctx.setLineDash([4, 4]); ctx.strokeStyle = '#000'; ctx.stroke(path);
  ctx.setLineDash([]);
}
function rectPath(x0, y0, w, h) {
  const p = new Path2D(), z = view.zoom;
  p.rect(view.x + x0 * z, view.y + y0 * z, w * z, h * z);
  return p;
}
drawOverlay = () => {
  const z = view.zoom, s = doc.sel;
  if (s) {
    if (s.mask) {
      const p = new Path2D();
      p.addPath(maskOutline(s.mask, s.sw, s.sh), new DOMMatrix([z * s.w / s.sw, 0, 0, z * s.h / s.sh, view.x + s.x * z, view.y + s.y * z]));
      dashed(p);
    } else dashed(rectPath(s.x, s.y, s.w, s.h));
    ctx.lineWidth = 1; ctx.fillStyle = '#fff'; ctx.strokeStyle = '#4285f4';
    for (const hnd of HANDLES) {
      const [x, y] = handlePos(hnd);
      ctx.fillRect(x - 4, y - 4, 8, 8); ctx.strokeRect(x - 4, y - 4, 8, 8);
    }
  }
  if (drag && drag.kind === 'select' && drag.moved) {
    const [x0, y0, x1, y1] = shapeRect('box', drag.start, drag.last, false);
    dashed(rectPath(x0, y0, x1 - x0 + 1, y1 - y0 + 1));
  } else if (drag && (drag.kind === 'lasso' || drag.kind === 'blend')) {
    const pts = drag.kind === 'lasso' ? drag.pts : [drag.start, drag.last], p = new Path2D();
    pts.forEach((q) => p.lineTo(view.x + (q.x + 0.5) * z, view.y + (q.y + 0.5) * z));
    dashed(p);
  }
  if (hover && SIZED[opts.tool] && inDoc(hover.p)) {
    const [l, t, r, b] = brushRect(hover.p.x, hover.p.y, opts.size);
    const p = rectPath(l, t, r - l + 1, b - t + 1);
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.stroke(p);
    ctx.lineWidth = 1; ctx.strokeStyle = '#000'; ctx.stroke(p);
  }
};
