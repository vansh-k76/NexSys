#!/usr/bin/env bash
set -e

echo "=========================================================="
echo " Starting NexSys Development Environment (Linux / WSL2) "
echo " One Platform. Complete System Control. "
echo "=========================================================="

# Ensure database migrations are run
echo "[1/3] Running database migrations..."
node database/migrate.js

# Compile engine if not built
if [ ! -f "execution-engine/bin/nexsys_engine" ]; then
    echo "[2/4] Compiling native C++ engine..."
    bash scripts/build_engine.sh
fi

# Run backend & frontend
echo "[3/4] Launching Backend on port 5000..."
(cd backend && npm run dev) &
BACKEND_PID=$!

echo "[4/4] Launching Frontend on port 5173..."
(cd frontend && npm run dev) &
FRONTEND_PID=$!

trap "kill $BACKEND_PID $FRONTEND_PID 2>/dev/null" EXIT
wait

