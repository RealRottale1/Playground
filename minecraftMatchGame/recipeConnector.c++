#include <iostream>
#include <fstream>
#include <string>
#include <vector>
#include <array>
#include <algorithm>
#include <cstdint>
#include <unordered_map>
#include <set>
#include <nlohmann/json.hpp>

using json = nlohmann::json;

enum recipeType : uint8_t { CRAFT = 0, UNCRAFT = 1, FURNACE = 2 };
static constexpr uint16_t EMPTY_SLOT = 0xFFFF;

struct recipe {
    uint16_t id = 0;
    uint16_t index = 0; // position in mc_recipes.json
    uint8_t type = 0;
    uint8_t quantity = 1;
    std::array<uint16_t, 9> ingredients{};
    std::array<int8_t, 9> pattern{};

    // Derived at load time so comparisons never re-resolve indices.
    std::array<uint16_t, 9> grid{};      // item id per slot, EMPTY_SLOT if empty
    std::array<uint16_t, 9> uniqueItems{}; // sorted distinct ingredient ids
    uint8_t uniqueCount = 0;
    uint8_t filledSlots = 0;                // total items in the grid

    std::vector<recipe*> similarRecipes{};
};

static std::unordered_map<std::string, uint16_t> itemIdMap;
static uint16_t itemIdCount = 0;

uint16_t getItemId(const std::string& itemName) {
    auto it = itemIdMap.find(itemName);
    if (it != itemIdMap.end()) {
        return it->second;
    }
    itemIdMap[itemName] = itemIdCount;
    return itemIdCount++;
}

std::unordered_map<uint16_t, std::vector<recipe*>> allRecipes() {
    std::ifstream file("mc_recipes.json");
    nlohmann::json data = nlohmann::json::parse(file);

    std::unordered_map<uint16_t, std::vector<recipe*>> recipeMap;

    uint16_t nextIndex = 0;
    for (const auto& element : data) {
        recipe* newRecipe = new recipe();
        newRecipe->index    = nextIndex++;
        newRecipe->id       = getItemId(element["item_name"].get<std::string>());
        newRecipe->type     = element["item_how_craftable"].get<uint8_t>();
        newRecipe->quantity = element["item_amount"].get<uint8_t>();

        const auto& items = element["item_ingredients"];
        newRecipe->uniqueCount = static_cast<uint8_t>(std::min<size_t>(items.size(), 9));
        for (size_t i = 0; i < newRecipe->uniqueCount; ++i) {
            newRecipe->ingredients[i] = getItemId(items[i].get<std::string>());
        }
        newRecipe->pattern = element["item_shape"].get<std::array<int8_t, 9>>();

        for (size_t i = 0; i < 9; ++i) {
            int8_t slot = newRecipe->pattern[i];
            newRecipe->grid[i] = slot < 0 ? EMPTY_SLOT : newRecipe->ingredients[slot];
            newRecipe->filledSlots += slot >= 0;
        }
        // Ingredients are already distinct per recipe; sort them for a linear-time set diff.
        std::copy_n(newRecipe->ingredients.begin(), newRecipe->uniqueCount, newRecipe->uniqueItems.begin());
        std::sort(newRecipe->uniqueItems.begin(), newRecipe->uniqueItems.begin() + newRecipe->uniqueCount);

        recipeMap[newRecipe->id].push_back(newRecipe);
    }

    return recipeMap;
}

// Step 1: max(|A - B|, |B - A|) over distinct ingredients, bailing out once it exceeds 1.
static bool ingredientsWithinOne(const recipe* a, const recipe* b) {
    // Cheap reject: a size gap of 2+ means at least 2 items are missing on one side.
    if (a->uniqueCount > b->uniqueCount + 1 || b->uniqueCount > a->uniqueCount + 1) {
        return false;
    }
    uint8_t i = 0, j = 0, onlyA = 0, onlyB = 0;
    while (i < a->uniqueCount && j < b->uniqueCount) {
        uint16_t x = a->uniqueItems[i], y = b->uniqueItems[j];
        if (x == y)      { ++i; ++j; }
        else if (x < y)  { if (++onlyA > 1) return false; ++i; }
        else             { if (++onlyB > 1) return false; ++j; }
    }
    onlyA += a->uniqueCount - i;
    onlyB += b->uniqueCount - j;
    return onlyA <= 1 && onlyB <= 1;
}

// Step 2: slot-by-slot comparison of actual items, bailing out on the second mismatch.
static bool gridWithinOne(const recipe* a, const recipe* b) {
    uint8_t diffs = 0;
    for (size_t i = 0; i < 9; ++i) {
        if (a->grid[i] != b->grid[i] && ++diffs > 1) {
            return false;
        }
    }
    return true;
}

// Two recipes that are each made of exactly 1 item (a single filled slot) would connect
// just by swapping that item, so any one-item recipe could reach any other. Only allow it
// when the two are directly chained in the JSON: one recipe's result is the other's
// ingredient (wood_planks <- wood_log  and  wood_button <- wood_planks).
// Recipes with more than one item in the grid (e.g. 5 diamonds) are never affected.
static bool singleItemSwapDenied(const recipe* a, const recipe* b) {
    if (a->filledSlots != 1 || b->filledSlots != 1) {return false;}
    if (a->uniqueItems[0] == b->uniqueItems[0]) {return false;} // same item, nothing swapped
    return a->id != b->uniqueItems[0] && b->id != a->uniqueItems[0];
}

static void link(recipe* a, recipe* b) {
    a->similarRecipes.push_back(b);
    b->similarRecipes.push_back(a);
}

void connectSimilarRecipes(std::unordered_map<uint16_t, std::vector<recipe*>>& cRecipes) {
    // Bucket by type: crafting, uncrafting and furnace recipes never mix.
    std::array<std::vector<recipe*>, 3> byType;
    for (auto& [id, list] : cRecipes) {
        for (recipe* r : list) {
            if (r->type < byType.size()) {
                byType[r->type].push_back(r);
            }
        }
    }

    for (auto& bucket : byType) {
        for (size_t i = 0; i < bucket.size(); ++i) {
            for (size_t j = i + 1; j < bucket.size(); ++j) {
                recipe* a = bucket[i];
                recipe* b = bucket[j];
                if (ingredientsWithinOne(a, b) && gridWithinOne(a, b) &&
                    !singleItemSwapDenied(a, b)) {
                    link(a, b);
                }
            }
        }
    }
}

// Human-readable dump: "name name type" (0=craft, 1=uncraft, 2=furnace).
// Several recipe pairs can share the same names and type, so identical lines are
// written once. The full per-recipe graph stays in similarRecipes.
bool writeConnections(const std::unordered_map<uint16_t, std::vector<recipe*>>& cRecipes,
                      const std::string& path) {
    std::vector<std::string> names(itemIdCount);
    for (const auto& [name, id] : itemIdMap) {
        names[id] = name;
    }
    std::set<std::string> lines;
    for (const auto& [id, list] : cRecipes) {
        for (const recipe* a : list) {
            for (const recipe* b : a->similarRecipes) {
                const std::string& x = names[a->id];
                const std::string& y = names[b->id];
                lines.insert((x < y ? x + ' ' + y : y + ' ' + x) + ' ' + std::to_string(a->type));
            }
        }
    }
    std::ofstream out(path);
    if (!out) {return false;}
    for (const std::string& line : lines) {
        out << line << '\n';
    }
    return true;
}

int recipeConnector() {
    std::unordered_map<uint16_t, std::vector<recipe*>> cRecipes = allRecipes();
    if (cRecipes.empty()) {return 1;}

    connectSimilarRecipes(cRecipes);
    if (!writeConnections(cRecipes, "mc_connections.txt")) {return 2;}

    // Remember to free heap memory when shutting down:
    for (auto& [id, list] : cRecipes) {
        for (recipe* r : list) {
            delete r;
        }
    }

    return 0;
}
