#include <cstdio>
#include <iostream>
#include <random>
#include <string>
#include <vector>
#ifdef NN_AGENT
#include "nn_agent.hpp"
#endif

// Hangman: guess the word one letter at a time. Six wrong guesses and you hang.
class Hangman {
public:
    static const int MAXLEN = 6;
    std::string word;
    std::vector<bool> guessed = std::vector<bool>(26, false);
    int lives = 6;

    Hangman() {
        static const char* words[] = {
            "about", "after", "again", "apple", "black", "bread", "bring", "chair", "child", "clean",
            "dream", "earth", "field", "friend", "garden", "green", "happy", "heart", "horse", "house",
            "light", "money", "mother", "music", "night", "ocean", "paper", "party", "people", "plant",
            "place", "river", "school", "sound", "spring", "story", "table", "thing", "today", "water",
            "white", "window", "world", "young", "summer", "winter", "yellow", "family", "animal", "letter"};
        word = words[rng()() % (sizeof(words) / sizeof(words[0]))];
    }

    int guess(char c) {
        if (c < 'a' || c > 'z' || guessed[c - 'a'] || isOver()) return 1;
        guessed[c - 'a'] = true;
        if (word.find(c) == std::string::npos) lives--;
        return 0;
    }
    int revealed() const {
        int n = 0;
        for (char c : word) n += guessed[c - 'a'];
        return n;
    }
    bool won() const { return revealed() == (int)word.size(); }
    bool isOver() const { return won() || lives <= 0; }

    // One number per letter slot: 0 = hidden, 1..26 = letter, -1 = past the end of the word.
    std::vector<int> pattern() const {
        std::vector<int> p(MAXLEN, -1);
        for (size_t i = 0; i < word.size(); i++) p[i] = guessed[word[i] - 'a'] ? word[i] - 'a' + 1 : 0;
        return p;
    }
    void print() const {
        for (char c : word) std::printf("%c ", guessed[c - 'a'] || isOver() ? c : '_');
        std::printf("  lives %d  tried: ", lives);
        for (int i = 0; i < 26; i++)
            if (guessed[i]) std::putchar('a' + i);
        std::printf("%s\n", won() ? "  you win!" : lives <= 0 ? "  hanged" : "");
    }

private:
    static std::mt19937& rng() { static std::mt19937 r(std::random_device{}()); return r; }
};

int main() {
    Hangman game;
    std::string line;
    while (!game.isOver()) {
        game.print();
        std::printf("letter: ");
        if (!std::getline(std::cin, line)) break;
        if (line.empty() || game.guess(line[0])) std::printf("already tried that\n");
    }
    game.print();
    return 0;
}

#ifdef NN_AGENT
void nn_setup(nn::Agent& agent) {
    static Hangman game;
    agent.maxSteps = 40;
    agent.sensor([] { return nn::flatten(game.pattern()); });
    agent.sensor([] { return std::vector<float>(game.guessed.begin(), game.guessed.end()); });
    agent.sensor([] { return std::vector<float>{(float)game.lives}; });
    for (int i = 0; i < 26; i++)
        agent.action(std::string(1, 'a' + i), [i] { return game.guess('a' + i); });
    agent.score([] { return game.won() ? 1.f : 0.f; });
    agent.reward([] { return game.revealed() * 0.2f + (game.won() ? 1.f : 0.f); });
    agent.over([] { return game.isOver(); });
    agent.reset([] { game = Hangman(); });
    agent.show([] { game.print(); });
}
#endif
