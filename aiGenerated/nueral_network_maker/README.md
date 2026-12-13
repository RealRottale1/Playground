# nn_agent

Header-only, dependency-free C++17 DQN, plus `boot`: point it at any C++ game file and it trains a neural net for it, lets you watch it play, and saves it as a program. The game does not need to know anything about AI.

## Two rules for the game

1. Its **moves** are callable functions (move up, click a cell, ...).
2. Its **state** is readable (a board, positions, ...) as numbers.

Then add this guarded block to the game file (the game keeps its own normal `main()` and still compiles without `nn_agent.hpp`):

```cpp
#ifdef NN_AGENT
void nn_setup(nn::Agent& agent) {
    static Snake game;
    agent.maxSteps = 500;                                             // optional, default 1000
    agent.sensor([&]{ return nn::flatten(game.viewBoard()); });       // numbers; all sensors are concatenated
    agent.action("up", [&]{ return game.changeSnakeDirection(0); });  // one per move
    agent.tick([&]{ return game.step(); });                           // optional, runs after every action
    agent.score([&]{ return (float)game.score; });                    // optional, reward = score delta
    agent.reward([&]{ return game.progress(); });                     // optional, reward this instead of score
    agent.over([&]{ return game.isOver(); });
    agent.reset([&]{ game = Snake(); });                              // must give a fresh game each time
    agent.show([&]{ game.print(); });                                 // optional, draws the game
}
#endif
```

Contract: an action or tick returns `0` on success and anything nonzero on failure (reward -1, plus the score delta). A failed action that changes nothing is blocked until the state changes, so the network never gets stuck repeating it. `nn::flatten` turns a 1D/2D container into a `vector<float>`.

You don't need to scale or explain the numbers. Before training, the agent plays a few random games, watches what values each sensor produces, scales them, and splits values that only take a few settings (like `-1 = hidden, 0..8 = count`) into separate on/off inputs.

**Board games:** register the board with `agent.grid(width, height, fn)` instead of `sensor`. The network then gets convolution layers that learn a local pattern once and use it on every cell. If there is one action per cell, registered row by row (click games), each cell is scored from its own neighbourhood. It's slower per game but learns boards much faster. It pays off most for click-a-cell games (Minesweeper, Lights Out); for a big board with only a few actions (Snake 8x8 with 4 moves) it's too slow, so use `sensor` there.

**Network size:** `agent.hidden = {128, 128};` in `nn_setup` (default `{64, 64}`). **Lookahead:** `agent.gamma` (default 0.95) is how much later rewards count; raise it toward 0.99 when a good move pays off much later.

**Reward size is handled for you:** the warm-up also measures how big the game's rewards are and scales large ones (2048's merges are worth hundreds) down to about 1, so the network can still tell a good move from a great one.

## Workflow

```
./boot examples/snake.cpp 5000      # trains 5000 games, then asks:
[r]un 100 games  [w]atch one  [s]ave  [t]rain more  [q]uit
```

While it trains, every 500 games it stops to play 500 test games without any random moves and prints the result, so you can see it's really getting better. It keeps the best network it has seen (a late dip doesn't throw that away) and stops early if 10,000 games go by with no new best (`agent.patience = 0;` turns that off).

- **run**: plays 100 games with the network: average/min/max score, and how often each final score happened (a win/draw/loss split for scored games).
- **watch**: plays one game slowly, drawn with `show()`.
- **save**: builds a standalone program, `networks/snake/snake_ai`, with the network inside. Launch it any time.
- **train more**: continues from the current weights. Running `./boot` on the same game again also resumes.

Everything for a game lives in `networks/<game>/` (git-ignored): `<game>.weights`, `trainer`, and after saving `<game>_ai.cpp` and `<game>_ai`. `boot` works from any directory.

## Example games

Each file in `examples/` is a normal playable game plus its `nn_setup` block. Results below are from training from scratch with `./boot`, then `r` (100 games, no exploration), on an M1 Max.

| Game | Iterations | Untrained | Trained | Time |
|---|---|---|---|---|
| `catch.cpp` | 300 | ~1 catch | 33 / 33 every game (the maximum) | 6 s |
| `jumper.cpp` (Flappy-style) | 2,000 | dies at once | 83 pipes every game (the maximum) | 9 s |
| `maze.cpp` | 1,000 | never arrives | reaches the goal every game, shortest path | 12 s |
| `tictactoe.cpp` vs random | 3,000 | 72% wins | 95% wins, 3% losses | 4 s |
| `fourInARow_nn.cpp` (`CPPCreations/fourInARow.cpp` vs its own bot, `hidden = {128,128}`) | 15,000 | 0% wins | 100% wins (3 of 3 runs) | 77 s |
| `ticTacToe_nn.cpp` (`CPPCreations/ticTacToe.cpp` vs its own computer player) | 15,000 | 3% wins, 80% losses | 94% wins, 6% draws, no losses | — |
| `hangman_user_nn.cpp` (`CPPCreations/hangman.cpp`) | 300,000 | 0% won | 34% won (a word-list solver wins 100%: a neural net is the wrong tool for Hangman) | 8 min |
| `snake.cpp` (8x8, view centred on the head) | 3,000 | ~0 apples | 19.4 apples; 81% of games reach length 16 | 2 min |
| `blackjack.cpp` | 100,000 | -0.19 per hand | about -0.05 per hand (basic strategy is -0.043) | 10 s |
| `hangman.cpp` (50 words) | 300,000 | 2% won | 94% won | 5.5 min |
| `lightsout.cpp` (5x5, grid) | 6,000 | 1% solved | 92% solved | 2.3 min |
| `game2048.cpp` (with strategy hints in its reward) | 3,000 | ~830, never 256 | 512 tile in 77% of games (89% in two other runs), 1024 in 39%; avg score 8,579 | 19 min |
| `minesweeper.cpp` (5x5, 4 mines, grid) | 30,000 | 1% won | 49% won (simple logic solver: 39%; near-perfect play: 62%, because some boards force a guess) | 4 min |

The three `*_nn.cpp` files show how to hook a game file you don't want to touch: each `#include`s the original from `CPPCreations/` and only adds `nn_setup`.

## Tips

- **Rare wins learn slowly.** If the score only changes when the game is won (a puzzle, a maze), the network may never see a win while it's exploring. Use `agent.reward` to reward progress too (lights turned off, distance to the goal). The score you see stays the real one.
- **Give it enough steps.** `agent.maxSteps` cuts an episode short; set it so a decent game fits.
- **Show it the game from the player's point of view.** For Snake, a window centred on the head (`viewAroundHead`) instead of the whole board took it from ~30% to 91% of games reaching length 16: a danger pattern learned in one spot then works everywhere.
- **Too few or too many inputs?** You can pass anything numeric, but leave out values that never matter. Each one makes learning a little slower.
- `./boot game.cpp 0` opens the menu without training (to run, watch or save a network you already trained).

Check the library: `g++ -std=c++17 -O2 test.cpp -o test && ./test`
