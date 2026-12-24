// Run: node tests/sim.test.js   (no dependencies; loads the browser scripts into a VM)
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');

const dir = path.join(__dirname, '..', 'js');
const code = ['util.js', 'grid.js', 'algorithms.js', 'engine.js']
  .map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n')
  + '\nglobalThis.__x = { buildGrid, Engine, ALGOS, WALL, WALL_LOG };';
const sandbox = { console };
vm.createContext(sandbox);
vm.runInContext(code, sandbox);
const { buildGrid, Engine, ALGOS, WALL, WALL_LOG } = sandbox.__x;

function run(e, max = 100000) {
  let t = 0;
  while (!e.ended && t++ < max) e.tick();
  assert(e.ended, 'game did not end');
}
function checkConsistent(e) {
  // Replay the log (claims and kills) and compare with the live board.
  const sim = new Int32Array(e.grid.n).fill(-1);
  e.logCell.forEach((c, i) => {
    const v = e.logUnit[i];
    if (v >= 0) { assert.strictEqual(sim[c], -1, 'claimed a taken cell: ' + c); sim[c] = v; }
    else if (v === WALL_LOG) { assert.strictEqual(sim[c], -1, 'walled a taken cell: ' + c); sim[c] = WALL; }
    else { assert.strictEqual(sim[c], -1 - v, 'killed a cell its owner did not hold: ' + c); sim[c] = -1; }
  });
  assert.deepStrictEqual([...sim], [...e.owner]);
  for (const u of e.units) assert.strictEqual(u.cells.length, sim.filter((o) => o === u.id).length, 'unit cell list out of sync');
}
// Placement picks must not touch the engine's RNG, or the replay can't reproduce them.
let pickSeed = 1;
function freeCell(e) { let c; do c = (pickSeed = (pickSeed * 48271) % 2147483647) % e.grid.n; while (e.owner[c] !== -1); return c; }

for (const type of ['square', 'circle', 'triangle', 'hexagon']) {
  const g = buildGrid(type, 22);

  // Grid sanity: every center maps back to its own cell; neighbours are symmetric.
  for (let i = 0; i < g.n; i++) {
    assert.strictEqual(g.cellAt(g.cx[i], g.cy[i]), i, `${type}: cellAt center ${i}`);
    for (const n of g.nbrs[i]) assert(g.nbrs[n].includes(i), `${type}: asymmetric nbr ${i}-${n}`);
  }

  // Each algorithm alone must claim plenty and terminate. Scanners/flooders fill the board.
  for (const a of ALGOS) {
    const e = new Engine(g, 7);
    e.place(a.key, Math.floor(g.n / 2), 1);
    run(e);
    checkConsistent(e);
    assert(e.logCell.length > 5, `${type}/${a.key} claimed only ${e.logCell.length}`);
    if (a.key !== 'langton') assert.strictEqual(e.logCell.length, g.n, `${type}/${a.key} alone should fill the board`);
  }

  // Free-for-all of everything plus a BFS+DFS team; then rewind mid-game and replay.
  const e = new Engine(g, 99);
  ALGOS.forEach((a, i) => e.place(a.key, freeCell(e), i + 1));
  e.place('dfs', freeCell(e), 1); // joins BFS's team
  // Mid-game weapons: a bomb and a laser, then play on.
  for (let i = 0; i < 6; i++) e.tick();
  e.bomb(Math.floor(g.n / 2), 4, 10);
  e.laser(g.x0, g.y0, g.x1, g.y1, 2);
  const lost = e.logUnit.filter((v) => v < 0).length;
  assert(lost > 0, `${type}: laser killed nothing`);
  const z = e.zaps[e.zaps.length - 1];
  assert(z.hit.length === lost && z.hit.every(([, , t]) => t >= 0 && t <= 1), `${type}: laser hit list wrong`);
  // A wall across the middle, lightning on the biggest unit, and a 5-turn freeze on another.
  e.wall(g.x0, (g.y0 + g.y1) / 2, g.x1, (g.y0 + g.y1) / 2, 1);
  const walls = [...e.owner].flatMap((o, c) => (o === WALL ? [c] : []));
  assert(walls.length > 5, `${type}: wall built nothing`);
  const big = e.units.slice().sort((a, b) => b.cells.length - a.cells.length)[0], before = e.logUnit.length;
  assert(e.bolt(big.cells[0], 40), `${type}: bolt refused`);
  assert(e.logUnit.length - before > 1, `${type}: lightning killed too little`);
  const bolt = e.bolts[e.bolts.length - 1], d0 = (c) => Math.hypot(g.cx[c] - g.cx[bolt.cell], g.cy[c] - g.cy[bolt.cell]);
  assert(bolt.arcs.every(([a, b]) => d0(b) > d0(a)), `${type}: lightning strand moved back toward the strike`);
  const ice = e.units.find((u) => u.team !== 1 && u.cells.length);
  e.freeze(ice.cells[0], 5);
  const iceTeam = ice.team, held = () => e.units.filter((u) => u.team === iceTeam).reduce((s, u) => s + u.cells.length, 0), n0 = held();
  for (let i = 0; i < 5; i++) e.tick();
  assert(held() <= n0, `${type}: frozen team kept claiming`);
  run(e);
  for (const c of walls) assert.strictEqual(e.owner[c], WALL, `${type}: wall tile lost`);
  assert(e.blasts.length === 1, `${type}: bomb did not detonate`);
  assert(e.logUnit.filter((v) => v < 0).length > lost, `${type}: bomb killed nothing`);
  checkConsistent(e);
  const full = e.logCell.slice(), end = e.frame, mid = Math.floor(end / 2);
  e.syncTo(mid);
  run(e);
  assert.deepStrictEqual(e.logCell, full, `${type}: replay after rewind diverged`);
  assert.strictEqual(e.frame, end);

  console.log(`ok ${type}: ${g.n} cells, ${end} turns, ${ALGOS.length} algorithms`);
}
console.log('all tests passed');
