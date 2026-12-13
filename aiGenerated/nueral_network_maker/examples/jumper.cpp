#include <algorithm>
#include <cstdio>
#include <iostream>
#include <random>
#include <string>
#include <vector>
#ifdef NN_AGENT
#include "nn_agent.hpp"
#endif

// Jumper: a Flappy-Bird-style game. Gravity pulls the bird down one row per tick,
// flapping lifts it two. Fly through the gaps in the pipes.
class Jumper {
public:
    static const int W = 16, H = 10, BIRD_X = 2, GAP = 3, SPACING = 6;
    struct Pipe { int x, gapTop; };
    std::vector<Pipe> pipes;
    int birdY = H / 2, score = 0;
    bool dead = false;

    Jumper() {
        for (int x = 8; x < W; x += SPACING) addPipe(x);
    }

    int flap() {
        if (dead) return 1;
        birdY -= 2;
        return 0;
    }
    int tick() {
        if (dead) return 1;
        birdY++;
        for (auto& p : pipes) {
            p.x--;
            if (p.x == BIRD_X - 1) score++;  // just went past the bird
        }
        if (pipes.front().x < 0) pipes.erase(pipes.begin());
        if (pipes.back().x <= W - 1 - SPACING) addPipe(W - 1);
        if (birdY < 0 || birdY >= H || blocked(BIRD_X, birdY)) dead = true;
        return dead ? 1 : 0;
    }

    // The first pipe the bird hasn't passed yet.
    const Pipe& nextPipe() const {
        for (auto& p : pipes)
            if (p.x >= BIRD_X) return p;
        return pipes.back();
    }
    bool blocked(int x, int y) const {
        for (auto& p : pipes)
            if (p.x == x && (y < p.gapTop || y >= p.gapTop + GAP)) return true;
        return false;
    }
    void print() const {
        for (int y = 0; y < H; y++) {
            for (int x = 0; x < W; x++)
                std::putchar(x == BIRD_X && y == birdY ? '@' : blocked(x, y) ? '#' : '.');
            std::putchar('\n');
        }
        std::printf("score %d%s\n", score, dead ? "  crashed" : "");
    }

private:
    static std::mt19937& rng() { static std::mt19937 r(std::random_device{}()); return r; }
    void addPipe(int x) {
        int top = 1 + rng()() % (H - GAP - 1);
        if (!pipes.empty()) {  // keep the next gap reachable
            int prev = pipes.back().gapTop;
            top = std::max(prev - 4, std::min(prev + 4, top));
        }
        pipes.push_back({x, top});
    }
};

int main() {
    Jumper game;
    std::string line;
    while (!game.dead) {
        game.print();
        std::printf("f = flap, enter = wait: ");
        if (!std::getline(std::cin, line)) break;
        if (!line.empty() && line[0] == 'f') game.flap();
        game.tick();
    }
    game.print();
    return 0;
}

#ifdef NN_AGENT
void nn_setup(nn::Agent& agent) {
    static Jumper game;
    agent.maxSteps = 500;
    agent.sensor([] {
        auto& p = game.nextPipe();
        return std::vector<float>{(float)game.birdY, (float)(p.x - Jumper::BIRD_X), (float)(p.gapTop - game.birdY)};
    });
    agent.action("flap", [] { return game.flap(); });
    agent.action("wait", [] { return 0; });
    agent.tick([] { return game.tick(); });
    agent.score([] { return (float)game.score; });
    agent.over([] { return game.dead; });
    agent.reset([] { game = Jumper(); });
    agent.show([] { game.print(); });
}
#endif
