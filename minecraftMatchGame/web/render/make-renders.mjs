// Renders every block in the game as a 3D icon into textures/render/<name>.png.
// Needs the local server running from web/:  python3 -m http.server 8765
// Usage: node render/make-renders.mjs [name ...]   (no names = every item)
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9340;
const OUT = new URL('../textures/render/', import.meta.url);
const allNames = readFileSync(new URL('../../mc_connections.txt', import.meta.url), 'utf8').split('\n')[0].split(':');
const names = process.argv.length > 2 ? process.argv.slice(2) : allNames;

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`,
    '--user-data-dir=' + mkdtempSync('/tmp/mcrender-'), '--window-size=200,200', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) {
    try {
        const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
        const page = pages.find((p) => p.type === 'page');
        if (page) {ws = new WebSocket(page.webSocketDebuggerUrl); break;}
    } catch {}
    await sleep(200);
}
await new Promise((r) => (ws.onopen = r));
let n = 0;
const waiting = new Map();
ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) {waiting.get(m.id)(m); waiting.delete(m.id);}
};
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) {throw new Error(r.result.exceptionDetails.exception?.description || 'eval failed');}
    return r.result.result.value;
};

await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: 'http://127.0.0.1:8765/render/render.html' });
for (let i = 0; i < 50 && (await evaluate('window.ready === true')) !== true; i++) await sleep(200);

mkdirSync(OUT, { recursive: true });
const done = [];
const skipped = [];
for (const name of names) {
    let dataUrl = null;
    try {
        dataUrl = await evaluate(`renderGameItem(${JSON.stringify(name)})`);
    } catch (err) {
        console.warn(`error ${name}: ${err.message}`);
    }
    if (!dataUrl) {skipped.push(name); continue;}
    writeFileSync(new URL(`${name}.png`, OUT), Buffer.from(dataUrl.split(',')[1], 'base64'));
    done.push(name);
}
console.log(`rendered ${done.length}, no block model ${skipped.length}`);
if (names.length <= 20) console.log('skipped:', skipped.join(', ') || 'none');
chrome.kill();
process.exit(0);
