# Graph Report - Playground  (2026-12-07)

## Corpus Check
- 123 files · ~76,647 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 13 file(s) not represented in the graph (top: .css 5, .exe 3, (none) 2)

## Summary
- 1270 nodes · 2233 edges · 77 communities (55 shown, 22 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 110 edges (avg confidence: 0.85)
- Token cost: 105,348 input · 0 output

## Community Hubs (Navigation)
- Algebra Solver (C++)
- MC Match Web Game
- C++ Pointer Practice
- Swift Chemistry Balancer
- Web Pages and Popups
- Recursion Tree UI
- CartRacer Game
- Student Records (C++)
- Rust Games
- MC Match Design Spec
- Math Equation Engine
- Calculator JUnit Tests
- Java Minesweeper
- Library Book Catalog
- C++ Block Testing
- Swift String Exercises
- Mouse Maze Pathfinding
- Chunked Data Structure
- VeryHumanReplies Content Script
- Binary Search Tree
- Heap Structures
- Maze Algorithm Solvers
- AutoSkip Manifest
- Roman Numeral Class
- Knapsack and Permutations
- Lyrinth Map Regions
- High-Density Minesweeper
- Kruskal's Algorithm
- VeryHumanReplies Manifest
- C++ Equation Balancer
- Four In A Row Bot
- Hangman (C++)
- Snake Game
- Knapsack House Model
- Linked Chain
- Bubbles Canvas
- JS Equation Balancer
- Low-Density Minesweeper
- MC Render Script
- Caesar Cipher and Bank
- EasierMathSymbols Manifest
- enableCopy Manifest
- Lyrinth Wars and Kings
- Student Registration
- Pig Latin and Life
- MC Texture Resolver
- Tree Generator Canvas
- Text Encryption
- Java Calculator
- Word Ladder
- Permutation Generator
- Adjustable Divs
- Lyrinth Magic and Eras
- Dijkstra (Swift)
- Sorting (C++)
- Timer
- Base Converter
- Roman Numerals (C++)
- Longest Common Substring
- Sorting Algorithms (Java)
- C++ Calculator
- EasierMathSymbols Popup
- Kahoot Script
- AutoSkip Content Script
- Rust Chess
- Verilog Digital Safe
- Verilog Vending Machine
- Kahoot Answer Table
- Swift TicTacToe
- Verilog Motion Detector
- Verilog Traffic Light
- Build Script
- MC Worker
- Verilog Microwave
- Verilog UART

## God Nodes (most connected - your core abstractions)
1. `Block` - 25 edges
2. `Library` - 18 edges
3. `Book` - 17 edges
4. `InteractableObject` - 16 edges
5. `el()` - 16 edges
6. `render()` - 16 edges
7. `Roman` - 15 edges
8. `BlockType` - 15 edges
9. `Operation` - 15 edges
10. `renderStation()` - 15 edges

## Surprising Connections (you probably didn't know these)
- `Hard check (inventory-state BFS with max depth, no immediate reversal)` --semantically_similar_to--> `Pathfinding algorithms (A*, BFS, DFS, Dijkstra)`  [INFERRED] [semantically similar]
  minecraftMatchGame/instruction.txt → README.md
- `Playground README` --references--> `Blario Cart index.html`  [INFERRED]
  README.md → JavaScriptCreations/CartRacer/index.html
- `JavaScript Creations` --references--> `Bubbles index.html`  [INFERRED]
  README.md → JavaScriptCreations/Bubbles/index.html
- `Chemistry Auto Balancer index.html` --implements--> `Chemical equation balancers (C++ / JS / Swift)`  [INFERRED]
  JavaScriptCreations/ChemistryBalancing/index.html → README.md
- `JavaScript Creations` --references--> `Chemistry Auto Balancer index.html`  [INFERRED]
  README.md → JavaScriptCreations/ChemistryBalancing/index.html

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Minecraft Match shortest-path solver flow** — minecraftmatchgame_instruction_transaction_struct, minecraftmatchgame_instruction_quick_check, minecraftmatchgame_instruction_hard_check, minecraftmatchgame_instruction_notch_ai, minecraftmatchgame_web_index_resultoverlay [INFERRED 0.85]
- **Power Stone conflicts across Lyrinth eras** — lyrinth_lore_lyrinthbible_power_stone, lyrinth_lore_lyrinthbible_aldrin_and_eldrin, lyrinth_lore_lyrinthbible_king_blade, lyrinth_lore_lyrinthbible_druin_war [EXTRACTED 1.00]
- **Chrome MV3 browser extensions** — readme_auto_skip, readme_easier_math_symbols, readme_enable_copy_paste, readme_ig_reel_auto_reply [EXTRACTED 1.00]
- **Capital-centered road hub** — lyrinth_lore_lyrinthmap_capital, lyrinth_lore_lyrinthmap_dark_city, lyrinth_lore_lyrinthmap_west_village, lyrinth_lore_lyrinthmap_eastern_towns, lyrinth_lore_lyrinthmap_industrial_zone, lyrinth_lore_lyrinthmap_frozen_north [EXTRACTED 1.00]

## Communities (77 total, 22 thin omitted)

### Community 0 - "Algebra Solver (C++)"
Cohesion: 0.06
Nodes (31): Add, Block, BlockType, Add, Constant, Multiply, Operation, Power (+23 more)

### Community 1 - "MC Match Web Game"
Cohesion: 0.09
Nodes (63): adjacentCandidates(), adjacentPalette(), applyTransaction(), availableCount(), callWorker(), canAfford(), canAffordWith(), centerGrid() (+55 more)

### Community 2 - "C++ Pointer Practice"
Cohesion: 0.05
Nodes (38): intersects(), main(), block, name, position, main(), inputTime(), main() (+30 more)

### Community 3 - "Swift Chemistry Balancer"
Cohesion: 0.06
Nodes (22): Foundation, equationTerm, gcdOfArray(), getData(), solveData(), visualizeRawEquations(), cord, displayWords() (+14 more)

### Community 4 - "Web Pages and Popups"
Cohesion: 0.05
Nodes (44): Bubbles index.html, BubbleCanvas, Blario Cart index.html, CartRacer mainCanvas, Chemistry Auto Balancer index.html, balanceButton / equationHolder form, Lyrinth Bible, Lyrinth (planet) (+36 more)

### Community 5 - "Recursion Tree UI"
Cohesion: 0.05
Nodes (42): backgroundAInput, backgroundBInput, backgroundGInput, backgroundImage, backgroundRInput, branchAInput, branchBInput, branchGInput (+34 more)

### Community 6 - "CartRacer Game"
Cohesion: 0.08
Nodes (18): Boosters, Bouncers, ctx, DirectionalBoosters, Fire, gameTextures, handleInput(), Ice (+10 more)

### Community 7 - "Student Records (C++)"
Cohesion: 0.09
Nodes (16): main(), student, age, grade, name, botMove(), checkForFull(), checkForWin() (+8 more)

### Community 8 - "Rust Games"
Cohesion: 0.07
Nodes (21): main(), playGame(), main(), subsitutionCypher(), handleGame(), main(), handleSimulation(), main() (+13 more)

### Community 9 - "MC Match Design Spec"
Cohesion: 0.09
Nodes (31): Minecraft Match Game instructions, Notch AI opponent (shortest-path solution), Transaction types: craft, uncraft, adjacent, furnace, Minecraft Match webpage spec (rules, tabs, inventory, undo, advancement-style solution), Minecraft Match index.html, Recipe book view (movesGrid), Inventory panel, Result overlay (advancement-style solution) (+23 more)

### Community 10 - "Math Equation Engine"
Cohesion: 0.12
Nodes (11): Equation, nugget, denominator, isOperation, isReference, numerator, operation, reference (+3 more)

### Community 11 - "Calculator JUnit Tests"
Cohesion: 0.16
Nodes (3): CalculatorTest, EdgeCases, Validation

### Community 12 - "Java Minesweeper"
Cohesion: 0.09
Nodes (5): Main, Main, Shape, Main, Main

### Community 13 - "Library Book Catalog"
Cohesion: 0.18
Nodes (4): Book, Library, Main, User

### Community 14 - "C++ Block Testing"
Cohesion: 0.10
Nodes (12): Block, Line, lineData, powerData, main(), Operation, sign, Value (+4 more)

### Community 15 - "Swift String Exercises"
Cohesion: 0.17
Nodes (19): countVowelHeavyWords(), countVowels(), countWords(), digitalRoot(), groupAnagrams(), isAnagram(), isIsogram(), isPalindrom() (+11 more)

### Community 16 - "Mouse Maze Pathfinding"
Cohesion: 0.18
Nodes (15): findPath(), getNeighbors(), getPositionOfChar(), heuristic(), includesNeighbor(), main(), makeTiledMaze(), tile (+7 more)

### Community 17 - "Chunked Data Structure"
Cohesion: 0.14
Nodes (9): Chunk, d, lC, Equation, equationComponents, Fraction, denominator, negative (+1 more)

### Community 18 - "VeryHumanReplies Content Script"
Cohesion: 0.20
Nodes (21): closeReelModal(), createAutoReplyButton(), extractTopComments(), findReactButton(), halt(), handleGenerateReply(), hasClipOrReelIcon(), hasExistingHeart() (+13 more)

### Community 19 - "Binary Search Tree"
Cohesion: 0.26
Nodes (3): BinarySearchTree, Main, Node

### Community 20 - "Heap Structures"
Cohesion: 0.21
Nodes (4): HeapStructure, Main, MaxHeap, MinHeap

### Community 21 - "Maze Algorithm Solvers"
Cohesion: 0.24
Nodes (10): AlgorithmType, BFS, DIJKSTRAS, BFSSolver, Cord, DijkstraSolver, Main, Maze (+2 more)

### Community 22 - "AutoSkip Manifest"
Cohesion: 0.12
Nodes (16): action, default_icon, default_title, background, service_worker, content_scripts, 128, 48 (+8 more)

### Community 24 - "Knapsack and Permutations"
Cohesion: 0.17
Nodes (4): Main, Main, Main, Sorter

### Community 25 - "Lyrinth Map Regions"
Cohesion: 0.25
Nodes (16): Central Walled Capital, Dark Lit City, Eastern Castle Towns, Frozen Northern Lake, Glass Greenhouse Structure, Southeastern Industrial Zone, Lyrinth Island, Lyrinth Map (island overview) (+8 more)

### Community 26 - "High-Density Minesweeper"
Cohesion: 0.19
Nodes (12): board, [boardYSize, boardXSize], faceButton, getNearbyTiles(), isSubset(), mainWindow, readTileValue(), simulateClick() (+4 more)

### Community 27 - "Kruskal's Algorithm"
Cohesion: 0.22
Nodes (4): KruskalAlgorithm, Main, Pair, Vertex

### Community 28 - "VeryHumanReplies Manifest"
Cohesion: 0.14
Nodes (13): action, default_icon, default_popup, background, service_worker, content_scripts, 128, 48 (+5 more)

### Community 29 - "C++ Equation Balancer"
Cohesion: 0.33
Nodes (8): balanceEquation(), equationClass, products, reactants, main(), makeParts(), multiplyAndCalculate(), nextMultiplier()

### Community 30 - "Four In A Row Bot"
Cohesion: 0.38
Nodes (9): botMove(), checkForFull(), checkForWin(), displayBoard(), getNextMoves(), getPositionName(), isValidPlayerMove(), main() (+1 more)

### Community 31 - "Hangman (C++)"
Cohesion: 0.28
Nodes (7): displayGuessedCharacters(), displayHangMan(), displayHiddenWord(), main(), randomWord(), handleGame(), main()

### Community 32 - "Snake Game"
Cohesion: 0.27
Nodes (11): game(), GrowSnake(), MoveSnakeToPosition(), SetNewSnakePosition(), ShowScoreBoard(), SnakeAteFood(), SnakeHitSelf(), SnakePastBorder() (+3 more)

### Community 35 - "Bubbles Canvas"
Cohesion: 0.26
Nodes (11): BubbleData, CanSpawnBubble(), Canvas, CTX, MousePos, MoveNearbyBubbles(), RadiusConstraints, RandomColor() (+3 more)

### Community 36 - "JS Equation Balancer"
Cohesion: 0.21
Nodes (8): answerText, balance(), multiplyAndCalculate(), nextMultiplier(), tryMultiplier(), balanceButton, equationHolder, waitTick()

### Community 37 - "Low-Density Minesweeper"
Cohesion: 0.29
Nodes (9): currentPieces, faceButton, getMineNumber(), getNeighborData(), getTile(), heavySweepMines(), mainWindow, simulateClick() (+1 more)

### Community 38 - "MC Render Script"
Cohesion: 0.18
Nodes (8): allNames, chrome, done, evaluate(), OUT, send(), skipped, waiting

### Community 39 - "Caesar Cipher and Bank"
Cohesion: 0.24
Nodes (3): ceasafy(), main(), Main

### Community 40 - "EasierMathSymbols Manifest"
Cohesion: 0.18
Nodes (10): action, default_icon, js, 128, 48, description, manifest_version, name (+2 more)

### Community 41 - "enableCopy Manifest"
Cohesion: 0.18
Nodes (10): action, default_icon, default_popup, 128, 48, description, manifest_version, name (+2 more)

### Community 42 - "Lyrinth Wars and Kings"
Cohesion: 0.24
Nodes (11): Advanced Intelligence (AI), Aldrin and Eldrin, Council of Lyrinth, The Druin War, Goblins, King Blade, Power Stone, Reflodon (sword) (+3 more)

### Community 43 - "Student Registration"
Cohesion: 0.22
Nodes (6): student, age, fName, gradeLevel, lName, studentId

### Community 44 - "Pig Latin and Life"
Cohesion: 0.27
Nodes (4): main(), pigify(), handleGameOfLife(), main()

### Community 45 - "MC Texture Resolver"
Cohesion: 0.29
Nodes (9): itemTexture(), probe(), resolveTexture(), SHAPE_SUFFIXES, TEXTURE_ALIASES, textureCache, textureCandidates(), TRANSACTION_ICONS (+1 more)

### Community 46 - "Tree Generator Canvas"
Cohesion: 0.27
Nodes (6): CANVAS_HANDLER, generateTree(), LEAVES, mainLoop(), TREE, wait()

### Community 47 - "Text Encryption"
Cohesion: 0.44
Nodes (6): encryptedText, encryptionKey, text, encryptText(), main(), unencryptText()

### Community 49 - "Word Ladder"
Cohesion: 0.39
Nodes (4): getAllPaths(), getShortestPath(), getUnusedConnections(), offBy()

### Community 52 - "Lyrinth Magic and Eras"
Cohesion: 0.29
Nodes (6): Council of Wizards, Eras: A.T., M.T., C.T., The Great Wizard War, Quartlings and Halflings, Spirits and Spirit Realm, Wizards

### Community 53 - "Dijkstra (Swift)"
Cohesion: 0.38
Nodes (3): connectNode(), getQuickestPathTo(), makeQuickestConnections()

### Community 56 - "Base Converter"
Cohesion: 0.67
Nodes (3): convertBases(), handleConversionThread(), main()

### Community 57 - "Roman Numerals (C++)"
Cohesion: 0.53
Nodes (3): main(), romanify(), unromanify()

### Community 62 - "Kahoot Script"
Cohesion: 0.60
Nodes (4): AnswerTable, Main(), Wait(), WaitUntilElementPresent()

### Community 63 - "AutoSkip Content Script"
Cohesion: 0.67
Nodes (3): check(), findSkipButton(), SKIP_SELECTORS

### Community 64 - "Rust Chess"
Cohesion: 0.67
Nodes (3): main(), PieceStruct, playGame()

### Community 65 - "Verilog Digital Safe"
Cohesion: 0.50
Nodes (3): digital_safe, pin_checker, tb_digital_safe

### Community 66 - "Verilog Vending Machine"
Cohesion: 0.83
Nodes (3): coin_validator, tb_vending_bank, vending_bank

## Ambiguous Edges - Review These
- `Minecraft Match webpage spec (rules, tabs, inventory, undo, advancement-style solution)` → `Rules overlay`  [AMBIGUOUS]
  minecraftMatchGame/web/index.html · relation: conceptually_related_to

## Knowledge Gaps
- **91 isolated node(s):** `reactants`, `products`, `name`, `age`, `grade` (+86 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 356 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **22 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Sorter` connect `Sorting Algorithms (Java)` to `Knapsack and Permutations`?**
  _High betweenness centrality (0.015) - this node is a cross-community bridge._
- **What connects `reactants`, `products`, `name` to the rest of the system?**
  _91 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Algebra Solver (C++)` be split into smaller, more focused modules?**
  _Cohesion score 0.060528559249786874 - nodes in this community are weakly interconnected._
- **Should `MC Match Web Game` be split into smaller, more focused modules?**
  _Cohesion score 0.09090909090909091 - nodes in this community are weakly interconnected._
- **Should `C++ Pointer Practice` be split into smaller, more focused modules?**
  _Cohesion score 0.053410893707033315 - nodes in this community are weakly interconnected._
- **Should `Swift Chemistry Balancer` be split into smaller, more focused modules?**
  _Cohesion score 0.05909090909090909 - nodes in this community are weakly interconnected._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Minecraft Match webpage spec (rules, tabs, inventory, undo, advancement-style solution)` and `Rules overlay`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._