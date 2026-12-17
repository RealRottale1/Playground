// Maps item names from mc_recipes.json to Minecraft texture files.
//
// Expected layout (copied from the Minecraft client .jar):
//   textures/item/*.png    <- assets/minecraft/textures/item
//   textures/block/*.png   <- assets/minecraft/textures/block
//   textures/custom/*.png  <- your own textures (uncraft.png, adjacent.png)
//   textures/render/*.png  <- 3D block icons made by render/make-renders.mjs
//
// Each item gets a list of candidate files that are tried in order until one loads.
// Rules: wood -> oak, colored items -> red, copper -> non-oxidized (the default names).

const TEXTURE_ROOT = 'textures/';
const COLOR = 'red';

// Items whose texture name can't be guessed from the item name.
const TEXTURE_ALIASES = {
    wood: ['block/oak_log'],
    wood_log: ['block/oak_log'],
    stripped_wood: ['block/stripped_oak_log'],
    stripped_wood_log: ['block/stripped_oak_log'],
    wood_planks: ['block/oak_planks'],

    dye: [`item/${COLOR}_dye`],
    wool: [`block/${COLOR}_wool`],
    carpet: [`block/${COLOR}_wool`],
    candle: [`item/${COLOR}_candle`, `block/${COLOR}_candle`],
    bed: [`item/${COLOR}_bed`, `block/${COLOR}_wool`],
    banner: [`item/${COLOR}_banner`, `block/${COLOR}_wool`],
    concrete_powder: [`block/${COLOR}_concrete_powder`],
    stained_glass: [`block/${COLOR}_stained_glass`],
    stained_glass_pane: [`item/${COLOR}_stained_glass_pane`, `block/${COLOR}_stained_glass`],
    stained_terracotta: [`block/${COLOR}_terracotta`],
    glazed_terracotta: [`block/${COLOR}_glazed_terracotta`],
    shulker_box: [`item/${COLOR}_shulker_box`, `block/${COLOR}_shulker_box`],

    quartz_block: ['block/quartz_block_side'],
    smooth_quartz: ['block/quartz_block_bottom'],
    smooth_sandstone: ['block/sandstone_top'],
    smooth_red_sandstone: ['block/red_sandstone_top'],
    basalt: ['block/basalt_side'],
    polished_basalt: ['block/polished_basalt_side'],
    snow: ['block/snow'],
    snow_block: ['block/snow'],
    magma_block: ['block/magma'],
    moss_carpet: ['block/moss_block'],
    dried_kelp_block: ['block/dried_kelp_side'],
    sticky_piston: ['block/piston_top_sticky'],
    light_weighted_pressure_plate: ['block/gold_block'],
    heavy_weighted_pressure_plate: ['block/iron_block'],
    enchanted_golden_apple: ['item/golden_apple'],
    compass: ['item/compass_00'],
    recovery_compass: ['item/recovery_compass_00'],
    clock: ['item/clock_00'],
    crossbow: ['item/crossbow_standby'],
    harness: [`item/${COLOR}_harness`],
    wither_skeleton_skull: ['custom/wither_skeleton_skill'],
    creeper_head: ['custom/creeper_head'],
};

// Shape suffixes whose texture comes from the base material (andesite_slab -> andesite).
const SHAPE_SUFFIXES = ['_fence_gate', '_pressure_plate', '_stairs', '_slab', '_wall', '_fence', '_button'];

// Icons for the four transaction types. Uncraft and adjacent use the crafting table until
// textures/custom/uncraft.png and textures/custom/adjacent.png are added.
const TRANSACTION_ICONS = {
    0: ['block/crafting_table_front'],                    // craft
    1: ['custom/uncraft', 'block/crafting_table_front'],  // uncraft
    2: ['block/furnace_front'],                           // furnace
    3: ['custom/adjacent', 'block/crafting_table_front'], // adjacent
};

// textures/custom/<item_name>.png always wins, so any item can be given your own texture
// (e.g. chest.png, shield.png for items Minecraft draws as 3D models).
function textureCandidates(name, depth = 0) {
    // Your own texture first, then the 3D render (blocks only), then the flat texture.
    const candidates = depth === 0 ? [`custom/${name}`, `render/${name}`] : [];
    candidates.push(...(TEXTURE_ALIASES[name] || []));
    // Generic wood items use the oak variant (wood_door -> oak_door).
    const named = name.startsWith('wood_') ? 'oak_' + name.slice(5) : name;
    candidates.push(
        `item/${named}`, `block/${named}`,
        `block/${named}_front`, `block/${named}_side`, `block/${named}_top`,
    );
    for (const suffix of SHAPE_SUFFIXES) {
        if (named.endsWith(suffix) && depth === 0) {
            const base = named.slice(0, -suffix.length);
            candidates.push(...textureCandidates(base, 1));
            candidates.push(`block/${base}s`, `block/${base}_block`, `block/${base}_planks`);
            break;
        }
    }
    return [...new Set(candidates)];
}

const textureCache = new Map(); // candidate list key -> Promise<url | null>

function probe(url) {
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(true);
        img.onerror = () => resolve(false);
        img.src = url;
    });
}

// Resolves to the first candidate that loads, or null if none exist.
function resolveTexture(candidates) {
    const key = candidates.join('|');
    if (!textureCache.has(key)) {
        textureCache.set(key, (async () => {
            for (const candidate of candidates) {
                const url = TEXTURE_ROOT + candidate + '.png';
                if (await probe(url)) {return url;}
            }
            return null;
        })());
    }
    return textureCache.get(key);
}

function itemTexture(name) {
    return resolveTexture(textureCandidates(name));
}

function transactionTexture(type) {
    return resolveTexture(TRANSACTION_ICONS[type]);
}
