#include <cstdio>
#include <iostream>
#include <random>
#include <string>
#include <vector>
#ifdef NN_AGENT
#include "nn_agent.hpp"
#endif

// Tic-tac-toe: you are X, the computer plays O at random.
class TicTacToe {
    char board[9];
    static std::mt19937& rng() { static std::mt19937 r(std::random_device{}()); return r; }

    char findWinner() const {
        static const int lines[8][3] = {{0,1,2},{3,4,5},{6,7,8},{0,3,6},{1,4,7},{2,5,8},{0,4,8},{2,4,6}};
        for (auto& l : lines)
            if (board[l[0]] != ' ' && board[l[0]] == board[l[1]] && board[l[1]] == board[l[2]]) return board[l[0]];
        for (char c : board)
            if (c == ' ') return ' ';
        return 'D';
    }
    void computerMove() {
        std::vector<int> free;
        for (int i = 0; i < 9; i++)
            if (board[i] == ' ') free.push_back(i);
        board[free[rng()() % free.size()]] = 'O';
    }

public:
    char winner = ' ';  // ' ' still playing, 'X', 'O', or 'D' for a draw

    TicTacToe() { for (char& c : board) c = ' '; }

    // Player X takes a cell (0-8), then the computer answers. Returns 1 if the cell is taken.
    int play(int cell) {
        if (winner != ' ' || cell < 0 || cell > 8 || board[cell] != ' ') return 1;
        board[cell] = 'X';
        winner = findWinner();
        if (winner == ' ') { computerMove(); winner = findWinner(); }
        return 0;
    }
    std::vector<int> view() const {
        std::vector<int> v;
        for (char c : board) v.push_back(c == 'X' ? 1 : c == 'O' ? -1 : 0);
        return v;
    }
    bool isOver() const { return winner != ' '; }
    void print() const {
        for (int r = 0; r < 3; r++)
            std::printf(" %c | %c | %c      %d %d %d\n", board[r * 3], board[r * 3 + 1], board[r * 3 + 2], r * 3, r * 3 + 1, r * 3 + 2);
        if (winner == 'D') std::printf("draw\n");
        else if (winner != ' ') std::printf("%c wins\n", winner);
    }
};

int main() {
    TicTacToe game;
    std::string line;
    while (!game.isOver()) {
        game.print();
        std::printf("cell 0-8: ");
        if (!std::getline(std::cin, line)) break;
        if (line.empty() || game.play(line[0] - '0')) std::printf("can't go there\n");
    }
    game.print();
    return 0;
}

#ifdef NN_AGENT
void nn_setup(nn::Agent& agent) {
    static TicTacToe game;
    agent.maxSteps = 30;
    agent.sensor([] { return nn::flatten(game.view()); });
    for (int cell = 0; cell < 9; cell++)
        agent.action(std::to_string(cell), [cell] { return game.play(cell); });
    agent.score([] { return game.winner == 'X' ? 1.f : game.winner == 'O' ? -1.f : 0.f; });
    agent.over([] { return game.isOver(); });
    agent.reset([] { game = TicTacToe(); });
    agent.show([] { game.print(); });
}
#endif
