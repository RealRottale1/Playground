// Harness: compiles around any game file that defines nn_setup (see README). Built by ./boot.
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <sstream>
#include <algorithm>
#include <map>
#include "nn_agent.hpp"
#define main nn_game_main  // the game keeps its own human-playable main
#include GAME_FILE
#undef main

#ifdef NN_EMBEDDED
int main() {
    nn::Agent agent;
    nn_setup(agent);
    std::istringstream w(NN_WEIGHTS);
    if (!agent.load(w)) { std::fprintf(stderr, "bad embedded weights\n"); return 1; }
    for (;;) {
        agent.play(true);
        std::printf("play again? (y/n) ");
        std::fflush(stdout);
        char c = 'n';
        if (!(std::cin >> c) || c != 'y') break;
    }
}
#else
int run(int argc, char** argv);
int main(int argc, char** argv) {
    try {
        return run(argc, argv);
    } catch (const std::exception& e) {
        // e.g. the game's sensors or actions changed since these weights were trained
        std::fprintf(stderr, "error: %s\n(if you changed the game's sensors or actions, delete its networks/ folder and train again)\n", e.what());
        return 1;
    }
}
int run(int argc, char** argv) {
    if (argc != 4) { std::fprintf(stderr, "usage: %s train|test|watch <weights> <episodes|games>\n", argv[0]); return 2; }
    std::string mode = argv[1], path = argv[2];
    int n = std::atoi(argv[3]);
    nn::Agent agent;
    nn_setup(agent);
    bool had = agent.load(path);
    if (mode == "train") {
        std::printf(had ? "resuming from %s\n" : "starting fresh\n", path.c_str());
        agent.train(n);
        agent.save(path);
        std::printf("saved %s\n", path.c_str());
    } else if (mode == "test" || mode == "watch") {
        if (!had) { std::fprintf(stderr, "can't read %s\n", path.c_str()); return 1; }
        if (mode == "watch") { agent.play(true); return 0; }
        float sum = 0, fail = 0, lo = 1e30f, hi = -1e30f;
        std::map<float, int> hist;  // final score -> games (shows win/draw/loss split for scored games)
        for (int i = 0; i < n; i++) {
            float s = agent.play();
            sum += s; fail += agent.lastFailures;
            lo = std::min(lo, s); hi = std::max(hi, s);
            hist[s]++;
        }
        std::printf("%d games: avg score %.2f  min %g  max %g  avg failures %.2f\n", n, sum / n, lo, hi, fail / n);
        if (hist.size() <= 12) {
            std::printf("final scores:");
            for (auto& [sc, c] : hist) std::printf("  %g x%d", sc, c);
            std::printf("\n");
        } else {
            // too many distinct scores to list: show the spread, and how often the top score was hit (a win, in many games)
            std::vector<float> all;
            for (auto& [sc, c] : hist) all.insert(all.end(), c, sc);
            auto pct = [&](float p) { return all[std::min(all.size() - 1, (size_t)(p * all.size()))]; };
            std::printf("median %g  top 10%% %g  |  best score %g in %d of %d games (%.0f%%)\n", pct(0.5f), pct(0.9f),
                        hist.rbegin()->first, hist.rbegin()->second, n, 100.f * hist.rbegin()->second / n);
        }
    } else return 2;
    return 0;
}
#endif
