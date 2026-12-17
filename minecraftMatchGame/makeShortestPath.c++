#include <algorithm>
#include <array>
#include <cstdint>
#include <cstdio>
#include <fstream>
#include <iostream>
#include <optional>
#include <sstream>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <vector>
#include <queue>
#include <tuple>
#include <nlohmann/json.hpp>

// ============================================================
// LIMITS
// ============================================================
static constexpr uint8_t  MAX_ITEM_COUNT = 255;       // item counts are stored in 1 byte
static constexpr uint32_t MAX_STATES     = 1'000'000; // hard cap on inventories explored
static constexpr uint32_t NO_PARENT      = 0xFFFFFFFF;

// Connection types from mc_connections.txt
enum transactionType : uint8_t { CRAFT = 0, UNCRAFT = 1, FURNACE = 2, ADJACENT = 3 };

struct ItemStack {
    uint16_t id;
    uint8_t count;
};

// Inventories are kept sorted by item id so they can be compared and hashed.
using Inventory = std::vector<ItemStack>;

struct Transaction {
    uint8_t type;
    Inventory inputs;  // consumed, sorted by id
    Inventory outputs; // produced, sorted by id
    uint16_t from = 0; // recipe index (mc_recipes.json) the move starts from
    uint16_t to = 0;   // recipe index it produces (differs from "from" only for adjacent)
    Inventory needs{}; // must be in the inventory (not all spent); empty = same as inputs
    uint16_t freeItem = 0xFFFF; // NO_ITEM // adjacent: the one tile given for free
};

// What the inventory must hold for a transaction: adjacent moves need the whole starting
// recipe laid out, even though the swapped-out tile is given back.
static const Inventory& required(const Transaction& tx) {
    return tx.needs.empty() ? tx.inputs : tx.needs;
}

// One move in a path. Adjacent moves also sacrifice one extra item of the player's choice.
static constexpr uint16_t NO_ITEM = 0xFFFF;
struct Step {
    uint32_t tx;
    uint16_t sacrifice = NO_ITEM;
    bool operator==(const Step& o) const {return tx == o.tx && sacrifice == o.sacrifice;}
};

// A recipe from mc_recipes.json, reduced to what transactions need.
struct RecipeInfo {
    ItemStack result;      // result item and item_amount
    Inventory ingredients; // each ingredient and how many slots it fills
    std::array<uint16_t, 9> grid{}; // item id per crafting slot, 0xFFFF if empty
};

// ============================================================
// LOADED DATA
// ============================================================
static std::vector<std::string> uniqueNames;                // id -> name (line 1 of mc_connections.txt)
static std::unordered_map<std::string, uint16_t> nameToId;  // name -> id
static std::vector<Transaction> transactions;
static std::vector<std::vector<uint32_t>> transactionsUsing; // item id -> every transaction consuming it
static std::vector<std::vector<uint32_t>> swapsUsing;        // item id -> adjacent/furnace transactions consuming it

// Sorts by id and merges duplicate ids.
static Inventory normalize(Inventory items) {
    std::sort(items.begin(), items.end(), [](const ItemStack& a, const ItemStack& b) {return a.id < b.id;});
    Inventory merged;
    for (const ItemStack& s : items) {
        if (!merged.empty() && merged.back().id == s.id) {
            merged.back().count = static_cast<uint8_t>(std::min<int>(merged.back().count + s.count, MAX_ITEM_COUNT));
        } else {
            merged.push_back(s);
        }
    }
    return merged;
}

static std::optional<uint16_t> lookupId(const std::string& name) {
    auto it = nameToId.find(name);
    if (it == nameToId.end()) {return std::nullopt;}
    return it->second;
}

static bool loadUniqueItems(std::ifstream& connections) {
    std::string line;
    if (!std::getline(connections, line)) {return false;}
    std::istringstream stream(line);
    std::string token;
    while (std::getline(stream, token, ':')) {
        if (token.empty() || nameToId.count(token)) {continue;}
        nameToId[token] = static_cast<uint16_t>(uniqueNames.size());
        uniqueNames.push_back(token);
    }
    return !uniqueNames.empty();
}

static bool loadRecipes(const std::string& path, std::vector<RecipeInfo>& recipes) {
    std::ifstream file(path);
    if (!file) {return false;}
    const nlohmann::json data = nlohmann::json::parse(file);

    for (const auto& element : data) {
        RecipeInfo info;
        const auto resultId = lookupId(element["item_name"].get<std::string>());
        if (!resultId) {return false;}
        info.result = {*resultId, element["item_amount"].get<uint8_t>()};

        std::vector<uint16_t> ingredientIds;
        for (const auto& item : element["item_ingredients"]) {
            const auto id = lookupId(item.get<std::string>());
            if (!id) {return false;}
            ingredientIds.push_back(*id);
        }
        // Each filled slot uses one of its ingredient.
        Inventory slots;
        const auto shape = element["item_shape"].get<std::array<int8_t, 9>>();
        for (size_t i = 0; i < 9; ++i) {
            const int8_t slot = shape[i];
            const bool filled = slot >= 0 && static_cast<size_t>(slot) < ingredientIds.size();
            info.grid[i] = filled ? ingredientIds[slot] : 0xFFFF;
            if (filled) {slots.push_back({ingredientIds[slot], 1});}
        }
        info.ingredients = normalize(slots);
        recipes.push_back(std::move(info));
    }
    return true;
}

// Turns each connection line (type:indexA:indexB) into transactions.
static bool loadTransactions(std::ifstream& connections, const std::vector<RecipeInfo>& recipes) {
    std::string line;
    while (std::getline(connections, line)) {
        unsigned type = 0, a = 0, b = 0;
        if (std::sscanf(line.c_str(), "%u:%u:%u", &type, &a, &b) != 3) {continue;}
        if (a >= recipes.size() || b >= recipes.size()) {return false;}
        const RecipeInfo& ra = recipes[a];

        switch (type) {
            case CRAFT: { // ingredients -> item_amount of the result
                transactions.push_back({CRAFT, ra.ingredients, {ra.result}, uint16_t(a), uint16_t(a)});
                // Adjacent: lay out the recipe minus one tile and the missing tile is free
                // (1 stick + free coal -> torch). Needs at least one tile of your own, so
                // single-tile recipes can't be made from nothing.
                int tiles = 0;
                for (const ItemStack& s : ra.ingredients) {tiles += s.count;}
                if (tiles < 2) {break;}
                for (const ItemStack& missing : ra.ingredients) {
                    Inventory spent;
                    for (const ItemStack& s : ra.ingredients) {
                        const uint8_t count = s.id == missing.id ? s.count - 1 : s.count;
                        if (count > 0) {spent.push_back({s.id, count});}
                    }
                    transactions.push_back({ADJACENT, spent, {ra.result}, uint16_t(a), uint16_t(a), {}, missing.id});
                }
                break;
            }
            case UNCRAFT: // item_amount of the result -> ingredients (4 sticks -> 2 planks)
                transactions.push_back({UNCRAFT, {ra.result}, ra.ingredients, uint16_t(a), uint16_t(a)});
                break;
            case FURNACE: // input -> output, no fuel
                transactions.push_back({FURNACE, ra.ingredients, {ra.result}, uint16_t(a), uint16_t(a)});
                break;
            case ADJACENT: // adjacent moves come from the crafting recipes above (one free tile)
                break;
            default:
                return false;
        }
    }

    transactionsUsing.assign(uniqueNames.size(), {});
    swapsUsing.assign(uniqueNames.size(), {});
    for (uint32_t t = 0; t < transactions.size(); ++t) {
        const Transaction& tx = transactions[t];
        for (const ItemStack& in : required(tx)) {
            transactionsUsing[in.id].push_back(t);
        }
        // Quick check: single-stack moves only (one item type needed, one made).
        const bool isSwap = tx.type == ADJACENT || tx.type == FURNACE;
        if (isSwap && required(tx).size() == 1 && tx.inputs.size() == 1 && tx.outputs.size() == 1) {
            swapsUsing[tx.inputs[0].id].push_back(t);
        }
    }
    return true;
}

static std::vector<RecipeInfo> recipes; // indexed like mc_recipes.json

// ============================================================
// HEURISTIC: a lower bound on the moves still needed (full search)
// ============================================================
static constexpr uint8_t FAR = 255;                    // unreachable
static std::vector<uint8_t> chainDistance;             // [a * items + b]: fewest moves from item a to item b
static std::vector<std::vector<uint32_t>> producers;   // item id -> transactions that make it

// chainDistance follows single items through moves (a is needed by a move that makes b),
// ignoring counts and the other ingredients, so it never overestimates.
static void buildHeuristic() {
    const size_t n = uniqueNames.size();
    std::vector<std::vector<uint16_t>> next(n);
    producers.assign(n, {});
    for (uint32_t t = 0; t < transactions.size(); ++t) {
        for (const ItemStack& out : transactions[t].outputs) {
            producers[out.id].push_back(t);
            for (const ItemStack& in : required(transactions[t])) {next[in.id].push_back(out.id);}
        }
    }
    for (auto& list : next) {
        std::sort(list.begin(), list.end());
        list.erase(std::unique(list.begin(), list.end()), list.end());
    }
    chainDistance.assign(n * n, FAR);
    std::vector<uint16_t> queue;
    for (size_t a = 0; a < n; ++a) {
        uint8_t* row = &chainDistance[a * n];
        row[a] = 0;
        queue.assign(1, static_cast<uint16_t>(a));
        for (size_t head = 0; head < queue.size(); ++head) {
            const uint16_t item = queue[head];
            if (row[item] >= FAR - 1) {continue;}
            for (uint16_t out : next[item]) {
                if (row[out] == FAR) {
                    row[out] = static_cast<uint8_t>(row[item] + 1);
                    queue.push_back(out);
                }
            }
        }
    }
}

static int countOf(const Inventory& inv, uint16_t id) {
    auto it = std::lower_bound(inv.begin(), inv.end(), id, [](const ItemStack& s, uint16_t v) {return s.id < v;});
    return it != inv.end() && it->id == id ? it->count : 0;
}

// The last move has to be one that makes the target, and every ingredient it needs that
// isn't owned (in the right amount) has to be made first, by a chain of moves starting from
// something owned. So: 1 + the slowest missing ingredient of the target's cheapest move.
// Never more than the real number of moves; FAR when the target can't be reached at all.
static uint8_t movesLeftAtLeast(const Inventory& inv, uint16_t target) {
    if (countOf(inv, target) > 0) {return 0;}
    const size_t n = uniqueNames.size();
    int best = FAR;
    for (uint32_t t : producers[target]) {
        int slowest = 0;
        for (const ItemStack& need : required(transactions[t])) {
            if (countOf(inv, need.id) >= need.count) {continue;}
            int reach = FAR;
            for (const ItemStack& s : inv) {reach = std::min<int>(reach, chainDistance[s.id * n + need.id]);}
            slowest = std::max(slowest, std::max(1, reach)); // owning too few still takes a move
            if (slowest + 1 >= best) {break;}
        }
        best = std::min(best, 1 + slowest);
    }
    return static_cast<uint8_t>(std::min(best, int(FAR)));
}

bool loadData(const std::string& connectionsPath, const std::string& recipesPath) {
    std::ifstream connections(connectionsPath);
    if (!connections || !loadUniqueItems(connections)) {return false;}
    recipes.clear();
    if (!loadRecipes(recipesPath, recipes)) {return false;}
    if (!loadTransactions(connections, recipes)) {return false;}
    buildHeuristic();
    return true;
}

// ============================================================
// INVENTORY HELPERS
// ============================================================
static bool hasItem(const Inventory& inv, uint16_t id) {
    for (const ItemStack& s : inv) {
        if (s.id == id) {return s.count > 0;}
    }
    return false;
}

// Returns the new inventory, or nothing if the inventory doesn't hold what the move needs.
// Counts stop at MAX_ITEM_COUNT: anything gained past 255 is lost.
// sacrifice: adjacent moves also spend 1 extra item, on top of the recipe tiles.
static std::optional<Inventory> applyTransaction(const Inventory& inv, const Transaction& tx,
                                                 uint16_t sacrifice = NO_ITEM) {
    auto byId = [](const ItemStack& s, uint16_t id) {return s.id < id;};
    for (const ItemStack& need : tx.needs) {
        auto it = std::lower_bound(inv.begin(), inv.end(), need.id, byId);
        if (it == inv.end() || it->id != need.id || it->count < need.count) {return std::nullopt;}
    }
    Inventory next = inv;
    for (const ItemStack& in : tx.inputs) {
        auto it = std::lower_bound(next.begin(), next.end(), in.id, byId);
        if (it == next.end() || it->id != in.id || it->count < in.count) {return std::nullopt;}
        it->count -= in.count;
        if (it->count == 0) {next.erase(it);}
    }
    if (tx.type == ADJACENT) {
        auto it = std::lower_bound(next.begin(), next.end(), sacrifice, byId);
        if (sacrifice == NO_ITEM || it == next.end() || it->id != sacrifice) {return std::nullopt;}
        if (--it->count == 0) {next.erase(it);}
    }
    for (const ItemStack& out : tx.outputs) {
        auto it = std::lower_bound(next.begin(), next.end(), out.id, byId);
        if (it != next.end() && it->id == out.id) {
            it->count = static_cast<uint8_t>(std::min<int>(it->count + out.count, MAX_ITEM_COUNT));
        } else {
            next.insert(it, out);
        }
    }
    return next;
}

// 3 bytes per stack (id high, id low, count). Used as the "already seen" key.
static std::string encode(const Inventory& inv) {
    std::string key;
    key.reserve(inv.size() * 3);
    for (const ItemStack& s : inv) {
        key.push_back(static_cast<char>(s.id >> 8));
        key.push_back(static_cast<char>(s.id & 0xFF));
        key.push_back(static_cast<char>(s.count));
    }
    return key;
}

static Inventory decode(const std::string& key) {
    Inventory inv;
    inv.reserve(key.size() / 3);
    for (size_t i = 0; i + 2 < key.size(); i += 3) {
        const uint16_t id = static_cast<uint16_t>((static_cast<uint8_t>(key[i]) << 8) | static_cast<uint8_t>(key[i + 1]));
        inv.push_back({id, static_cast<uint8_t>(key[i + 2])});
    }
    return inv;
}

// ============================================================
// QUICK CHECK: adjacent + furnace only
// ============================================================
// Follows one stack at a time. Every step only uses the stack made by the previous step,
// so any path found is always possible from the starting inventory. Searches from every
// starting item at once, so the first hit is the shortest swap-only path.
// Adjacent moves sacrifice one more of the same stack.
static std::optional<std::vector<Step>> quickCheck(const Inventory& start, uint16_t target, uint8_t maxDepth) {
    struct Node {uint16_t id; uint8_t count; uint8_t depth; uint32_t parent; Step step;};
    std::vector<Node> nodes;
    std::unordered_set<uint32_t> seen; // (id << 8) | count

    for (const ItemStack& s : start) {
        if (seen.insert((uint32_t(s.id) << 8) | s.count).second) {
            nodes.push_back({s.id, s.count, 0, NO_PARENT, {0}});
        }
    }

    for (uint32_t head = 0; head < nodes.size() && nodes.size() < MAX_STATES; ++head) {
        const Node node = nodes[head];
        if (node.depth >= maxDepth) {continue;}
        for (uint32_t t : swapsUsing[node.id]) {
            const ItemStack& in = required(transactions[t])[0]; // what must be in the stack
            const ItemStack& out = transactions[t].outputs[0];
            const bool adjacent = transactions[t].type == ADJACENT;
            if (node.count < in.count + (adjacent ? 1 : 0)) {continue;}
            const Step step{t, adjacent ? node.id : NO_ITEM};

            if (out.id == target) {
                std::vector<Step> path{step};
                for (uint32_t n = head; nodes[n].parent != NO_PARENT; n = nodes[n].parent) {
                    path.push_back(nodes[n].step);
                }
                std::reverse(path.begin(), path.end());
                return path;
            }
            if (seen.insert((uint32_t(out.id) << 8) | out.count).second) {
                nodes.push_back({out.id, out.count, static_cast<uint8_t>(node.depth + 1), head, step});
            }
        }
    }
    return std::nullopt;
}

// ============================================================
// FULL SEARCH: every transaction type (A*)
// ============================================================
// Explores inventories in order of moves made + movesLeftAtLeast. Because that estimate never
// overestimates, the first inventory taken off the queue that holds the target is reached in
// the fewest moves, but whole branches that can't finish in time are never explored. An
// inventory is only revisited if it is reached in fewer moves than before.
static std::optional<std::vector<Step>> fullSearch(const Inventory& start, uint16_t target, uint8_t maxDepth) {
    struct Node {const std::string* key; uint32_t parent; Step step; uint8_t depth;};
    std::vector<Node> nodes;
    std::unordered_map<std::string, uint8_t> bestDepth; // inventory -> fewest moves found; nodes point at the keys
    // (moves + estimate, 255 - moves, node): lowest estimate first, deeper first on ties.
    using Entry = std::tuple<uint16_t, uint16_t, uint32_t>;
    std::priority_queue<Entry, std::vector<Entry>, std::greater<Entry>> open;

    const uint8_t startEstimate = movesLeftAtLeast(start, target);
    if (startEstimate > maxDepth) {return std::nullopt;}
    auto startIt = bestDepth.emplace(encode(start), 0).first;
    nodes.push_back({&startIt->first, NO_PARENT, {0}, 0});
    open.emplace(startEstimate, 255, 0);

    std::vector<uint32_t> lastChecked(transactions.size(), 0); // dedupes candidates per node
    uint32_t stamp = 0;

    while (!open.empty()) {
        const uint32_t index = std::get<2>(open.top());
        open.pop();
        const Node node = nodes[index];
        if (bestDepth.at(*node.key) < node.depth) {continue;} // reached in fewer moves since
        const Inventory inv = decode(*node.key);

        if (countOf(inv, target) > 0) {
            std::vector<Step> path;
            for (uint32_t n = index; nodes[n].parent != NO_PARENT; n = nodes[n].parent) {path.push_back(nodes[n].step);}
            std::reverse(path.begin(), path.end());
            return path;
        }
        if (node.depth >= maxDepth) {continue;}
        ++stamp;
        const uint8_t depth = static_cast<uint8_t>(node.depth + 1);

        for (const ItemStack& stack : inv) {
            for (uint32_t t : transactionsUsing[stack.id]) {
                if (lastChecked[t] == stamp) {continue;}
                lastChecked[t] = stamp;

                const bool adjacent = transactions[t].type == ADJACENT;
                const size_t choices = adjacent ? inv.size() : 1;
                for (size_t c = 0; c < choices; ++c) {
                    const Step step{t, adjacent ? inv[c].id : NO_ITEM};
                    const auto next = applyTransaction(inv, transactions[t], step.sacrifice);
                    if (!next) {continue;}
                    const uint8_t estimate = movesLeftAtLeast(*next, target);
                    if (depth + estimate > maxDepth) {continue;} // can't finish in time (or at all)

                    auto [it, inserted] = bestDepth.try_emplace(encode(*next), depth);
                    if (!inserted) {
                        if (it->second <= depth) {continue;}
                        it->second = depth;
                    }
                    if (nodes.size() >= MAX_STATES) {return std::nullopt;} // hard cap reached
                    nodes.push_back({&it->first, index, step, depth});
                    open.emplace(depth + estimate, 255 - depth, static_cast<uint32_t>(nodes.size() - 1));
                }
            }
        }
    }
    return std::nullopt;
}

// ============================================================
// OUTPUT
// ============================================================
static std::string describeStacks(const Inventory& stacks) {
    std::string text;
    for (const ItemStack& s : stacks) {
        if (!text.empty()) {text += " + ";}
        text += std::to_string(s.count) + ' ' + uniqueNames[s.id];
    }
    return text;
}

static std::string describeStep(const Step& step) {
    const Transaction& tx = transactions[step.tx];
    static const char* typeNames[] = {"craft", "uncraft", "furnace", "adjacent"};
    std::string text = std::string(typeNames[tx.type]) + ": " + describeStacks(required(tx)) + " -> " + describeStacks(tx.outputs);
    if (!tx.needs.empty()) {text += " (spends " + describeStacks(tx.inputs) + ')';}
    if (tx.freeItem != NO_ITEM) {text += " (+1 free " + uniqueNames[tx.freeItem] + ')';}
    if (step.sacrifice != NO_ITEM) {text += " (sacrifices 1 " + uniqueNames[step.sacrifice] + ')';}
    return text;
}

// One line per step. Identical steps in a row are condensed into one line with "(xN)",
// but each one still counts as a step.
static std::vector<std::string> condense(const std::vector<Step>& path) {
    std::vector<std::string> steps;
    for (size_t i = 0; i < path.size();) {
        size_t run = 1;
        while (i + run < path.size() && path[i + run] == path[i]) {++run;}
        std::string line = describeStep(path[i]);
        if (run > 1) {line += " (x" + std::to_string(run) + ')';}
        steps.push_back(line);
        i += run;
    }
    return steps;
}

// ============================================================
// PUBLIC FUNCTIONS
// ============================================================
// QUICK: adjacent + furnace check only.  FULL: full search only.
// AUTO: quick check first, full search if the quick check finds nothing.
enum searchMode : uint8_t { QUICK = 0, FULL = 1, AUTO = 2 };

// Converts names + quantities into a sorted inventory. Nothing if a name is unknown.
static std::optional<Inventory> buildInventory(const std::vector<std::string>& names,
                                               const std::vector<uint32_t>& quantities) {
    if (names.size() != quantities.size()) {return std::nullopt;}
    Inventory inv;
    for (size_t i = 0; i < names.size(); ++i) {
        const auto id = lookupId(names[i]);
        if (!id) {return std::nullopt;}
        const uint32_t quantity = std::min<uint32_t>(quantities[i], MAX_ITEM_COUNT);
        if (quantity > 0) {inv.push_back({*id, static_cast<uint8_t>(quantity)});}
    }
    return normalize(inv);
}

// Returns the transaction indices to get at least 1 of target, an empty list if the
// inventory already has it, or nothing if no path was found within maxDepth / MAX_STATES.
static std::optional<std::vector<Step>> findPathSteps(const Inventory& start, uint16_t target,
                                                      uint8_t maxDepth, searchMode mode) {
    if (hasItem(start, target)) {return std::vector<Step>{};}
    if (mode != FULL) {
        if (auto path = quickCheck(start, target, maxDepth)) {return path;}
        if (mode == QUICK) {return std::nullopt;}
    }
    return fullSearch(start, target, maxDepth);
}

// Returns the condensed steps to get at least 1 of targetItem, an empty list if the
// inventory already has it, or nothing if an item is unknown or no path was found.
std::optional<std::vector<std::string>> findShortestPath(const std::vector<std::string>& startingInventoryVector,
                                                         const std::vector<uint32_t>& startingInventoryQuantityVector,
                                                         const std::string& targetItem,
                                                         uint8_t maxDepth) {
    const auto target = lookupId(targetItem);
    const auto start = buildInventory(startingInventoryVector, startingInventoryQuantityVector);
    if (!target || !start) {return std::nullopt;}
    if (auto path = findPathSteps(*start, *target, maxDepth, AUTO)) {return condense(*path);}
    return std::nullopt;
}

// ============================================================
// WEBASSEMBLY API (called from web/worker.js)
// ============================================================
// Strings returned to JavaScript stay valid until the next call.
#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>

static std::string jsonResult;

extern "C" {

// Loads the data files embedded in the .wasm build. Returns 1 on success.
EMSCRIPTEN_KEEPALIVE int initData() {
    return loadData("mc_connections.txt", "mc_recipes.json") ? 1 : 0;
}

// {"items":[names by id],
//  "recipes":[{"result":id,"amount":4,"grid":[9 item ids, -1 = empty]}],
//  "transactions":[{"type":0,"in":[[id,count]] (spent),"out":[[id,count]],
//                   "needs":[[id,count]] (must own),"from":recipe,"to":recipe,
//                   "free":id (adjacent: the free tile, else -1)}]}
// Transaction indices match the "steps" returned by findPathJson.
EMSCRIPTEN_KEEPALIVE const char* getTransactionsJson() {
    nlohmann::json out;
    out["items"] = uniqueNames;
    nlohmann::json recipeList = nlohmann::json::array();
    for (const RecipeInfo& r : recipes) {
        nlohmann::json grid = nlohmann::json::array();
        for (uint16_t id : r.grid) {grid.push_back(id == 0xFFFF ? -1 : int(id));}
        recipeList.push_back({{"result", r.result.id}, {"amount", r.result.count}, {"grid", grid}});
    }
    out["recipes"] = recipeList;
    nlohmann::json list = nlohmann::json::array();
    for (const Transaction& tx : transactions) {
        nlohmann::json in = nlohmann::json::array(), produced = nlohmann::json::array();
        for (const ItemStack& s : tx.inputs) {in.push_back({s.id, s.count});}
        for (const ItemStack& s : tx.outputs) {produced.push_back({s.id, s.count});}
        nlohmann::json needs = nlohmann::json::array();
        for (const ItemStack& s : required(tx)) {needs.push_back({s.id, s.count});}
        list.push_back({{"type", tx.type}, {"in", in}, {"out", produced}, {"needs", needs},
                        {"from", tx.from}, {"to", tx.to},
                        {"free", tx.freeItem == 0xFFFF ? -1 : int(tx.freeItem)}});
    }
    out["transactions"] = list;
    jsonResult = out.dump();
    return jsonResult.c_str();
}

// Request:  {"items":[names],"quantities":[counts],"target":"name","maxDepth":12,"mode":"quick"|"full"|"auto"}
// Response: {"found":true,"steps":[transaction indices],"sacrifices":[item id per step, -1 = none]}
//           or {"found":false}
EMSCRIPTEN_KEEPALIVE const char* findPathJson(const char* request) {
    nlohmann::json response = {{"found", false}};
    const nlohmann::json req = nlohmann::json::parse(request, nullptr, false);
    if (!req.is_discarded() && req.is_object()) {
        const std::string modeName = req.value("mode", "auto");
        const searchMode mode = modeName == "quick" ? QUICK : modeName == "full" ? FULL : AUTO;
        const auto target = lookupId(req.value("target", ""));
        const auto start = buildInventory(req.value("items", std::vector<std::string>{}),
                                          req.value("quantities", std::vector<uint32_t>{}));
        const uint8_t maxDepth = static_cast<uint8_t>(std::min(req.value("maxDepth", 12), 255));
        if (target && start) {
            if (auto path = findPathSteps(*start, *target, maxDepth, mode)) {
                nlohmann::json steps = nlohmann::json::array(), sacrifices = nlohmann::json::array();
                for (const Step& step : *path) {
                    steps.push_back(step.tx);
                    sacrifices.push_back(step.sacrifice == NO_ITEM ? -1 : int(step.sacrifice));
                }
                response = {{"found", true}, {"steps", steps}, {"sacrifices", sacrifices}};
            }
        }
    }
    jsonResult = response.dump();
    return jsonResult.c_str();
}

} // extern "C"

#else
// ============================================================
// NATIVE DEMO
// ============================================================
static void runExample(const std::vector<std::string>& items, const std::vector<uint32_t>& quantities,
                       const std::string& target, uint8_t maxDepth) {
    std::cout << "Start:";
    for (size_t i = 0; i < items.size(); ++i) {
        std::cout << ' ' << quantities[i] << ' ' << items[i];
    }
    std::cout << "  ->  " << target << '\n';

    const auto steps = findShortestPath(items, quantities, target, maxDepth);
    if (!steps) {
        std::cout << "  No path\n\n";
        return;
    }
    for (const std::string& step : *steps) {
        std::cout << "  " << step << '\n';
    }
    std::cout << '\n';
}

int main() {
    if (!loadData("mc_connections.txt", "mc_recipes.json")) {
        std::cerr << "Failed to load mc_connections.txt / mc_recipes.json\n";
        return 1;
    }

    runExample({"stick"}, {1}, "torch", 10);                             // no path: nothing to sacrifice
    runExample({"stick", "dirt"}, {1, 1}, "torch", 10);                  // adjacent: stick + free coal, sacrifice dirt
    runExample({"wood_log"}, {2}, "wooden_pickaxe", 10);                // crafting
    return 0;
}
#endif

// Native: g++ -std=c++17 -O2 -I/opt/homebrew/include makeShortestPath.c++ -o makeShortestPath && ./makeShortestPath
// Web:    ./web/build.sh
