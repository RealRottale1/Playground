'use strict';
// Menus, panels, dialogs, shortcuts and startup.

const $ = (id) => document.getElementById(id);
const all = (sel) => [...document.querySelectorAll(sel)];

// ---------- messages ----------
let toastTimer = 0;
notify = (msg) => {
  $('toast').textContent = msg;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 4000);
};

// ---------- tools ----------
const TOOLS = [
  ['pen', 'Pen', 'P', '<path fill="#ffc83d" d="M7 17 18 6l5 5-11 11z"/><path fill="#f3d7ac" d="m7 17-3 8 8-3z"/><path fill="#222" d="m5 22-1 3 3-1z"/><path fill="#e8607a" d="m18 6 3-3 5 5-3 3z"/>'],
  ['eraser', 'Eraser', 'E', '<path fill="#e8607a" d="M13 4h12l-6 13H7z"/><path fill="#b23a55" d="M7 17h12v7H7zM19 17l6-13v7l-6 13z"/>'],
  ['bucket', 'Bucket', 'F', '<path fill="#8d99a3" d="m5 13 10-9 9 9-10 11z"/><path fill="#5cb8ec" d="M5 13h19l2 4v7h-4v-7l-8 7z"/>'],
  ['line', 'Line', 'L', '<path stroke="#ddd" stroke-width="3" d="M5 25 25 5"/>'],
  ['box', 'Box', 'R', '<path fill="none" stroke="#ddd" stroke-width="3" d="M5 5h20v20H5z"/>'],
  ['circle', 'Circle', 'C', '<circle cx="15" cy="15" r="10.5" fill="none" stroke="#ddd" stroke-width="3"/>'],
  ['swap', 'Swap', 'S', '<path fill="#e8607a" d="M4 4h12v12H4z"/><path fill="#5cb8ec" d="M14 14h12v12H14z"/><path fill="none" stroke="#fff" stroke-width="2" d="M19 5h5v6m-3-3 3 3 3-3M11 25H6v-6m-3 3 3-3 3 3"/>'],
  ['blend', 'Blend', 'B', '<defs><linearGradient id="bg"><stop stop-color="#f0663f"/><stop offset="1" stop-color="#b44df0"/></linearGradient></defs><path fill="url(#bg)" stroke="#ddd" stroke-width="2" d="M4 6h22v18H4z"/>'],
  ['select', 'Box select', 'M', '<path fill="#bcd3da55" stroke="#fff" stroke-width="2" stroke-dasharray="4 3" d="M5 5h20v20H5z"/>'],
  ['lasso', 'Lasso select', 'Q', '<path fill="#bcd3da55" stroke="#fff" stroke-width="2" stroke-dasharray="4 3" d="M15 5c7 0 11 3 10 8s-6 7-11 6-9-2-9-6 4-8 10-8z"/><path fill="none" stroke="#fff" stroke-width="2" d="M9 18c-2 3 3 3 1 8"/>'],
  ['picker', 'Eyedropper', 'I', '<path fill="#5cb8ec" d="m5 25 1-5L16 10l4 4-10 10z"/><path fill="#555" stroke="#ddd" d="m15 7 3 0 4-4 5 5-4 4v3l-2 2-8-8z"/>'],
];
for (const [id, name, key, icon] of TOOLS) {
  const b = document.createElement('button');
  b.dataset.tool = id;
  b.title = `${name} (${key})`;
  b.setAttribute('aria-label', name);
  b.innerHTML = `<svg viewBox="0 0 30 30" aria-hidden="true">${icon}</svg>`;
  b.onclick = () => setTool(id);
  $('toolGrid').append(b);
}
onToolChange = () => {
  const t = opts.tool;
  for (const b of all('[data-tool]')) b.setAttribute('aria-pressed', b.dataset.tool === t);
  for (const el of all('[data-for]')) el.hidden = !el.dataset.for.split(' ').includes(t);
  $('toolName').textContent = TOOLS.find((x) => x[0] === t)[1] + ':';
  $('sizeBox').hidden = !SIZED[t];
  $('opacityBox').hidden = t === 'eraser' || t === 'picker' || !!SELECT[t];
};
onSelChange = () => {
  for (const b of all('[data-sel]')) b.disabled = !doc.sel;
  all('#options [data-do=paste]')[0].disabled = !clip;
};

// ---------- options, size, colour ----------
for (const c of all('[data-opt]')) c.onchange = () => { opts[c.dataset.opt] = c.checked; };
$('grid').onchange = () => { view.grid = $('grid').checked; requestRender(); };

function setNum(key, v) { // size in pixels, opacity in percent
  if (!Number.isFinite(v)) return;
  if (key === 'size') opts.size = clamp(Math.round(v), 1, 512);
  else opts.opacity = clamp(v, 1, 100) / 100;
  showNums();
}
function showNums() {
  for (const i of all('[data-num]')) {
    if (i === document.activeElement && i.type === 'number') continue; // do not fight typing
    i.value = i.dataset.num === 'size' ? opts.size : Math.round(opts.opacity * 100);
  }
  for (const o of all('.opacityOut')) o.textContent = Math.round(opts.opacity * 100) + '%';
  requestRender();
}
for (const i of all('[data-num]')) {
  i.oninput = () => { if (i.value) setNum(i.dataset.num, +i.value); };
  i.onchange = () => { i.blur(); showNums(); };
}

function loadColors(key) {
  try {
    const v = JSON.parse(localStorage.getItem('pixel-editor.' + key));
    return Array.isArray(v) ? v.filter((c) => /^#[0-9a-f]{8}$/.test(c)).slice(0, 10) : [];
  } catch { return []; }
}
const palettes = { recent: loadColors('recent'), saved: loadColors('saved') }; // "#rrggbbaa"
const currentColor = () => opts.hex + Math.round(opts.opacity * 255).toString(16).padStart(2, '0');
function setColor(hex, opacity) {
  opts.hex = hex; $('color').value = hex;
  setNum('opacity', opacity * 100);
}
function showPalette(key) {
  try { localStorage.setItem('pixel-editor.' + key, JSON.stringify(palettes[key])); } catch { /* storage off: keep for this visit */ }
  $(key).replaceChildren(...palettes[key].map((c) => {
    const b = document.createElement('button');
    b.style.setProperty('--c', c);
    b.title = c + (key === 'saved' ? ' (right-click to remove)' : '');
    b.setAttribute('aria-label', 'Use color ' + c);
    b.onclick = () => setColor(c.slice(0, 7), parseInt(c.slice(7), 16) / 255);
    b.oncontextmenu = (e) => {
      e.preventDefault();
      if (key === 'saved') { palettes.saved = palettes.saved.filter((x) => x !== c); showPalette('saved'); }
    };
    return b;
  }));
  $('saveColor').disabled = palettes.saved.length >= 10;
  $('saveColor').title = palettes.saved.length >= 10 ? 'All 10 places are used. Right-click a saved color to remove it.' : 'Keep the current color';
}
$('color').oninput = () => { opts.hex = $('color').value; };
onPick = setColor;
onUse = () => {
  const c = currentColor();
  if (palettes.recent[0] === c) return;
  palettes.recent = [c, ...palettes.recent.filter((x) => x !== c)].slice(0, 10);
  showPalette('recent');
};

// ---------- layers ----------
const activeInOrder = () => doc.layers.filter((l) => doc.active.includes(l.id));
const topActive = () => layerById(doc.active[doc.active.length - 1]); // the layer clicked last

// Run a layer change as one undo step. Any selection is put down first.
function layerEdit(fn) {
  if (drag || tx) return;
  attempt(() => { begin(); doc.sel = null; fn(); markAll(); finish(true); });
}
function uniqueName(base) {
  let n = doc.layers.length;
  while (doc.layers.some((l) => l.name === `${base} ${n}`)) n++;
  return `${base} ${n}`;
}
function insertLayer(l) { // above the current layer
  const i = doc.layers.indexOf(topActive());
  doc.layers = doc.layers.toSpliced(i + 1, 0, l);
  doc.active = [l.id];
}
function setActive(id, multi) {
  if (drag) return;
  if (multi && doc.active.includes(id)) {
    if (doc.active.length > 1) doc.active = doc.active.filter((x) => x !== id);
  } else doc.active = multi ? [...doc.active, id] : [id];
  if (doc.sel && doc.sel.float) dropSel(); // moved pixels stay on the layers they came from
  showLayers();
}
function merge(dir, everything) {
  const i = doc.layers.indexOf(topActive());
  let group = activeInOrder();
  if (everything) group = dir > 0 ? doc.layers.slice(i) : doc.layers.slice(0, i + 1);
  else if (group.length < 2) group = dir > 0 ? doc.layers.slice(i, i + 2) : doc.layers.slice(Math.max(0, i - 1), i + 1);
  if (group.length < 2) return notify(`There is no layer ${dir > 0 ? 'above' : 'below'} to merge with.`);
  const hidden = group.find((l) => !l.visible);
  if (hidden) return notify(`"${hidden.name}" is hidden. Show it before merging.`);
  const keep = dir > 0 ? group[group.length - 1] : group[0];
  return layerEdit(() => {
    const merged = { ...keep, opacity: 1, tiles: mergeTiles(group) };
    doc.layers = doc.layers.filter((l) => l === keep || !group.includes(l)).map((l) => (l === keep ? merged : l));
    doc.active = [keep.id];
  });
}
function moveLayer(id, targetId, above) {
  if (id === targetId) return;
  layerEdit(() => {
    const l = layerById(id), rest = doc.layers.filter((x) => x !== l);
    doc.layers = rest.toSpliced(rest.findIndex((x) => x.id === targetId) + (above ? 1 : 0), 0, l);
  });
}
function rename(id) {
  const li = $('layers').querySelector(`[data-id="${id}"]`), l = layerById(id), input = document.createElement('input');
  input.type = 'text'; input.value = l.name; input.className = 'name'; input.maxLength = 60;
  input.setAttribute('aria-label', 'Layer name');
  li.draggable = false;
  li.querySelector('.name').replaceWith(input);
  input.select();
  let done = false;
  const end = (save) => {
    if (done) return;
    done = true;
    const name = input.value.trim();
    if (save && name && name !== l.name) layerEdit(() => patchLayer(id, { name })); else showLayers();
  };
  input.onblur = () => end(true);
  input.onkeydown = (e) => { if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); };
}

const THUMB = 34;
function drawThumb(canvas, l) {
  const f = Math.max(doc.w, doc.h) / THUMB, w = Math.max(1, Math.round(doc.w / f)), h = Math.max(1, Math.round(doc.h / f));
  canvas.width = w; canvas.height = h;
  canvas.style.width = w + 'px'; canvas.style.height = h + 'px'; canvas.style.margin = `${(THUMB - h) / 2}px ${(THUMB - w) / 2}px`;
  const px = composite([{ ...l, visible: true }], scaleMap(doc.w, w), scaleMap(doc.h, h));
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer), w, h), 0, 0);
}
let draggedLayer = 0;
function showLayers() {
  $('layerCount').textContent = `(${doc.layers.length})`;
  $('layers').replaceChildren(...doc.layers.toReversed().map((l) => {
    const li = document.createElement('li'), eye = document.createElement('button');
    const thumb = document.createElement('canvas'), name = document.createElement('span');
    li.dataset.id = l.id;
    li.draggable = true;
    li.classList.toggle('off', !l.visible);
    li.setAttribute('aria-selected', doc.active.includes(l.id));
    li.title = 'Shift+click to select several. Drag to reorder. Double-click to rename.';
    eye.className = 'eye';
    eye.title = l.visible ? 'Hide' : 'Show';
    eye.setAttribute('aria-label', `${eye.title} ${l.name}`);
    eye.onclick = (e) => { e.stopPropagation(); layerEdit(() => patchLayer(l.id, { visible: !l.visible })); };
    name.className = 'name'; name.textContent = l.name;
    drawThumb(thumb, l);
    li.append(eye, thumb, name);
    li.onclick = (e) => { if (e.detail < 2) setActive(l.id, e.shiftKey); };
    li.ondragstart = (e) => { draggedLayer = l.id; e.dataTransfer.setData('text/plain', l.name); };
    li.ondragend = () => { draggedLayer = 0; unmark(); };
    return li;
  }));
  const o = Math.round(topActive().opacity * 100);
  $('layerOpacity').value = o; $('layerOpacityOut').textContent = o + '%';
}
// The row nearest the mouse, and whether the dragged layer would land above it.
function dropSpot(e) {
  const rows = [...$('layers').children], mid = (r) => { const b = r.getBoundingClientRect(); return b.top + b.height / 2; };
  const row = rows.find((r) => e.clientY < mid(r));
  return row ? { row, above: true } : { row: rows[rows.length - 1], above: false };
}
function unmark() { for (const li of $('layers').children) li.classList.remove('before', 'after'); }
$('layers').ondragenter = $('layers').ondragover = (e) => {
  if (!draggedLayer) return;
  e.preventDefault(); unmark();
  const { row, above } = dropSpot(e);
  row.classList.add(above ? 'before' : 'after');
};
$('layers').ondragleave = (e) => { if (!$('layers').contains(e.relatedTarget)) unmark(); };
$('layers').ondrop = (e) => {
  if (!draggedLayer) return;
  e.preventDefault(); unmark();
  const { row, above } = dropSpot(e);
  moveLayer(draggedLayer, +row.dataset.id, above);
};
// Selecting rebuilds the rows, so a double-click is caught on the list instead of the row.
$('layers').ondblclick = (e) => { const li = e.target.closest('li'); if (li && !e.target.closest('.eye, input')) rename(+li.dataset.id); };
$('layerOpacity').oninput = () => {
  if (drag) return;
  if (!tx) begin();
  for (const id of doc.active) patchLayer(id, { opacity: $('layerOpacity').value / 100 });
  $('layerOpacityOut').textContent = $('layerOpacity').value + '%';
  markAll(); requestRender();
};
$('layerOpacity').onchange = () => { if (tx && !drag) finish(true); };

// ---------- after every change ----------
let lastSize = '', saveTimer = 0, unsaved = false, saving = false;
onCommit = () => {
  if (!SELECT[opts.tool]) doc.sel = null; // undo can bring a selection back while another tool is in use
  const size = doc.w + 'x' + doc.h;
  if (size !== lastSize) { lastSize = size; if (view.w) fitView(); }
  showLayers(); onSelChange(); showInfo(); requestRender(); queueSave();
};
function showInfo() {
  for (const b of all('[data-do=undo]')) b.disabled = !undoStack.length;
  for (const b of all('[data-do=redo]')) b.disabled = !redoStack.length;
  $('info').textContent = `Canvas: ${doc.w} × ${doc.h}` + (hover && inDoc(hover.p) ? `   X: ${hover.p.x} Y: ${hover.p.y}` : '');
}
function queueSave() {
  unsaved = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(autosave, 800);
}
async function autosave() {
  if (saving || drag || tx) return queueSave();
  saving = true; unsaved = false;
  try {
    await saveAuto(docName());
    $('autosave').textContent = 'Autosaved in this browser';
  } catch (e) {
    unsaved = true;
    $('autosave').textContent = 'Autosave failed. Use File > Save project.';
    console.error(e);
  }
  saving = false;
  return undefined;
}
addEventListener('beforeunload', (e) => { if (unsaved || saving) e.preventDefault(); });

// ---------- dialogs ----------
const docName = () => $('docName').value.trim() || 'untitled';
const fileName = (ext) => docName().replace(/[\\/:*?"<>|]/g, '_') + '.' + ext;
for (const b of all('[data-close]')) b.onclick = () => b.closest('dialog').close('');
for (const d of all('dialog')) d.oncancel = () => { d.returnValue = ''; };

let creating = false, anchor = [0.5, 0.5];
for (const y of [0, 0.5, 1]) for (const x of [0, 0.5, 1]) {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('aria-label', `${['top', 'middle', 'bottom'][y * 2]} ${['left', 'center', 'right'][x * 2]}`);
  b.onclick = () => { anchor = [x, y]; showSizeDialog(); };
  b.dataset.at = [x, y];
  $('anchor').append(b);
}
const resizeMode = () => document.querySelector('[name=mode]:checked').value;
function showSizeDialog() {
  const w = +$('newW').value, h = +$('newH').value, scale = resizeMode() === 'scale';
  for (const b of all('#anchor button')) b.setAttribute('aria-pressed', b.dataset.at === String(anchor));
  $('anchorRow').hidden = scale;
  $('newH').disabled = $('lockSize').checked;
  const loses = !creating && (w < doc.w || h < doc.h);
  const uneven = scale && (w % doc.w || h % doc.h);
  $('sizeWarn').className = loses || (uneven && !creating) ? 'warn' : '';
  $('sizeWarn').textContent = creating ? 'Your current drawing is replaced. Undo brings it back.'
    : loses ? (scale ? '⚠ You may lose data: scaling down drops detail. You can undo this.' : '⚠ You may lose data: anything outside the new size is cut off. You can undo this.')
      : uneven ? 'No data is lost, but this is not a whole multiple, so some pixels will look bigger than others.'
        : 'No data will be lost. You can undo this.';
  $('sizeOk').textContent = creating ? 'Create' : loses ? 'Resize anyway' : 'Resize';
}
function openSize(isNew) {
  if (drag) return;
  creating = isNew;
  $('sizeTitle').textContent = isNew ? 'New drawing' : 'Canvas size';
  $('newW').value = isNew ? 32 : doc.w; $('newH').value = isNew ? 32 : doc.h;
  $('lockSize').checked = isNew || doc.w === doc.h;
  $('resizeMode').hidden = isNew;
  showSizeDialog();
  $('sizeDialog').returnValue = '';
  $('sizeDialog').showModal();
  $('newW').select();
}
for (const id of ['newW', 'lockSize']) $(id).addEventListener('input', () => { if ($('lockSize').checked) $('newH').value = $('newW').value; showSizeDialog(); });
$('newH').oninput = showSizeDialog;
for (const r of all('[name=mode]')) r.onchange = showSizeDialog;
$('sizeDialog').onclose = () => {
  if ($('sizeDialog').returnValue !== 'ok') return;
  const w = +$('newW').value, h = +$('newH').value;
  if (creating) { $('docName').value = 'untitled'; replaceDoc(w, h, [newLayer('Background')]); } else attempt(() => resizeDoc(w, h, resizeMode(), ...anchor));
};
function replaceDoc(w, h, layers) {
  layerEdit(() => Object.assign(doc, { w, h, layers, active: [layers[layers.length - 1].id] }));
  if (view.w) fitView();
}

function showExport() {
  const s = +$('scale').value, f = $('format').value;
  $('exportInfo').textContent = `Image size: ${doc.w * s} × ${doc.h * s}` + (f === 'jpg' || f === 'bmp' ? '. Transparent areas become white.' : '');
}
$('scale').onchange = $('format').onchange = showExport;
$('exportDialog').onclose = async () => {
  if ($('exportDialog').returnValue !== 'ok') return;
  const f = $('format').value;
  try { download(await EXPORTS[f](+$('scale').value), fileName(f)); } catch (e) { notify('Download failed. ' + e.message); }
};

// ---------- files ----------
$('openFile').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const p = await decodeProject(file);
    $('docName').value = p.name;
    replaceDoc(p.w, p.h, p.layers);
  } catch (err) { console.error(err); notify(`Could not open "${file.name}". It is damaged or not a project file.`); }
};
$('imageFile').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const i = await importImage(file);
    layerEdit(() => {
      const l = newLayer(file.name.replace(/\.[^.]+$/, '') || 'Image');
      insertLayer(l);
      stamp(edit(l.id), i.px, i.w, i.h, i.x, i.y, i.w, i.h);
    });
  } catch (err) { console.error(err); notify(`Could not read "${file.name}" as an image.`); }
};
$('docName').onchange = queueSave;

// ---------- commands ----------
const COMMANDS = {
  new: () => openSize(true),
  open: () => $('openFile').click(),
  save: async () => { try { download(await encodeProject(docName()), fileName('pixel')); } catch (e) { notify('Save failed. ' + e.message); } },
  import: () => $('imageFile').click(),
  resize: () => openSize(false),
  export: () => { showExport(); $('exportDialog').returnValue = ''; $('exportDialog').showModal(); },
  undo: () => { if (!drag) undo(); },
  redo: () => { if (!drag) redo(); },
  flipX: () => flipSel(true),
  flipY: () => flipSel(false),
  copy: copySel,
  cut: () => { if (copySel()) deleteSel(); },
  paste: pasteClip,
  delete: deleteSel,
  zoomIn: () => zoomTo(view.zoom * 1.25),
  zoomOut: () => zoomTo(view.zoom / 1.25),
  fit: fitView,
  addLayer: () => layerEdit(() => insertLayer(newLayer(uniqueName('Layer')))),
  copyLayer: () => layerEdit(() => {
    const copies = activeInOrder().map((l) => ({ ...newLayer(l.name + ' copy', l.tiles), visible: l.visible, opacity: l.opacity }));
    const at = doc.layers.lastIndexOf(activeInOrder().at(-1)) + 1;
    doc.layers = doc.layers.toSpliced(at, 0, ...copies);
    doc.active = copies.map((l) => l.id);
  }),
  deleteLayer: () => {
    if (doc.active.length === doc.layers.length) return notify('A drawing needs at least one layer.');
    return layerEdit(() => {
      const at = doc.layers.findIndex((l) => doc.active.includes(l.id));
      doc.layers = doc.layers.filter((l) => !doc.active.includes(l.id));
      doc.active = [doc.layers[Math.max(0, at - 1)].id];
    });
  },
  renameLayer: () => rename(topActive().id),
  mergeUp: () => merge(1, false),
  mergeDown: () => merge(-1, false),
  mergeAllUp: () => merge(1, true),
  mergeAllDown: () => merge(-1, true),
  saveColor: () => {
    const c = currentColor();
    if (palettes.saved.length < 10 && !palettes.saved.includes(c)) { palettes.saved.push(c); showPalette('saved'); }
  },
};
for (const b of all('[data-do]')) b.addEventListener('click', () => { $('fileMenu').open = false; COMMANDS[b.dataset.do](); });
addEventListener('pointerdown', (e) => { if (!$('fileMenu').contains(e.target)) $('fileMenu').open = false; });

const toggle = (id) => () => (id === 'grid' ? $('grid') : all(`[data-opt=${id}]`)[0]).click();
const KEYS = {
  ...Object.fromEntries(TOOLS.map(([id, , key]) => [key.toLowerCase(), () => setTool(id)])),
  x: toggle('mirrorX'), y: toggle('mirrorY'), g: toggle('grid'),
  '[': () => setNum('size', opts.size - 1), ']': () => setNum('size', opts.size + 1),
  '+': COMMANDS.zoomIn, '=': COMMANDS.zoomIn, '-': COMMANDS.zoomOut, 0: fitView,
  delete: deleteSel, backspace: deleteSel,
  escape: () => { if (!abortDrag()) dropSel(); },
};
const CMD_KEYS = {
  z: COMMANDS.undo, 'shift+z': COMMANDS.redo, y: COMMANDS.redo, c: copySel, x: COMMANDS.cut, v: pasteClip,
  a: selectAll, s: COMMANDS.save, o: COMMANDS.open,
};
addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]') || e.target.matches('input[type=text], input[type=number], select')) return;
  const k = e.key.toLowerCase(), cmd = e.metaKey || e.ctrlKey;
  const run = cmd ? CMD_KEYS[(e.shiftKey ? 'shift+' : '') + k] : e.altKey ? null : KEYS[k];
  if (!run) return;
  e.preventDefault();
  run();
});

// ---------- mouse ----------
stage.addEventListener('pointerdown', (e) => {
  if (document.activeElement) document.activeElement.blur();
  try { stage.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
  press(e);
});
stage.addEventListener('pointermove', (e) => {
  move(e);
  const hit = drag ? null : hitSel(e.offsetX, e.offsetY);
  stage.style.cursor = drag && drag.kind === 'pan' ? 'grabbing' : drag ? stage.style.cursor
    : hit === 'move' ? 'move' : hit !== null ? CURSORS[hit] + '-resize' : inDoc(hover.p) ? 'crosshair' : 'grab';
  showInfo();
});
stage.addEventListener('pointerup', release);
stage.addEventListener('pointercancel', abortDrag);
stage.addEventListener('pointerleave', () => { hover = null; showInfo(); requestRender(); });
stage.addEventListener('contextmenu', (e) => e.preventDefault());
stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) zoomTo(view.zoom * Math.exp(-e.deltaY * 0.01), e.offsetX, e.offsetY); // pinch
  else panBy(-e.deltaX, -e.deltaY);
}, { passive: false });

// The slider is logarithmic, so each step zooms by the same factor.
$('zoom').oninput = () => zoomTo(minZoom() * (MAX_ZOOM / minZoom()) ** ($('zoom').value / 1000));
const paintTools = drawOverlay;
drawOverlay = () => {
  paintTools();
  $('zoom').value = 1000 * Math.log(view.zoom / minZoom()) / Math.log(MAX_ZOOM / minZoom());
  $('zoomOut').textContent = view.zoom < 0.1 ? (view.zoom * 100).toFixed(1) + '%' : Math.round(view.zoom * 100) + '%';
};

// ---------- start ----------
(async () => {
  const blank = newLayer('Background');
  Object.assign(doc, { layers: [blank], active: [blank.id] });
  $('docName').value = 'untitled';
  let found = false;
  try {
    const b = await loadAuto();
    if (b) {
      const p = await decodeProject(b);
      Object.assign(doc, { w: p.w, h: p.h, layers: p.layers, active: [p.layers[p.layers.length - 1].id] });
      $('docName').value = p.name;
      found = true;
    }
  } catch (e) { console.error(e); notify('The autosaved drawing could not be restored.'); }
  lastSize = doc.w + 'x' + doc.h;
  setTool('pen'); setColor('#000000', 1); showPalette('recent'); showPalette('saved');
  showLayers(); onSelChange(); showInfo();
  new ResizeObserver(resizeStage).observe(stage.parentElement);
  document.body.dataset.ready = '1';
  if (!found) openSize(true);
})();
