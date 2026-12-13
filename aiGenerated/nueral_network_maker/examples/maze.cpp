#include <cstdio>
#include <iostream>
#include <string>
#include <utility>
#include <vector>
#ifdef NN_AGENT
#include "nn_agent.hpp"
#endif

// Maze: walk the mouse (M) to the cheese (C). Same layout as CPPCreations/mouseMaze.cpp.
class Maze {
    static const int N = 10;
    std::vector<std::string> grid = {
        "##########",
        "#.#.#....#",
        "#.#......#",
        "#.#.#....#",
        "#.#.###..#",
        "#.#...#..#",
        "#.#.#.#..#",
        "#.#.#.#..#",
        "#...###.C#",
        "##########",
    };

public:
    int x = 1, y = 1, moves = 0;

    // 0 up, 1 down, 2 left, 3 right. Returns 1 when you walk into a wall.
    int walk(int dir) {
        int nx = x + (dir == 3) - (dir == 2), ny = y + (dir == 1) - (dir == 0);
        moves++;
        if (grid[ny][nx] == '#') return 1;
        x = nx;
        y = ny;
        return 0;
    }
    bool won() const { return grid[y][x] == 'C'; }
    // Shortest number of moves left to the cheese (breadth-first search).
    int stepsToCheese() const {
        std::vector<std::vector<int>> dist(N, std::vector<int>(N, -1));
        std::vector<std::pair<int, int>> queue = {{x, y}};
        dist[y][x] = 0;
        for (size_t i = 0; i < queue.size(); i++) {
            auto [cx, cy] = queue[i];
            if (grid[cy][cx] == 'C') return dist[cy][cx];
            int dx[] = {0, 0, -1, 1}, dy[] = {-1, 1, 0, 0};
            for (int d = 0; d < 4; d++) {
                int nx = cx + dx[d], ny = cy + dy[d];
                if (grid[ny][nx] != '#' && dist[ny][nx] < 0) { dist[ny][nx] = dist[cy][cx] + 1; queue.push_back({nx, ny}); }
            }
        }
        return -1;
    }
    std::vector<std::vector<int>> view() const {  // -1 wall, 1 mouse, 0 open
        std::vector<std::vector<int>> v(N, std::vector<int>(N));
        for (int r = 0; r < N; r++)
            for (int c = 0; c < N; c++) v[r][c] = grid[r][c] == '#' ? -1 : (r == y && c == x);
        return v;
    }
    void print() const {
        for (int r = 0; r < N; r++) {
            for (int c = 0; c < N; c++) std::putchar(r == y && c == x ? 'M' : grid[r][c]);
            std::putchar('\n');
        }
        std::printf("moves %d\n", moves);
    }
};

int main() {
    Maze game;
    std::string line;
    while (!game.won()) {
        game.print();
        std::printf("w/a/s/d: ");
        if (!std::getline(std::cin, line)) return 0;
        if (line.empty()) continue;
        int dir = line[0] == 'w' ? 0 : line[0] == 's' ? 1 : line[0] == 'a' ? 2 : 3;
        if (game.walk(dir)) std::printf("bump!\n");
    }
    game.print();
    std::printf("got the cheese in %d moves\n", game.moves);
    return 0;
}

#ifdef NN_AGENT
void nn_setup(nn::Agent& agent) {
    static Maze game;
    agent.maxSteps = 200;
    agent.sensor([] { return nn::flatten(game.view()); });
    const char* names[] = {"up", "down", "left", "right"};
    for (int d = 0; d < 4; d++) agent.action(names[d], [d] { return game.walk(d); });
    agent.score([] { return game.won() ? 1.f : 0.f; });
    agent.reward([] { return 0.5f * -game.stepsToCheese(); });  // shaping: +0.5 per step closer to the cheese
    agent.over([] { return game.won(); });
    agent.reset([] { game = Maze(); });
    agent.show([] { game.print(); });
}
#endif
