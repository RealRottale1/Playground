'use strict';
// Draws the document on the stage and maps between screen and pixels.

const stage = document.getElementById('stage');
const ctx = stage.getContext('2d');
const MAX_ZOOM = 100, GRID_MIN_ZOOM = 4;
const MAX_SAMPLES = 4.2e6; // most pixels composited per frame
const view = { zoom: 10, x: 0, y: 0, w: 0, h: 0, dpr: 1, grid: false };
const art = document.createElement('canvas'), artCtx = art.getContext('2d');           // composited pixels in view
const contrast = document.createElement('canvas'), conCtx = contrast.getContext('2d'); // black or white per pixel
const lines = document.createElement('canvas'), lineCtx = lines.getContext('2d');
let shown = null;                 // the region held in `art`
let frame = 0;
let onFrame = () => {};           // tools hook: runs before drawing
let drawOverlay = () => {};       // tools hook: runs after drawing

function requestRender() { if (!frame) frame = requestAnimationFrame(render); }

const fitZoom = () => Math.min(MAX_ZOOM, view.w * 0.92 / doc.w, view.h * 0.92 / doc.h);
const minZoom = () => Math.min(1, fitZoom()) / 2;

function clampPan() {
  // Smaller than the window: stay fully inside. Larger: any edge may come in as far as the middle.
  const fix = (p, size, win) => (size <= win ? clamp(p, 0, win - size) : clamp(p, win / 2 - size, win / 2));
  view.x = fix(view.x, doc.w * view.zoom, view.w);
  view.y = fix(view.y, doc.h * view.zoom, view.h);
}
function fitView() {
  view.zoom = fitZoom();
  view.x = (view.w - doc.w * view.zoom) / 2;
  view.y = (view.h - doc.h * view.zoom) / 2;
  requestRender();
}
function zoomTo(z, cx = view.w / 2, cy = view.h / 2) {
  z = clamp(z, minZoom(), MAX_ZOOM);
  const f = z / view.zoom;
  view.x = cx - (cx - view.x) * f;
  view.y = cy - (cy - view.y) * f;
  view.zoom = z;
  clampPan();
  requestRender();
}
function panBy(dx, dy) { view.x += dx; view.y += dy; clampPan(); requestRender(); }
const toPixel = (px, py) => ({ x: Math.floor((px - view.x) / view.zoom), y: Math.floor((py - view.y) / view.zoom) });
const inDoc = (p) => p.x >= 0 && p.y >= 0 && p.x < doc.w && p.y < doc.h;

function resizeStage() {
  const r = stage.parentElement.getBoundingClientRect(), first = !view.w;
  view.dpr = devicePixelRatio || 1;
  view.w = r.width; view.h = r.height;
  stage.width = Math.round(r.width * view.dpr); stage.height = Math.round(r.height * view.dpr);
  if (first) fitView(); else { clampPan(); requestRender(); }
}

// One square per document pixel, so the background shows where a pixel will land at any zoom.
const checker = (() => {
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = c.height = 2;
  g.fillStyle = '#fff'; g.fillRect(0, 0, 2, 2);
  g.fillStyle = '#d6d6d6'; g.fillRect(0, 0, 1, 1); g.fillRect(1, 1, 1, 1);
  return ctx.createPattern(c, 'repeat');
})();

// Bring `art` up to date, recompositing only what changed when the view has not moved.
function updateArt() {
  const z = view.zoom, at = (p, n) => clamp(Math.floor(p / z), 0, n - 1);
  const x0 = at(-view.x, doc.w), y0 = at(-view.y, doc.h);
  const x1 = at(view.w - view.x, doc.w), y1 = at(view.h - view.y, doc.h);
  // shortcut: far zoomed out on huge canvases this samples every nth pixel, so 1px lines can thin out
  // until you zoom in; keep averaged half-size copies if that ever matters.
  const by = Math.max(1, Math.ceil(Math.sqrt((x1 - x0 + 1) * (y1 - y0 + 1) / MAX_SAMPLES)));
  const sx = x0 - x0 % by, sy = y0 - y0 % by;
  const cols = Math.floor((x1 - sx) / by) + 1, rows = Math.floor((y1 - sy) / by) + 1;
  const gridOn = view.grid && z >= GRID_MIN_ZOOM, id = [sx, sy, by, cols, rows, gridOn].join();
  let a = 0, b = 0, c = cols - 1, d = rows - 1;
  if (!shown || shown.id !== id) {
    art.width = contrast.width = cols; art.height = contrast.height = rows;
    shown = { id, sx, sy, by, cols, rows };
  } else {
    if (!dirty) return;
    a = clamp(Math.floor((dirty[0] - sx) / by), 0, cols); b = clamp(Math.floor((dirty[1] - sy) / by), 0, rows);
    c = Math.min(c, Math.floor((dirty[2] - sx) / by)); d = Math.min(d, Math.floor((dirty[3] - sy) / by));
  }
  dirty = null;
  if (a > c || b > d) return;
  const w = c - a + 1, h = d - b + 1;
  const px = composite(doc.layers, range(sx + a * by, w, by), range(sy + b * by, h, by));
  artCtx.putImageData(new ImageData(new Uint8ClampedArray(px.buffer), w, h), a, b);
  if (!gridOn) return;
  for (let i = 0; i < px.length; i++) {
    const s = over(px[i], 0xffffffff);
    const lum = 0.299 * (s & 255) + 0.587 * ((s >>> 8) & 255) + 0.114 * ((s >>> 16) & 255);
    px[i] = lum < 110 ? 0xffffffff : 0xff000000;
  }
  conCtx.putImageData(new ImageData(new Uint8ClampedArray(px.buffer), w, h), a, b);
}

function drawGrid(X, Y, W, H) {
  const z = view.zoom, { width, height } = stage, dpr = view.dpr;
  if (z >= GRID_MIN_ZOOM) {
    lines.width = width; lines.height = height;
    const vx = (x) => Math.round((view.x + x * z) * dpr), vy = (y) => Math.round((view.y + y * z) * dpr);
    for (let i = 0; i <= shown.cols; i++) lineCtx.fillRect(vx(shown.sx + i), 0, 1, height);
    for (let i = 0; i <= shown.rows; i++) lineCtx.fillRect(0, vy(shown.sy + i), width, 1);
    // Recolour the lines black or white from the pixel each one sits on.
    lineCtx.globalCompositeOperation = 'source-in';
    lineCtx.imageSmoothingEnabled = false;
    lineCtx.drawImage(contrast, X * dpr, Y * dpr, W * dpr, H * dpr);
    ctx.drawImage(lines, 0, 0, view.w, view.h);
  }
  if (doc.w % 2 && doc.h % 2) { // only odd sizes have a centre pixel
    const s = Math.max(z, 6), cx = view.x + doc.w * z / 2 - s / 2, cy = view.y + doc.h * z / 2 - s / 2;
    ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.strokeRect(cx, cy, s, s);
    ctx.lineWidth = 2; ctx.strokeStyle = '#ff2d55'; ctx.strokeRect(cx, cy, s, s);
  }
}

function render() {
  frame = 0;
  onFrame();
  updateArt();
  const z = view.zoom, dpr = view.dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, view.w, view.h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(view.x, view.y, doc.w * z, doc.h * z);
  ctx.clip();
  ctx.save();
  ctx.translate(view.x, view.y);
  ctx.scale(z, z);
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = z * dpr < 2 ? '#ebebeb' : checker; // squares too small to see would shimmer: use their average
  ctx.fillRect(0, 0, doc.w, doc.h);
  ctx.restore();
  const X = view.x + shown.sx * z, Y = view.y + shown.sy * z;
  const W = shown.cols * shown.by * z, H = shown.rows * shown.by * z;
  ctx.imageSmoothingEnabled = z * shown.by < 1;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(art, X, Y, W, H);
  if (view.grid) drawGrid(X, Y, W, H);
  ctx.restore();
  drawOverlay();
}
