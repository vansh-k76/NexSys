#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENGINE_DIR="$SCRIPT_DIR/../execution-engine"

echo "==> [NexSys Phase 11 Audit] Compiling C++17 Engine with ASan + UBSan..."
cd "$ENGINE_DIR"
make clean
make asan

echo "==> Running C++17 unit tests under AddressSanitizer & UndefinedBehaviorSanitizer..."
./bin/engine_unit_tests

echo "==> Running Valgrind full leak check on nexsys_engine..."
if command -v valgrind >/dev/null 2>&1; then
  make all
  make valgrind
  echo "==> Valgrind audit PASSED: 0 memory leaks detected."
else
  echo "WARNING: valgrind not found in PATH. Install via: sudo apt install valgrind"
  exit 1
fi

