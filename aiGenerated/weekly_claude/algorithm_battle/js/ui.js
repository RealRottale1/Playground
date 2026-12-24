'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const HISTORY = 3000;                 // turns you can rewind; older ones scroll off and are dropped
  const COLW = 4;                       // History column width per turn (same as the 3D war sim)
  const SIZE_SOFT = [10, 120], SIZE_HARD = [4, 200];
  const GLOW_FADE_MS = 1500;            // a stuck team's glow dies out over this long
  const DRAG_PX = 4;                    // pointer travel that turns a click into a drag
  const BOMB_FUSE = 10;                 // turns from drop to detonation

  const els = {
    gridType: $('gridType'), sizeRange: $('sizeRange'), sizeNum: $('sizeNum'),
    algoSearch: $('algoSearch'), algoList: $('algoList'), placeTeam: $('placeTeam'), placing: $('placing'),
    teamList: $('teamList'), sizeOrder: $('sizeOrder'), speed: $('speed'), speedOut: $('speedOut'),
    play: $('playBtn'), back: $('back'), fwd: $('fwd'), reset: $('resetBtn'), status: $('status'), turn: $('turn'),
    board: $('board'), tooltip: $('tooltip'), banner: $('banner'),
    bturn: $('bturn'), boardEmpty: $('boardEmpty'), boardBody: $('boardBody'), bar: $('bar'), rank: $('rank'),
    weaponList: $('weaponList'), bombR: $('bombR'), laserW: $('laserW'), wallW: $('wallW'), boltN: $('boltN'), freezeT: $('freezeT'),
    tname: $('tname'), tcolor: $('tcolor'), addTeam: $('addTeam'),
    tl: $('tl'), tlwrap: $('tlwrap'), stTiles: $('stTiles'), stGrid: $('stGrid'),
    zoom: $('zoom'), zoomOut: $('zoomOut'), fit: $('fit'), shuffle: $('shuffle'), shuffleBoard: $('shuffleBoard'),
  };

  const renderer = new Renderer(els.board);
  const teams = new Map();              // team id -> { color }
  let nextTeam = 1;
  let grid, engine;
  let selected = ALGOS[0].key;
  let playing = false, viewFrame = 0, acc = 0, last = performance.now();
  let hoverTeam = -1, boardHover = -1, drag = null, scrubbing = false;
  let teamSig = '', lastUi = 0, lastTl = 0, st = null;
  const glow = new Map();               // team -> 0..1

  /* ---------------- board ---------------- */
  for (const [v, label] of GRID_TYPES) els.gridType.add(new Option(label, v));
  els.sizeRange.min = SIZE_SOFT[0]; els.sizeRange.max = SIZE_SOFT[1];
  els.sizeNum.min = SIZE_HARD[0]; els.sizeNum.max = SIZE_HARD[1];

  function newBoard() {
    const size = Math.max(SIZE_HARD[0], Math.min(SIZE_HARD[1], Math.round(+els.sizeNum.value) || 40));
    els.sizeNum.value = size; els.sizeRange.value = size;
    grid = buildGrid(els.gridType.value, size);
    renderer.zoom = 1; renderer.panX = renderer.panY = 0;
    renderer.setGrid(grid);
    syncZoomUi();
    clearGame();
  }
  function clearGame() {
    engine = new Engine(grid);
    if (!els.sizeOrder.checked) engine.setOrder(false);
    teams.clear(); glow.clear();
    teamsVersion++;
    els.tcolor.value = freeColor();
    showRight('teams');
    playing = false; viewFrame = 0;
    renderer.invalidate();
    teamSig = '';
  }
  els.gridType.addEventListener('change', newBoard);
  els.sizeRange.addEventListener('input', () => { els.sizeNum.value = els.sizeRange.value; });
  els.sizeRange.addEventListener('change', newBoard);
  els.sizeNum.addEventListener('change', newBoard);

  /* ---------------- teams ---------------- */
  // Colour not used by any placed algorithm or named team.
  function freeColor() {
    const used = new Set();
    for (const u of engine.units) used.add(teams.get(u.team).color);
    for (const v of teams.values()) if (v.name && !v.deleted) used.add(v.color);
    return PALETTE.find((c) => !used.has(c)) || randomColor();
  }
  // A solo team: one algorithm on its own. Named teams come from "Add team".
  function newTeam() {
    const id = nextTeam++;
    teams.set(id, { color: freeColor() });
    return id;
  }
  let teamsVersion = 0;                 // bumps when named teams are added or deleted
  const teamColor = (t) => teams.get(t).color;
  function unitLabel(u) {
    const same = engine.units.filter((v) => v.key === u.key);
    return same.length > 1 ? `${u.algo.name} ${same.indexOf(u) + 1}` : u.algo.name;
  }
  function teamMembers(vf) {
    const m = new Map();
    for (const u of engine.units) {
      if (u.placed > vf) continue;
      const t = engine.unitTeamAt(u, vf);
      if (!m.has(t)) m.set(t, []);
      m.get(t).push(u);
    }
    return m;
  }
  const teamName = (t, members) => teams.get(t).name || members.map(unitLabel).join(' + ');

  /* ---------------- tile counts per turn (feeds History + rank board) ---------------- */
  // fc[f][unitId] = tiles that unit held at the end of turn f.
  let fc = [], fcEnd = [], fcEngine = null, fcRev = -1;
  function syncCounts() {
    if (fcEngine !== engine || fcRev !== engine.rev) { fc = []; fcEnd = []; fcEngine = engine; fcRev = engine.rev; }
    const keep = Math.min(fc.length, engine.frame + 1);
    fc.length = fcEnd.length = keep;
    if (keep && fcEnd[keep - 1] !== engine.frameEnd[keep - 1]) { fc.length--; fcEnd.length--; } // placed at the live turn
    for (let f = fc.length; f <= engine.frame; f++) {
      const a = new Int32Array(engine.units.length);
      let from = 0;
      if (f > 0) { a.set(fc[f - 1]); from = engine.frameEnd[f - 1]; }
      for (let i = from; i < engine.frameEnd[f]; i++) { const v = engine.logUnit[i]; if (v >= 0) a[v]++; else if (v !== WALL_LOG) a[-1 - v]--; }
      fc.push(a); fcEnd.push(engine.frameEnd[f]);
    }
  }
  function teamCounts(f, tu) {
    const m = new Map(), a = fc[f];
    for (let u = 0; u < a.length; u++) if (engine.units[u].placed <= f) m.set(tu[u], (m.get(tu[u]) || 0) + a[u]);
    return m;
  }
  // Teams that took a tile during turn f (at turn 0: everything placed).
  function activeTeams(f, tu) {
    const s = new Set(), from = f > 0 ? engine.frameEnd[f - 1] : 0;
    for (let i = from; i < engine.frameEnd[f]; i++) if (engine.logUnit[i] >= 0) s.add(tu[engine.logUnit[i]]);
    return s;
  }

  function computeStats(vf) {
    syncCounts();
    const tu = engine.units.map((u) => engine.unitTeamAt(u, vf));
    const members = teamMembers(vf), counts = teamCounts(vf, tu);
    let claimed = 0;
    for (const n of counts.values()) claimed += n;
    const order = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const rank = new Map();
    order.forEach(([t, n], i) => rank.set(t, i > 0 && n === order[i - 1][1] ? rank.get(order[i - 1][0]) : i + 1));
    const active = activeTeams(vf, tu); // drives the glow: nobody moves on the final turn, so all glow fades out
    // Stuck = stopped before the end. On the final turn judge by the turn before, so finishers aren't "stuck".
    const lastMoved = engine.ended && vf === engine.frame && vf > 0 ? activeTeams(vf - 1, tu) : active;
    const frozen = frozenAt(vf);
    const stuck = (t) => vf > 0 && !lastMoved.has(t) && !frozen.has(t);
    return { vf, owner: engine.ownerAt(vf), tu, members, counts, order, rank, active, stuck, frozen, claimed, total: grid.n };
  }

  // Newest 10 tiles per team at turn vf.
  function recentCells(vf, tu) {
    const out = [], seen = new Map();
    const stop = Math.max(0, engine.frameEnd[vf] - 6000);
    for (let i = engine.frameEnd[vf] - 1; i >= stop; i--) {
      const v = engine.logUnit[i];
      if (v < 0) continue;
      const t = tu[v], n = seen.get(t) || 0;
      if (n >= 10) continue;
      seen.set(t, n + 1);
      // Destroyed since (wall, bomb...): it just stops glowing. Don't backfill with older tiles, or the glow
      // jumps back onto old tiles beside the wall and stays there.
      if (st.owner[engine.logCell[i]] !== v) continue;
      out.push({ c: engine.logCell[i], t, age: n });
    }
    return out.reverse();
  }

  // Tiles taken on the newest turn grow from a dot to full size over one turn (only while playing).
  let lastTickAt = 0;
  function growing(now) {
    const ms = 1000 / tps();
    if (!playing || viewFrame !== engine.frame || viewFrame === 0 || !(ms > 20)) return null;
    const p = (now - lastTickAt) / ms;
    if (p >= 1) return null;
    const cells = [];
    for (let i = engine.frameEnd[viewFrame - 1]; i < engine.frameEnd[viewFrame]; i++) {
      const v = engine.logUnit[i], c = engine.logCell[i];
      if (v >= 0 && st.owner[c] === v) cells.push(c);
    }
    return { cells: new Set(cells), p: 1 - (1 - p) ** 2 }; // ease out
  }

  /* ---------------- going live again after a rewind ---------------- */
  // Any change made while looking at the past replays the game to that turn and drops the old future.
  function ensureLive() {
    if (viewFrame < engine.frame) { engine.syncTo(viewFrame); renderer.invalidate(); teamSig = ''; }
    viewFrame = engine.frame;
  }

  /* ---------------- toolbar ---------------- */
  function togglePlay() {
    if (playing) { playing = false; showRight('teams'); return; }
    if (!engine.units.length) { flash('Pick an algorithm and click the board to place it first.'); return; }
    ensureLive();
    if (engine.ended) { flash('Game over. Add more algorithms or restart.'); return; }
    playing = true; acc = 0;
    showRight('board');
  }
  els.play.addEventListener('click', togglePlay);
  els.back.addEventListener('click', () => { playing = false; viewFrame = Math.max(engine.minFrame, viewFrame - 1); });
  els.fwd.addEventListener('click', () => {
    playing = false;
    if (viewFrame < engine.frame) { viewFrame++; return; }
    if (engine.units.length && !engine.ended) { engine.tick(); viewFrame = engine.frame; }
  });
  els.reset.addEventListener('click', () => {
    playing = false;
    if (engine.frame > 0) { // Restart: back to the placements from before Play
      engine.seed = newSeed();
      engine.syncTo(0);
      engine.minFrame = 0;
      viewFrame = 0;
      showRight('teams');
      renderer.invalidate();
      teamSig = '';
    } else clearGame();
  });
  els.sizeOrder.addEventListener('change', () => { ensureLive(); engine.setOrder(els.sizeOrder.checked); });

  const tps = () => { const v = +els.speed.value; return v >= 100 ? Infinity : Math.round(Math.pow(10, v / 100 * 3.3)); };
  function speedLabel() { const t = tps(); els.speedOut.textContent = t === Infinity ? 'Max' : `${t} turns/s`; }
  els.speed.addEventListener('input', speedLabel);

  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !/INPUT|SELECT|TEXTAREA|BUTTON/.test(document.activeElement.tagName)) { e.preventDefault(); togglePlay(); }
  });

  let flashUntil = 0;
  function flash(msg) { els.status.textContent = msg; flashUntil = performance.now() + 2500; }

  /* ---------------- shuffle ---------------- */
  // UI-side randomness only: the placements become normal events, so replay/rewind still match.
  els.shuffle.addEventListener('click', () => {
    if (els.shuffleBoard.checked) {
      els.gridType.value = GRID_TYPES[Math.floor(Math.random() * GRID_TYPES.length)][0];
      els.sizeNum.value = 15 + Math.floor(Math.random() * 76); // 15..90
      newBoard();
    } else clearGame();
    const count = 2 + Math.floor(Math.random() * 7);          // 2..8 algorithms
    for (let i = 0; i < count; i++) {
      const a = ALGOS[Math.floor(Math.random() * ALGOS.length)];
      let c, tries = 0;
      do c = Math.floor(Math.random() * grid.n); while (engine.owner[c] >= 0 && ++tries < 1000);
      if (engine.owner[c] < 0) engine.place(a.key, c, newTeam());
    }
    teamSig = '';
  });

  /* ---------------- zoom ---------------- */
  const ZLOG = Math.log(Renderer.ZOOM_MAX);
  function syncZoomUi() {
    els.zoom.value = (100 * Math.log(renderer.zoom)) / ZLOG;
    els.zoomOut.textContent = Math.round(renderer.zoom * 100) + '%';
  }
  els.zoom.addEventListener('input', () => { renderer.zoomAt(renderer.W / 2, renderer.H / 2, Math.exp((+els.zoom.value / 100) * ZLOG)); syncZoomUi(); });
  els.fit.addEventListener('click', () => { renderer.zoomAt(renderer.W / 2, renderer.H / 2, 1); syncZoomUi(); });

  /* ---------------- panel tabs ---------------- */
  // Right: Teams while setting up / paused, Board (leaderboard) while running. Both stay clickable.
  // Left: Weapons only exists while a game is in progress.
  let leftTab = 'setup', rightTab = 'teams';
  function showLeft(name) {
    leftTab = name;
    for (const b of document.querySelectorAll('[data-ltab]')) { b.classList.toggle('on', b.dataset.ltab === name); b.setAttribute('aria-selected', b.dataset.ltab === name); }
    $('ltab-setup').hidden = name !== 'setup'; $('ltab-weapons').hidden = name !== 'weapons';
    els.board.classList.toggle('aim', name === 'weapons');
    aim = null;
  }
  function showRight(name) {
    rightTab = name;
    for (const b of document.querySelectorAll('[data-rtab]')) { b.classList.toggle('on', b.dataset.rtab === name); b.setAttribute('aria-selected', b.dataset.rtab === name); }
    $('rtab-teams').hidden = name !== 'teams'; $('rtab-board').hidden = name !== 'board';
  }
  for (const b of document.querySelectorAll('[data-ltab]')) b.addEventListener('click', () => showLeft(b.dataset.ltab));
  for (const b of document.querySelectorAll('[data-rtab]')) b.addEventListener('click', () => showRight(b.dataset.rtab));

  /* ---------------- weapons ---------------- */
  let weapon = 'bomb';
  els.weaponList.addEventListener('click', (e) => {
    const li = e.target.closest('li');
    if (!li) return;
    weapon = li.dataset.weapon;
    for (const x of els.weaponList.children) x.classList.toggle('sel', x === li);
    for (const p of document.querySelectorAll('#ltab-weapons .prop[data-for]')) p.hidden = p.dataset.for !== weapon;
    aim = null;
  });
  for (const o of document.querySelectorAll('#ltab-weapons output[for]')) {
    const inp = $(o.htmlFor.value);
    inp.addEventListener('input', () => { o.textContent = inp.value; });
  }
  // Teams frozen at turn vf, with turns left (they skip turns vf+1 .. vf+left).
  function frozenAt(vf) {
    const m = new Map();
    for (const e of engine.events) if (e.type === 'freeze' && e.f <= vf && e.f + e.turns > vf) m.set(e.team, Math.max(m.get(e.team) || 0, e.f + e.turns - vf));
    return m;
  }

  // Effects play only for detonations/shots that happen live, never while scrubbing history.
  // Each kind: engine list, how long its effect lasts (ms), what to do when one starts.
  const FX = {
    blasts: { ms: () => 800, start: () => renderer.shake(10, 450) },
    zaps: { ms: (z) => z.dur + 600, dur: (z) => Renderer.laserMs(z, engine.grid.spacing) },
    walls: { ms: (z) => z.dur + 400, dur: (z) => Renderer.laserMs(z, engine.grid.spacing) * 0.6, start: () => renderer.shake(2, 300) },
    bolts: { ms: () => 800, start: () => renderer.shake(6, 300) },
    frosts: { ms: () => 900 },
  };
  const fx = {}, seen = {};
  let fxRev = -1, fxEngine = null;
  function collectFx(now) {
    const reset = fxEngine !== engine || fxRev !== engine.rev; // new board or rewind: drop effects tied to the old state
    fxEngine = engine; fxRev = engine.rev;
    for (const [k, d] of Object.entries(FX)) {
      if (reset) { seen[k] = engine[k].length; fx[k] = []; }
      for (; seen[k] < engine[k].length; seen[k]++) {
        const z = { ...engine[k][seen[k]], t0: now };
        if (d.dur) z.dur = d.dur(z);
        fx[k].push(z);
        if (d.start) d.start(z);
      }
      fx[k] = fx[k].filter((z) => now - z.t0 < d.ms(z));
    }
    for (const z of fx.zaps) if (now - z.t0 < z.dur) renderer.shake(3.5, 250); // rumble while the beam cuts
  }
  // Bombs armed at turn vf, with turns left on the fuse.
  function armedAt(vf) {
    const out = [];
    for (const e of engine.events) if (e.type === 'bomb' && e.f <= vf && e.f + e.fuse > vf) out.push({ cell: e.cell, r: e.r, left: e.f + e.fuse - vf });
    return out;
  }

  /* ---------------- algorithm list ---------------- */
  function buildAlgoList() {
    const f = els.algoSearch.value.trim().toLowerCase();
    els.algoList.innerHTML = ALGOS
      .filter((a) => !f || (a.name + ' ' + a.desc).toLowerCase().includes(f))
      .map((a) => `<li data-key="${a.key}" class="${a.key === selected ? 'sel' : ''}" role="option" aria-selected="${a.key === selected}"><div class="aname">${esc(a.name)}</div><div class="adesc">${esc(a.desc)}</div></li>`)
      .join('');
    els.placing.textContent = ALGO_BY_KEY[selected].name;
  }
  els.algoList.addEventListener('click', (e) => { const li = e.target.closest('li'); if (li) { selected = li.dataset.key; buildAlgoList(); } });
  els.algoSearch.addEventListener('input', buildAlgoList);

  /* ---------------- teams: add a named team, drag algorithms in and out ---------------- */
  function addTeam() {
    const name = els.tname.value.trim() || `Team ${[...teams.values()].filter((v) => v.name).length + 1}`;
    const id = nextTeam++;
    teams.set(id, { name, color: els.tcolor.value });
    els.tname.value = '';
    teamsVersion++;
    els.tcolor.value = freeColor();
  }
  els.addTeam.addEventListener('click', addTeam);
  els.tname.addEventListener('keydown', (e) => { if (e.key === 'Enter') addTeam(); });

  function rebuildTeams(s) {
    const canRemove = engine.frame === 0;
    const unitRow = (u, zone, colorTeam) => `<li class="member" draggable="true" data-unit="${u.id}" data-team="${zone}" title="Drag onto a team to join it">`
      + (colorTeam !== undefined ? `<input type="color" value="${teamColor(colorTeam)}" data-color="${colorTeam}" aria-label="Colour of ${esc(unitLabel(u))}">` : '<span class="grip">⠿</span>')
      + `<span class="uname">${esc(unitLabel(u))}</span>`
      + (canRemove ? `<button data-remove="${u.id}" aria-label="Remove ${esc(unitLabel(u))}">×</button>` : '') + '</li>';
    let html = '';
    for (const [t, v] of teams) {
      if (!v.name || v.deleted) continue;
      const mem = s.members.get(t) || [];
      html += `<li class="team" data-team="${t}"><input type="color" value="${v.color}" data-color="${t}" aria-label="Colour of ${esc(v.name)}">`
        + `<input class="tname" value="${esc(v.name)}" data-rename="${t}" spellcheck="false" title="Click to rename" aria-label="Team name">`
        + `<span class="muted">${mem.length}</span>`
        + (mem.length ? '' : `<button data-del="${t}" aria-label="Delete team ${esc(v.name)}">×</button>`) + '</li>';
      html += mem.length ? mem.map((u) => unitRow(u, t)).join('') : `<li class="member empty" data-team="${t}">Drop algorithms here</li>`;
    }
    const solo = [...s.members.entries()].filter(([t]) => !teams.get(t).name);
    html += '<li class="team" data-team="solo"><span class="tname">Solo</span><span class="muted">each on its own</span></li>';
    html += solo.length ? solo.map(([t, mem]) => mem.map((u) => unitRow(u, 'solo', t)).join('')).join('')
      : `<li class="member empty" data-team="solo">${s.members.size ? 'Drag here to leave a team' : 'Place algorithms on the board'}</li>`;
    els.teamList.innerHTML = html;

    const keep = els.placeTeam.value;
    els.placeTeam.innerHTML = '';
    els.placeTeam.add(new Option('Solo', 'new'));
    for (const [t, v] of teams) if (v.name && !v.deleted) els.placeTeam.add(new Option(v.name, t));
    els.placeTeam.value = [...els.placeTeam.options].some((o) => o.value === keep) ? keep : 'new';
  }

  // Rename: edit the team's name in place; Enter or leaving the field saves, Escape undoes.
  els.teamList.addEventListener('change', (e) => {
    const t = e.target.dataset.rename;
    if (t === undefined) return;
    const name = e.target.value.trim();
    if (name) teams.get(+t).name = name;
    teamsVersion++;
  });
  els.teamList.addEventListener('keydown', (e) => {
    if (e.target.dataset.rename === undefined) return;
    if (e.key === 'Escape') e.target.value = teams.get(+e.target.dataset.rename).name;
    if (e.key === 'Enter' || e.key === 'Escape') e.target.blur();
    e.stopPropagation(); // keep Space etc. from reaching the play/pause shortcut
  });

  els.teamList.addEventListener('input', (e) => {
    const t = e.target.dataset.color;
    if (t === undefined) return;
    teams.get(+t).color = e.target.value;
    renderer.invalidate();
  });
  els.teamList.addEventListener('click', (e) => {
    const { remove, del } = e.target.dataset;
    if (del !== undefined) { teams.get(+del).deleted = true; teamsVersion++; return; }
    if (remove === undefined) return;
    engine.removeUnit(+remove);
    viewFrame = 0;
    renderer.invalidate();
    teamSig = '';
  });

  // Drag and drop: drop on a team's rows to join it, on Solo to leave.
  let dragUnit = null;
  const markDrop = (zone) => { for (const li of els.teamList.children) li.classList.toggle('drop', zone !== null && li.dataset.team === zone); };
  els.teamList.addEventListener('dragstart', (e) => {
    const li = e.target.closest('li[data-unit]');
    if (!li) return;
    dragUnit = +li.dataset.unit;
    e.dataTransfer.setData('text/plain', li.dataset.unit);
    e.dataTransfer.effectAllowed = 'move';
    li.classList.add('dragging');
  });
  els.teamList.addEventListener('dragover', (e) => {
    const z = e.target.closest('[data-team]');
    if (dragUnit === null || !z) return;
    e.preventDefault();
    markDrop(z.dataset.team);
  });
  els.teamList.addEventListener('dragleave', (e) => { if (!els.teamList.contains(e.relatedTarget)) markDrop(null); });
  els.teamList.addEventListener('drop', (e) => {
    const z = e.target.closest('[data-team]');
    if (dragUnit === null || !z) return;
    e.preventDefault();
    moveUnit(dragUnit, z.dataset.team);
  });
  els.teamList.addEventListener('dragend', () => { dragUnit = null; markDrop(null); teamSig = ''; });
  function moveUnit(id, zone) {
    ensureLive();
    const u = engine.units[id];
    if (zone === 'solo') { if (teams.get(u.team).name) engine.setTeam(id, newTeam()); }
    else if (+zone !== u.team) engine.setTeam(id, +zone);
    renderer.invalidate();
    teamSig = '';
  }

  /* ---------------- board: click = place / bomb, drag = move, right- or Shift-drag = rotate ---------------- */
  const local = (e) => { const r = els.board.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const capture = (el, e) => { try { el.setPointerCapture(e.pointerId); } catch { /* synthetic or released pointer */ } };
  const canInspectBoard = () => !playing && engine.ended && viewFrame === engine.frame && st;
  const tool = () => (leftTab === 'weapons' ? weapon : 'place');
  let aim = null;                       // weapon preview drawn on the board
  let aimTeam = -1;                     // team under the cursor for Lightning / Freeze

  els.board.addEventListener('contextmenu', (e) => e.preventDefault());
  els.board.addEventListener('pointerdown', (e) => {
    const [x, y] = local(e);
    const mode = e.button === 2 || e.shiftKey ? 'rotate' : e.button === 0 && (tool() === 'laser' || tool() === 'wall') ? 'line' : 'pan';
    drag = { x, y, r0: renderer.rot, p0: [renderer.panX, renderer.panY], mode, moved: false, button: e.button, b0: renderer.toBoard(x, y) };
    capture(els.board, e);
    hideTip();
  });
  els.board.addEventListener('pointermove', (e) => {
    const [x, y] = local(e);
    if (drag) {
      if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < DRAG_PX) return;
      drag.moved = true;
      if (drag.mode === 'line') {
        const [bx, by] = renderer.toBoard(x, y);
        aim = { type: tool(), x0: drag.b0[0], y0: drag.b0[1], x1: bx, y1: by, w: +(tool() === 'wall' ? els.wallW : els.laserW).value };
        return;
      }
      els.board.classList.add('dragging');
      if (drag.mode === 'pan') { renderer.panX = drag.p0[0] + x - drag.x; renderer.panY = drag.p0[1] + y - drag.y; } else {
        // Rotate around the board's on-screen centre (it moves when panned).
        const c = [renderer.W / 2 + renderer.panX, renderer.H / 2 + renderer.panY];
        if (drag.c0 === undefined) drag.c0 = Math.atan2(drag.y - c[1], drag.x - c[0]);
        renderer.rot = drag.r0 + Math.atan2(y - c[1], x - c[0]) - drag.c0;
      }
      return;
    }
    if (tool() === 'bomb') { const [bx, by] = renderer.toBoard(x, y); aim = { type: 'bomb', x: bx, y: by, r: +els.bombR.value }; }
    if (tool() === 'freeze') { // outline the team that would be frozen
      const c = renderer.cellAt(x, y), o = c >= 0 ? st.owner[c] : -1;
      aimTeam = o >= 0 ? st.tu[o] : -1;
    }
    // Board hover only once the game is over, so it never gets in the way while placing.
    if (!canInspectBoard()) { boardHover = -1; hideTip(); return; }
    const c = renderer.cellAt(x, y), o = c >= 0 ? st.owner[c] : -1;
    boardHover = o >= 0 ? st.tu[o] : -1;
    if (boardHover >= 0) showTip(boardHover, e.clientX, e.clientY); else hideTip();
  });
  els.board.addEventListener('pointerup', (e) => {
    const d = drag;
    drag = null;
    els.board.classList.remove('dragging');
    if (!d || d.button !== 0) return;
    if (d.mode === 'line') {
      aim = null;
      if (!d.moved) return;
      const [bx, by] = renderer.toBoard(...local(e));
      ensureLive();
      if (tool() === 'wall') engine.wall(d.b0[0], d.b0[1], bx, by, +els.wallW.value);
      else engine.laser(d.b0[0], d.b0[1], bx, by, +els.laserW.value);
      return;
    }
    if (d.moved || d.mode !== 'pan') return;
    const c = renderer.cellAt(d.x, d.y);
    if (c < 0) return;
    ensureLive();
    if (tool() === 'bomb') { engine.bomb(c, +els.bombR.value, BOMB_FUSE); return; }
    if (tool() === 'bolt' || tool() === 'freeze') {
      const ok = tool() === 'bolt' ? engine.bolt(c, +els.boltN.value) : engine.freeze(c, +els.freezeT.value);
      if (!ok) flash(tool() === 'bolt' ? 'Lightning cannot strike a wall.' : 'Aim at a tile an algorithm owns.');
      return;
    }
    if (engine.owner[c] !== -1) { flash('That tile is taken. Pick an empty one.'); return; }
    engine.place(selected, c, els.placeTeam.value === 'new' ? newTeam() : +els.placeTeam.value);
    teamSig = '';
  });
  // Scroll wheel and trackpad pinch (Chrome/Firefox send pinch as ctrl+wheel) zoom toward the cursor.
  els.board.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [x, y] = local(e), dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    renderer.zoomAt(x, y, renderer.zoom * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.002)));
    syncZoomUi();
  }, { passive: false });
  // Safari reports trackpad pinch as gesture events instead.
  let gz = 1;
  els.board.addEventListener('gesturestart', (e) => { e.preventDefault(); gz = renderer.zoom; });
  els.board.addEventListener('gesturechange', (e) => { e.preventDefault(); const [x, y] = local(e); renderer.zoomAt(x, y, gz * e.scale); syncZoomUi(); });
  els.board.addEventListener('pointerleave', () => { if (!drag) { boardHover = -1; hideTip(); if (aim && aim.type === 'bomb') aim = null; aimTeam = -1; } });

  function showTip(t, x, y) {
    const n = st.counts.get(t) || 0;
    els.tooltip.hidden = false;
    els.tooltip.innerHTML = `<b>${esc(teamName(t, st.members.get(t)))}</b><br>Rank #${st.rank.get(t)} of ${st.order.length} · ${n} tiles (${(100 * n / st.total).toFixed(1)}%)`;
    const box = els.tooltip.parentElement.getBoundingClientRect();
    els.tooltip.style.left = `${x - box.left + 14}px`;
    els.tooltip.style.top = `${y - box.top + 14}px`;
  }
  function hideTip() { els.tooltip.hidden = true; }

  /* ---------------- rank board (right) ---------------- */
  els.rank.addEventListener('pointermove', (e) => { const tr = e.target.closest('tr[data-team]'); hoverTeam = tr && !playing ? +tr.dataset.team : -1; });
  els.rank.addEventListener('pointerleave', () => { hoverTeam = -1; });

  function drawBoard(s, winners) {
    const started = engine.frame > 0 || playing;
    els.boardEmpty.hidden = started; els.boardBody.hidden = !started;
    els.bturn.textContent = started ? `Turn ${s.vf}` : '';
    if (!started) return;
    const pct = (n) => (100 * n / s.total).toFixed(1) + '%';
    els.bar.innerHTML = s.order.filter(([, n]) => n).map(([t, n]) =>
      `<span title="${esc(teamName(t, s.members.get(t)))} ${pct(n)}" style="width:${pct(n)};background:${teamColor(t)}"></span>`).join('');
    // Rows are kept per team and moved, so a change of place slides (FLIP: measure, reorder, animate the difference).
    const before = new Map();
    for (const [t, tr] of rankRows) before.set(t, tr.getBoundingClientRect().top);
    const seen = new Set();
    for (const [t, n] of s.order) {
      let tr = rankRows.get(t);
      if (!tr) { tr = document.createElement('tr'); tr.dataset.team = t; rankRows.set(t, tr); }
      tr.className = ['main', s.stuck(t) ? 'dead' : '', winners.includes(t) ? 'win' : '', t === hoverTeam ? 'hot' : ''].join(' ');
      const html = `<td class="muted">${s.rank.get(t)}</td>
        <td><span class="row"><span class="sw" style="background:${teamColor(t)}"></span><span class="name">${esc(teamName(t, s.members.get(t)))}</span>${s.frozen.has(t) ? `<span class="ice" title="Frozen">❄ ${s.frozen.get(t)}</span>` : ''}</span></td>
        <td class="num">${n}</td><td class="num">${pct(n)}</td>`;
      if (tr._html !== html) { tr.innerHTML = html; tr._html = html; }
      els.rank.appendChild(tr);
      seen.add(t);
    }
    for (const [t, tr] of rankRows) if (!seen.has(t)) { tr.remove(); rankRows.delete(t); }
    for (const [t, tr] of rankRows) {
      const moved = tr._top !== undefined && tr._top !== tr.offsetTop; // layout place changed (ignores the slide itself)
      tr._top = tr.offsetTop;
      const dy = (before.get(t) ?? NaN) - tr.getBoundingClientRect().top;
      if (!moved || !(Math.abs(dy) > 0.5)) continue;
      tr.style.transition = 'none'; tr.style.transform = `translateY(${dy}px)`;
      tr.getBoundingClientRect(); // commit the start position before animating back to 0
      tr.style.transition = 'transform 350ms cubic-bezier(.2,.8,.2,1)'; tr.style.transform = '';
    }
  }
  const rankRows = new Map(); // team -> <tr>

  /* ---------------- History timeline (bottom) ---------------- */
  function drawTimeline(s) {
    const tl = els.tl, ctx = tl.getContext('2d'), H = tl.height, wrap = els.tlwrap;
    const f0 = engine.minFrame, f1 = engine.frame, w = (f1 - f0 + 1) * COLW;
    if (tl.width !== w) tl.width = w; else ctx.clearRect(0, 0, w, H);
    // Stacked by team so teammates sit together; the dark space left on top is the empty share of the board.
    const order = engine.units.map((u) => u.id).sort((a, b) => s.tu[a] - s.tu[b] || a - b);
    const colors = engine.units.map((u) => teamColor(s.tu[u.id]));
    for (let f = f0; f <= f1; f++) {
      const a = fc[f], x = (f - f0) * COLW;
      let y = H;
      for (const u of order) {
        if (u >= a.length || !a[u]) continue;
        const hh = H * a[u] / s.total;
        ctx.fillStyle = colors[u]; ctx.fillRect(x, y - hh, COLW, hh); y -= hh;
      }
    }
    ctx.fillStyle = '#e5c07b';
    for (const e of engine.events) if (e.f > 0 && e.f >= f0) ctx.fillRect((e.f - f0) * COLW, 0, COLW, 4);
    ctx.fillStyle = '#ffffff'; ctx.fillRect((viewFrame - f0) * COLW, 0, 2, H);
    const cx = (viewFrame - f0) * COLW; // keep the cursor in view; older turns are reached by scrolling back
    if (!scrubbing && (cx < wrap.scrollLeft || cx > wrap.scrollLeft + wrap.clientWidth - 20)) wrap.scrollLeft = cx - wrap.clientWidth + 40;
  }
  const scrub = (e) => {
    if (!e.buttons) return;
    playing = false;
    viewFrame = Math.max(engine.minFrame, Math.min(engine.frame, engine.minFrame + Math.floor(e.offsetX / COLW)));
  };
  els.tl.addEventListener('pointerdown', (e) => { scrubbing = true; capture(els.tl, e); scrub(e); });
  els.tl.addEventListener('pointermove', scrub);
  els.tl.addEventListener('pointerup', () => { scrubbing = false; });

  /* ---------------- per-frame UI refresh ---------------- */
  function updateUi(s, winners, now) {
    const sig = [...s.members.entries()].map(([t, m]) => t + ':' + m.map((u) => u.id).join(',')).join('|') + '#' + (engine.frame === 0) + '#' + teamsVersion;
    if (sig !== teamSig && dragUnit === null && !document.activeElement?.dataset?.rename) { teamSig = sig; rebuildTeams(s); }
    drawBoard(s, winners);
    if (!playing || now - lastTl > 250) { drawTimeline(s); lastTl = now; }

    const inGame = engine.frame > 0 && !engine.ended;
    document.querySelector('[data-ltab=weapons]').hidden = !inGame;
    if (!inGame && leftTab === 'weapons') showLeft('setup');
    const rewound = viewFrame < engine.frame;
    els.turn.textContent = rewound ? `${viewFrame} / ${engine.frame}` : engine.frame;
    els.play.textContent = playing ? '❚❚ Pause' : engine.frame > 0 ? '▶ Resume' : '▶ Start';
    els.reset.textContent = engine.frame > 0 ? '⟲ Restart' : 'Clear';
    els.reset.title = engine.frame > 0 ? 'Back to the placements from before you pressed Start' : 'Remove everything from the board';
    els.back.disabled = viewFrame <= engine.minFrame;
    els.fwd.disabled = viewFrame === engine.frame && (engine.ended || !engine.units.length);
    els.gridType.disabled = els.sizeRange.disabled = els.sizeNum.disabled = playing;
    els.stTiles.textContent = `${s.claimed} / ${s.total} tiles claimed`;
    els.stGrid.textContent = `Grid ${els.gridType.selectedOptions[0].text} · size ${grid.size}`;

    if (now > flashUntil) {
      els.status.textContent = playing ? 'Running' : engine.ended && !rewound ? 'Finished' : rewound ? 'Rewound' : engine.units.length ? 'Paused' : 'Pick an algorithm, then click the board';
    }
    if (winners.length) {
      const n = s.counts.get(winners[0]);
      els.banner.hidden = false;
      els.banner.textContent = `${winners.map((t) => teamName(t, s.members.get(t))).join(' & ')} ${winners.length > 1 ? 'tie' : 'wins'} with ${n} tiles (${(100 * n / s.total).toFixed(1)}%)`;
    } else els.banner.hidden = true;
  }

  /* ---------------- main loop ---------------- */
  function loop(now) {
    const dt = Math.min(100, now - last);
    last = now;
    if (playing) {
      const rate = tps();
      let n;
      if (rate === Infinity) n = Infinity;
      else { acc += (dt * rate) / 1000; n = Math.floor(acc); acc -= n; }
      const t0 = performance.now();
      if (n > 0) lastTickAt = now;
      for (let i = 0; i < n; i++) {
        engine.tick();
        if (engine.ended) { playing = false; break; }
        if (performance.now() - t0 > 14) { acc = 0; break; }
      }
      if (engine.frame - engine.minFrame > HISTORY * 1.1) engine.minFrame = engine.frame - HISTORY;
      viewFrame = engine.frame;
    }
    viewFrame = Math.max(engine.minFrame, Math.min(viewFrame, engine.frame));

    st = computeStats(viewFrame);
    // Glow: teams still claiming stay lit; stuck teams fade to nothing.
    for (const t of st.members.keys()) {
      const target = st.active.has(t) ? 1 : 0, cur = glow.has(t) ? glow.get(t) : 1;
      glow.set(t, target > cur ? Math.min(1, cur + dt / 150) : Math.max(0, cur - dt / GLOW_FADE_MS));
    }
    renderer.syncLayer(engine, viewFrame, (uid) => teamColor(st.tu[uid]));
    const winners = engine.ended && viewFrame === engine.frame && st.order.length
      ? st.order.filter(([, n]) => n === st.order[0][1]).map(([t]) => t) : [];
    if (!canInspectBoard() && boardHover >= 0) { boardHover = -1; hideTip(); }
    collectFx(now);
    renderer.render({
      fx: { ...fx, bombs: armedAt(viewFrame), frozen: st.frozen, preview: aim },
      grow: growing(now),
      owner: st.owner, tu: st.tu, color: teamColor, recent: recentCells(viewFrame, st.tu), glow,
      highlight: aimTeam >= 0 && tool() === 'freeze' ? aimTeam : playing ? -1 : hoverTeam >= 0 ? hoverTeam : boardHover, winners, time: now,
      key: `${viewFrame}:${engine.logCell.length}:${teamSig}`,
    });
    if (now - lastUi > 100) { updateUi(st, winners, now); lastUi = now; }
    requestAnimationFrame(loop);
  }

  new ResizeObserver(() => renderer.resize()).observe($('viewport'));

  speedLabel();
  buildAlgoList();
  newBoard();
  requestAnimationFrame(loop);
})();
