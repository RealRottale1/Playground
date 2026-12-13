#include <algorithm>
#include <cstdio>
#include <iostream>
#include <random>
#include <string>
#include <vector>
#ifdef NN_AGENT
#include "nn_agent.hpp"
#endif

// Blackjack, one fresh deck per hand. Dealer hits until 17. Blackjack pays even money.
class Blackjack {
public:
    std::vector<int> player, dealer;  // card values, ace = 1
    int result = 0;                   // +1 win, 0 push, -1 loss (valid once done)
    bool done = false;

    Blackjack() {
        for (int s = 0; s < 4; s++)
            for (int v = 1; v <= 13; v++) deck.push_back(std::min(v, 10));
        std::shuffle(deck.begin(), deck.end(), rng());
        player = {draw(), draw()};
        dealer = {draw(), draw()};
        if (total(player) == 21 || total(dealer) == 21) finish();
    }

    int hit() {
        if (done) return 1;
        player.push_back(draw());
        if (total(player) > 21) finish();
        return 0;
    }
    int stand() {
        if (done) return 1;
        while (total(dealer) < 17) dealer.push_back(draw());
        finish();
        return 0;
    }

    static int total(const std::vector<int>& hand) {
        int t = 0;
        for (int c : hand) t += c;
        return soft(hand) ? t + 10 : t;
    }
    static bool soft(const std::vector<int>& hand) {  // an ace counting as 11
        int t = 0;
        bool ace = false;
        for (int c : hand) { t += c; ace |= c == 1; }
        return ace && t + 10 <= 21;
    }
    int upCard() const { return dealer[0]; }

    void print() const {
        std::printf("dealer: ");
        for (size_t i = 0; i < dealer.size(); i++) {
            if (i > 0 && !done) { std::printf("?"); break; }
            std::printf("%d ", dealer[i]);
        }
        if (done) std::printf("(%d)", total(dealer));
        std::printf("\nyou:    ");
        for (int c : player) std::printf("%d ", c);
        std::printf("(%d)\n", total(player));
        if (done) std::printf("%s\n", result > 0 ? "you win" : result < 0 ? "you lose" : "push");
    }

private:
    std::vector<int> deck;
    static std::mt19937& rng() { static std::mt19937 r(std::random_device{}()); return r; }
    int draw() { int c = deck.back(); deck.pop_back(); return c; }
    void finish() {
        done = true;
        int p = total(player), d = total(dealer);
        bool pbj = p == 21 && player.size() == 2, dbj = d == 21 && dealer.size() == 2;
        if (p > 21) result = -1;
        else if (pbj || dbj) result = pbj - dbj;
        else if (d > 21 || p > d) result = 1;
        else result = p < d ? -1 : 0;
    }
};

int main() {
    Blackjack game;
    std::string line;
    while (!game.done) {
        game.print();
        std::printf("h = hit, s = stand: ");
        if (!std::getline(std::cin, line)) break;
        if (!line.empty() && line[0] == 'h') game.hit();
        else game.stand();
    }
    game.print();
    return 0;
}

#ifdef NN_AGENT
void nn_setup(nn::Agent& agent) {
    static Blackjack game;
    agent.maxSteps = 12;
    agent.sensor([] {
        return std::vector<float>{(float)Blackjack::total(game.player), (float)Blackjack::soft(game.player), (float)game.upCard()};
    });
    agent.action("hit", [] { return game.hit(); });
    agent.action("stand", [] { return game.stand(); });
    agent.score([] { return game.done ? (float)game.result : 0.f; });
    agent.over([] { return game.done; });
    agent.reset([] { game = Blackjack(); });
    agent.show([] { game.print(); });
}
#endif
