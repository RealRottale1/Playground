<div align="center">

# 🛝 Playground

**A multi-language collection of games, algorithms, browser extensions, simulations, and experiments.**

This is where I build most (if not all) of my projects. Most projects stay here, but some get so big that I move them to my history repo.

![C++](https://img.shields.io/badge/C++-00599C?style=for-the-badge&logo=cplusplus&logoColor=white)
![C](https://img.shields.io/badge/C-A8B9CC?style=for-the-badge&logo=c&logoColor=black)
![Java](https://img.shields.io/badge/Java-ED8B00?style=for-the-badge&logo=openjdk&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)
![Rust](https://img.shields.io/badge/Rust-000000?style=for-the-badge&logo=rust&logoColor=white)
![Swift](https://img.shields.io/badge/Swift-F05138?style=for-the-badge&logo=swift&logoColor=white)
![Verilog](https://img.shields.io/badge/Verilog-6A1B9A?style=for-the-badge)
![RISC-V](https://img.shields.io/badge/RISC--V_Assembly-283272?style=for-the-badge&logo=riscv&logoColor=white)

*Enjoy the code!*

</div>

---

## 📑 Table of Contents

- [Repository at a Glance](#-repository-at-a-glance)
- [Featured Projects](#-featured-projects)
  - [Recursion Tree Simulator](#-recursion-tree-simulator)
  - [Red Battle Overrun](#-red-battle-overrun)
  - [Minecraft Match Game](#-minecraft-match-game)
  - [Derivative Calculator](#-derivative-calculator)
  - [Lyrinth Lore](#-lyrinth-lore)
- [Browser Extensions](#-browser-extensions)
  - [Auto Skip](#-auto-skip)
  - [Easier Math Symbols](#-easier-math-symbols)
  - [Enable Copy & Paste](#-enable-copy--paste)
  - [IG Reel Auto-Reply Assistant](#-ig-reel-auto-reply-assistant-veryhumanrepliesplugin)
- [Hardware Design](#-hardware-design)
  - [Verilog](#-verilog)
- [Language Collections](#-language-collections)
  - [JavaScript Creations](#-javascript-creations)
  - [C++ Creations](#-c-creations)
  - [Java Creations](#-java-creations)
  - [Rust Creations](#-rust-creations)
  - [Swift Creations](#-swift-creations)
- [Data Structures & Algorithms](#-data-structures--algorithms)
  - [UNC Charlotte Prep](#-unc-charlotte-prep)
- [Miscellaneous](#-miscellaneous)
- [Getting Started](#-getting-started)
- [Repository Structure](#-repository-structure)

---

## 📊 Repository at a Glance

| Category | Projects |
| --- | --- |
| 🎮 **Games** | Blario Cart, Chess, Battleship, 2048, Minesweeper, Sudoku, Four in a Row, Tic-Tac-Toe (×5 languages), Hangman, Snake, Red Battle Overrun |
| 🧠 **Algorithms** | A\*, BFS, DFS, Dijkstra, Kruskal, Knapsack, LCS, LRU cache, sorting suites, tries, permutations |
| 🧪 **Simulations** | Recursion Tree Simulator, Conway's Game of Life (classic + "War" edition), falling-sand physics, DVD logo, bubbles |
| 🧮 **Math & Science** | Symbolic derivative calculator, expression evaluators, chemical equation balancers (C++ / JS / Swift), base converter, Roman numerals |
| 🧩 **Browser Extensions** | Auto Skip, Easier Math Symbols, Enable Copy & Paste, IG Reel Auto-Reply Assistant |
| 🔌 **Hardware** | Verilog FSMs: UART transmitter, traffic light, microwave, digital safe, vending machine |
| 📜 **Worldbuilding** | Lyrinth lore bible, world map, and a C word-analysis tool |

---

## ⭐ Featured Projects

### 🌳 Recursion Tree Simulator

> `RecursionTreeSimulator/` · HTML · CSS · JavaScript (Canvas)

An interactive, procedurally generated **fractal tree** renderer. Each branch recursively spawns child branches using randomized but configurable rules, and the result is drawn to an HTML canvas with a progress bar while it generates.

**Controls panel**

| Setting | Description |
| --- | --- |
| Max / Min Per Branch | Range of child branches each node can spawn |
| Max / Min Depth | How deep the recursion is allowed to go |
| Depth Exit Percent | Chance a branch terminates early |
| Spread | Angular spread between sibling branches |
| Width / Length Retention % | How much thickness and length each generation keeps |
| Leaf Size, Leaf Min / Max % | Leaf appearance and distribution |

**Cosmetics panel:** RGBA colors for branches, leaves, and background, plus a draw-delay setting that animates the growth. The canvas can be panned with the mouse.

▶️ **Run:** open `RecursionTreeSimulator/index.html` in a browser.

---

### ⚔️ Red Battle Overrun

> `RedBattleOverrun/` · Windows installer

A standalone game distributed as a Windows installer (`RedBattleOverrun_Installer.exe`). The source lives outside this repository; only the release build is published here.

▶️ **Run:** download and run the installer on Windows.

---

### ⛏️ Minecraft Match Game

> `minecraftMatchGame/` · C++17 · [nlohmann/json](https://github.com/nlohmann/json)

The data backbone for a recipe-matching puzzle game. `recipeConnector.c++` loads every crafting recipe from `mc_recipes.json` and builds a **similarity graph**: two recipes are linked when they are the same type and are one step apart.

**How recipes are connected**

1. **Recipe type bucketing.** Crafting (`0`), uncrafting (`1`), and furnace (`2`) recipes are never mixed.
2. **Ingredient set diff.** The recipes' distinct ingredients differ by at most one item. This is a linear-time comparison of sorted ID arrays.
3. **Grid diff.** The 3×3 crafting grids differ in at most one slot.
4. **Single-item guard.** One-slot recipes only connect when one directly chains into the other (e.g. `wood_log → wood_planks → wood_button`), so that every single-item recipe doesn't connect to every other.

The result is written to `mc_connections.txt` as deduplicated `itemA itemB type` lines.

| File | Purpose |
| --- | --- |
| `mc_recipes.json` | Recipe dataset: name, output amount, craft type, 3×3 shape, ingredients |
| `recipeConnector.c++` | Parser and graph builder. Item names are interned to `uint16_t` IDs for fast comparisons |
| `mc_connections.txt` | Generated output (~270 connections) |

▶️ **Build:** requires `nlohmann/json`. The entry point is `recipeConnector()`, so call it from a `main()` and compile with `-std=c++17`.

---

### 📐 Derivative Calculator

> `derivativeCalculator/` · C++

A work-in-progress **symbolic math engine** for parsing, simplifying, and differentiating expressions. It went through several iterations, and each file is a self-contained experiment with its own `main()`:

| File | Approach |
| --- | --- |
| `main.cpp` | Exact `Fraction` arithmetic with string parsing |
| `math.cpp` | Token "nugget" representation with references for nested expressions |
| `algebra.cpp` | Polymorphic expression tree (`Constant`, `Add`, `Multiply`, `Power`, `Root`, `Variable`) using `std::unique_ptr` and recursive `simplify()` |
| `testing.cpp` | Prototype of the block/value tree |
| `scrap.cpp` | Snippets (power, root, multiply simplification). Not a standalone program |

▶️ **Build:** `g++ -std=c++17 algebra.cpp -o algebra && ./algebra`

---

### 📜 Lyrinth Lore

> `Lyrinth_Lore/` · Worldbuilding · C

An original fantasy world. It covers the creation myth, spirits, races (such as the *amorians*), and history of the planet **Lyrinth**.

| File | Description |
| --- | --- |
| `LyrinthBible.txt` | The lore bible (~8,000 words) |
| `LyrinthMap.png` | World map |
| `WordAnalysis.c` | A **trie-based** word analyzer that reads the bible with low-level POSIX I/O and reports word frequency and length statistics |
| `WordAnalysis.exe` | Prebuilt Windows binary |

▶️ **Build:** `cd Lyrinth_Lore && gcc WordAnalysis.c -o WordAnalysis && ./WordAnalysis`

---

## 🧩 Browser Extensions

All extensions are **Chrome Manifest V3**. To install one:

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked** and select the extension's folder

### ⏭️ Auto Skip

> `AutoSkip/` · v2.0

Automatically clicks YouTube's **Skip Ad** button. A content script finds a visible, unobstructed skip button and sends its coordinates to the background service worker. The worker then performs a *trusted* mouse click through the Chrome DevTools Protocol (`chrome.debugger` → `Input.dispatchMouseEvent`), which YouTube accepts as a real click.

### ➗ Easier Math Symbols

> `EasierMathSymbols/` · v1.0

Adds typed shortcuts to MathQuill-based math editors. Typing `sqrt`, `root`, `inf`, `pi`, or `theta` erases the typed text and clicks the matching symbol button.

### 📋 Enable Copy & Paste

> `enableCopy/` · v1.0

Restores copy and paste on sites that block it. It stops the page's `copy`/`paste` handlers from running by intercepting those events in the capture phase.

### 💬 IG Reel Auto-Reply Assistant (`VeryHumanRepliesPlugin`)

> `VeryHumanRepliesPlugin/` · v1.0 · Google Gemini API

Adds an **auto-reply button** to Reels shared in Instagram DMs. When clicked, it:

1. Hearts the Reel
2. Opens the Reel and collects its top comments
3. Sends the comments to **Gemini**, which writes a short, casual one-sentence reaction that matches the tone of the comments
4. Puts that reply in the message box as a draft for you to review

You enter your Gemini API key in the popup, and the extension stores it in `chrome.storage.local`. The popup also has an Activate/Deactivate toggle.

---

## 🔌 Hardware Design

### 🔧 Verilog

> `Verilog/` · Verilog HDL

Digital logic modules, mostly clocked **finite state machines** with synchronous reset.

| File | Module(s) | Description |
| --- | --- | --- |
| `firstProject.v` | `motion_detector`, `security_system` | Sensor OR-gate driving an alarm with an active timer |
| `trafficLight.v` | `traffic_light` | Red → Green → Yellow cycle with an emergency override |
| `microwaveControler.v` | `microwave_ctrl` | Idle / Cooking / Paused states with door-safety interlock |
| `digitalSafe.v` | `pin_checker`, `digital_safe` | 4-bit PIN lock that triggers an alarm after repeated failures |
| `vendingMachine.v` | `coin_validator`, `vending_bank` | Weight + magnet coin validation with an 8-bit coin counter |
| `UARTSerializer.v` | `param_uart_tx` | Parameterized UART transmitter (configurable data width and stop bits) |

▶️ **Simulate:** e.g. with [Icarus Verilog](https://steveicarus.github.io/iverilog/): `iverilog -o sim trafficLight.v && vvp sim`

---

## 🗂️ Language Collections

### 🟨 JavaScript Creations

> `JavaScriptCreations/` · HTML · CSS · JavaScript

| Project | Type | Description |
| --- | --- | --- |
| **CartRacer** *(Blario Cart)* | 🎮 Canvas game | Top-down kart racer with acceleration, drifting, boosters, oil slicks, ice, fire, bouncers, and tire walls. **Controls:** `W`/`S` accelerate/reverse, `A`/`D` steer, `Shift` drift |
| **Bubbles** | ✨ Canvas animation | Randomly colored, randomly sized bubbles float up the screen and react to the mouse |
| **ChemistryBalancing** | 🧪 Web app | Type a chemical equation and get the balancing coefficients |
| **SnakeGame.js** | 🎮 Injectable | Paste into any page's console to open a Snake game over the page (`WASD` to move) |
| **mineSweeper/** | 🤖 Solver bot | Scripts that play a browser Minesweeper board automatically, with separate low- and high-density strategies |
| **Divs/** | 🧰 Utilities | `GrabbableDivs` (drag elements) and `AdjustableDivs.js` (drag + resize from the edges) |
| **KahootHack/** | 🧰 Console scripts | `GetAnswers.js` copies a quiz's answer key from the page, and `KahootHack.js` uses it to answer during a live game |

▶️ **Run:** open the `index.html` of any web project, or paste a standalone `.js` script into the browser console.

---

### 🔵 C++ Creations

> `CPPCreations/` · C++

| Category | Files |
| --- | --- |
| **Games** | `fourInARow.cpp`, `fourInARowBotVersion.cpp` (vs. computer), `ticTacToe.cpp` (vs. bot), `hangman.cpp`, `mouseMaze.cpp` (emoji maze pathfinding 🐭 → 🧀) |
| **Math & Conversion** | `calculator.cpp` (tokenizing expression solver), `baseConverter.cpp` (multithreaded base 2–36), `romanNumerals.cpp`, `timeCalculator.cpp`, `timer.cpp` (threaded countdown) |
| **Text & Crypto** | `caesarCipher.cpp`, `encryption.cpp` (random substitution cipher), `pigLatin.cpp` (multithreaded) |
| **Science** | `ChemistryCPPBalancing/balance.cpp`: chemical equation balancer |
| **Algorithms** | `sortingAlgorithm.cpp` (bucket-by-first-letter string sort), `boxIntersectionDetection.cpp` (AABB collision) |
| **Coding Challenges** | `codingChallenges/bankAccount.cpp`, `codingChallenges/studentRecords.cpp` |
| **Practice** | `practice/pointerPractice.cpp`, `practice/morePointerPractice.cpp`, `practice/studentRegistration.cpp` |

▶️ **Build:** `g++ -std=c++20 fourInARow.cpp -o fourInARow && ./fourInARow`

---

### ☕ Java Creations

> `JavaCreations/` · Java

| File | Description |
| --- | --- |
| `Minesweeper.java` | Terminal Minesweeper with configurable grid size, bomb density, flags, and a debug mode |
| `Sudoku.java` | Sudoku puzzle generator with retry-based backtracking |
| `ticTacToe.java` | Tic-Tac-Toe vs. a computer opponent |
| `bookCatalogAnalyzer.java` | Library system tracking books, owners, genres, and checkout status |
| `terminalHackerAssistant.java` | Solver for terminal-hacking word puzzles: narrows the candidate passwords using letter-match feedback |
| `test.java` | Stream API practice: word frequency and email-domain analysis |
| `Scrap_Yard/Calculator.java` + `CalculatorTest.java` | Documented calculator (incl. sqrt and power) with a **JUnit 5** test suite (parameterized tests) |
| `Scrap_Yard/fallingPhysics.java` | Terminal falling-particle physics with momentum |

▶️ **Run:** most files declare `public class Main`, so copy one to `Main.java`, then `javac Main.java && java Main`.

---

### 🦀 Rust Creations

> `RustCreations/` · Rust

| File | Description | Deps |
| --- | --- | --- |
| `Creations/twoPlayerChess.rs` | Two-player terminal chess with Unicode pieces ♔♕♖♗♘♙ | — |
| `Creations/battleShip.rs` | Battleship vs. a bot with randomized ship placement | `rand` |
| `Creations/2048.rs` | Terminal 2048 | `rand` |
| `Creations/ticTacToeRust.rs` | Tic-Tac-Toe | — |
| `Creations/ConwaysGameOfLife.rs` | Animated 25×25 Game of Life | — |
| `Creations/mouseMaze.rs` | **A\*** pathfinding (F/G/H costs) through a maze | — |
| `Creations/mouseMazeRefVersion.rs` | A\* rewritten with `Tile` structs and raw-pointer parent links | — |
| `Creations/basicCharacterFrequency.rs` | Letter-frequency analysis for breaking substitution ciphers | — |
| `Practice/` | Tic-Tac-Toe and A\* practice, plus experiments with nested `&mut` references | `rand` |

▶️ **Run:** `rustc twoPlayerChess.rs && ./twoPlayerChess`. For files that use `rand`, put them in a Cargo project with `rand` as a dependency.

---

### 🧡 Swift Creations

> `SwiftCreations/` · Swift

| File | Description |
| --- | --- |
| `boggleSolver/main.swift` | **Trie**-powered Boggle solver using a bundled dictionary |
| `hangmanHelper/main.swift` | Hangman assistant that filters a dictionary by known letter positions |
| `wordLadder.swift` | Word ladders between three-letter words on a one-letter-difference graph. Finds both the shortest path and all paths |
| `DijkstrasAlgorithm.swift` | Dijkstra's shortest path on a weighted, undirected graph |
| `mouseMazeBFS.swift` / `mouseMazeDFS.swift` | Maze solving with breadth-first and weighted depth-first search (8-directional) |
| `conwaysGameOfLife2.swift` | *Conway's Game of Life 2: WAR!*. Several cell factions compete for the board |
| `betterChemistryBalancer.swift` | Chemical equation balancer that uses GCD reduction |
| `evalFunc.swift` | `eval()` for math strings with parentheses, `+ − × ÷ ^`, and input validation |
| `romanNumeralsClasses.swift` | Two-way Roman numeral ↔ base-10 conversion class (1–3999) |
| `ticTacToe.swift` | Tic-Tac-Toe |
| `dvdLogo.swift` | The classic bouncing DVD-logo screensaver, in the terminal |
| `tests/test.swift` | Optionals, closures, and string-manipulation exercises |

▶️ **Run:** `swift dvdLogo.swift`. For the solvers, `cd` into the folder first so the word list is found (`cd boggleSolver && swift main.swift`).

---

## 🎓 Data Structures & Algorithms

### 🏫 UNC Charlotte Prep

> `UNCCharlottePrep/` · Java · C · RISC-V Assembly

A structured study track of core computer-science topics, built in the order listed in `CodeOrder.txt`:

<table>
<tr>
<td valign="top">

**☕ Java Ark!**
1. Maze Algorithm (BFS + Dijkstra)
2. Binary Search Tree
3. Recursive Permutation Generator
4. Sorting Algorithms *(bubble, selection, insertion, merge, quick)*
5. Max & Min Heap
6. Kruskal's Algorithm (MST)
7. Knapsack Problem
8. Longest Common Substring
9. Least Recently Used (LRU) Cache

</td>
<td valign="top">

**🌊 Sailing the High C!**
1. Inventory Management *(doubly linked list)*
2. Array List *(dynamic array)*
3. HashMap *(djb2 hash, chaining)*

**⚙️ Assembly Hell!**
1. Assembly Practice *(RISC-V)*

**🔬 Advanced Studies**
1. Weird Sorts
2. DP Fibonacci Sequence *(memoized)*
3. Word Analysis *(see [Lyrinth Lore](#-lyrinth-lore))*

</td>
</tr>
</table>

▶️ **Run (Java):** `cp SortingAlgorithms.java Main.java && javac Main.java && java Main`
▶️ **Run (C):** `gcc -x c HashMap.C -o hashmap && ./hashmap`

---

## 📦 Miscellaneous

| Path | Description |
| --- | --- |
| `other/` | Course exercise (C formatted I/O with `scanf`/`printf`) and its compiled binary |
| `order.txt` | Planned order for showcasing projects (includes the upcoming **Chaotic Construction**) |
| `.vscode/` | C/C++ IntelliSense configuration |

---

## 🚀 Getting Started

```bash
git clone https://github.com/RealRottale1/Playground.git
cd Playground
```

| Language | Toolchain | Example |
| --- | --- | --- |
| C / C++ | `gcc` / `g++` (C++17+) | `g++ -std=c++20 file.cpp -o app && ./app` |
| Java | JDK 17+ (uses `record`) | `javac Main.java && java Main` |
| Rust | `rustc` / Cargo | `rustc file.rs && ./file` |
| Swift | Swift 5+ | `swift file.swift` |
| JavaScript | Any modern browser | Open `index.html` |
| Verilog | Icarus Verilog / any simulator | `iverilog -o sim file.v && vvp sim` |
| Extensions | Chrome / Chromium | `chrome://extensions` → Load unpacked |

---

## 🗺️ Repository Structure

```text
Playground/
├── AutoSkip/                 # Chrome extension: auto-click YouTube "Skip Ad"
├── CPPCreations/             # C++ games, math tools, ciphers, practice
├── EasierMathSymbols/        # Chrome extension: math-symbol shortcuts
├── JavaCreations/            # Java games, tools, JUnit tests
├── JavaScriptCreations/      # Canvas games, web apps, browser scripts
├── Lyrinth_Lore/             # Worldbuilding bible, map, word analyzer
├── RecursionTreeSimulator/   # Interactive fractal tree generator
├── RedBattleOverrun/         # Game installer (Windows)
├── RustCreations/            # Rust games and pathfinding
├── SwiftCreations/           # Swift solvers, simulations, algorithms
├── UNCCharlottePrep/         # DS&A study track (Java, C, RISC-V)
├── Verilog/                  # Hardware FSM designs
├── VeryHumanRepliesPlugin/   # Chrome extension: Gemini-powered IG replies
├── derivativeCalculator/     # Symbolic math / derivative engine (WIP)
├── enableCopy/               # Chrome extension: re-enable copy & paste
├── minecraftMatchGame/       # Recipe similarity graph builder
├── other/                    # Course exercises
└── order.txt                 # Project showcase order
```

---

<div align="center">

**Thanks for stopping by. Enjoy the code! 🛝**

</div>
