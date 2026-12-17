// Draws Minecraft block models (the JSON cubes from the game jar) as the standard GUI
// isometric icon, using the model's own display.gui transform.
// Used by make-renders.mjs, which saves each icon to textures/render/<name>.png.

const SIZE = 64;   // icon size in pixels
const SCALE = 48;  // pixels per block unit after the GUI transform
const SHADE = { up: 1, down: 0.5, north: 0.8, south: 0.8, east: 0.6, west: 0.6 };
const FACE_ORDER = ['north', 'south', 'east', 'west', 'up', 'down'];
const TINT = '#91bd59'; // default grass/foliage colour for tinted faces (grass tops, vines, leaves)
const DEFAULT_GUI = { rotation: [30, 225, 0], scale: [0.625, 0.625, 0.625], translation: [0, 0, 0] };

const imageCache = new Map();
const jsonCache = new Map();

function loadImage(url) {
    if (!imageCache.has(url)) {
        imageCache.set(url, new Promise((resolve) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = url;
        }));
    }
    return imageCache.get(url);
}

function getJson(url) {
    if (!jsonCache.has(url)) {
        jsonCache.set(url, fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null));
    }
    return jsonCache.get(url);
}

const stripNs = (s) => s.replace(/^minecraft:/, '');

// Follows the parent chain, merging textures and display, and takes the first elements found.
async function loadModel(ref) {
    const merged = { textures: {}, elements: null, display: {} };
    let current = ref;
    for (let depth = 0; current && depth < 12; depth++) {
        const path = stripNs(current);
        if (path.startsWith('builtin/')) {break;}
        const json = await getJson(`assets/models/${path}.json`);
        if (!json) {break;}
        for (const [k, v] of Object.entries(json.textures || {})) {
            if (!(k in merged.textures)) {merged.textures[k] = v;}
        }
        if (merged.elements === null && json.elements) {merged.elements = json.elements;}
        for (const [k, v] of Object.entries(json.display || {})) {
            if (!(k in merged.display)) {merged.display[k] = v;}
        }
        current = json.parent;
    }
    return merged;
}

function resolveTexture(model, ref) {
    let r = ref;
    for (let i = 0; i < 12 && typeof r === 'string' && r.startsWith('#'); i++) {r = model.textures[r.slice(1)];}
    if (r && typeof r === 'object') {r = r.sprite;} // newer models: {"sprite": "..."}
    return typeof r === 'string' && !r.startsWith('#') ? `../textures/${stripNs(r)}.png` : null;
}

// Rotates a point around one axis (degrees).
function rotate(p, axis, deg) {
    const r = deg * Math.PI / 180;
    const c = Math.cos(r);
    const s = Math.sin(r);
    const [x, y, z] = p;
    if (axis === 'x') {return [x, y * c - z * s, y * s + z * c];}
    if (axis === 'y') {return [x * c + z * s, y, -x * s + z * c];}
    return [x * c - y * s, x * s + y * c, z];
}

// Corners of one face, top-left first as seen from outside the cube.
function faceCorners(dir, x1, y1, z1, x2, y2, z2) {
    switch (dir) {
        case 'up': return [[x1, y2, z1], [x2, y2, z1], [x2, y2, z2], [x1, y2, z2]];
        case 'down': return [[x1, y1, z2], [x2, y1, z2], [x2, y1, z1], [x1, y1, z1]];
        case 'north': return [[x2, y2, z1], [x1, y2, z1], [x1, y1, z1], [x2, y1, z1]];
        case 'south': return [[x1, y2, z2], [x2, y2, z2], [x2, y1, z2], [x1, y1, z2]];
        case 'west': return [[x1, y2, z1], [x1, y2, z2], [x1, y1, z2], [x1, y1, z1]];
        default: return [[x2, y2, z2], [x2, y2, z1], [x2, y1, z1], [x2, y1, z2]]; // east
    }
}

function defaultUv(dir, x1, y1, z1, x2, y2, z2) {
    switch (dir) {
        case 'north': return [16 - x2, 16 - y2, 16 - x1, 16 - y1];
        case 'south': return [x1, 16 - y2, x2, 16 - y1];
        case 'west': return [z1, 16 - y2, z2, 16 - y1];
        case 'east': return [16 - z2, 16 - y2, 16 - z1, 16 - y1];
        case 'up': return [x1, z1, x2, z2];
        default: return [x1, 16 - z2, x2, 16 - z1]; // down
    }
}

// Element-level rotation from the model (around its origin).
function applyElementRotation(p, el) {
    if (!el.rotation) {return p;}
    const o = el.rotation.origin || [8, 8, 8];
    const q = rotate([p[0] - o[0], p[1] - o[1], p[2] - o[2]], el.rotation.axis, el.rotation.angle);
    return [q[0] + o[0], q[1] + o[1], q[2] + o[2]];
}

// Model space (0-16) -> view space (block units) using the GUI display transform.
function toView(p, gui) {
    let q = [(p[0] - 8) / 16, (p[1] - 8) / 16, (p[2] - 8) / 16];
    // Minecraft builds the rotation as X * Y * Z, so a vertex is turned by Z, then Y, then X.
    q = rotate(q, 'z', gui.rotation[2]);
    q = rotate(q, 'y', gui.rotation[1]);
    q = rotate(q, 'x', gui.rotation[0]);
    return [
        q[0] * gui.scale[0] + gui.translation[0] / 16,
        q[1] * gui.scale[1] + gui.translation[1] / 16,
        q[2] * gui.scale[2] + gui.translation[2] / 16,
    ];
}

function toScreen(v) {
    return [SIZE / 2 + v[0] * SCALE, SIZE / 2 - v[1] * SCALE];
}

// Draws a texture triangle: src = texture pixels, dst = screen pixels, shaded by face direction.
function drawTriangle(ctx, img, src, dst, shade, tint) {
    const [s0, s1, s2] = src;
    const [d0, d1, d2] = dst;
    const a = s1[0] - s0[0], b = s1[1] - s0[1], c = s2[0] - s0[0], d = s2[1] - s0[1];
    const det = a * d - c * b;
    if (Math.abs(det) < 1e-9) {return;}
    const i00 = d / det, i01 = -c / det, i10 = -b / det, i11 = a / det;
    const e = d1[0] - d0[0], f = d2[0] - d0[0], g = d1[1] - d0[1], h = d2[1] - d0[1];
    const A00 = e * i00 + f * i10, A01 = e * i01 + f * i11;
    const A10 = g * i00 + h * i10, A11 = g * i01 + h * i11;
    const tx = d0[0] - (A00 * s0[0] + A01 * s0[1]);
    const ty = d0[1] - (A10 * s0[0] + A11 * s0[1]);
    const w = img.width;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(d0[0], d0[1]);
    ctx.lineTo(d1[0], d1[1]);
    ctx.lineTo(d2[0], d2[1]);
    ctx.closePath();
    ctx.clip();
    ctx.setTransform(A00, A10, A01, A11, tx, ty);
    ctx.drawImage(img, 0, 0, w, w, 0, 0, w, w); // top square only (skips animation frames)
    if (tint) {
        // Multiply by the tint, then cut back to the texture's own alpha.
        ctx.globalCompositeOperation = 'multiply';
        ctx.fillStyle = TINT;
        ctx.fillRect(0, 0, w, w);
        ctx.globalCompositeOperation = 'destination-in';
        ctx.drawImage(img, 0, 0, w, w, 0, 0, w, w);
        ctx.globalCompositeOperation = 'source-over';
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = `rgba(0, 0, 0, ${1 - shade})`;
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.restore();
}

// Renders one item/block. Returns a PNG data URL, or null if it has no block geometry.
async function renderModel(ref) {
    const model = await loadModel(ref);
    if (!model.elements) {return null;}
    const gui = { ...DEFAULT_GUI, ...(model.display.gui || {}) };

    const faces = [];
    for (const el of model.elements) {
        const [x1, y1, z1] = el.from;
        const [x2, y2, z2] = el.to;
        for (const dir of FACE_ORDER) {
            const face = el.faces && el.faces[dir];
            if (!face) {continue;}
            const url = resolveTexture(model, face.texture);
            const img = url && await loadImage(url);
            if (!img) {continue;}
            const corners = faceCorners(dir, x1, y1, z1, x2, y2, z2).map((p) => applyElementRotation(p, el));
            const [u0, v0, u1, v1] = face.uv || defaultUv(dir, x1, y1, z1, x2, y2, z2);
            const uvc = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
            const k = ((face.rotation || 0) / 90) % 4;
            const uvs = [0, 1, 2, 3].map((i) => uvc[(i - k + 4) % 4]);
            const view = corners.map((p) => toView(p, gui));
            const depth = view.reduce((sum, p) => sum + p[2], 0) / 4;
            faces.push({ img, view, uvs, depth, shade: SHADE[dir], tint: face.tintindex !== undefined });
        }
    }
    if (!faces.length) {return null;}

    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    // Viewer sits on +z, so draw the farthest faces (smallest z) first.
    faces.sort((a, b) => a.depth - b.depth);
    for (const face of faces) {
        const s = face.img.width / 16;
        const src = face.uvs.map(([u, v]) => [u * s, v * s]);
        const dst = face.view.map(toScreen);
        drawTriangle(ctx, face.img, [src[0], src[1], src[2]], [dst[0], dst[1], dst[2]], face.shade, face.tint);
        drawTriangle(ctx, face.img, [src[0], src[2], src[3]], [dst[0], dst[2], dst[3]], face.shade, face.tint);
    }
    return canvas.toDataURL('image/png');
}

// Item name (as in mc_connections.txt) -> PNG data URL, or null.
// Tries the name, then the jar's oak_ name for wood_ items (wood_slab -> oak_slab).
// Blocks that keep their flat texture.
const KEEP_2D = new Set(['glass']);

async function renderGameItem(name) {
    if (KEEP_2D.has(name)) {return null;}
    const candidates = [name, name.replace(/^wood_/, 'oak_')];
    for (const candidate of candidates) {
        const def = await getJson(`assets/items/${candidate}.json`);
        const model = def && def.model;
        const ref = typeof model === 'string' ? model : (model && model.type === 'minecraft:model' ? model.model : null);
        if (!ref) {continue;}
        // Items Minecraft shows as a flat sprite (torch, ladder, flowers) have no elements and stay 2D.
        return renderModel(ref);
    }
    return null;
}

window.renderGameItem = renderGameItem;
window.ready = true;
