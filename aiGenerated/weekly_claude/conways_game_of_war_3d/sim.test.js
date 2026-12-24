// Run: node sim.test.js
const assert = require('assert');
const { step } = require('./sim.js');
const n = 5, idx = (x, y, z) => (x * n + y) * n + z;
const grid = cells => { const g = new Uint8Array(n ** 3); for (const [x, y, z, t] of cells) g[idx(x, y, z)] = t; return g; };

// lone cell dies
assert.strictEqual(step(grid([[2, 2, 2, 1]]), n, 2)[idx(2, 2, 2)], 0);
// 2 own neighbours survive, enemy neighbours ignored
let g = grid([[2, 2, 2, 1], [1, 2, 2, 1], [3, 2, 2, 1], [2, 1, 2, 2], [2, 3, 2, 2], [2, 2, 1, 2], [2, 2, 3, 2]]);
assert.strictEqual(step(g, n, 2)[idx(2, 2, 2)], 1);
// 4 own neighbours -> dies
g = grid([[2, 2, 2, 1], [1, 2, 2, 1], [3, 2, 2, 1], [2, 1, 2, 1], [2, 3, 2, 1]]);
assert.strictEqual(step(g, n, 1)[idx(2, 2, 2)], 0);
// empty cell: 3 of type 1, 2 of type 2 -> type 1 born
g = grid([[1, 2, 2, 1], [3, 2, 2, 1], [2, 1, 2, 1], [2, 3, 2, 2], [2, 2, 1, 2]]);
assert.strictEqual(step(g, n, 2)[idx(2, 2, 2)], 1);
// empty cell: 3 vs 3 tie -> stays empty
g = grid([[1, 2, 2, 1], [3, 2, 2, 1], [2, 1, 2, 1], [2, 3, 2, 2], [2, 2, 1, 2], [2, 2, 3, 2]]);
assert.strictEqual(step(g, n, 2)[idx(2, 2, 2)], 0);
// combat: centre (type 1, strength 2) touches a type-2 cell at (2,2,3) whose strength is 3 -> centre dies
g = grid([[2, 2, 2, 1], [1, 2, 2, 1], [3, 2, 2, 1], [2, 2, 3, 2], [1, 2, 4, 2], [2, 2, 4, 2], [3, 2, 4, 2]]);
assert.strictEqual(step(g, n, 2)[idx(2, 2, 2)], 0);
// combat tie: enemy strength 2 vs centre strength 2 -> centre survives
g = grid([[2, 2, 2, 1], [1, 2, 2, 1], [3, 2, 2, 1], [2, 2, 3, 2], [1, 2, 4, 2], [3, 2, 4, 2]]);
assert.strictEqual(step(g, n, 2)[idx(2, 2, 2)], 1);
// takeover: lone type-1 cell dies, 3 type-2 neighbours -> becomes type 2 the same turn
g = grid([[2, 2, 2, 1], [1, 1, 1, 2], [3, 3, 3, 2], [1, 3, 1, 2]]);
assert.strictEqual(step(g, n, 2)[idx(2, 2, 2)], 2);
console.log('all sim tests passed');
