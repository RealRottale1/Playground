#include <algorithm>
#include <cmath>
#include <cstdio>
#include <iostream>
#include <random>
#include <string>
#include <vector>
#ifdef NN_AGENT
#include "nn_agent.hpp"
#endif

// 2048: slide the tiles, equal tiles merge, a new 2 (or 4) appears after every move.
class Game2048 {
    int grid[4][4] = {};
    static std::mt19937& rng() { static std::mt19937 r(std::random_device{}()); return r; }

    void addTile() {
        std::vector<int> free;
        for (int i = 0; i < 16; i++)
            if (grid[i / 4][i % 4] == 0) free.push_back(i);
        if (free.empty()) return;
        int i = free[rng()() % free.size()];
        grid[i / 4][i % 4] = rng()() % 10 == 0 ? 4 : 2;
    }
    // Slides one line of 4 toward index 0, merging pairs once.
    void slide(int* line[4]) {
        int out[4] = {}, n = 0;
        bool merged = false;
        for (int i = 0; i < 4; i++) {
            int v = *line[i];
            if (v == 0) continue;
            if (n > 0 && out[n - 1] == v && !merged) { out[n - 1] *= 2; score += out[n - 1]; merged = true; }
            else { out[n++] = v; merged = false; }
        }
        for (int i = 0; i < 4; i++) *line[i] = out[i];
    }
    void slideAll(int dir) {
        for (int k = 0; k < 4; k++) {
            int* line[4];
            for (int i = 0; i < 4; i++) {
                int j = (dir == 1 || dir == 3) ? 3 - i : i;  // down/right slide toward the far end
                line[i] = dir < 2 ? &grid[j][k] : &grid[k][j];
            }
            slide(line);
        }
    }

public:
    int score = 0;

    Game2048() { addTile(); addTile(); }

    // 0 up, 1 down, 2 left, 3 right. Returns 1 if nothing moved.
    int move(int dir) {
        int before[4][4];
        std::copy(&grid[0][0], &grid[0][0] + 16, &before[0][0]);
        slideAll(dir);
        if (std::equal(&grid[0][0], &grid[0][0] + 16, &before[0][0])) return 1;
        addTile();
        return 0;
    }
    bool isOver() const {
        for (int r = 0; r < 4; r++)
            for (int c = 0; c < 4; c++) {
                if (grid[r][c] == 0) return false;
                if (c < 3 && grid[r][c] == grid[r][c + 1]) return false;
                if (r < 3 && grid[r][c] == grid[r + 1][c]) return false;
            }
        return true;
    }
    // The board after sliding in dir, before the new tile appears (lets an AI see what a move does).
    std::vector<std::vector<int>> viewAfter(int dir) const { Game2048 g = *this; g.slideAll(dir); return g.view(); }
    int maxTile() const { return *std::max_element(&grid[0][0], &grid[0][0] + 16); }
    std::vector<std::vector<int>> view() const {
        std::vector<std::vector<int>> v(4, std::vector<int>(4));
        for (int r = 0; r < 4; r++)
            for (int c = 0; c < 4; c++) v[r][c] = grid[r][c];
        return v;
    }
    void print() const {
        for (auto& row : grid) {
            for (int v : row) std::printf(v ? "%5d" : "    .", v);
            std::putchar('\n');
        }
        std::printf("score %d\n", score);
    }
};

int main() {
    Game2048 game;
    std::string line;
    while (!game.isOver()) {
        game.print();
        std::printf("w/a/s/d: ");
        if (!std::getline(std::cin, line)) break;
        if (line.empty()) continue;
        int dir = line[0] == 'w' ? 0 : line[0] == 's' ? 1 : line[0] == 'a' ? 2 : 3;
        if (game.move(dir)) std::printf("nothing moved\n");
    }
    game.print();
    std::printf("game over\n");
    return 0;
}

#ifdef NN_AGENT
static Game2048 game;  // file scope so a test harness can read game.maxTile() after a run
// The 8 rotations/flips of the board play the same. The network always sees the board turned to one
// fixed orientation (the largest, read row by row) and its 4 moves are turned back before they run,
// so a position learned once counts for all 8 of its mirror images.
using Board = std::vector<std::vector<int>>;
static void turn(int o, int& r, int& c) { if (o & 4) std::swap(r, c); if (o & 1) r = 3 - r; if (o & 2) c = 3 - c; }
static Board turned(int o, const Board& b) {
    Board out = b;
    for (int r = 0; r < 4; r++)
        for (int c = 0; c < 4; c++) { int R = r, C = c; turn(o, R, C); out[R][C] = b[r][c]; }
    return out;
}
static int orientation() {
    int best = 0;
    Board bb = game.view();
    for (int o = 1; o < 8; o++) { Board t = turned(o, game.view()); if (t > bb) bb = t, best = o; }
    return best;
}
static int realDir(int o, int d) {  // move d as the network sees it -> move on the real board
    static const int dr[4] = {-1, 1, 0, 0}, dc[4] = {0, 0, -1, 1};
    for (int k = 0; k < 4; k++) {
        int r = dr[k], c = dc[k];
        if (o & 4) std::swap(r, c);
        if (o & 1) r = -r;
        if (o & 2) c = -c;
        if (r == dr[d] && c == dc[d]) return k;
    }
    return d;
}
// HINTS (human 2048 strategy, not learned): free cells, rows/columns that rise or fall steadily
// (monotonic), the biggest tile in a corner, and big tiles lined up along a snake path from a corner.
struct Hints { float empty, mono, corner, snake; };
static Hints hints(const Board& b) {
    float L[4][4], mx = 0;
    int e = 0;
    for (int r = 0; r < 4; r++)
        for (int c = 0; c < 4; c++) { L[r][c] = b[r][c] ? std::log2((float)b[r][c]) : 0; e += !b[r][c]; mx = std::max(mx, L[r][c]); }
    float mono = 0;  // minus how far each row/column is from rising or falling steadily
    for (int i = 0; i < 4; i++) {
        float up = 0, down = 0, left = 0, right = 0;
        for (int j = 0; j < 3; j++) {
            float x = L[i][j] - L[i][j + 1], y = L[j][i] - L[j + 1][i];
            (x > 0 ? left : right) += std::fabs(x);
            (y > 0 ? up : down) += std::fabs(y);
        }
        mono -= std::min(left, right) + std::min(up, down);
    }
    float corner = (L[0][0] == mx || L[0][3] == mx || L[3][0] == mx || L[3][3] == mx) ? mx : 0;
    float snake = -1e30f;  // log2 tiles along a snake path, halving weight per cell; best of the 8 orientations
    for (int o = 0; o < 8; o++) {
        float sum = 0, w = 1;
        for (int i = 0; i < 16; i++) {
            int r = i / 4, c = r % 2 ? 3 - i % 4 : i % 4;
            turn(o, r, c);
            sum += w * L[r][c];
            w /= 2;
        }
        snake = std::max(snake, sum);
    }
    return {(float)e, mono, corner, snake};
}
void nn_setup(nn::Agent& agent) {
    agent.maxSteps = 2000;
    agent.hidden = {128, 128};
    agent.gamma = 0.95f;
    // log2 of each tile: the board, then for each of the 4 moves the board it leaves (before the
    // new tile) plus whether it moves anything and the hint values of that board
    agent.sensor([] {
        std::vector<float> v;
        int o = orientation();
        auto add = [&](const Board& b) { for (auto& row : turned(o, b)) for (int t : row) v.push_back(t ? std::log2((float)t) : 0.f); };
        add(game.view());
        for (int d = 0; d < 4; d++) {
            Board b = game.viewAfter(realDir(o, d));
            add(b);
            Hints h = hints(b);
            v.insert(v.end(), {b != game.view() ? 1.f : 0.f, h.empty, h.mono, h.corner, h.snake});
        }
        return v;
    });
    const char* names[] = {"up", "down", "left", "right"};
    for (int d = 0; d < 4; d++) agent.action(names[d], [d] { return game.move(realDir(orientation(), d)); });
    agent.score([] { return (float)game.score; });
    // HINT reward: the score plus the strategy hints above (the score shown stays the real one).
    agent.reward([] {
        Hints h = hints(game.view());
        return game.score / 100.f + 3 * h.empty + h.mono + 3 * h.corner;
    });
    agent.over([] { return game.isOver(); });
    agent.reset([] { game = Game2048(); });
    agent.show([] { game.print(); });
}
#endif
