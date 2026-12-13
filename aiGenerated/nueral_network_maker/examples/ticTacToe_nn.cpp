// Hooks CPPCreations/ticTacToe.cpp up to nn_agent: the network plays 'X' (moves first),
// the original computerMove plays 'O'. Built standalone this is just the original game.
#include "../../CPPCreations/ticTacToe.cpp"

#ifdef NN_AGENT
#include "nn_agent.hpp"
void nn_setup(nn::Agent& agent) {
    std::srand(std::random_device{}());  // the game seeds rand() only in its own main(), which nn skips
    static std::map<int, std::array<char, 3>> board = makeGameBoard();
    agent.maxSteps = 30;
    agent.sensor([] {
        std::vector<float> v;
        for (auto& row : board)
            for (char c : row.second) v.push_back(c == 'X' ? 1.f : c == 'O' ? -1.f : 0.f);
        return v;
    });
    for (int cell = 0; cell < 9; cell++)
        agent.action(std::to_string(cell), [cell] {
            std::string move = {char('0' + cell / 3), char('0' + cell % 3)};  // "rowcolumn", as a human types it
            if (checkForWinner(board) != 'P' || invalidMove(move, board)) return 1;  // occupied square
            if (checkForWinner(board) == 'P') computerMove(board);
            return 0;
        });
    agent.score([] { char w = checkForWinner(board); return w == 'X' ? 1.f : w == 'O' ? -1.f : 0.f; });
    agent.over([] { return checkForWinner(board) != 'P'; });
    agent.reset([] { board = makeGameBoard(); });
    agent.show([] { outputGameBoard(board); });
}
#endif
