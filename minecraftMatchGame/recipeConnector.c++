#include <iostream>
#include <fstream>
#include <string>
#include <vector>
#include <array>
#include <cstdint>
#include <unordered_map>
#include <nlohmann/json.hpp>

// item_how_craftable values in mc_recipes.json
enum recipeType : uint8_t { CRAFTING_RECIPE = 0, FURNACE_RECIPE = 2 };

// Connection types written to mc_connections.txt
enum connectionType : uint8_t { CRAFT = 0, UNCRAFT = 1, FURNACE = 2, ADJACENT = 3 };

static bool debugMode = false;
static constexpr uint16_t EMPTY_SLOT = 0xFFFF;
using grid = std::array<uint16_t, 9>; // item id per slot, EMPTY_SLOT if empty

struct recipe {
    uint16_t index = 0;     // position in mc_recipes.json
    uint16_t id = 0;        // result item id
    uint8_t type = 0;       // CRAFTING_RECIPE or FURNACE_RECIPE
    uint8_t filledSlots = 0;
    std::string name;        // result item, for the readable label
    std::string ingredients; // "wood_planks+stick", for the readable label
    // The shape slid to every position it fits in the 3x3 grid. In vanilla a shaped
    // recipe can be placed anywhere, so overlays compare every placement pair.
    std::vector<grid> placements;
};

struct connection {
    uint8_t type;
    uint16_t a;
    uint16_t b;
    std::string label; // human-readable, e.g. "wood_log -> wood_planks"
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

// Builds every placement of the recipe's shape inside the 3x3 grid.
static void buildPlacements(recipe& r, const grid& stored) {
    int minRow = 3, maxRow = -1, minCol = 3, maxCol = -1;
    for (int i = 0; i < 9; ++i) {
        if (stored[i] == EMPTY_SLOT) {continue;}
        minRow = std::min(minRow, i / 3); maxRow = std::max(maxRow, i / 3);
        minCol = std::min(minCol, i % 3); maxCol = std::max(maxCol, i % 3);
    }
    if (maxRow < 0) {return;} // empty shape

    const int height = maxRow - minRow + 1;
    const int width = maxCol - minCol + 1;
    for (int offRow = 0; offRow + height <= 3; ++offRow) {
        for (int offCol = 0; offCol + width <= 3; ++offCol) {
            grid placed;
            placed.fill(EMPTY_SLOT);
            for (int i = 0; i < 9; ++i) {
                if (stored[i] == EMPTY_SLOT) {continue;}
                const int row = i / 3 - minRow + offRow;
                const int col = i % 3 - minCol + offCol;
                placed[row * 3 + col] = stored[i];
            }
            r.placements.push_back(placed);
        }
    }
}

std::vector<recipe> loadRecipes(const std::string& path) {
    std::ifstream file(path);
    if (!file) {return {};}
    const nlohmann::json data = nlohmann::json::parse(file);

    std::vector<recipe> recipes;
    recipes.reserve(data.size());
    uint16_t nextIndex = 0;
    for (const auto& element : data) {
        recipe r;
        r.index = nextIndex++;
        r.name = element["item_name"].get<std::string>();
        r.id = getItemId(r.name);
        r.type = element["item_how_craftable"].get<uint8_t>();
        if (r.type != CRAFTING_RECIPE && r.type != FURNACE_RECIPE) {
            std::cerr << "Skipping recipe " << r.index << ": unknown type " << +r.type << '\n';
            continue;
        }

        std::vector<uint16_t> ingredients;
        for (const auto& item : element["item_ingredients"]) {
            const std::string itemName = item.get<std::string>();
            ingredients.push_back(getItemId(itemName));
            r.ingredients += (r.ingredients.empty() ? "" : "+") + itemName;
        }
        const auto pattern = element["item_shape"].get<std::array<int8_t, 9>>();

        grid stored;
        for (size_t i = 0; i < 9; ++i) {
            const int8_t slot = pattern[i];
            const bool filled = slot >= 0 && static_cast<size_t>(slot) < ingredients.size();
            stored[i] = filled ? ingredients[slot] : EMPTY_SLOT;
            r.filledSlots += filled;
        }
        buildPlacements(r, stored);
        recipes.push_back(std::move(r));
    }
    return recipes;
}

// Overlays every placement of A on every placement of B and checks the adjacency rules:
//   Rule 2: the shape grows or shrinks by exactly 1 slot, every other slot unchanged
//           (wooden_shovel <-> wooden_hoe).
//   Rule 3: same shape, exactly 1 filled slot holds a different item
//           (wooden_sword <-> wooden_shovel).
//   Rule 4: single-item recipes cannot use rule 3, or every single-item recipe would
//           connect to every other one (bone -> bone_meal).
static bool isAdjacent(const recipe& a, const recipe& b) {
    if (a.filledSlots > b.filledSlots + 1 || b.filledSlots > a.filledSlots + 1) {
        return false; // sizes differ by 2+, no single change can bridge them
    }
    if (a.filledSlots == b.filledSlots && a.filledSlots <= 1) {
        return false; // same size means only rule 3 could apply, and rule 4 forbids it
    }

    for (const grid& ga : a.placements) {
        for (const grid& gb : b.placements) {
            uint8_t changes = 0;
            for (size_t i = 0; i < 9 && changes <= 1; ++i) {
                changes += ga[i] != gb[i];
            }
            // Exactly one slot differs: an empty<->filled slot is rule 2, a
            // filled<->filled slot is rule 3. The size checks above already make
            // sure rule 3 is never applied to single-item recipes.
            if (changes == 1) {
                return true;
            }
        }
    }
    return false;
}

std::vector<connection> buildConnections(const std::vector<recipe>& recipes) {
    std::vector<connection> connections;

    // Base connections: each recipe links its own input and output.
    for (const recipe& r : recipes) {
        if (r.type == CRAFTING_RECIPE) {
            connections.push_back({CRAFT, r.index, r.index, r.ingredients + " -> " + r.name});
            connections.push_back({UNCRAFT, r.index, r.index, r.name + " -> " + r.ingredients}); // derived from the craft
        } else {
            connections.push_back({FURNACE, r.index, r.index, r.ingredients + " -> " + r.name});
        }
    }

    // Adjacent connections: crafting recipes only, each pair written once.
    std::vector<const recipe*> crafts;
    for (const recipe& r : recipes) {
        if (r.type == CRAFTING_RECIPE) {
            crafts.push_back(&r);
        }
    }
    for (size_t i = 0; i < crafts.size(); ++i) {
        for (size_t j = i + 1; j < crafts.size(); ++j) {
            if (isAdjacent(*crafts[i], *crafts[j])) {
                connections.push_back({ADJACENT, crafts[i]->index, crafts[j]->index,
                                       crafts[i]->name + " <-> " + crafts[j]->name});
            }
        }
    }
    return connections;
}

// One line per connection: type:indexA:indexB (indices into mc_recipes.json).
// Craft, uncraft and furnace are self-links (indexA == indexB).
bool writeConnections(const std::vector<connection>& connections, const std::string& path) {
    std::ofstream out(path);
    if (!out) {return false;}
    for (const auto& [key, _] : itemIdMap) {
        out << key << ':';
    }
    out << '\n';
    for (const connection& c : connections) {
        out << +c.type << ':' << c.a << ':' << c.b;
        if (debugMode) {
            out << " | " << c.label;
        }
        out << '\n';
    }
    return true;
}

int main() {
    const std::vector<recipe> recipes = loadRecipes("mc_recipes.json");
    if (recipes.empty()) {
        std::cerr << "No recipes loaded from mc_recipes.json\n";
        return 1;
    }

    const std::vector<connection> connections = buildConnections(recipes);
    if (!writeConnections(connections, "mc_connections.txt")) {
        std::cerr << "Could not write mc_connections.txt\n";
        return 2;
    }

    std::array<size_t, 4> counts{};
    for (const connection& c : connections) {
        ++counts[c.type];
    }
    std::cout << "Craft: " << counts[CRAFT] << "  Uncraft: " << counts[UNCRAFT]
              << "  Furnace: " << counts[FURNACE] << "  Adjacent: " << counts[ADJACENT] << '\n';
    std::cout << "Executed!" << std::endl;
    return 0;
}

// g++ -std=c++17 -I/opt/homebrew/include recipeConnector.c++ -o recipeConnector && ./recipeConnector
