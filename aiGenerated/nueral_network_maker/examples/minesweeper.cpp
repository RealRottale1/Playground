#include <cstdio>
#include <cstdlib>
#include <random>
#include <string>
#include <vector>
#include <iostream>
#ifdef NN_AGENT
#include "nn_agent.hpp"
#endif

// Plain 5x5 minesweeper with 4 mines.
class Minesweeper {
    static const int N = 5, MINES = 4;
    bool mine[N][N] = {}, shown[N][N] = {}, dead = false;
    static std::mt19937& rng() { static std::mt19937 r(std::random_device{}()); return r; }

    int near(int x, int y) const {
        int c = 0;
        for (int dy = -1; dy <= 1; dy++)
            for (int dx = -1; dx <= 1; dx++) {
                int a = x + dx, b = y + dy;
                if (a >= 0 && a < N && b >= 0 && b < N) c += mine[b][a];
            }
        return c;
    }
    void reveal(int x, int y) {
        if (x < 0 || x >= N || y < 0 || y >= N || shown[y][x]) return;
        shown[y][x] = true;
        revealed++;
        if (near(x, y) == 0)
            for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) reveal(x + dx, y + dy);
    }

public:
    int revealed = 0;
    Minesweeper() {
        for (int m = 0; m < MINES;) {
            int i = rng()() % (N * N);
            if (!mine[i / N][i % N]) { mine[i / N][i % N] = true; m++; }
        }
    }
    int click(int x, int y) {
        if (dead || shown[y][x]) return 1;
        if (mine[y][x]) { dead = true; return 1; }
        reveal(x, y);
        return 0;
    }
    std::vector<std::vector<int>> viewBoard() const {
        std::vector<std::vector<int>> g(N, std::vector<int>(N, -1));
        for (int y = 0; y < N; y++) for (int x = 0; x < N; x++) if (shown[y][x]) g[y][x] = near(x, y);
        return g;
    }
    bool won() const { return !dead && revealed == N * N - MINES; }
    bool isOver() const { return dead || won(); }
    void print() const {
        for (auto& row : viewBoard()) {
            for (int c : row) std::putchar(c < 0 ? '#' : '0' + c);
            std::putchar('\n');
        }
    }
};

int main() {
    Minesweeper game;
    while (!game.isOver()) {
        game.print();
        std::printf("x y: ");
        int x, y;
        if (!(std::cin >> x >> y)) return 0;
        if (x < 0 || x >= 5 || y < 0 || y >= 5) continue;
        game.click(x, y);
    }
    game.print();
    std::printf(game.won() ? "you win\n" : "boom\n");
    return 0;
}

#ifdef NN_AGENT
void nn_setup(nn::Agent& agent) {
    static Minesweeper game;
    agent.maxSteps = 30;
    agent.grid(5, 5, [&] { return nn::flatten(game.viewBoard()); });  // board-shaped: conv net, one output per cell
    for (int y = 0; y < 5; y++)
        for (int x = 0; x < 5; x++)
            agent.action("click " + std::to_string(x) + "," + std::to_string(y), [&, x, y] { return game.click(x, y); });
    agent.score([&] { return (float)game.revealed + (game.won() ? 10.f : 0.f); });
    agent.over([&] { return game.isOver(); });
    agent.reset([&] { game = Minesweeper(); });
    agent.show([&] { game.print(); });
}
#endif
