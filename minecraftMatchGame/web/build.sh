#!/bin/sh
# Compiles makeShortestPath.c++ to WebAssembly (web/build/makeShortestPath.js + .wasm).
# The two data files are embedded in the .wasm, so re-run this after regenerating them.
set -e
cd "$(dirname "$0")"
mkdir -p build
em++ ../makeShortestPath.c++ -std=c++17 -O3 \
  -I/opt/homebrew/opt/nlohmann-json/include \
  --embed-file ../mc_connections.txt@mc_connections.txt \
  --embed-file ../mc_recipes.json@mc_recipes.json \
  -sMODULARIZE=1 -sEXPORT_NAME=createPathModule \
  -sENVIRONMENT=worker \
  -sALLOW_MEMORY_GROWTH=1 \
  -sEXPORTED_FUNCTIONS=_initData,_getTransactionsJson,_findPathJson \
  -sEXPORTED_RUNTIME_METHODS=ccall \
  -o build/makeShortestPath.js
echo "Built web/build/makeShortestPath.js + .wasm"
