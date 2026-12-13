#include <cstdio>
#include <cstdlib>
#include <deque>
#include <random>
#include <utility>
#include <vector>
#include <iostream>
#include <string>
#ifdef NN_AGENT
#include "nn_agent.hpp"
#endif

enum { UP, DOWN, LEFT, RIGHT };

// An ordinary student-style Snake; knows nothing about AI.
class Snake {
    static const int N = 8;
    std::deque<std::pair<int, int>> body;  // front = head, (x, y)
    std::pair<int, int> apple;
    int dir = RIGHT, hunger = 0;
    bool over = false;
    static std::mt19937& rng() { static std::mt19937 r(std::random_device{}()); return r; }  // shared so each new game differs

    void placeApple() {
        std::vector<std::pair<int, int>> free;
        for (int y = 0; y < N; y++)
            for (int x = 0; x < N; x++) {
                bool taken = false;
                for (auto& b : body) taken |= (b.first == x && b.second == y);
                if (!taken) free.push_back({x, y});
            }
        if (free.empty()) { over = true; return; }
        apple = free[rng()() % free.size()];
    }

public:
    int score = 0;
    Snake() { body.push_back({N / 2, N / 2}); placeApple(); }

    int changeSnakeDirection(int d) {
        bool opposite = (dir == UP && d == DOWN) || (dir == DOWN && d == UP) || (dir == LEFT && d == RIGHT) || (dir == RIGHT && d == LEFT);
        if (opposite) return 1;
        dir = d;
        return 0;
    }
    int step() {
        if (over) return 1;
        auto h = body.front();
        if (dir == UP) h.second--; else if (dir == DOWN) h.second++; else if (dir == LEFT) h.first--; else h.first++;
        bool eat = h == apple;
        bool hit = h.first < 0 || h.first >= N || h.second < 0 || h.second >= N;
        // the tail moves away this step unless we eat, so it doesn't count as a hit
        for (size_t i = 0; i + (eat ? 0 : 1) < body.size(); i++) hit |= (body[i] == h);
        if (hit) { over = true; return 1; }
        if (!eat) body.pop_back();
        body.push_front(h);
        if (eat) { score++; hunger = 0; placeApple(); }
        else if (++hunger >= 64) { over = true; return 1; }
        return 0;
    }
    std::vector<std::vector<int>> viewBoard() const {
        std::vector<std::vector<int>> g(N, std::vector<int>(N, 0));
        for (auto& b : body) g[b.second][b.first] = 1;
        g[body.front().second][body.front().first] = 2;
        g[apple.second][apple.first] = 3;
        return g;
    }
    std::pair<int, int> locateApple() const { return apple; }
    std::pair<int, int> locateHead() const { return body.front(); }
    std::pair<int, int> locateTail() const { return body.back(); }
    // what the snake sees: a (2r+1)x(2r+1) window centred on its head; off the board counts as wall (-1)
    std::vector<std::vector<int>> viewAroundHead(int r) const {
        auto g = viewBoard();
        auto h = body.front();
        std::vector<std::vector<int>> w(2 * r + 1, std::vector<int>(2 * r + 1, -1));
        for (int dy = -r; dy <= r; dy++)
            for (int dx = -r; dx <= r; dx++) {
                int x = h.first + dx, y = h.second + dy;
                if (x >= 0 && x < N && y >= 0 && y < N) w[dy + r][dx + r] = g[y][x];
            }
        return w;
    }
    int length() const { return (int)body.size(); }
    int direction() const { return dir; }
    bool isOver() const { return over; }
    void print() const {
        for (auto& row : viewBoard()) {
            for (int c : row) std::putchar(".boA"[c]);
            std::putchar('\n');
        }
        std::printf("score %d\n", score);
    }
};

int main() {
    Snake game;
    std::string line;
    while (!game.isOver()) {
        game.print();
        std::printf("w/a/s/d: ");
        if (!std::getline(std::cin, line) || line.empty()) break;
        int d = line[0] == 'w' ? UP : line[0] == 's' ? DOWN : line[0] == 'a' ? LEFT : RIGHT;
        game.changeSnakeDirection(d);
        game.step();
    }
    std::printf("game over, score %d\n", game.score);
    return 0;
}

#ifdef NN_AGENT
void nn_setup(nn::Agent& agent) {
    static Snake game;
    agent.maxSteps = 500;
    // centred on the head: a pattern learned in one spot ("body just left of me") works everywhere
    agent.sensor([&] { return nn::flatten(game.viewAroundHead(7)); });
    agent.sensor([&] { auto a = game.locateApple(), h = game.locateHead(); return std::vector<float>{(a.first - h.first) / 8.f, (a.second - h.second) / 8.f}; });
    agent.sensor([&] { auto h = game.locateHead(); return std::vector<float>{h.first / 8.f, h.second / 8.f}; });
    agent.sensor([&] { return std::vector<float>{game.direction() / 3.f}; });
    agent.sensor([&] { auto t = game.locateTail(), h = game.locateHead(); return std::vector<float>{(t.first - h.first) / 8.f, (t.second - h.second) / 8.f, game.length() / 64.f}; });
    const char* names[] = {"up", "down", "left", "right"};
    for (int d = 0; d < 4; d++) agent.action(names[d], [&, d] { game.changeSnakeDirection(d); return 0; });  // reversing just carries on: not as bad as crashing
    agent.tick([&] { return game.step(); });
    agent.score([&] { return (float)game.score; });
    agent.over([&] { return game.isOver(); });
    agent.reset([&] { game = Snake(); });
    agent.show([&] { game.print(); });
}
#endif
