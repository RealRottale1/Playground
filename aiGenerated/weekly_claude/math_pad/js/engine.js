// Works out every line. Input is the LaTeX MathQuill gives for each line.
// A value is { v } or, when it is exactly a fraction, { v, n, d } with BigInt n/d.

const fail = () => { throw new Error('not a valid line'); };
const LIMIT = 2n ** 1000n; // bigger than this and we keep only the decimal value
const MAX_NAME = 64;

const abs = (n) => (n < 0n ? -n : n);
const isExact = (a) => a.n !== undefined;

function num(v) {
  if (!Number.isFinite(v)) fail();
  return { v };
}
function rat(n, d, approx) {
  if (d === 0n) fail();
  if (d < 0n) { n = -n; d = -d; }
  let a = abs(n), b = d;
  while (b) [a, b] = [b, a % b];
  n /= a; d /= a;
  if (abs(n) > LIMIT || d > LIMIT) return num(approx);
  return { v: Number(n) / Number(d), n, d };
}

function add(a, b) {
  const v = a.v + b.v;
  if (isExact(a) && isExact(b)) return rat(a.n * b.d + b.n * a.d, a.d * b.d, v);
  // What is left after cancelling to the last bit is rounding noise, not an answer.
  return num(Math.abs(v) < 4e-16 * Math.max(Math.abs(a.v), Math.abs(b.v)) ? 0 : v);
}
const neg = (a) => (isExact(a) ? { v: -a.v, n: -a.n, d: a.d } : { v: -a.v });
const mul = (a, b) => (isExact(a) && isExact(b) ? rat(a.n * b.n, a.d * b.d, a.v * b.v) : num(a.v * b.v));
const div = (a, b) => (isExact(a) && isExact(b) ? rat(a.n * b.d, a.d * b.n, a.v / b.v) : num(a.v / b.v));

// The whole-number q-th root of n, or null when there is none.
function wholeRoot(n, q) {
  if (q === 1) return n;
  const r = BigInt(Math.round(Number(n) ** (1 / q)));
  return r ** BigInt(q) === n ? r : null;
}
function pow(a, b) {
  if (a.v === 0 && b.v < 0) fail();
  if (!isExact(b) || b.d > 64n) return num(a.v ** b.v);
  const q = Number(b.d), odd = b.n % 2n !== 0n, k = abs(b.n);
  if (a.v < 0 && q % 2 === 0) fail(); // no real even root of a negative
  const approx = (a.v < 0 && odd ? -1 : 1) * Math.abs(a.v) ** b.v;
  if (isExact(a) && k <= 1000n) {
    const n = wholeRoot(abs(a.n), q), d = wholeRoot(a.d, q);
    if (n !== null && d !== null && (n > d ? n : d).toString(16).length * 4 * Number(k) < 2000) {
      const top = (a.n < 0n ? -n : n) ** k, bottom = d ** k;
      return b.n < 0n ? rat(bottom, top, approx) : rat(top, bottom, approx);
    }
  }
  return num(approx);
}

// sin(pi) comes out as 1.2e-16 because pi itself is rounded: call that 0.
const snap = (r, a) => (Math.abs(r) < 4e-16 * Math.max(1, Math.abs(a)) ? 0 : r);
const sin = (a) => snap(Math.sin(a), a), cos = (a) => snap(Math.cos(a), a);
const real = (f) => (a) => num(f(a.v));
const HALF = rat(1n, 2n), TEN = rat(10n, 1n);

const FUNCS = {
  sin: real(sin), cos: real(cos), tan: real((a) => sin(a) / cos(a)),
  csc: real((a) => 1 / sin(a)), sec: real((a) => 1 / cos(a)), cot: real((a) => cos(a) / sin(a)),
  arcsin: real(Math.asin), arccos: real(Math.acos), arctan: real(Math.atan),
  ln: real(Math.log), log: (a) => logBase(a, TEN),
  abs: (a) => (a.v < 0 ? neg(a) : a), sqrt: (a) => pow(a, HALF),
};
const INVERSE = { sin: 'arcsin', cos: 'arccos', tan: 'arctan' };

function logBase(a, base) {
  if (a.v <= 0 || base.v <= 0 || base.v === 1) fail();
  const r = Math.log(a.v) / Math.log(base.v);
  return num(base.v ** Math.round(r) === a.v ? Math.round(r) : r);
}

const RESERVED = new Set(['x', 'dx', 'e', 'pi', 'int', 'root', 'nthroot', ...Object.keys(FUNCS)]);

// ---- Integrals: adaptive Gauss-Kronrod (7 and 15 points) ----
const NODES = [0.991455371120812639, 0.949107912342758525, 0.864864423359769073, 0.741531185599394440,
  0.586087235467691130, 0.405845151377397167, 0.207784955007898468, 0];
const K15 = [0.022935322010529225, 0.063092092629978553, 0.104790010322250184, 0.140653259715525919,
  0.169004726639267903, 0.190350578064785410, 0.204432940075298892, 0.209482141084727828];
const G7 = [0, 0.129484966168869693, 0, 0.279705391489276668, 0, 0.381830050505118945, 0, 0.417959183673469388];
const MAX_SAMPLES = 400000; // keeps typing responsive; a nested integral that needs more shows Error
let nesting = 0, samples = 0;

function integrate(f, from, to) {
  if (from === to) return num(0);
  if (nesting === 0) samples = 0;
  // x = from + width * (3t^2 - 2t^3) flattens endpoints such as 1/sqrt(x) at 0.
  const width = to - from;
  const g = (t) => {
    if (++samples > MAX_SAMPLES) fail();
    return f(from + width * t * t * (3 - 2 * t)) * width * 6 * t * (1 - t);
  };
  const panel = (lo, hi) => {
    const mid = (lo + hi) / 2, half = (hi - lo) / 2;
    let k = 0, gauss = 0, size = 0;
    NODES.forEach((node, i) => {
      for (const t of node ? [mid - half * node, mid + half * node] : [mid]) {
        const y = g(t);
        k += K15[i] * y; gauss += G7[i] * y; size += K15[i] * Math.abs(y);
      }
    });
    return { lo, hi, sum: k * half, size: size * half, err: Math.abs(k - gauss) * half };
  };
  const total = (key) => panels.reduce((s, p) => s + p[key], 0);

  nesting++;
  let panels = [];
  try {
    const start = nesting > 1 ? 4 : 20;
    for (let i = 0; i < start; i++) panels.push(panel(i / start, (i + 1) / start));
    for (let i = 0; i < 400 && total('err') > 1e-12 * total('size'); i++) {
      const worst = panels.reduce((a, b) => (b.err > a.err ? b : a));
      const mid = (worst.lo + worst.hi) / 2;
      panels = panels.filter((p) => p !== worst);
      panels.push(panel(worst.lo, mid), panel(mid, worst.hi));
    }
  } finally { nesting--; }
  if (total('err') > 1e-8 * total('size')) fail(); // never settled: the area is infinite or undefined
  const sum = total('sum');
  return num(Math.abs(sum) < 1e-15 * total('size') ? 0 : sum);
}

// ---- Parser: LaTeX -> nodes { x: depends on x, at(x): value } ----
function node(kids, f) {
  const x = kids.some((k) => k.x);
  let memo;
  return { x, at: (t) => (x ? f(t) : (memo ??= f(t))) };
}

function parse(src, lookup) {
  let pos = 0;
  let openInts = 0; // integrals still waiting for their dx

  const eat = (...tokens) => tokens.find((t) => src.startsWith(t, pos) && (pos += t.length));
  const need = (token) => eat(token) || fail();
  const match = (re) => { re.lastIndex = pos; return re.exec(src)?.[0] ?? ''; };
  const constant = (value) => node([], () => value);
  const apply = (f, ...kids) => node(kids, (x) => f(...kids.map((k) => k.at(x))));

  // Inside an integral "xdx" is x then dx, so a trailing dx is left for the integral.
  function nextWord() {
    const w = match(/[A-Za-z][A-Za-z0-9]*/y);
    return openInts ? w.replace(new RegExp(`(dx){1,${openInts}}$`), '') : w;
  }
  function group(close) {
    const saved = openInts;
    openInts = 0;
    const inner = sum();
    openInts = saved;
    need(close);
    return inner;
  }
  // What follows ^, _ or \frac: {...} or one bare character.
  function arg() {
    if (eat('{')) return group('}');
    const c = match(/[A-Za-z0-9]/y);
    if (!c) fail();
    pos++;
    return /\d/.test(c) ? constant(rat(BigInt(c), 1n)) : name(c);
  }

  function sum() {
    let left = product();
    for (let op; (op = eat('+', '-', '−'));) {
      const right = product();
      left = op === '+' ? apply(add, left, right) : apply((a, b) => add(a, neg(b)), left, right);
    }
    return left;
  }
  function product() {
    let left = unary();
    for (;;) {
      const op = eat('\\cdot', '\\times', '*', '×', '\\div', '÷', '/');
      const right = op ? unary() : power();
      if (!right) return left;
      left = apply(['\\div', '÷', '/'].includes(op) ? div : mul, left, right);
    }
  }
  function unary() {
    const sign = eat('+', '-', '−');
    if (!sign) return power() || fail();
    return sign === '+' ? unary() : apply(neg, unary());
  }
  function power() {
    let base = primary();
    while (base && eat('^')) base = apply(pow, base, arg());
    return base;
  }

  function primary() {
    const digits = match(/\d+\.?\d*|\.\d+/y);
    if (digits) {
      pos += digits.length;
      const [whole, part = ''] = digits.split('.');
      return constant(rat(BigInt(whole + part), 10n ** BigInt(part.length), Number(digits)));
    }
    if (eat('\\left(')) return group('\\right)');
    if (eat('(')) return group(')');
    if (eat('\\left|')) return apply(FUNCS.abs, group('\\right|'));
    if (eat('\\frac')) return apply(div, arg(), arg());
    if (eat('\\sqrt')) {
      const index = eat('[') ? group(']') : null;
      return index ? apply((n, a) => pow(a, div(rat(1n, 1n), n)), index, arg()) : apply(FUNCS.sqrt, arg());
    }
    if (eat('\\pi')) return constant(num(Math.PI));
    if (eat('\\int')) return integral();
    const w = nextWord();
    pos += w.length;
    return w ? name(w) : null;
  }
  function name(w) {
    if (w === 'x') return { x: true, at: (x) => x ?? fail() };
    if (w === 'e') return constant(num(Math.E));
    if (w === 'pi') return constant(num(Math.PI));
    if (Object.hasOwn(FUNCS, w)) return call(w);
    if (RESERVED.has(w)) fail();
    return node([], () => lookup(w));
  }
  function call(w) {
    if (INVERSE[w] && eat('^{-1}')) return apply(FUNCS[INVERSE[w]], primary() || fail());
    const base = w === 'log' && eat('_') ? arg() : null;
    const exponent = eat('^') ? arg() : null;
    const inner = primary() || fail();
    const result = base ? apply(logBase, inner, base) : apply(FUNCS[w], inner);
    return exponent ? apply(pow, result, exponent) : result;
  }
  function integral() {
    need('_');
    const lo = arg();
    need('^');
    const hi = arg();
    openInts++;
    const body = src.startsWith('dx', pos) && !nextWord() ? constant(rat(1n, 1n)) : sum();
    openInts--;
    need('dx');
    return node([lo, hi], (x) => integrate((t) => body.at({ v: t }).v, lo.at(x).v, hi.at(x).v));
  }

  const tree = sum();
  if (pos < src.length) fail();
  return tree;
}

// One result per line: null (empty), 'Error', or a value.
function evaluateAll(sources) {
  const owner = new Map(); // variable name -> the line that declares it (the first one wins)
  const lines = sources.map((raw, i) => {
    const src = raw.replace(/\\ |\s/g, '');
    const [, name, body] = /^([A-Za-z][A-Za-z0-9]*)=(.*)$/.exec(src) || [];
    if (!name) return { src, body: src };
    if (RESERVED.has(name) || name.length > MAX_NAME || owner.has(name)) return { src, body: null };
    owner.set(name, i);
    return { src, body };
  });

  const done = [];
  function valueOf(i) {
    if (done[i] === undefined) {
      done[i] = 'Error'; // stands if the line fails, or if it leads back to itself
      if (lines[i].body !== null) {
        try {
          done[i] = parse(lines[i].body, (name) => {
            const v = owner.has(name) ? valueOf(owner.get(name)) : 'Error';
            return v === 'Error' ? fail() : v;
          }).at();
        } catch { /* anything unreadable or undefined is an Error line */ }
      }
    }
    return done[i];
  }
  return lines.map((line, i) => (line.src ? valueOf(i) : null));
}

// ---- Showing answers (as LaTeX) ----
function decimalLatex({ v }) {
  v = Number(v.toPrecision(15));
  if (v === 0) return '0';
  if (Math.abs(v) >= 1e15 || Math.abs(v) < 1e-6) {
    const [m, exp] = v.toExponential(10).split('e');
    return `${Number(m)}\\times10^{${Number(exp)}}`;
  }
  return String(Number(v.toFixed(10)));
}
// null when the answer is whole or is not a fraction.
function fractionLatex(a) {
  let { n, d } = a;
  if (!isExact(a)) {
    // Integrals and trig are approximate: accept a simple fraction they agree with.
    if (Math.abs(a.v) > 1000) return null;
    d = 1;
    while (d <= 1000 && Math.abs(a.v - Math.round(a.v * d) / d) > 1e-11) d++;
    if (d > 1000) return null;
    n = Math.round(a.v * d);
  }
  if (d <= 1 || d > 1e12 || n > 1e12 || n < -1e12) return null;
  return `${n < 0 ? '-' : ''}\\frac{${String(n).replace('-', '')}}{${d}}`;
}
