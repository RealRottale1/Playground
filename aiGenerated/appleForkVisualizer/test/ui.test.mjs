// Drives the real page in Chrome. Run: npm run test:ui  (set CHROME=/path/to/chrome if it isn't in the default macOS spot)
// Screenshots go to test/screens/.
import puppeteer from 'puppeteer-core';
import fs from 'fs';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const url = new URL('../index.html', import.meta.url).href;
const shots = new URL('./screens/', import.meta.url);
fs.mkdirSync(shots, { recursive: true });

let fails = 0;
const check = (ok, msg) => { console.log((ok ? '  PASS ' : '  FAIL ') + msg); if (!ok) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1500,900'], defaultViewport: { width: 1500, height: 900 } });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/GL Driver|WebGL/.test(m.text())) errors.push(m.text()); });
page.on('dialog', (d) => d.accept(page.nextPrompt ?? ''));
const app = (fn, ...args) => page.evaluate(fn, ...args);
const forks = () => app(() => __app.state.forks.length);
const shot = (name) => page.screenshot({ path: new URL(name + '.png', shots).pathname });

try {
  await page.goto(url);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.__app?.sim, { timeout: 20000 });
  await sleep(500);
  console.log('Loading');
  check(errors.length === 0, 'page loads with no errors ' + errors.join(' | '));
  check(await forks() === 3, 'starts with the bouncy-apple design (3 forks)');
  check(await page.$$eval('#forkList .fork', (e) => e.length) === 3, 'one card per fork in the panel');
  await shot('1-editor');

  console.log('Adding and removing forks');
  await page.click('#addFork');
  check(await forks() === 4, '"+ Fork" adds a fork');
  await page.click('#forkList .fork:nth-child(4) summary button');
  check(await forks() === 3, 'the ✕ on a fork card removes it');
  await page.keyboard.press('2');
  check(await app(() => __app.tool) === 'fork', 'key 2 picks the fork tool');
  const center = await app(() => { const p = __app.sim.fruit.position; return __app.screenOf({ x: p.x, y: p.y, z: p.z + __app.sim.R * 0.2 }); });
  await page.mouse.click(center.x, center.y);
  check(await forks() === 4, 'the fork tool sticks a fork in the clicked fruit');
  const added = await app(() => __app.state.forks.at(-1));
  check(added.el > -10 && added.el < 60, `the new fork sits where you clicked (placement ${added.el}°)`);
  await page.keyboard.press('Delete');
  check(await forks() === 3, 'Delete removes the selected fork');

  console.log('Typing numbers');
  await page.$eval('#forkList .fork', (e) => (e.open = true));
  const num = 'input[aria-label="Fork 1 Around (type a value)"]';
  await page.click(num, { clickCount: 3 }); await page.type(num, '45'); await page.keyboard.press('Enter');
  await sleep(100);
  check(await app(() => __app.state.forks[0].az) === 45, 'typing 45 into "Around" sets it');
  check(await page.$eval('input[aria-label="Fork 1 Around"]', (e) => e.value) === '45', 'the slider follows the typed number');
  await page.click(num, { clickCount: 3 }); await page.type(num, '999'); await page.keyboard.press('Enter');
  await sleep(100);
  check(await app(() => __app.state.forks[0].az) === 360, 'out-of-range numbers are clamped (999 → 360)');
  const depthNum = 'input[aria-label="Fork 1 Depth (type a value)"]';
  await page.click(depthNum, { clickCount: 3 }); await page.type(depthNum, '2.5'); await page.keyboard.press('Enter');
  await sleep(100);
  check(Math.abs(await app(() => __app.state.forks[0].depth) - 0.025) < 1e-9, 'depth typed in cm (2.5 → 0.025 m)');
  await page.select('#forkList .fork:nth-child(1) summary select', 'steel');
  check(await app(() => __app.state.forks[0].type) === 'steel', 'material can be set per fork');

  console.log('Building a structure');
  await page.click('#clearAll'); await sleep(100);
  await page.keyboard.press('4');
  const spot = await app(() => __app.screenOf({ x: 0.17, y: 0, z: 0 }));
  await page.mouse.click(spot.x, spot.y); await sleep(100);
  check(await app(() => __app.state.fruits.length) === 2, 'the fruit tool sets a second fruit on the table');
  await page.keyboard.press('3');
  const fruitPt = (i) => app((i) => { const p = __app.sim.fruits[i].body.position; return __app.screenOf({ x: p.x, y: p.y + 0.01, z: p.z + __app.sim.fruits[i].R * 0.5 }); }, i);
  let p0 = await fruitPt(0), p1 = await fruitPt(1);
  await page.mouse.click(p0.x, p0.y); await sleep(50); await page.mouse.click(p1.x, p1.y); await sleep(150);
  check(await app(() => __app.sim.forks.at(-1)?.endFruit) === 1, 'Connect joins fruit 1 to fruit 2 with a fork (handle clamped in fruit 2)');
  await page.keyboard.press('2');
  for (const i of [0, 1]) { const q = await app((i) => { const p = __app.sim.fruits[i].body.position; return __app.screenOf({ x: p.x, y: p.y - __app.sim.fruits[i].R * 0.9, z: p.z + __app.sim.fruits[i].R * 0.3 }); }, i); await page.mouse.click(q.x, q.y); await sleep(80); }
  check(await forks() === 3, 'legs added to both fruits with the fork tool');
  await page.keyboard.press('5');
  p1 = await app(() => { const p = __app.sim.fruits[1].body.position, R = __app.sim.fruits[1].R; return __app.screenOf({ x: p.x + R * 0.6, y: p.y + R * 0.6, z: p.z + R * 0.3 }); });
  await page.mouse.click(p1.x, p1.y); await sleep(80);
  const push = await app(() => __app.state.push);
  check(push?.fruit === 1 && Math.abs(push.local[0]) > 0.005, `the push tool picks a point on fruit 2 (${push && push.local.map((v) => (v * 100).toFixed(1)).join(', ')} cm)`);
  await shot('7-structure-editor');
  await page.keyboard.press('1');
  const x0 = await app(() => __app.state.fruits[1].x);
  p1 = await fruitPt(1);
  await page.mouse.move(p1.x, p1.y); await page.mouse.down(); await page.mouse.move(p1.x + 60, p1.y, { steps: 6 }); await page.mouse.up(); await sleep(150);
  check(await app(() => __app.state.fruits[1].x) !== x0, 'dragging a fruit with Select moves it');
  await page.keyboard.press('Delete'); await sleep(100);
  check(await app(() => __app.state.fruits.length) === 1 && await forks() === 2 && await app(() => __app.state.forks.every((f) => f.fruit === 0)), 'deleting a fruit removes the forks stuck in it; forks rooted in fruit 1 stay');
  check(errors.length === 0, 'editing makes no errors ' + errors.join(' | '));

  console.log('Free camera');
  const cam0 = await app(() => __app.camera.position.toArray());
  await page.click('#hud'); // move focus off any input
  await page.keyboard.down('KeyW'); await sleep(400); await page.keyboard.up('KeyW');
  await page.keyboard.down('KeyE'); await sleep(300); await page.keyboard.up('KeyE');
  const cam1 = await app(() => __app.camera.position.toArray());
  check(Math.hypot(...cam1.map((v, i) => v - cam0[i])) > 0.02, 'W / E fly the camera');
  await app(() => { __app.camera.position.set(0.36, 0.24, 0.4); __app.controls.target.set(0, 0.07, 0); });

  console.log('Running and pushing');
  await page.click('#presets button:nth-child(1)'); await sleep(200);
  await page.click('#push', { clickCount: 3 }); await page.type('#push', '8');
  await page.click('#runBtn');
  await sleep(1500);
  check(await app(() => __app.sim.time) > 0.2, 'Run advances the simulation');
  const rest = await app(() => __app.sim.fruit.position.y - __app.sim.R);
  const btn = await page.$('#pushBtn'), bb = await btn.boundingBox();
  await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.mouse.down();
  await sleep(2500);
  const pressed = await app(() => __app.sim.fruit.position.y - __app.sim.R);
  await shot('2-pushing');
  check(pressed < rest - 0.005, `holding Push squashes it (${(rest * 100).toFixed(2)} → ${(pressed * 100).toFixed(2)} cm)`);
  const k = await app(() => __app.springK);
  check(k > 0, `spring rate measured in the HUD: ${k?.toFixed(2)} N/cm`);
  await page.mouse.up();
  let peak = 0; for (let i = 0; i < 25; i++) { peak = Math.max(peak, await app(() => __app.sim.fruit.position.y - __app.sim.R)); await sleep(40); }
  check(peak > rest, `letting go makes it bounce up (peak ${(peak * 100).toFixed(2)} cm vs rest ${(rest * 100).toFixed(2)} cm)`);
  await sleep(1500);
  check(await app(() => __app.samples.length) > 50, 'the bounce graph is recording');
  await shot('3-after-bounce');
  const hud = await page.$eval('#forkHud', (e) => e.textContent);
  check(/N·cm/.test(hud) && /%/.test(hud), 'HUD shows fork stress and flesh load');

  console.log('Breaking it');
  await page.click('#resetBtn');
  await page.click('#push', { clickCount: 3 }); await page.type('#push', '120');
  await page.click('#runBtn'); await sleep(800);
  await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.mouse.down(); await sleep(2500); await page.mouse.up();
  const st = await page.$eval('#status', (e) => e.textContent);
  check(/snapped|Collapsed|fell out/.test(st), `120 N breaks plastic forks: "${st}"`);
  check(/snapped/.test(await page.$eval('#forkHud', (e) => e.textContent)), 'the HUD lists snapped forks');
  check(await page.$eval('#toast', (e) => e.textContent).then((t) => /snapped|came out/.test(t)), 'a toast announces the break');
  await shot('4-broken');

  console.log('Presets');
  const nPre = await page.$$eval('#presets button', (e) => e.length);
  for (let i = 1; i <= nPre; i++) { await page.click(`#presets button:nth-child(${i})`); await sleep(150); }
  check(errors.length === 0, 'all presets load without errors ' + errors.join(' | '));
  await page.click('#presets button:nth-child(2)'); await page.click('#runBtn'); await sleep(1500); await shot('5-steel-tripod');
  await page.click('#presets button:nth-child(3)'); await page.click('#runBtn'); await sleep(1500); await shot('6-orange-spider');
  check(await app(() => __app.samples.length) > 20, 'the graph restarts after a reset (second run records too)');
  for (const [i, name] of [[5, 'tower'], [6, 'bridge'], [7, 'pyramid']]) {
    await page.click(`#presets button:nth-child(${i})`); await page.click('#runBtn'); await sleep(2000);
    const r = await app(() => ({ ok: __app.sim.fruits.every((f) => Number.isFinite(f.body.position.y) && f.body.position.y > f.R * 0.5), st: document.querySelector('#status').textContent }));
    check(r.ok && !/Collapsed/.test(r.st), `the ${name} preset stands: "${r.st}"`);
    await shot(`8-${name}`);
  }

  console.log('Styrofoam lunch trays');
  const trayBtn = await page.$$eval('#presets button', (b) => b.findIndex((x) => /Tray table/.test(x.textContent)) + 1);
  await page.click(`#presets button:nth-child(${trayBtn})`); await sleep(150);
  check(await app(() => __app.state.trays.length) === 1 && await page.$$eval('#trayList .fork', (e) => e.length) === 1, 'the Tray table preset has a tray, listed in the panel');
  await page.click('#push', { clickCount: 3 }); await page.type('#push', '8');
  await page.click('#runBtn'); await sleep(1200);
  const ty0 = await app(() => __app.sim.trays[0].body.position.y);
  const tb = await (await page.$('#pushBtn')).boundingBox();
  await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2); await page.mouse.down(); await sleep(1500);
  const ty1 = await app(() => __app.sim.trays[0].body.position.y);
  await shot('9-tray-pushed');
  await page.mouse.up();
  check(ty1 < ty0 - 0.005, `pushing the tray presses the apples down (${(ty0 * 100).toFixed(1)} → ${(ty1 * 100).toFixed(1)} cm)`);
  check(/pressing tray 1/.test(await page.$eval('#info', (e) => e.textContent)), 'the HUD says the finger is on the tray');
  await page.click('#resetBtn'); await sleep(100);
  await page.keyboard.press('6');
  const fr0 = await app(() => { const p = __app.sim.fruits[0].body.position; return __app.screenOf({ x: p.x, y: p.y - 0.02, z: p.z + 0.03 }); });
  await page.mouse.click(fr0.x, fr0.y); await sleep(150);
  check(await app(() => __app.state.trays.length) === 2, 'the tray tool (6) lays a tray on a clicked fruit');
  await page.keyboard.press('Delete'); await sleep(100);
  check(await app(() => __app.state.trays.length) === 1, 'Delete removes the selected tray');
  await page.keyboard.press('1');
  check(errors.length === 0, 'trays make no errors ' + errors.join(' | '));

  console.log('Design files');
  await app(() => { localStorage.setItem('x', '1'); });
  page.nextPrompt = JSON.stringify({ fruitKey: 'orange', fruit: { mass: 99999, diam: 'abc' }, surface: 'lava', forks: [{ az: 10, el: -50, tilt: 0, depth: 9, type: 'gold' }, null] });
  await page.click('#importBtn'); await sleep(200);
  const imp = await app(() => __app.state);
  check(imp.fruitDefs.orange.mass === 400 && imp.fruitDefs.orange.diam === 7.5 && imp.fruits[0].type === 'orange' && imp.surface === 'wood' && imp.forks[0].depth === 0.06 && imp.forks[0].type === 'plastic' && imp.forks.length === 2,
    'pasted designs are cleaned up (bad numbers clamped, unknown values replaced)');
  page.nextPrompt = 'not json';
  await page.click('#importBtn'); await sleep(200);
  check(await app(() => __app.state.forks.length) === 2, 'an invalid design is rejected and the current one kept');
  await page.reload(); await page.waitForFunction(() => window.__app?.sim); await sleep(300);
  check(await app(() => __app.state.fruits[0].type) === 'orange', 'the design is remembered after a reload');
  check(errors.length === 0, 'no errors in the whole session ' + errors.join(' | '));
} catch (e) {
  check(false, 'test crashed: ' + e.stack);
} finally {
  await browser.close();
}
console.log(fails ? `\n${fails} check(s) failed` : '\nAll UI checks passed');
process.exitCode = fails ? 1 : 0;
