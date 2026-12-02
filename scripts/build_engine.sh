#!/usr/bin/env bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENGINE_DIR="$SCRIPT_DIR/../execution-engine"

echo "==> Building NexSys Native Execution Engine (C++17 POSIX)..."

mkdir -p "$ENGINE_DIR/bin"

if command -v cmake &> /dev/null; then
    mkdir -p "$ENGINE_DIR/build"
    cd "$ENGINE_DIR/build"
    cmake ..
    cmake --build . --config Release
    cp nexsys_engine "$ENGINE_DIR/bin/" 2>/dev/null || true
else
    echo "CMake not found, falling back to direct G++ / Make compilation..."
    cd "$ENGINE_DIR"
    make
fi

echo "==> Engine built successfully at: $ENGINE_DIR/bin/nexsys_engine"

