// Grid: Uint8Array of n^3 cells, 0 = empty, k = type k (1-based). 26-neighbour Moore neighbourhood, no wrap.
function forEachNeighbour(n, i, fn) {
  const x = Math.floor(i / (n * n)), y = Math.floor(i / n) % n, z = i % n;
  for (let dx = -1; dx <= 1; dx++) { const X = x + dx; if (X < 0 || X >= n) continue;
    for (let dy = -1; dy <= 1; dy++) { const Y = y + dy; if (Y < 0 || Y >= n) continue;
      for (let dz = -1; dz <= 1; dz++) { const Z = z + dz; if (Z < 0 || Z >= n || (!dx && !dy && !dz)) continue;
        fn((X * n + Y) * n + Z);
      } } }
}

function step(g, n, types) {
  const out = new Uint8Array(g.length), strength = new Uint8Array(g.length), c = new Uint8Array(types + 1);
  // strength = number of same-type neighbours
  for (let i = 0; i < g.length; i++) if (g[i]) forEachNeighbour(n, i, j => { if (g[j] === g[i]) strength[i]++; });
  for (let i = 0; i < g.length; i++) {
    const t = g[i];
    let killed = false;
    c.fill(0);
    forEachNeighbour(n, i, j => {
      const u = g[j]; c[u]++;
      if (t && u && u !== t && strength[j] > strength[i]) killed = true; // stronger adjacent enemy kills; tie = nothing
    });
    if (t && !killed && (strength[i] === 2 || strength[i] === 3)) { out[i] = t; continue; }
    // Empty or just died: the unique leading type with exactly 3 neighbours takes it (a dying cell's own type can't).
    let best = 0, max = 0, tie = false;
    for (let k = 1; k <= types; k++) {
      if (k === t) continue;
      if (c[k] > max) { max = c[k]; best = k; tie = false; } else if (c[k] === max && max) tie = true;
    }
    if (max === 3 && !tie) out[i] = best;
  }
  return out;
}
if (typeof module !== 'undefined') module.exports = { step };
