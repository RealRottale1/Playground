'use strict';
// Project files, autosave, image import and export.

// ---------- project file: gzip of [magic][header length][header JSON][raw tiles] ----------
const MAGIC = 'PXED0001';

function encodeProject(name) {
  const tiles = [], index = new Map();
  const layers = doc.layers.map(({ name: n, visible, opacity, tiles: map }) => ({
    name: n, visible, opacity,
    tiles: [...map].map(([k, t]) => {
      if (!index.has(t)) { index.set(t, tiles.length); tiles.push(t); }
      return [k, index.get(t)];
    }),
  }));
  const head = new TextEncoder().encode(JSON.stringify({ name, w: doc.w, h: doc.h, count: tiles.length, layers }));
  const raw = new Blob([MAGIC, new Uint32Array([head.length]), head, ...tiles]); // copies now, so later edits can't leak in
  return new Response(raw.stream().pipeThrough(new CompressionStream('gzip'))).blob();
}

// Returns { name, w, h, layers } or throws if the file is not a whole, valid project.
async function decodeProject(blob) {
  const reader = blob.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  let chunk = new Uint8Array(0);
  const read = async (n) => {
    const out = new Uint8Array(n);
    for (let at = 0; at < n;) {
      if (!chunk.length) {
        const r = await reader.read();
        if (r.done) throw new Error('The file is cut short.');
        chunk = r.value;
      }
      const part = chunk.subarray(0, n - at);
      out.set(part, at); at += part.length; chunk = chunk.subarray(part.length);
    }
    return out;
  };
  const text = (b) => new TextDecoder().decode(b);
  const check = (ok) => { if (!ok) throw new Error('This is not a valid project file.'); };
  check(text(await read(8)) === MAGIC);
  const size = new Uint32Array((await read(4)).buffer)[0];
  check(size < 1 << 28);
  const head = JSON.parse(text(await read(size)));
  const okDim = (v) => Number.isInteger(v) && v >= 1 && v <= MAX_DIM;
  check(okDim(head.w) && okDim(head.h) && Array.isArray(head.layers) && head.layers.length);
  check(Number.isInteger(head.count) && head.count >= 0 && head.count <= COLS * COLS * head.layers.length);
  const tiles = [];
  for (let i = 0; i < head.count; i++) {
    const t = new Uint32Array((await read(AREA * 4)).buffer);
    tiles.push(t.every((v) => v === t[0]) ? (t[0] ? solidTile(t[0]) : null) : t);
  }
  const layers = head.layers.map((l) => {
    const map = new Map();
    check(Array.isArray(l.tiles));
    for (const [k, i] of l.tiles) {
      check(Number.isInteger(k) && k >= 0 && k < COLS * COLS && tiles[i] !== undefined);
      if (tiles[i]) map.set(k, tiles[i]);
    }
    return { ...newLayer(String(l.name), map), visible: l.visible !== false, opacity: clamp(Number(l.opacity) || 0, 0, 1) };
  });
  return { name: String(head.name || 'untitled'), w: head.w, h: head.h, layers };
}

// ---------- autosave: the latest project, kept in this browser ----------
// shortcut: one slot, so two open tabs overwrite each other; give each drawing a key if that matters.
function store(mode, run) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('pixel-editor', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('autosave');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const t = open.result.transaction('autosave', mode), req = run(t.objectStore('autosave'));
      t.oncomplete = () => { open.result.close(); resolve(req.result); };
      t.onerror = t.onabort = () => { open.result.close(); reject(t.error); };
    };
  });
}
const saveAuto = async (name) => { const b = await encodeProject(name); return store('readwrite', (s) => s.put(b, 'doc')); };
const loadAuto = () => store('readonly', (s) => s.get('doc'));

// ---------- import ----------
// Decode an image, shrink it to fit the canvas if needed, and return it as centred tiles.
async function importImage(file) {
  const url = URL.createObjectURL(file), img = new Image();
  try {
    img.src = url;
    await img.decode();
    const sw = img.naturalWidth, sh = img.naturalHeight;
    if (!sw || !sh) throw new Error('no size');
    const c = document.createElement('canvas');
    c.width = sw; c.height = sh;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    let px = new Uint32Array(g.getImageData(0, 0, sw, sh).data.buffer);
    const f = Math.min(1, doc.w / sw, doc.h / sh);
    const w = Math.max(1, Math.round(sw * f)), h = Math.max(1, Math.round(sh * f));
    if (f < 1) px = boxShrink(px, sw, sh, w, h);
    return { px, w, h, x: (doc.w - w) >> 1, y: (doc.h - h) >> 1 };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- export ----------
const repeat = (n, scale) => Int32Array.from({ length: n * scale }, (_, i) => Math.floor(i / scale));
const onWhite = (px) => { for (let i = 0; i < px.length; i++) px[i] = over(px[i], 0xffffffff); return px; };

// Calls cb(y, rows, pixels) for the finished picture in strips, so huge exports need no second copy.
function exportStrips(scale, white, cb) {
  const xs = repeat(doc.w, scale), ys = repeat(doc.h, scale);
  for (let y = 0; y < ys.length; y += 256) {
    const rows = ys.subarray(y, y + 256), px = composite(doc.layers, xs, rows);
    cb(y, rows.length, white ? onWhite(px) : px);
  }
}

async function canvasBlob(scale, type) {
  const w = doc.w * scale, h = doc.h * scale, max = type === 'image/webp' ? 16383 : MAX_DIM;
  if (w > max || h > max) throw new Error(`That is ${w} × ${h}. This format allows up to ${max} per side, so pick a smaller scale${doc.w > max || doc.h > max ? ' or another format' : ''}.`);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (!g) throw new Error('The browser ran out of memory for an image that big.');
  exportStrips(scale, type === 'image/jpeg', (y, rows, px) => g.putImageData(new ImageData(new Uint8ClampedArray(px.buffer), w, rows), 0, y));
  const blob = await new Promise((resolve) => c.toBlob(resolve, type, type === 'image/png' ? undefined : 1));
  // Seen once at full size: Chrome returned a cut-off PNG with no error, so check the end marker.
  if (!blob || (type === 'image/png' && !(await blob.slice(-8).text()).startsWith('IEND'))) {
    throw new Error('The browser could not encode an image that big. Try again or pick a smaller scale.');
  }
  if (blob.type !== type) throw new Error('This browser cannot write that format.');
  return blob;
}

function bmpBlob(scale) {
  const w = doc.w * scale, h = doc.h * scale, stride = (w * 3 + 3) & ~3, size = 54 + stride * h;
  if (size > 0xffffffff) throw new Error('A BMP can be at most 4 GB, so pick a smaller scale.');
  const head = new DataView(new ArrayBuffer(54));
  head.setUint16(0, 0x424d); head.setUint32(2, size, true); head.setUint32(10, 54, true);
  head.setUint32(14, 40, true); head.setInt32(18, w, true); head.setInt32(22, h, true);
  head.setUint16(26, 1, true); head.setUint16(28, 24, true); head.setUint32(34, stride * h, true);
  const strips = [];
  exportStrips(scale, true, (_, rows, px) => {
    const b = new Uint8Array(stride * rows);
    for (let y = 0; y < rows; y++) for (let x = 0, o = (rows - 1 - y) * stride; x < w; x++, o += 3) {
      const c = px[y * w + x];
      b[o] = c >>> 16; b[o + 1] = c >>> 8; b[o + 2] = c;
    }
    strips.push(new Blob([b]));
  });
  return new Blob([head, ...strips.reverse()], { type: 'image/bmp' }); // BMP rows run bottom to top
}

function svgBlob(scale) {
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${doc.w * scale}" height="${doc.h * scale}" viewBox="0 0 ${doc.w} ${doc.h}" shape-rendering="crispEdges">\n`];
  exportStrips(1, false, (y0, rows, px) => {
    for (let y = 0; y < rows; y++) for (let x = 0, r = y * doc.w; x < doc.w;) {
      const c = px[r + x], s = x;
      while (x < doc.w && px[r + x] === c) x++;
      if (!c) continue;
      const a = c >>> 24;
      out.push(`<rect x="${s}" y="${y0 + y}" width="${x - s}" height="1" fill="${toHex(c)}"${a < 255 ? ` fill-opacity="${+(a / 255).toFixed(3)}"` : ''}/>\n`);
    }
    if (out.length > 2e6) throw new Error('This drawing has too much detail for SVG. PNG will work.');
  });
  out.push('</svg>\n');
  return new Blob(out, { type: 'image/svg+xml' });
}
const toHex = (c) => '#' + [c, c >>> 8, c >>> 16].map((v) => (v & 255).toString(16).padStart(2, '0')).join('');

const EXPORTS = {
  png: (s) => canvasBlob(s, 'image/png'),
  jpg: (s) => canvasBlob(s, 'image/jpeg'),
  webp: (s) => canvasBlob(s, 'image/webp'),
  bmp: bmpBlob,
  svg: svgBlob,
};

function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
