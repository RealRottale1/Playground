// The page: lines, typing, answers, saving and undo. The maths is in engine.js.
const MQ = MathQuill.getInterface(3);
const L = MQ.L, R = MQ.R;
const linesEl = document.getElementById('lines');
const STORE = 'math_pad';

// Words that turn into symbols, but only when they are the whole word.
const SYMBOLS = { pi: '\\pi', sqrt: '\\sqrt', root: '\\nthroot', nthroot: '\\nthroot', int: '\\int' };

const lines = []; // { el, field, fraction, ... } from top to bottom
let quiet = false; // true while we change fields ourselves, so edits are handled once at the end

// ---- Lines ----
function makeLine(latex = '', fraction = false) {
  const el = document.createElement('div');
  el.className = 'line';
  el.innerHTML = '<span class="number"></span><span class="field"></span><output class="answer"></output>'
    + '<button class="toggle" hidden></button><button class="remove" title="Delete line">×</button>';
  const [number, fieldEl, answer, toggle, remove] = el.children;
  const line = { el, number, answer, toggle, remove, fraction };

  const field = line.field = MQ.MathField(fieldEl, {
    spaceBehavesLikeTab: true,
    supSubsRequireOperand: true,
    charsThatBreakOutOfSupSub: '+-=<>',
    restrictMismatchedBrackets: true,
    overrideTypedText: (ch) => type(line, ch),
    handlers: {
      edit: () => commit(),
      enter: () => { insertLine(lines.indexOf(line) + 1); commit(); },
      upOutOf: () => step(line, -1),
      downOutOf: () => step(line, 1),
      moveOutOf: (dir) => {
        const next = lines[lines.indexOf(line) + dir];
        if (next) next.field.moveToDirEnd(-dir).focus();
      },
      deleteOutOf: (dir) => { if (dir === L && !field.latex()) removeLine(line, -1); },
    },
  });
  // MathQuill styles "sin" even inside "basin"; styleFunctions() does whole words only.
  field.__options.autoOperatorNames = { _maxLength: 0 };
  field.latex(latex);

  el.addEventListener('click', (e) => { if (!e.target.closest('button, .field')) field.focus(); });
  // Dragging the scroll bar must not start a text selection.
  fieldEl.addEventListener('mousedown', (e) => {
    if (e.target.matches('.mq-root-block') && e.offsetY >= e.target.clientHeight) e.stopPropagation();
  }, true);
  toggle.addEventListener('click', () => { line.fraction = !line.fraction; commit(); });
  remove.addEventListener('click', () => removeLine(line, 0));
  return line;
}

function quietly(change) {
  quiet = true;
  try { change(); } finally { quiet = false; }
}

function insertLine(at, latex, fraction) {
  quietly(() => {
    const line = makeLine(latex, fraction);
    linesEl.insertBefore(line.el, lines[at]?.el ?? null);
    lines.splice(at, 0, line);
    line.field.focus();
  });
}

// Everything below moves up one. `move` -1 puts the cursor on the line above, 0 on the one that moved up.
function removeLine(line, move) {
  const at = lines.indexOf(line);
  quietly(() => {
    if (lines.length === 1) {
      line.field.latex('');
    } else {
      line.el.remove();
      lines.splice(at, 1);
    }
    lines[Math.min(Math.max(at + move, 0), lines.length - 1)].field.focus();
  });
  commit();
}

// Up and down keep the cursor at the same place across, like a text editor.
function step(line, by) {
  const next = lines[lines.indexOf(line) + by];
  if (!next) return;
  const x = line.el.querySelector('.mq-cursor').getBoundingClientRect().left;
  const root = next.el.querySelector('.mq-root-block');
  next.field.focus();
  next.field.clickAt(x, root.getBoundingClientRect().top, root);
}

// ---- Typing: whole words become symbols ----
const isNameChar = (node) => node && /^[A-Za-z0-9]$/.test(node.ctrlSeq);
const typedAs = new WeakMap(); // symbol node -> the word that made it
let freshPi = null; // a π made by the last key press

function type(line, ch) {
  const { field } = line, { cursor } = field.__controller;
  quietly(() => {
    const letter = /[A-Za-z0-9]/.test(ch);
    if (letter && freshPi && cursor[L] === freshPi) { // "pi" was the start of a longer name
      field.keystroke('Backspace');
      field.typedText('pi');
    }
    freshPi = null;
    if (ch === '=') undoSymbolBeforeEquals(field, cursor);
    field.typedText(ch);
    if (letter && !undoSymbolInsideName(field, cursor)) makeSymbol(field, cursor);
  });
  commit();
}

function makeSymbol(field, cursor) {
  if (isNameChar(cursor[R])) return;
  let word = '';
  for (let n = cursor[L]; isNameChar(n); n = n[L]) word = n.ctrlSeq + word;
  word = word.replace(/^\d+/, ''); // the 2 in 2pi multiplies
  if (!Object.hasOwn(SYMBOLS, word)) return;
  for (const _ of word) field.keystroke('Backspace');
  field.cmd(SYMBOLS[word]);
  if (word === 'pi') freshPi = cursor[L];
  else typedAs.set(cursor.parent.parent, word);
}

// "interest" passes through "int", which becomes an integral with "erest" in its lower limit.
// These two put the name back: when "=" shows it is being declared, or once it matches a declared name.
// shortcut: a name starting with int/sqrt/root used above its declaration, before it is declared, stays a
// symbol; if that gets in the way, wait for the end of the word before converting.
function pendingName(cursor) {
  const symbol = cursor.parent.parent, first = symbol && symbol.getEnd(L);
  if (!typedAs.has(symbol) || cursor.parent !== first || cursor[R]) return null;
  if (symbol.getEnd(R) !== first && symbol.getEnd(R).latex()) return null;
  const rest = first.latex();
  return /^[A-Za-z0-9]+$/.test(rest) ? { symbol, word: typedAs.get(symbol) + rest } : null;
}
function undoSymbolBeforeEquals(field, cursor) {
  const p = pendingName(cursor);
  if (p && p.symbol.parent === field.__controller.root && !p.symbol[L] && !p.symbol[R]) field.latex(p.word);
}
function undoSymbolInsideName(field, cursor) {
  const p = pendingName(cursor);
  if (!p || !lines.some((l) => l.field.latex().startsWith(p.word + '='))) return false;
  cursor.insRightOf(p.symbol);
  field.keystroke('Shift-Left Backspace');
  field.typedText(p.word);
  return true;
}

// Function names are upright, like in Desmos.
function styleFunctions(el) {
  let run = [];
  const flush = () => {
    const word = run.map((n) => n.textContent).join('').replace(/^\d+/, '');
    for (const n of run) if (n.tagName === 'VAR') n.classList.toggle('mq-operator-name', Object.hasOwn(FUNCS, word));
    run = [];
  };
  for (const n of el.querySelectorAll('var, .mq-digit')) {
    let before = n.previousElementSibling;
    if (before?.matches('.mq-cursor')) before = before.previousElementSibling;
    if (before !== run.at(-1)) flush();
    run.push(n);
  }
  flush();
}

// ---- Answers ----
function showAnswer(line, result) {
  const fraction = result && result !== 'Error' ? fractionLatex(result) : null;
  const latex = !result ? '' : result === 'Error' ? 'Error' : '=' + (line.fraction && fraction || decimalLatex(result));
  line.toggle.hidden = !fraction;
  line.toggle.textContent = line.fraction ? '0.5' : '½';
  line.toggle.title = line.fraction ? 'Show as decimal' : 'Show as fraction';
  line.toggle.setAttribute('aria-label', line.toggle.title);
  if (latex === line.shown) return;
  line.shown = latex;
  line.answer.textContent = latex === 'Error' ? latex : '';
  if (latex && latex !== 'Error') MQ.StaticMath(line.answer.appendChild(document.createElement('span'))).latex(latex);
}

// ---- After every change: number, work out, save, remember for undo ----
let history = [], now = -1;

function commit() {
  if (quiet) return;
  const sources = lines.map((l) => l.field.latex());
  const results = evaluateAll(sources);
  lines.forEach((line, i) => {
    line.number.textContent = i + 1;
    line.field.setAriaLabel(`Line ${i + 1}`);
    line.remove.setAttribute('aria-label', `Delete line ${i + 1}`);
    styleFunctions(line.el.querySelector('.mq-editable-field'));
    showAnswer(line, results[i]);
  });
  // A wider answer leaves less room for the line, so bring the cursor back into view.
  lines[focusedIndex()]?.field.__controller.scrollHoriz();
  const state = JSON.stringify(lines.map((l, i) => [sources[i], l.fraction]));
  if (state === history[now]?.state) return;
  history = [...history.slice(Math.max(0, now - 499), now + 1), { state, at: focusedIndex() }];
  now = history.length - 1;
  save(state);
}

function save(state) {
  try { localStorage.setItem(STORE, state); } catch { /* storage is full or blocked: the pad still works */ }
}

const focusedIndex = () => lines.findIndex((l) => l.el.contains(document.activeElement));

function load(state) {
  quietly(() => {
    lines.splice(0).forEach((l) => l.el.remove());
    for (const [latex, fraction] of state) insertLine(lines.length, latex, fraction);
  });
}

function travel(by) {
  const to = history[now + by];
  if (!to) return;
  const at = (by < 0 ? history[now] : to).at;
  now += by;
  load(JSON.parse(to.state));
  lines[Math.min(Math.max(at, 0), lines.length - 1)].field.focus();
  commit();
  save(to.state);
}

// ---- Page-wide keys, paste and the blank paper ----
document.addEventListener('keydown', (e) => {
  if (!/^(Shift|CapsLock|[A-Za-z0-9])$/.test(e.key)) freshPi = null;
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const key = e.key.toLowerCase(), at = focusedIndex();
  if (key === 'backspace' && at >= 0) removeLine(lines[at], 0);
  else if (key === 'z') travel(e.shiftKey ? 1 : -1);
  else if (key === 'y') travel(1);
  else return;
  e.preventDefault();
  e.stopPropagation();
}, true);
document.addEventListener('mousedown', () => { freshPi = null; }, true);

// Pasting several lines of text fills several lines of the pad.
document.addEventListener('paste', (e) => {
  const rows = e.clipboardData.getData('text').trim().split(/\r?\n/), at = focusedIndex();
  if (rows.length < 2 || at < 0) return;
  e.preventDefault();
  e.stopPropagation();
  quietly(() => lines[at].field.write(rows[0]));
  rows.slice(1).forEach((row, i) => insertLine(at + 1 + i, ''));
  quietly(() => rows.slice(1).forEach((row, i) => lines[at + 1 + i].field.write(row)));
  commit();
}, true);

document.getElementById('blank').addEventListener('click', () => { insertLine(lines.length); commit(); });

// ---- Start ----
function saved() {
  try {
    const state = JSON.parse(localStorage.getItem(STORE));
    if (state.length && state.every(([latex]) => typeof latex === 'string')) return state;
  } catch { /* nothing saved yet, or not readable */ }
  return [[''], [''], ['']];
}
load(saved().map(([latex, fraction]) => [latex, !!fraction]));
lines[0].field.focus();
commit();
