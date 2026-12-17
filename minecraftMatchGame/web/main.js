'use strict';

// ============================================================
// CONSTANTS & STATE
// ============================================================
const TYPE = { CRAFT: 0, UNCRAFT: 1, FURNACE: 2, ADJACENT: 3 };
const TYPE_NAMES = ['Craft', 'Uncraft', 'Furnace', 'Alchemy'];
const TAB_ORDER = [TYPE.CRAFT, TYPE.UNCRAFT, TYPE.ADJACENT, TYPE.FURNACE];
const MAX_ITEM_COUNT = 255; // matches the C++: counts stop at 255

const STATION_HINTS = {
    [TYPE.CRAFT]: 'Lay out a recipe in the grid. The pattern must match, but it can sit anywhere in the grid. '
        + 'To remove an item, click it or drag it back to the inventory.',
    [TYPE.UNCRAFT]: 'Put an item in the slot to break it back into its ingredients. You need as many as one craft makes. '
        + 'If it has more than one recipe, pick which one.',
    [TYPE.FURNACE]: 'Put an item in the furnace to smelt it. No fuel needed.',
    [TYPE.ADJACENT]: 'Lay out a recipe with items you own, leaving out one tile. The list on the left shows the items '
        + 'that could fill the gap: drag one into an empty slot for free to finish the recipe. Every adjacent craft also '
        + 'costs one extra item of your choice: put it in the sacrifice slot.',
};

const state = {
    items: [],              // id -> name
    idByName: new Map(),    // name -> id
    recipes: [],            // {result, amount, grid: [9 ids, -1 = empty]}
    transactions: [],       // {type, in: [[id, count]] spent, out, needs: [[id, count]] must own, from, to}
    byInput: [],            // item id -> transaction indices that need it
    recipesByPattern: new Map(), // normalized pattern key -> recipe indices
    craftTxByRecipe: new Map(),  // recipe index -> craft transaction index
    recipesByResult: new Map(),  // item id -> crafting recipe indices that make it
    goals: [],
    lastGoalIndex: -1,
    goal: null,             // {inventory, target, maxDepth}
    targetId: -1,
    start: new Map(),       // starting inventory: id -> count
    inventory: new Map(),   // current inventory: id -> count
    history: [],            // [{inventory, tx, sacrifice}] for undo; also the player's path
    tab: TYPE.CRAFT,
    bookOn: false,          // recipe book: show every move instead of the station
    usedBook: false,        // any move made while the book was on
    grid: Array(9).fill(null), // station 3x3 grid (craft / adjacent), 1 item per slot
    single: null,           // station single slot (uncraft / furnace / adjacent source)
    variant: null,          // chosen recipe of the single item (uncraft)
    adjFree: null,          // adjacent: {slot, item} - the one free tile
    sacrifice: null,        // adjacent: the extra item given up (item id)
    adjacentByGap: new Map(),    // pattern key of a recipe minus one tile -> [{recipe, item}]
    adjacentTx: new Map(),       // "recipe:freeItem" -> adjacent transaction index
    selected: null,         // inventory item picked for click-to-place
    selectedFromPalette: false, // selected item is from the adjacent list (free)
    finished: false,
    busy: false,
};

const $ = (id) => document.getElementById(id);

// ============================================================
// SOUND
// ============================================================
const SOUND_FILES = {
    click: 'audio/buttonClick.mp3',        // any button
    match: 'audio/matchOrBeatNotch.ogg',   // you matched or beat Notch's score
    loaded: 'audio/loaded.mp3',            // the game, or Notch's solution, finished loading
    deny: 'audio/deny.ogg',                // click a grayed out button
    achievementShow: 'audio/achievementShow.ogg',
    achievementHide: 'audio/achievementHide.ogg',
};
const sounds = Object.fromEntries(Object.entries(SOUND_FILES).map(([name, file]) => {
    const audio = new Audio(file);
    audio.preload = 'auto';
    return [name, audio];
}));

// Plays from the start. A clone is used so rapid clicks overlap instead of cutting off.
// Browsers refuse sound before the first click or key press; that failure is ignored.
function playSound(name) {
    const sound = sounds[name];
    if (!sound) {return;}
    const instance = sound.cloneNode();
    instance.play().catch(() => {});
}

// Every button (tabs, recipe cards, Undo, Start...) clicks, including ones made later.
document.addEventListener('pointerdown', (event) => {
    const button = event.target.closest('button');
    if (!button) {return;}
    playSound(button.disabled ? 'deny' : 'click');
});

// ============================================================
// ACHIEVEMENTS (toast in the bottom right, like Minecraft)
// ============================================================
const ACHIEVEMENTS = {
    craft:   { name: 'Minecraft',       desc: 'I just made something!',    icon: 'textures/render/crafting_table.png' },
    uncraft: { name: 'Rewind',          desc: 'I did not just make something!',  icon: 'textures/render/crafter.png' },
    alchemy: { name: 'Magic Man',       desc: 'Im magical now!',           icon: 'textures/item/dragon_breath.png' },
    furnace: { name: 'Hot Stuff',       desc: "Dang that's hot!",          icon: 'textures/render/furnace.png' },
    book:    { name: "Pandora's Book",  desc: 'Forbidden knowledge!',      icon: 'textures/gui/button.png' },
    notch:   { name: 'Master Crafter',  desc: 'Good job!',                 icon: 'textures/item/golden_apple.png', glint: true },
};
const ACHIEVEMENT_BY_TYPE = { [TYPE.CRAFT]: 'craft', [TYPE.UNCRAFT]: 'uncraft', [TYPE.ADJACENT]: 'alchemy', [TYPE.FURNACE]: 'furnace' };
const ACHIEVEMENT_KEY = 'mcMatch.achievements';
const TOAST_SHOW_MS = 5000;  // how long a toast stays up
const TOAST_SLIDE_MS = 500;  // matches the CSS transition

function loadEarned() {
    try {return new Set(JSON.parse(localStorage.getItem(ACHIEVEMENT_KEY)) || []);} catch {return new Set();}
}
const earned = loadEarned();
const toastQueue = [];
let toastShowing = false;

// Earned once ever (kept in localStorage); later calls do nothing.
function unlock(key) {
    if (earned.has(key) || !ACHIEVEMENTS[key]) {return;}
    earned.add(key);
    try {localStorage.setItem(ACHIEVEMENT_KEY, JSON.stringify([...earned]));} catch {/* private mode: still shows */}
    toastQueue.push(ACHIEVEMENTS[key]);
    if (!toastShowing) {showNextToast();}
}

// Toasts show one at a time: slide in + show sound, wait, slide out + hide sound.
function showNextToast() {
    const achievement = toastQueue.shift();
    if (!achievement) {toastShowing = false; return;}
    toastShowing = true;
    const toast = el('div', 'toast');
    const icon = el('span', 'toast-icon' + (achievement.glint ? ' glint' : ''));
    icon.style.setProperty('--icon-url', `url("${achievement.icon}")`);
    const img = el('img');
    img.src = achievement.icon;
    img.alt = '';
    icon.append(img);
    const text = el('div', 'toast-text');
    text.append(el('div', 'toast-title', achievement.name), el('div', 'toast-desc', achievement.desc));
    toast.append(icon, text);
    $('toasts').append(toast);
    requestAnimationFrame(() => requestAnimationFrame(() => toast.classList.add('in')));
    playSound('achievementShow');
    setTimeout(() => {
        toast.classList.remove('in');
        playSound('achievementHide');
        setTimeout(() => {toast.remove(); showNextToast();}, TOAST_SLIDE_MS);
    }, TOAST_SHOW_MS);
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) {node.className = className;}
    if (text !== undefined) {node.textContent = text;}
    return node;
}

function prettyName(name) {
    return name.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

// ============================================================
// WORKER (compiled C++)
// ============================================================
let worker = null;
const pending = new Map();
let nextRequestId = 0;

function startWorker() {
    worker = new Worker('worker.js');
    worker.onmessage = (event) => {
        const { id, result, error } = event.data;
        const request = pending.get(id);
        if (!request) {return;}
        pending.delete(id);
        if (error) {request.reject(new Error(error));} else {request.resolve(result);}
    };
    worker.onerror = (event) => {
        for (const request of pending.values()) {request.reject(new Error(event.message || 'Worker failed'));}
        pending.clear();
    };
}

function callWorker(kind, payload) {
    return new Promise((resolve, reject) => {
        const id = nextRequestId++;
        pending.set(id, { resolve, reject });
        worker.postMessage({ id, kind, payload });
    });
}

// Asks the C++ for a path from the starting inventory. mode: "quick" | "full" | "auto".
async function solve(mode) {
    const result = await callWorker('findPath', {
        items: [...state.start.keys()].map((id) => state.items[id]),
        quantities: [...state.start.values()],
        target: state.items[state.targetId],
        maxDepth: state.goal.maxDepth || 12,
        mode,
    });
    if (!result.found) {return null;}
    return result.steps.map((tx, i) => ({ tx, sacrifice: result.sacrifices ? result.sacrifices[i] : -1 }));
}

// ============================================================
// LOADING
// ============================================================
async function loadGame() {
    const [data, goals] = await Promise.all([
        callWorker('init'),
        fetch('goals.json').then((r) => {
            if (!r.ok) {throw new Error('Could not load goals.json');}
            return r.json();
        }),
    ]);

    state.items = data.items;
    data.items.forEach((name, id) => state.idByName.set(name, id));
    state.recipes = data.recipes;
    state.transactions = data.transactions;
    state.byInput = data.items.map(() => []);
    data.transactions.forEach((tx, index) => {
        for (const [id] of tx.needs) {state.byInput[id].push(index);}
        if (tx.type === TYPE.CRAFT) {
            state.craftTxByRecipe.set(tx.from, index);
            const result = data.recipes[tx.from].result;
            if (!state.recipesByResult.has(result)) {state.recipesByResult.set(result, []);}
            state.recipesByResult.get(result).push(tx.from);
        }
    });
    // Adjacent: every recipe with 2+ tiles, minus each tile, so a laid-out grid with one
    // gap can be looked up.
    data.transactions.forEach((tx, index) => {
        if (tx.type !== TYPE.ADJACENT) {return;}
        state.adjacentTx.set(`${tx.from}:${tx.free}`, index);
        const grid = data.recipes[tx.from].grid.map((id) => (id < 0 ? null : id));
        grid.forEach((id, slot) => {
            if (id !== tx.free) {return;}
            const gap = [...grid];
            gap[slot] = null;
            const key = patternKey(gap);
            if (!state.adjacentByGap.has(key)) {state.adjacentByGap.set(key, []);}
            const list = state.adjacentByGap.get(key);
            if (!list.some((c) => c.recipe === tx.from && c.item === tx.free)) {list.push({ recipe: tx.from, item: tx.free });}
        });
    });
    data.recipes.forEach((recipe, index) => {
        const key = patternKey(recipe.grid.map((id) => (id < 0 ? null : id)));
        if (!key) {return;}
        if (!state.recipesByPattern.has(key)) {state.recipesByPattern.set(key, []);}
        state.recipesByPattern.get(key).push(index);
    });

    // Skip goals that use unknown items so one typo doesn't break the game.
    state.goals = goals.filter((goal) => {
        const names = [goal.target, ...Object.keys(goal.inventory || {})];
        const unknown = names.filter((name) => !state.idByName.has(name));
        if (unknown.length) {console.warn('Skipping goal with unknown items:', unknown, goal);}
        return unknown.length === 0;
    });
    if (!state.goals.length) {throw new Error('goals.json has no valid goals');}
}

// ============================================================
// INVENTORY & TRANSACTIONS
// ============================================================
// Adjacent moves need the whole starting recipe laid out; other moves need what they spend.
function canAfford(inventory, tx) {
    return tx.needs.every(([id, count]) => (inventory.get(id) || 0) >= count);
}

// Adjacent moves also sacrifice 1 extra item, on top of what the recipe spends.
function canAffordWith(inventory, tx, sacrifice) {
    if (!canAfford(inventory, tx)) {return false;}
    if (tx.type !== TYPE.ADJACENT) {return true;}
    if (sacrifice === null || sacrifice < 0) {return false;}
    const spent = (tx.in.find(([id]) => id === sacrifice) || [0, 0])[1];
    return (inventory.get(sacrifice) || 0) - spent >= 1;
}

// The sacrifice used for a move: the one picked in the sacrifice slot if it works,
// otherwise the spare item you have most of (never the goal item). null = none possible.
function sacrificeFor(inventory, tx) {
    if (tx.type !== TYPE.ADJACENT) {return -1;}
    if (state.sacrifice !== null && canAffordWith(inventory, tx, state.sacrifice)) {return state.sacrifice;}
    let best = null;
    let bestLeft = 0;
    for (const [id, count] of inventory) {
        if (id === state.targetId) {continue;}
        const spent = (tx.in.find(([inId]) => inId === id) || [0, 0])[1];
        const left = count - spent;
        if (left > bestLeft) {best = id; bestLeft = left;}
    }
    return best;
}

function applyTransaction(inventory, tx, sacrifice = -1) {
    const next = new Map(inventory);
    const spend = (id, count) => {
        const left = next.get(id) - count;
        if (left > 0) {next.set(id, left);} else {next.delete(id);}
    };
    for (const [id, count] of tx.in) {spend(id, count);}
    if (tx.type === TYPE.ADJACENT && sacrifice >= 0) {spend(sacrifice, 1);}
    for (const [id, count] of tx.out) {
        next.set(id, Math.min((next.get(id) || 0) + count, MAX_ITEM_COUNT));
    }
    return next;
}

// Items placed in the crafting grid are held back from the inventory (1 per slot).
// The adjacent grid only shows a pattern, so nothing in it is held back.
// Items you place in the grid are held back from the inventory (1 per slot). The free
// tile from the adjacent list isn't yours, so it isn't held back.
function reservedCount(id) {
    if (state.tab !== TYPE.CRAFT && state.tab !== TYPE.ADJACENT) {return 0;}
    const sacrificed = state.tab === TYPE.ADJACENT && state.sacrifice === id ? 1 : 0;
    if (state.bookOn) {return sacrificed;}
    return sacrificed + state.grid.filter((slot, i) => slot === id && !isFreeTile(i)).length;
}

function isFreeTile(slot) {
    return state.tab === TYPE.ADJACENT && state.adjFree !== null && state.adjFree.slot === slot;
}

function availableCount(id) {
    return (state.inventory.get(id) || 0) - reservedCount(id);
}

// Moves of one type that use at least one item in the inventory (recipe book view).
function movesForType(type) {
    const seen = new Set();
    const moves = [];
    for (const id of state.inventory.keys()) {
        for (const index of state.byInput[id]) {
            const tx = state.transactions[index];
            if (tx.type !== type || seen.has(index)) {continue;}
            seen.add(index);
            moves.push({ index, affordable: canAffordWith(state.inventory, tx, sacrificeFor(state.inventory, tx)) });
        }
    }
    const outName = (m) => state.items[state.transactions[m.index].out[0][0]];
    moves.sort((a, b) => (b.affordable - a.affordable) || outName(a).localeCompare(outName(b)));
    return moves;
}

function describeStacks(stacks) {
    return stacks.map(([id, count]) => `${count} ${prettyName(state.items[id])}`).join(' + ');
}

function describeTransaction(tx, sacrifice = -1) {
    const needs = describeStacks(tx.needs);
    const spends = describeStacks(tx.in);
    let text = `${TYPE_NAMES[tx.type]}: ${needs} → ${describeStacks(tx.out)}` + (needs !== spends ? ` (spends ${spends})` : '');
    if (tx.free >= 0) {text += ` (+1 free ${prettyName(state.items[tx.free])})`;}
    if (sacrifice !== null && sacrifice >= 0) {text += ` (sacrificed 1 ${prettyName(state.items[sacrifice])})`;}
    return text;
}

// ============================================================
// PATTERN MATCHING (station grid)
// ============================================================
// Crops a 3x3 grid to its filled area, so a pattern matches wherever it sits.
// Returns null for an empty grid.
function patternKey(grid) {
    let minRow = 3, maxRow = -1, minCol = 3, maxCol = -1;
    grid.forEach((id, i) => {
        if (id === null) {return;}
        minRow = Math.min(minRow, Math.floor(i / 3)); maxRow = Math.max(maxRow, Math.floor(i / 3));
        minCol = Math.min(minCol, i % 3); maxCol = Math.max(maxCol, i % 3);
    });
    if (maxRow < 0) {return null;}
    const cells = [];
    for (let r = minRow; r <= maxRow; r++) {
        for (let c = minCol; c <= maxCol; c++) {
            const id = grid[r * 3 + c];
            cells.push(id === null ? '.' : id);
        }
    }
    return `${maxRow - minRow + 1}x${maxCol - minCol + 1}:${cells.join(',')}`;
}

function recipesMatchingGrid() {
    const key = patternKey(state.grid);
    return key ? (state.recipesByPattern.get(key) || []) : [];
}

function recipeGrid(recipe) {
    return state.recipes[recipe].grid.map((id) => (id < 0 ? null : id));
}

// Moves a pattern to the middle of the 3x3 grid (for displaying recipes).
function centerGrid(grid) {
    let minRow = 3, maxRow = -1, minCol = 3, maxCol = -1;
    grid.forEach((id, i) => {
        if (id === null) {return;}
        minRow = Math.min(minRow, Math.floor(i / 3)); maxRow = Math.max(maxRow, Math.floor(i / 3));
        minCol = Math.min(minCol, i % 3); maxCol = Math.max(maxCol, i % 3);
    });
    if (maxRow < 0) {return grid;}
    const rowShift = Math.floor((3 - (maxRow - minRow + 1)) / 2) - minRow;
    const colShift = Math.floor((3 - (maxCol - minCol + 1)) / 2) - minCol;
    const centered = Array(9).fill(null);
    grid.forEach((id, i) => {
        if (id !== null) {centered[(Math.floor(i / 3) + rowShift) * 3 + (i % 3) + colShift] = id;}
    });
    return centered;
}

// Crafting recipes of the item in the single slot (its "variants", e.g. torch from coal
// or from charcoal).
function singleVariants() {
    return state.single === null ? [] : (state.recipesByResult.get(state.single) || []);
}

function selectVariant(recipe) {
    state.variant = recipe;
    render();
}

// Adjacent moves from the chosen variant: transaction indices.
// Adjacent moves from the recognised recipe(s): transaction indices.


// After the player lays out items, check whether the grid is an exact recipe that has
// adjacent items. Called whenever the player's own tiles change.


// Undoes the free tile / removed tile, putting the recognised recipe back.
// Grid without the free tile: only the player's own items.
function ownGrid() {
    return state.grid.map((id, slot) => (isFreeTile(slot) ? null : id));
}

function removeFreeTile() {
    if (state.adjFree === null) {return;}
    state.grid[state.adjFree.slot] = null;
    state.adjFree = null;
}

// Recipes the player's own tiles are one tile short of: [{recipe, item}]
function adjacentCandidates() {
    const key = patternKey(ownGrid());
    return key ? (state.adjacentByGap.get(key) || []) : [];
}

// Items that can be dragged into the adjacent grid: whatever each adjacent recipe has
// that the current recipe doesn't (the added or swapped-in item).
// Items that can be swapped in or added: whatever an adjacent recipe has that the
// recognised recipe doesn't.
// Items that could fill the gap.
function adjacentPalette() {
    const items = [...new Set(adjacentCandidates().map((c) => c.item))];
    items.sort((a, b) => state.items[a].localeCompare(state.items[b]));
    return { items };
}

// Possible moves for the station's current contents: [{index, ok, note}]
function stationOptions() {
    const options = [];
    const add = (index, ok, note) => options.push({ index, ok, note });

    if (state.tab === TYPE.CRAFT) {
        for (const recipe of recipesMatchingGrid()) {
            const index = state.craftTxByRecipe.get(recipe);
            if (index !== undefined) {add(index, canAfford(state.inventory, state.transactions[index]), '');}
        }
    } else if (state.tab === TYPE.UNCRAFT || state.tab === TYPE.FURNACE) {
        if (state.single === null) {return options;}
        if (state.tab === TYPE.UNCRAFT && state.variant === null) {return options;}
        for (const index of state.byInput[state.single]) {
            const tx = state.transactions[index];
            if (tx.type !== state.tab) {continue;}
            if (state.tab === TYPE.UNCRAFT && tx.from !== state.variant) {continue;}
            const [, need] = tx.in.find(([id]) => id === state.single);
            if (availableCount(state.single) < need) {continue;} // not enough: empty result, like an unsmeltable item
            add(index, canAfford(state.inventory, tx), '');
        }
    } else if (state.tab === TYPE.ADJACENT) {
        if (state.adjFree === null) {return options;}
        const full = patternKey(state.grid);
        for (const { recipe, item } of adjacentCandidates()) {
            if (item !== state.adjFree.item || patternKey(recipeGrid(recipe)) !== full) {continue;}
            const index = state.adjacentTx.get(`${recipe}:${item}`);
            if (index === undefined) {continue;}
            const tx = state.transactions[index];
            const note = state.sacrifice === null ? 'Sacrifice 1 item'
                : canAffordWith(state.inventory, tx, state.sacrifice) ? '' : 'Pick another sacrifice';
            add(index, note === '', note);
        }
    }
    // The same result can appear twice (several recipes); keep one of each output.
    const seen = new Set();
    return options.filter((o) => {
        const key = JSON.stringify(state.transactions[o.index].out);
        if (seen.has(key)) {return false;}
        seen.add(key);
        return true;
    });
}

function clearStation() {
    state.grid = Array(9).fill(null);
    state.single = null;
    state.variant = null;
    state.adjFree = null;
    state.sacrifice = null;
}

// ============================================================
// ICONS
// ============================================================
function setTexture(img, texturePromise, fallbackText) {
    texturePromise.then((url) => {
        if (url) {
            img.src = url;
        } else {
            const missing = el('span', 'missing', fallbackText);
            missing.title = img.title;
            img.replaceWith(missing);
        }
    });
}

function itemIcon(id, count = 1) {
    const name = state.items[id];
    const wrap = el('span', 'item');
    wrap.title = prettyName(name);
    const img = el('img');
    img.alt = prettyName(name);
    img.title = prettyName(name);
    img.draggable = false;
    wrap.append(img);
    setTexture(img, itemTexture(name), prettyName(name));
    if (count !== 1) {wrap.append(el('span', 'count', String(count)));}
    return wrap;
}

function transactionIcon(type) {
    const img = el('img');
    img.alt = TYPE_NAMES[type];
    img.title = TYPE_NAMES[type];
    img.draggable = false;
    setTexture(img, transactionTexture(type), TYPE_NAMES[type][0]);
    return img;
}

// ============================================================
// DRAG & DROP / CLICK TO PLACE
// ============================================================
let draggedItem = null;
let draggedFromPalette = false; // dragged item is the adjacent free tile
let draggedSource = null;       // {target, gridIndex} when dragging a placed item out of a station slot

// Places one item into a station slot. Crafting grid slots hold 1 reserved item each;
// adjacent grid slots only describe a pattern. The single slot just names the item (its
// cost is checked when the move is made) and fills in its recipe if it has only one.
// Places one item into a station slot.
//  - Crafting / adjacent grid: your own items, 1 reserved per slot.
//  - Adjacent free tile: an item from the list, only once a recipe is recognised.
//  - Single slot (uncraft / furnace): names the item; its recipe fills in if it has one.
function placeItem(target, gridIndex, id, fromPalette = false) {
    if (state.finished || state.busy || id === null) {return;}
    if (target === 'grid') {
        if (state.tab === TYPE.ADJACENT && fromPalette) {
            if (!adjacentPalette().items.includes(id)) {return;}
            if (state.grid[gridIndex] !== null && !isFreeTile(gridIndex)) {return;} // gaps only
            removeFreeTile(); // only one free tile
            state.grid[gridIndex] = id;
            state.adjFree = { slot: gridIndex, item: id };
            state.selected = null; // one free tile per move
            state.selectedFromPalette = false;
            render();
            return;
        }
        if (state.tab === TYPE.ADJACENT) {removeFreeTile();} // your layout changed
        const previous = state.grid[gridIndex];
        state.grid[gridIndex] = null;
        if (availableCount(id) < 1) {
            state.grid[gridIndex] = previous;
            render();
            return;
        }
        state.grid[gridIndex] = id;
    } else if (target === 'sacrifice') {
        if (state.sacrifice === id) {return;}
        const previous = state.sacrifice;
        state.sacrifice = null;
        if (availableCount(id) < 1) {state.sacrifice = previous;} else {state.sacrifice = id;}
        state.selected = null;
    } else {
        if (!state.inventory.has(id)) {return;} // only items you own
        state.single = id;
        state.variant = null;
        state.selected = null;
        const variants = singleVariants();
        if (state.tab === TYPE.UNCRAFT && variants.length === 1) {
            selectVariant(variants[0]);
            return;
        }
    }
    render();
}

function clearSlot(target, gridIndex) {
    if (target === 'sacrifice') {
        state.sacrifice = null;
    } else if (target !== 'grid') {
        state.single = null;
        state.variant = null;
    } else if (isFreeTile(gridIndex)) {
        removeFreeTile();
    } else {
        if (state.tab === TYPE.ADJACENT) {removeFreeTile();} // your layout changed
        state.grid[gridIndex] = null;
    }
    render();
}

// Makes an element a drag source for an item (inventory slots, palette slots).
// Makes an element a drag source for an item (inventory slots, adjacent list slots).
function makeDraggable(node, id, fromPalette = false) {
    node.draggable = true;
    node.addEventListener('dragstart', (event) => {
        draggedItem = id;
        draggedFromPalette = fromPalette;
        event.dataTransfer.setData('text/plain', String(id));
        event.dataTransfer.effectAllowed = 'copy';
    });
    node.addEventListener('dragend', () => {draggedItem = null; draggedSource = null;});
    node.addEventListener('click', () => {
        const same = state.selected === id && state.selectedFromPalette === fromPalette;
        state.selected = same ? null : id;
        state.selectedFromPalette = !same && fromPalette;
        render();
    });
}

// A station slot that accepts drops and clicks.
function dropSlot(target, gridIndex, contents) {
    const slot = el('div', 'slot drop-target');
    if (contents !== null) {
        slot.append(itemIcon(contents));
        // A placed item can be dragged out (to remove it, or into another slot).
        slot.draggable = true;
        slot.addEventListener('dragstart', (event) => {
            draggedItem = contents;
            draggedFromPalette = false;
            draggedSource = { target, gridIndex };
            event.dataTransfer.setData('text/plain', String(contents));
            event.dataTransfer.effectAllowed = 'move';
        });
        slot.addEventListener('dragend', () => {draggedItem = null; draggedSource = null;});
    }
    slot.title = contents !== null ? 'Click to take back' : 'Drop an item here';
    if (target === 'sacrifice') {
        slot.classList.add('sacrifice');
        slot.title = contents !== null ? 'Sacrificed when you craft (click to take back)' : 'Drop any item to sacrifice';
    }
    if (target === 'grid' && isFreeTile(gridIndex)) {
        slot.classList.add('free-tile');
        slot.title = 'Free item from the list (click to remove)';
    }

    slot.addEventListener('dragover', (event) => {
        event.preventDefault();
        slot.classList.add('drag-over');
    });
    slot.addEventListener('dragleave', () => slot.classList.remove('drag-over'));
    slot.addEventListener('drop', (event) => {
        event.preventDefault();
        slot.classList.remove('drag-over');
        const source = draggedSource;
        draggedSource = null;
        if (source && (source.target !== target || source.gridIndex !== gridIndex)) {
            clearSlot(source.target, source.gridIndex);
        }
        if (source && source.target === target && source.gridIndex === gridIndex) {return;}
        placeItem(target, gridIndex, draggedItem, draggedFromPalette);
    });
    slot.addEventListener('click', () => {
        if (state.selected !== null) {placeItem(target, gridIndex, state.selected, state.selectedFromPalette);}
        else if (contents !== null) {clearSlot(target, gridIndex);}
    });
    // Right-click empties the slot even while an item is selected.
    slot.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        if (contents !== null) {clearSlot(target, gridIndex);}
    });
    return slot;
}

// ============================================================
// RENDERING
// ============================================================
function renderTabs() {
    const tabs = $('tabs');
    tabs.replaceChildren();
    for (const type of TAB_ORDER) {
        const tab = el('button', 'tab' + (type === state.tab ? ' active' : ''));
        tab.append(transactionIcon(type), document.createTextNode(TYPE_NAMES[type]));
        tab.addEventListener('click', () => {
            if (state.tab !== type) {
                clearStation();
                state.selected = null;
            }
            state.tab = type;
            render();
        });
        tabs.append(tab);
    }
    $('bookButton').classList.toggle('on', state.bookOn);
}

function renderBook() {
    const grid = $('movesGrid');
    grid.replaceChildren();
    const moves = movesForType(state.tab);
    $('movesEmpty').hidden = moves.length > 0;
    const bar = $('bookSacrifice');
    bar.replaceChildren();
    bar.hidden = state.tab !== TYPE.ADJACENT;
    if (state.tab === TYPE.ADJACENT) {
        bar.append(dropSlot('sacrifice', 0, state.sacrifice),
            el('span', 'station-caption', 'Sacrifice (optional): if empty, your spare item with the most copies is used'));
    }

    for (const { index, affordable } of moves) {
        const tx = state.transactions[index];
        const card = el('button', 'move' + (affordable ? '' : ' disabled'));
        const sacrifice = sacrificeFor(state.inventory, tx);
        card.title = describeTransaction(tx, sacrifice) + (affordable ? '' : '  (not enough items)');
        card.disabled = !affordable || state.finished || state.busy;

        const inputs = el('div', 'stacks');
        tx.needs.forEach(([id, count]) => inputs.append(itemIcon(id, count))); // what you lay out
        const outputs = el('div', 'stacks');
        tx.out.forEach(([id, count]) => outputs.append(itemIcon(id, count)));
        card.append(inputs, el('span', 'arrow', '→'), outputs);

        if (affordable) {card.addEventListener('click', () => makeMove(index, sacrifice));}
        grid.append(card);
    }
}

function stationPart(caption, content) {
    const part = el('div', 'station-part');
    part.append(content, el('div', 'station-caption', caption));
    return part;
}

// Read-only 3x3 view of a recipe.
// Read-only 3x3 view of a recipe, centred in the grid.
function recipeView(recipe, small) {
    const grid = el('div', 'craft-grid' + (small ? ' mini-grid' : ''));
    centerGrid(recipeGrid(recipe)).forEach((id) => {
        const slot = el('div', 'slot');
        if (id !== null) {slot.append(itemIcon(id));}
        grid.append(slot);
    });
    return grid;
}

// Choice between an item's recipes (torch from coal or charcoal).
function variantPicker() {
    const picker = el('div', 'variant-picker');
    for (const recipe of singleVariants()) {
        const card = el('button', 'recipe-card' + (recipe === state.variant ? ' chosen' : ''));
        card.title = 'Use this recipe';
        card.append(recipeView(recipe, true));
        card.addEventListener('click', () => selectVariant(recipe));
        picker.append(card);
    }
    return picker;
}

function renderPalette() {
    const { items } = adjacentPalette();
    const box = el('div', 'palette');
    for (const id of items) {
        const selected = id === state.selected && state.selectedFromPalette;
        const slot = el('div', 'slot' + (selected ? ' selected' : ''));
        slot.title = `${prettyName(state.items[id])}: free, drag into an empty slot`;
        slot.append(itemIcon(id));
        makeDraggable(slot, id, true);
        box.append(slot);
    }
    const part = el('div', 'station-part');
    part.append(box, el('div', 'station-caption', 'Free items'));
    return part;
}

function renderStation() {
    $('stationHint').textContent = STATION_HINTS[state.tab];
    const station = $('station');
    station.replaceChildren();

    const variants = singleVariants();

    if (state.tab === TYPE.ADJACENT && adjacentPalette().items.length) {station.append(renderPalette());}

    if (state.tab === TYPE.UNCRAFT || state.tab === TYPE.FURNACE) {
        const caption = state.tab === TYPE.FURNACE ? 'Smelt' : 'Uncraft';
        station.append(stationPart(caption, dropSlot('single', 0, state.single)));
    }

    // No recipe: fall through to the empty result slot, the same as the furnace.
    if (state.tab === TYPE.UNCRAFT && state.single !== null && variants.length) {
        if (state.variant === null) {
            station.append(stationPart('Pick a recipe', variantPicker()));
            return;
        }
    }

    if (state.tab === TYPE.CRAFT || state.tab === TYPE.ADJACENT) {
        const grid = el('div', 'craft-grid');
        state.grid.forEach((id, i) => grid.append(dropSlot('grid', i, id)));
        let caption = 'Crafting grid';
        if (state.tab === TYPE.ADJACENT) {
            caption = state.adjFree !== null ? 'Free tile added'
                : adjacentPalette().items.length ? 'Add one free item from the list'
                : 'Lay out a recipe, missing one tile';
        }
        station.append(stationPart(caption, grid));
        if (state.tab === TYPE.ADJACENT) {station.append(stationPart('Sacrifice', dropSlot('sacrifice', 0, state.sacrifice)));}
    } else if (state.tab === TYPE.UNCRAFT && state.variant !== null) {
        const part = stationPart('Recipe', recipeView(state.variant, false));
        if (variants.length > 1) {part.append(variantPicker());}
        station.append(part);
    }

    station.append(el('span', 'arrow', '→'));

    const outputs = el('div', 'outputs');
    const options = stationOptions();
    if (!options.length) {
        const empty = el('div', 'slot output');
        empty.title = 'Nothing matches yet';
        outputs.append(empty);
    }
    for (const { index, ok, note } of options) {
        const tx = state.transactions[index];
        const option = el('div', 'output-option');
        const slot = el('div', 'slot output ' + (ok ? 'ready' : 'blocked'));
        // Uncraft can give several items; show them together in one result.
        const stacks = el('div', 'stacks');
        tx.out.forEach(([id, count]) => stacks.append(itemIcon(id, count)));
        if (tx.out.length > 1) {
            slot.style.width = 'auto';
            slot.style.padding = '0 8px';
        }
        slot.append(stacks);
        slot.title = describeTransaction(tx, state.sacrifice) + (ok ? '  (click to make)' : '');
        if (ok && !state.finished && !state.busy) {slot.addEventListener('click', () => makeMove(index, state.sacrifice));}
        option.append(slot);
        if (note) {option.append(el('div', 'output-note', note));}
        outputs.append(option);
    }
    station.append(stationPart('Result', outputs));
}

// Dropping a placed item on the inventory takes it back out of the station.
function setupInventoryDrop() {
    const panel = $('inventoryPanel');
    panel.addEventListener('dragover', (event) => {
        if (draggedSource === null) {return;}
        event.preventDefault();
    });
    panel.addEventListener('drop', (event) => {
        if (draggedSource === null) {return;}
        event.preventDefault();
        clearSlot(draggedSource.target, draggedSource.gridIndex);
        draggedSource = null;
    });
}

function renderInventory() {
    const grid = $('inventoryGrid');
    grid.replaceChildren();
    const entries = [...state.inventory.keys()].sort((a, b) => state.items[a].localeCompare(state.items[b]));
    for (const id of entries) {
        const available = availableCount(id);
        const classes = ['slot'];
        if (id === state.targetId) {classes.push('goal-item');}
        if (id === state.selected) {classes.push('selected');}
        if (available <= 0) {classes.push('empty-stack');}
        const slot = el('div', classes.join(' '));
        slot.append(itemIcon(id, available));

        if ((!state.bookOn || state.tab === TYPE.ADJACENT) && !state.finished) {
            slot.title = `${prettyName(state.items[id])}: drag into the station, or click to select`;
            makeDraggable(slot, id);
            if (available <= 0) {slot.draggable = false;}
        }
        grid.append(slot);
    }
}

function render() {
    if (state.selected !== null && !state.selectedFromPalette && !state.inventory.has(state.selected)) {state.selected = null;}
    $('moveCount').textContent = state.history.length;
    $('undoButton').disabled = state.history.length === 0 || state.finished || state.busy;
    $('solutionButton').disabled = state.finished || state.busy;
    $('skipButton').disabled = state.busy;
    $('stationView').hidden = state.bookOn;
    $('bookView').hidden = !state.bookOn;
    renderTabs();
    if (state.bookOn) {renderBook();} else {renderStation();}
    renderInventory();
}

// ============================================================
// GAME FLOW
// ============================================================
function startGame() {
    let index = Math.floor(Math.random() * state.goals.length);
    if (state.goals.length > 1 && index === state.lastGoalIndex) {
        index = (index + 1 + Math.floor(Math.random() * (state.goals.length - 1))) % state.goals.length;
    }
    state.lastGoalIndex = index;
    state.goal = state.goals[index];
    state.targetId = state.idByName.get(state.goal.target);

    state.start = new Map();
    for (const [name, count] of Object.entries(state.goal.inventory)) {
        const capped = Math.min(Math.max(0, Math.floor(count)), MAX_ITEM_COUNT);
        if (capped > 0) {state.start.set(state.idByName.get(name), capped);}
    }
    state.inventory = new Map(state.start);
    state.history = [];
    state.tab = TYPE.CRAFT;
    state.usedBook = false;
    state.selected = null;
    state.finished = false;
    state.busy = false;
    clearStation();

    $('goalIcon').replaceChildren(itemIcon(state.targetId));
    $('goalName').textContent = prettyName(state.goal.target);
    $('resultOverlay').hidden = true;
    render();
}

function makeMove(index, sacrifice = null) {
    if (state.finished || state.busy) {return;}
    const tx = state.transactions[index];
    if (!canAffordWith(state.inventory, tx, sacrifice)) {return;}
    const sacrificed = tx.type === TYPE.ADJACENT ? sacrifice : -1;
    if (state.bookOn) {state.usedBook = true;}
    state.history.push({ inventory: state.inventory, tx: index, sacrifice: sacrificed });
    state.inventory = applyTransaction(state.inventory, tx, sacrificed);
    clearStation(); // grid items are either used up or returned
    state.selected = null;
    render();
    unlock(ACHIEVEMENT_BY_TYPE[tx.type]);
    if ((state.inventory.get(state.targetId) || 0) >= 1) {finishWin();}
}

function undo() {
    if (!state.history.length || state.finished || state.busy) {
        playSound("deny");
        return;
    }
    state.inventory = state.history.pop().inventory;
    clearStation();
    render();
}

function toggleBook() {
    state.bookOn = !state.bookOn;
    if (state.bookOn && !state.finished) {state.usedBook = true;} // opening the book at all counts
    if (state.bookOn) {unlock('book');}
    state.selected = null;
    clearStation();
    render();
}

async function withThinking(task) {
    state.busy = true;
    render();
    $('thinkingOverlay').hidden = false;
    try {
        return await task();
    } finally {
        $('thinkingOverlay').hidden = true;
        state.busy = false;
    }
}

// Player gave up: show Notch's route from the starting inventory.
async function showSolution() {
    if (state.finished || state.busy) {return;}
    let notch = null;
    try {
        notch = await withThinking(() => solve('auto'));
    } catch (err) {
        console.error(err);
    }
    state.finished = true;
    render();
    playSound('loaded');
    openResult(
        "Notch's Solution",
        notch ? `Notch reaches ${prettyName(state.goal.target)} in ${notch.length} move${notch.length === 1 ? '' : 's'}.`
              : "Notch was about to find a route but was attacked by Herobrine!",
        notch ? [{ label: `Notch — ${notch.length} moves`, steps: notch }] : [],
    );
}

// Player reached the goal. The quick check runs first; if the player beat it, a shorter
// route might exist, so the full search runs to find the true best.
async function finishWin() {
    state.finished = true;
    const player = state.history.map((h) => ({ tx: h.tx, sacrifice: h.sacrifice }));
    let notch = null;
    try {
        notch = await withThinking(async () => {
            const quick = await solve('quick');
            if (quick && quick.length <= player.length) {return quick;}
            return (await solve('full')) || quick;
        });
    } catch (err) {
        console.error(err);
    }
    render();

    const score = player.length;
    let summary = `You reached ${prettyName(state.goal.target)} in ${score} move${score === 1 ? '' : 's'}`;
    summary += state.usedBook ? ' (used recipe book). ' : '. ';
    if (!notch) {summary += "Notch couldn't find a route within its search limits!";}
    else if (notch.length < score) {summary += `Notch beat you by ${score - notch.length} move${score - notch.length === 1 ? '' : 's'}.`;}
    else if (notch.length === score) {summary += "You matched Notch's best route!";}
    else {summary += `You beat Notch by ${notch.length - score} move${notch.length - score === 1 ? '' : 's'}!`;}

    const rows = [{ label: `You${state.usedBook ? ' (used recipe book)' : ''} — ${score} moves`, steps: player }];
    if (notch) {rows.push({ label: `Notch — ${notch.length} moves`, steps: notch });}
    // Matching or beating Notch gets the cheer; otherwise Notch's solution just loaded in.
    playSound(notch && score <= notch.length ? 'match' : 'loaded');
    openResult('Goal Reached!', summary, rows);
    if (notch && score <= notch.length) {unlock('notch');}
}

// ============================================================
// RESULTS (advancement-style paths, left to right)
// ============================================================
function pathNode(stacks, label, isGoal) {
    const node = el('div', 'node');
    const frame = el('div', 'frame' + (isGoal ? ' goal' : ''));
    stacks.forEach(([id, count]) => frame.append(itemIcon(id, count)));
    node.append(frame, el('div', 'node-label', label));
    return node;
}

function renderPath(steps) {
    const chain = el('div', 'chain');
    chain.append(pathNode([...state.start.entries()], 'Start', false));
    steps.forEach(({ tx: index, sacrifice }, i) => {
        const tx = state.transactions[index];
        const connector = el('div', 'connector');
        connector.title = describeTransaction(tx, sacrifice);
        connector.append(transactionIcon(tx.type));
        let label = `${i + 1}. ${TYPE_NAMES[tx.type]}`;
        if (sacrifice >= 0) {label += `\n(−1 ${prettyName(state.items[sacrifice])})`;}
        const node = pathNode(tx.out, label, i === steps.length - 1);
        node.title = describeTransaction(tx, sacrifice);
        chain.append(connector, node);
    });
    const scroll = el('div', 'path-scroll');
    scroll.append(chain);
    return scroll;
}

function openResult(title, summary, rows) {
    $('resultTitle').textContent = title;
    $('resultSummary').textContent = summary;
    const container = $('resultRows');
    container.replaceChildren();
    for (const row of rows) {
        const wrap = el('div', 'path-row');
        wrap.append(el('div', 'path-label', row.label), renderPath(row.steps));
        container.append(wrap);
    }
    $('resultOverlay').hidden = false;
}

// ============================================================
// STARTUP
// ============================================================
setupInventoryDrop();
$('undoButton').addEventListener('click', undo);
$('solutionButton').addEventListener('click', showSolution);
$('skipButton').addEventListener('click', () => {if (!state.busy) {startGame();}});
$('playAgainButton').addEventListener('click', startGame);
$('bookButton').addEventListener('click', toggleBook);
$('startButton').addEventListener('click', () => {
    $('rulesOverlay').hidden = true;
    playSound('loaded');
    startGame();
});
// Escape drops the click-selected item.
document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.selected !== null) {
        state.selected = null;
        render();
    }
});

function showLoadError(message) {
    $('loadError').textContent = message;
    $('loadError').hidden = false;
    $('startButton').textContent = 'Unavailable';
}

if (location.protocol === 'file:') {
    showLoadError('Open this page through a local server: run "python3 -m http.server" in the web folder, then visit http://localhost:8000.');
} else {
    try {
        startWorker();
        loadGame().then(() => {
            $('startButton').disabled = false;
            $('startButton').textContent = 'Start';
            playSound('loaded');
        }).catch((err) => {
            console.error(err);
            showLoadError('Failed to load: ' + err.message);
        });
    } catch (err) {
        console.error(err);
        showLoadError('Failed to start: ' + err.message);
    }
}
