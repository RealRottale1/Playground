#include <cstdio>
#include <iostream>
#include <random>
#include <string>
#include <vector>
#ifdef NN_AGENT
#include "nn_agent.hpp"
#endif

// Lights Out: pressing a light flips it and its four neighbours. Turn every light off.
class LightsOut {
public:
    static const int N = 5;
    std::vector<std::vector<int>> board;
    int moves = 0;

    // Scramble with a few random presses, so the puzzle is always solvable.
    LightsOut(int presses = 0) : board(N, std::vector<int>(N, 0)) {
        if (presses == 0) presses = 3 + rng()() % 4;
        do {
            for (int i = 0; i < presses; i++) toggle(rng()() % N, rng()() % N);
        } while (solved());
    }

    int press(int r, int c) {
        if (r < 0 || r >= N || c < 0 || c >= N || solved()) return 1;
        toggle(r, c);
        moves++;
        return 0;
    }
    int lightsOn() const {
        int n = 0;
        for (auto& row : board)
            for (int v : row) n += v;
        return n;
    }
    bool solved() const { return lightsOn() == 0; }
    void print() const {
        std::printf("  01234\n");
        for (int r = 0; r < N; r++) {
            std::printf("%d ", r);
            for (int v : board[r]) std::putchar(v ? '#' : '.');
            std::putchar('\n');
        }
        std::printf("moves %d%s\n", moves, solved() ? "  solved!" : "");
    }

private:
    static std::mt19937& rng() { static std::mt19937 r(std::random_device{}()); return r; }
    void flip(int r, int c) {
        if (r >= 0 && r < N && c >= 0 && c < N) board[r][c] ^= 1;
    }
    void toggle(int r, int c) {
        flip(r, c); flip(r - 1, c); flip(r + 1, c); flip(r, c - 1); flip(r, c + 1);
    }
};

int main() {
    LightsOut game;
    std::string line;
    while (!game.solved()) {
        game.print();
        std::printf("row col: ");
        if (!std::getline(std::cin, line)) break;
        if (line.size() < 2 || game.press(line[0] - '0', line[line.size() - 1] - '0')) std::printf("bad cell\n");
    }
    game.print();
    return 0;
}

#ifdef NN_AGENT
void nn_setup(nn::Agent& agent) {
    static LightsOut game;
    agent.maxSteps = 20;
    agent.grid(LightsOut::N, LightsOut::N, [] { return nn::flatten(game.board); });
    for (int r = 0; r < LightsOut::N; r++)
        for (int c = 0; c < LightsOut::N; c++)
            agent.action(std::to_string(r) + "," + std::to_string(c), [r, c] { return game.press(r, c); });
    agent.score([] { return game.solved() ? 1.f : 0.f; });
    agent.reward([] { return (game.solved() ? 1.f : 0.f) - 0.05f * game.lightsOn(); });  // fewer lights = closer
    agent.over([] { return game.solved(); });
    agent.reset([] { game = LightsOut(); });
    agent.show([] { game.print(); });
}
#endif
