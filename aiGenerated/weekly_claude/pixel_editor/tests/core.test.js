// Run: node tests/core.test.js   (no dependencies; loads the browser scripts into a VM)
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const names = ['doc', 'undoStack', 'redoStack', 'undo', 'redo', 'begin', 'commit', 'edit', 'newLayer', 'newStroke', 'resetStroke',
  'strokeLine', 'strokeBox', 'strokeCircle', 'strokeRect', 'shapeRect', 'flood', 'everyPixel', 'paintRegion', 'gradientRegion', 'wholeRegion', 'getPx',
  'resizeDoc', 'mergeTiles', 'extract', 'stamp', 'flipFlat', 'lassoMask', 'boxShrink', 'over', 'rgba', 'composite', 'range', 'layerById',
  'encodeProject', 'decodeProject', 'bmpBlob', 'svgBlob'];
const code = ['core.js', 'files.js'].map((f) => fs.readFileSync(path.join(__dirname, '../js', f), 'utf8')).join('\n');
const box = { console, Blob, Response, CompressionStream, DecompressionStream, TextEncoder, TextDecoder };
vm.createContext(box);
vm.runInContext(code + `\nglobalThis.X={${names}};`, box);
const X = box.X, { doc } = X;
const RED = X.rgba(255, 0, 0, 255), BLUE = X.rgba(0, 0, 255, 255), HALF = X.rgba(255, 0, 0, 128);
const ONE = [[0, 0]], FOUR = [[0, 0], [1, 0], [0, 1], [1, 1]];

function reset(w = 16, h = w) {
  const l = X.newLayer('a');
  Object.assign(doc, { w, h, layers: [l], active: [l.id], sel: null });
  X.undoStack.length = X.redoStack.length = 0;
  return l.id;
}
const at = (x, y, id = doc.layers[0].id) => X.getPx(X.layerById(id).tiles, x, y);
const show = (w = doc.w, h = doc.h) => Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => (at(x, y) ? '#' : '.')).join('')).join('\n');
const count = () => show().split('#').length - 1;

const tests = {
  'overlapping one stroke does not darken'() {
    const id = reset(), s = X.newStroke([id], HALF, ONE);
    X.strokeLine(s, 2, 2, 9, 2, 3); X.strokeLine(s, 9, 2, 2, 2, 3); X.commit();
    assert.equal(at(5, 2), HALF);
  },
  'line brush leaves no holes compared with stamping'() {
    const id = reset(64), s = X.newStroke([id], RED, ONE);
    X.strokeLine(s, 10, 50, 55, 12, 4); X.commit();
    const a = show();
    const id2 = reset(64), t = X.newStroke([id2], RED, ONE);
    let e = null;
    for (const [x, y] of points(10, 50, 55, 12)) { X.strokeRect(t, x - 1, y - 1, x + 2, y + 2); e = 1; }
    X.commit();
    assert(e); assert.equal(a, show());
  },
  'mirror copies to four sides'() {
    const id = reset(9, 7), s = X.newStroke([id], RED, FOUR);
    X.strokeLine(s, 1, 1, 1, 1, 1); X.commit();
    assert.equal(count(), 4); assert(at(7, 1) && at(1, 5) && at(7, 5));
  },
  'circle outlines are symmetric, closed and match the filled disc'() {
    for (let d = 1; d <= 41; d++) for (const size of [1, 3]) {
      const id = reset(d + 2), r = [1, 1, d, d];
      let s = X.newStroke([id], RED, ONE); X.strokeCircle(s, r, 1, true); X.commit();
      const disc = show(), g = disc.split('\n');
      assert.equal(disc, g.map((l) => [...l].reverse().join('')).join('\n'));
      assert.equal(disc, g.map((_, y) => g.map((l) => l[y]).join('')).join('\n'), 'transpose d=' + d);
      X.undo();
      s = X.newStroke([id], RED, ONE); X.strokeCircle(s, r, size, false); X.commit();
      const ring = show();
      for (let i = 0; i < ring.length; i++) assert(!(ring[i] === '#' && disc[i] !== '#'), 'ring outside disc');
      const out = X.flood(X.layerById(id).tiles, 0, 0, d + 2, d + 2); // flood outside must not leak in
      for (let y = 0; y < d + 2; y++) for (let x = 0; x < d + 2; x++) {
        if (g[y][x] === '#') assert(!(out.get(0) && out.get(0)[y * 128 + x]), `leak d=${d}`);
      }
    }
  },
  'big disc uses the tile shortcut correctly'() {
    const id = reset(700), s = X.newStroke([id], HALF, ONE);
    X.strokeCircle(s, [10, 20, 609, 619], 1, true); X.commit();
    for (let y = 0; y < 700; y += 7) for (let x = 0; x < 700; x += 7) {
      const inside = Math.hypot(x - 309.5, y - 319.5) <= 300;
      assert.equal(!!at(x, y), inside, `${x},${y}`);
      if (inside) assert.equal(at(x, y), HALF);
    }
  },
  'shape bounds'() {
    const o = { x: 10, y: 10 }, r = (...a) => [...X.shapeRect(...a)].join();
    assert.equal(r('box', o, { x: 4, y: 12 }, false), '4,10,10,12');
    assert.equal(r('circle', o, { x: 4, y: 12 }, false), '4,10,10,16');
    assert.equal(r('circle', o, { x: 16, y: 10 }, true), '10,7,16,13');
  },
  'flood stops at walls and does not cross diagonals'() {
    const id = reset(300, 200);
    const s = X.newStroke([id], RED, ONE); X.strokeLine(s, 0, 0, 199, 199, 1); X.commit(); // diagonal, 8-connected
    const r = X.flood(X.layerById(id).tiles, 250, 5, 300, 200);
    X.begin(); X.paintRegion(X.edit(id), r, BLUE); X.commit();
    assert.equal(at(299, 199), BLUE); assert.equal(at(5, 150), 0); assert.equal(at(50, 50), RED);
    for (let y = 0; y < 200; y++) for (let x = 0; x < 300; x++) assert.equal(at(x, y), x === y ? RED : x > y ? BLUE : 0);
  },
  'every pixel swap'() {
    const id = reset(200);
    const s = X.newStroke([id], RED, ONE); X.strokeRect(s, 3, 3, 3, 3); X.strokeRect(s, 190, 190, 190, 190); X.commit();
    X.begin(); X.paintRegion(X.edit(id), X.everyPixel(X.layerById(id).tiles, RED, 200, 200), HALF, true); X.commit();
    assert.equal(at(3, 3), HALF); assert.equal(at(190, 190), HALF); assert.equal(count(), 2);
  },
  'gradient runs from the click to the mouse'() {
    const id = reset(20, 3);
    X.begin(); let l = X.edit(id); X.paintRegion(l, X.flood(l.tiles, 0, 0, 20, 3), BLUE); X.commit();
    X.begin(); l = X.edit(id);
    X.gradientRegion(l, X.flood(l.tiles, 5, 1, 20, 3), RED, BLUE, { x: 5, y: 1 }, { x: 15, y: 1 }); X.commit();
    assert.equal(at(5, 1), RED); assert.equal(at(0, 1), RED); assert.equal(at(15, 1), BLUE); assert.equal(at(19, 0), BLUE);
    for (let x = 6; x < 16; x++) assert((at(x, 1) & 255) < (at(x - 1, 1) & 255));
  },
  'whole-layer gradient goes on top of everything'() {
    const id = reset(200, 3);
    const s = X.newStroke([id], BLUE, ONE); X.strokeRect(s, 0, 0, 0, 0); X.strokeRect(s, 5, 0, 5, 0); X.strokeRect(s, 199, 2, 199, 2); X.commit();
    X.begin(); X.gradientRegion(X.edit(id), X.wholeRegion(200, 3), RED, 0, { x: 0, y: 0 }, { x: 10, y: 0 }, true); X.commit();
    assert.equal(at(0, 0), RED); assert.equal(at(0, 2), RED); // drawn and empty pixels alike
    assert.equal(at(5, 0), X.over(at(5, 1), BLUE)); assert.equal(at(5, 1) >>> 24, 127);
    assert.equal(at(199, 2), BLUE); assert.equal(at(198, 2), 0); // untouched past the end
    assert.equal(X.getPx(X.layerById(id).tiles, 200, 0), 0); // nothing outside the canvas
  },
  'undo 60 / redo 60, and no-ops are not recorded'() {
    const id = reset(64);
    for (let i = 0; i < 61; i++) { const s = X.newStroke([id], RED, ONE); X.strokeRect(s, i, 0, i, 0); X.commit(); }
    const s = X.newStroke([id], RED, ONE); X.strokeRect(s, 0, 0, 0, 0); assert.equal(X.commit(), false);
    let n = 0; while (X.undo()) n++;
    assert.equal(n, 60); assert.equal(count(), 1);
    n = 0; while (X.redo()) n++;
    assert.equal(n, 60); assert.equal(count(), 61);
  },
  'crop and expand keep pixels untouched; scale stretches; both undo'() {
    const id = reset(10);
    const s = X.newStroke([id], RED, ONE); X.strokeRect(s, 4, 4, 5, 5); X.commit();
    X.resizeDoc(300, 200, 'crop', 0.5, 0.5);
    assert.equal(count(), 4); assert(at(149, 99) && at(150, 100));
    X.resizeDoc(10, 10, 'crop', 0.5, 0.5); assert(at(4, 4) && at(5, 5) && count() === 4);
    X.resizeDoc(30, 20, 'scale'); assert.equal(count(), 4 * 3 * 2); assert(at(12, 8) && at(17, 11));
    X.undo(); X.undo(); X.undo(); assert.equal(doc.w, 10); assert.equal(count(), 4);
    X.resizeDoc(5, 5, 'crop', 0, 0); assert.equal(count(), 1);
    X.resizeDoc(10, 10, 'crop', 0, 0); assert.equal(count(), 1); // cropped pixels do not come back
  },
  'merge: top wins, half-transparent blends'() {
    reset(4); const a = doc.layers[0], b = X.newLayer('b'); doc.layers = [a, b];
    let s = X.newStroke([a.id], BLUE, ONE); X.strokeRect(s, 0, 0, 3, 3); X.commit();
    s = X.newStroke([b.id], RED, ONE); X.strokeRect(s, 0, 0, 0, 0); X.commit();
    s = X.newStroke([b.id], HALF, ONE); X.strokeRect(s, 1, 0, 1, 0); X.commit();
    const t = X.mergeTiles(doc.layers);
    assert.equal(X.getPx(t, 0, 0), RED); assert.equal(X.getPx(t, 1, 0), X.over(HALF, BLUE)); assert.equal(X.getPx(t, 2, 0), BLUE);
    assert.deepEqual([...X.composite(doc.layers, X.range(0, 3), X.range(0, 1))], [RED, X.over(HALF, BLUE), BLUE]);
  },
  'lasso fills its inside'() {
    const m = X.lassoMask([{ x: 2, y: 2 }, { x: 8, y: 2 }, { x: 8, y: 8 }, { x: 2, y: 8 }], 20, 20);
    assert.equal([m.x, m.y, m.w, m.h].join(), '2,2,7,7'); assert.equal(m.mask.reduce((a, b) => a + b), 49);
  },
  'shrinking upscaled pixel art is exact'() {
    const big = new Uint32Array(64).map((_, i) => ((i >> 2) & 1) ^ (i >> 5) ? RED : BLUE);
    assert.deepEqual([...X.boxShrink(big, 8, 8, 2, 2)], [BLUE, RED, RED, BLUE]);
  },
  'max size: bucket, box and scaling are quick and small'() {
    const id = reset(16384), t0 = Date.now();
    X.begin(); let l = X.edit(id); X.paintRegion(l, X.flood(l.tiles, 0, 0, 16384, 16384), RED); X.commit();
    const s = X.newStroke([id], BLUE, ONE); X.strokeBox(s, [100, 100, 16000, 16000], 5, true); X.commit();
    assert.equal(at(8000, 8000), BLUE); assert.equal(at(16383, 16383), RED);
    X.resizeDoc(8192, 8192, 'scale'); assert.equal(at(4000, 4000), BLUE);
    const ms = Date.now() - t0; console.log(`    ${ms} ms`); assert(ms < 5000);
  },
  async 'project file round trip, and damaged files are refused'() {
    reset(300, 140); doc.layers.push(X.newLayer('top é'));
    const s = X.newStroke([doc.layers[1].id], HALF, FOUR); X.strokeLine(s, 0, 0, 200, 90, 3); X.commit();
    doc.layers[1] = { ...doc.layers[1], opacity: 0.5, visible: false };
    const blob = await X.encodeProject('art'), p = await X.decodeProject(blob);
    assert.equal(p.name, 'art'); assert.equal(p.w, 300); assert.equal(p.layers[1].name, 'top é');
    assert.equal(p.layers[1].opacity, 0.5); assert.equal(p.layers[1].visible, false);
    for (let y = 0; y < 140; y++) for (let x = 0; x < 300; x++) assert.equal(X.getPx(p.layers[1].tiles, x, y), at(x, y, doc.layers[1].id));
    await assert.rejects(X.decodeProject(new Blob(['nope'])));
    await assert.rejects(X.decodeProject(blob.slice(0, blob.size - 40)));
  },
  async 'bmp and svg'() {
    const id = reset(3, 2), s = X.newStroke([id], RED, ONE); X.strokeRect(s, 0, 0, 1, 0); X.commit();
    const b = Buffer.from(await X.bmpBlob(2).arrayBuffer());
    assert.equal(b.toString('latin1', 0, 2), 'BM'); assert.equal(b.readUInt32LE(2), b.length);
    assert.equal(b.readInt32LE(18), 6); assert.equal(b.readInt32LE(22), 4);
    assert.deepEqual([...b.subarray(54, 57)], [255, 255, 255]); // bottom row first, white background
    assert.deepEqual([...b.subarray(54 + 20 * 3, 57 + 20 * 3)], [0, 0, 255]); // top row, red as BGR
    const svg = await X.svgBlob(10).text();
    assert(svg.includes('width="30"') && svg.includes('viewBox="0 0 3 2"') && svg.includes('#ff0000'));
  },
};
function* points(x0, y0, x1, y1) { // reference Bresenham
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  for (let e = dx + dy; ;) {
    yield [x0, y0]; if (x0 === x1 && y0 === y1) return;
    const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; }
  }
}
(async () => {
  let bad = 0;
  for (const [n, f] of Object.entries(tests)) {
    try { await f(); console.log('ok   ' + n); } catch (e) { bad++; console.log('FAIL ' + n + '\n' + e.stack); }
  }
  process.exit(bad ? 1 : 0);
})();
