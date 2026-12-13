// Hooks CPPCreations/fourInARow.cpp up to nn_agent without editing it: the network plays 'P',
// the original botMove plays 'C'. Built standalone this is just the original game.
#include "../../CPPCreations/fourInARow.cpp"

#ifdef NN_AGENT
#include "nn_agent.hpp"
void nn_setup(nn::Agent& agent) {
    static std::array<std::array<char, 7>, 6> board = makeGameBoard();
    static int result = 0;  // 0 playing, 1 network won, -1 bot won, 2 tie
    agent.maxSteps = 100;   // 21 moves max per side; slack for invalid drops
    agent.hidden = {128, 128};  // 64x64 found a winning line in some runs but not reliably
    for (char piece : {'P', 'C'})  // one 0/1 plane per color
        agent.sensor([piece] {
            std::vector<float> v;
            for (auto& row : board)
                for (char c : row) v.push_back(c == piece);
            return v;
        });
    const char* names[] = {"A", "B", "C", "D", "E", "F", "G"};
    for (int col = 0; col < 7; col++)
        agent.action(names[col], [col] {
            // own drop: the original's isValidPlayerMove parses text like "A1" and prints errors
            if (result != 0 || board[0][col] != '_') return 1;
            int row = 5;
            while (board[row][col] != '_') row--;
            board[row][col] = 'P';
            if (checkForWin(board, 'P')) result = 1;
            else if (checkForFull(board)) result = 2;
            else {
                botMove(board);
                if (checkForWin(board, 'C')) result = -1;
                else if (checkForFull(board)) result = 2;
            }
            return 0;
        });
    agent.score([] { return result == 1 ? 1.f : result == -1 ? -1.f : 0.f; });
    agent.over([] { return result != 0; });
    agent.reset([] { board = makeGameBoard(); result = 0; });
    agent.show([] { displayBoard(board); });
}
#endif
