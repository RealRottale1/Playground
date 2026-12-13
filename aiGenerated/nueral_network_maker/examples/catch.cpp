#include <cstdio>
#include <iostream>
#include <random>
#include <string>
#include <vector>
#ifdef NN_AGENT
#include "nn_agent.hpp"
#endif

// Catch: move the paddle along the bottom row to catch falling balls. Three misses and you're out.
class Catch {
public:
    static const int W = 9, H = 10;
    int paddle = W / 2, ballX = 0, ballY = 0, caught = 0, missed = 0;

    Catch() { dropBall(); }

    int movePaddle(int dx) {
        if (paddle + dx < 0 || paddle + dx >= W) return 1;  // hit the wall
        paddle += dx;
        return 0;
    }
    void step() {
        if (++ballY < H - 1) return;
        if (ballX == paddle) caught++;
        else missed++;
        dropBall();
    }
    bool isOver() const { return missed >= 3; }
    void print() const {
        for (int y = 0; y < H; y++) {
            for (int x = 0; x < W; x++)
                std::putchar(y == ballY && x == ballX ? 'o' : y == H - 1 && x == paddle ? '=' : '.');
            std::putchar('\n');
        }
        std::printf("caught %d  missed %d\n", caught, missed);
    }

private:
    static std::mt19937& rng() { static std::mt19937 r(std::random_device{}()); return r; }
    void dropBall() { ballX = rng()() % W; ballY = 0; }
};

int main() {
    Catch game;
    std::string line;
    while (!game.isOver()) {
        game.print();
        std::printf("a = left, d = right, enter = stay: ");
        if (!std::getline(std::cin, line)) break;
        if (!line.empty() && line[0] == 'a') game.movePaddle(-1);
        if (!line.empty() && line[0] == 'd') game.movePaddle(1);
        game.step();
    }
    std::printf("game over, caught %d\n", game.caught);
    return 0;
}

#ifdef NN_AGENT
void nn_setup(nn::Agent& agent) {
    static Catch game;
    agent.maxSteps = 300;
    agent.sensor([] { return std::vector<float>{game.paddle / 8.f, game.ballX / 8.f, game.ballY / 9.f}; });
    agent.action("left", [] { return game.movePaddle(-1); });
    agent.action("stay", [] { return 0; });
    agent.action("right", [] { return game.movePaddle(1); });
    agent.tick([] { game.step(); return 0; });
    agent.score([] { return (float)game.caught; });
    agent.over([] { return game.isOver(); });
    agent.reset([] { game = Catch(); });
    agent.show([] { game.print(); });
}
#endif
