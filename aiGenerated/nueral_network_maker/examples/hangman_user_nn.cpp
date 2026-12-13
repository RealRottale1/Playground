// Hooks CPPCreations/hangman.cpp (its 120-word list, 7 lives) up to nn_agent: the network
// guesses one letter per action. Built standalone this is just the original game.
#include "../../CPPCreations/hangman.cpp"

#ifdef NN_AGENT
#include "nn_agent.hpp"
void nn_setup(nn::Agent& agent) {
    std::srand(std::random_device{}());  // the game seeds rand() only in its own main(), which nn skips
    static Hangman game;
    static auto isGuessed = [](char c) {
        return std::find(game.guessedCharacters.begin(), game.guessedCharacters.end(), c) != game.guessedCharacters.end();
    };
    agent.maxSteps = 40;
    agent.sensor([] {  // one number per letter slot: 0 = hidden, 1..26 = letter, -1 = past the end (longest word is 10)
        std::vector<float> v(10, -1.f);
        for (size_t i = 0; i < game.guessingWord.size(); i++)
            v[i] = isGuessed(game.guessingWord[i]) ? game.guessingWord[i] - 'a' + 1 : 0;
        return v;
    });
    agent.sensor([] {
        std::vector<float> v;
        for (char c = 'a'; c <= 'z'; c++) v.push_back(isGuessed(c));
        return v;
    });
    agent.sensor([] { return std::vector<float>{(float)game.lives}; });
    for (char c = 'a'; c <= 'z'; c++)
        agent.action(std::string(1, c), [c] { return game.guess(c); });
    agent.score([] { return game.isSolved() ? 1.f : 0.f; });
    agent.reward([] {  // letters revealed, so progress pays before the first win
        int revealed = 0;
        for (char c : game.guessingWord) revealed += isGuessed(c);
        return revealed * 0.2f + (game.isSolved() ? 1.f : 0.f);
    });
    agent.over([] { return game.isSolved() || game.isLost(); });
    agent.reset([] { game = Hangman(); });
    agent.show([] {
        displayHangMan(game.lives);
        displayGuessedCharacters(game.guessedCharacters);
        displayHiddenWord(game.guessingWord, game.guessedCharacters);
    });
}
#endif
