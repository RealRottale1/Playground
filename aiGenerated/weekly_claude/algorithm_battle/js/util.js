'use strict';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

// Seeded RNG: the same seed replays the exact same game, which is what makes rewinding possible.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function newSeed() { return (Math.random() * 4294967296) >>> 0; }

class MinHeap {
  constructor() { this.p = []; this.v = []; }
  get size() { return this.p.length; }
  push(pr, val) {
    const p = this.p, v = this.v;
    let i = p.length;
    p.push(pr); v.push(val);
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (p[j] <= pr) break;
      p[i] = p[j]; v[i] = v[j]; i = j;
    }
    p[i] = pr; v[i] = val;
  }
  pop() {
    const p = this.p, v = this.v, top = v[0];
    const lp = p.pop(), lv = v.pop(), n = p.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1, m = (r < n && p[r] < p[l]) ? r : l;
        if (p[m] >= lp) break;
        p[i] = p[m]; v[i] = v[m]; i = m;
      }
      p[i] = lp; v[i] = lv;
    }
    return top;
  }
}

const PALETTE = [
  '#e6194b', '#3cb44b', '#ffe119', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6',
  '#bfef45', '#fabed4', '#469990', '#dcbeff', '#9a6324', '#fffac8', '#c0392b', '#aaffc3',
  '#808000', '#ffd8b1', '#a9a9a9', '#00a3a3', '#ff6f61', '#6b8e23', '#c71585', '#1e90ff',
];
const EMPTY_COLOR = '#1d222c';
// Walls: owner WALL in the board, WALL_LOG in the claim log. Nobody can take or destroy them.
const WALL = -2, WALL_LOG = -1000000, WALL_COLOR = '#6b7385';

function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function lighten(h, t) {
  const m = (v) => Math.round(v + (255 - v) * t);
  const [r, g, b] = hexToRgb(h);
  return `rgb(${m(r)},${m(g)},${m(b)})`;
}
function randomColor() {
  const h = Math.random() * 360, s = 0.75, l = 0.6;
  const f = (n) => {
    const k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

// Smallest angle between two directions, in radians.
function angDiff(a, b) {
  let d = (a - b) % TAU;
  if (d < 0) d += TAU;
  return d > Math.PI ? TAU - d : d;
}
