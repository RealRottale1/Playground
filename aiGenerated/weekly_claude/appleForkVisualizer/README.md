# Apple Fork Visualizer

A 3D, real-physics sandbox for the "bouncy apple" trend: push forks into a piece of fruit to use as legs, press down, and let go.

**Run it:** open `index.html` in Chrome (double-click works). It needs internet the first time to load three.js and cannon-es from a CDN.

**Build structures:** fruits are the joints, forks are the sticks, and styrofoam lunch trays are floors. Tools (keys 1–6): Select/move, Add fork, Connect two fruits with a fork, Add fruit (on a fork's handle or on the table), Push point (anywhere on a fruit or tray), Add tray. Plastic forks snap when overloaded; steel forks bend and stay bent.

**Controls:** drag empty space to orbit · right-drag to pan · scroll to zoom · W A S D / Q E to fly (Shift = faster) · drag a fruit or tray to move it (Shift: up/down) · drag a fork to aim it · Delete removes the selection · hold Space (or the button) to push · R resets.

**Files**
- `physics.js`: all the physics (springy forks, flesh, Coulomb friction). Pure, no rendering.
- `app.js`: 3D rendering and UI.
- `index.html`, `style.css`: layout.
- `test/physics.test.mjs`: checks the physics against textbook results (free fall, beam deflection, vibration frequency and damping, friction, breaking, clamped-both-ends forks, closed structures staying stable, trays sharing load, bending, punching through and being pierced).
- `test/ui.test.mjs`: drives the page in Chrome (adding/removing forks, typing values, pushing, presets, import/export) and saves screenshots to `test/screens/`.

```
npm install
npm test          # physics
npm run test:ui   # browser (uses your installed Chrome)
npm run build:solver  # rebuild solver.wasm.js from solver/solver.c (needs Emscripten's emcc)
```

The values each material uses, and where they come from, are listed under "Physics model" on the page.
