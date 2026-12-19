# NEXSYS
### Next-Generation System Management: Operating System Workload, Process & Resource Management Platform

> **One Platform. Complete System Control.** — Release `v2.0.0` (Phases 0–11 Complete)

NexSys is an integrated full-stack Operating Systems engineering platform that combines real OS process/thread execution with interactive algorithmic visualizations across **14 unified dashboard views** (including Real-Time MLFQ and Priority Inheritance per JIIT OS Lab Synopsis).

---

## Implemented 14-View Platform Matrix

| View | Route ID | Capabilities |
|---|---|---|
| **1. Overview** | `overview` | Live host CPU gauge, memory utilization, 30s Sparklines (1s Socket.io + REST fallback), `rusage`, REST/WebSocket handshake diagnostics |
| **2. Workload Submission** | `submit` | Unified launcher for Fork-Exec, CPU Time-Slice Dispatch, OS Thread Pools & Multi-Core Benchmarks |
| **3. Process Manager** | `processes` | Spawn controlled child processes (`COMPUTE_PRIME`, `SLEEP_WORKER`, etc.), POSIX pipe IPC demo, Zombie/Orphan lifecycle & `SIGTERM`->`SIGKILL` cancellation |
| **4. CPU Scheduler** | `scheduler` | FCFS, SJF, SRTF, RR, Priority (NP/P) simulator, interactive SVG Gantt Chart, Ready Queue scrubber, side-by-side comparison & real user-space dispatch |
| **5. MLFQ & Priority Inversion** | `mlfq` | **JIIT Lab Synopsis Module:** 4-queue exponential MLFQ (Q0–Q3), dynamic demotion on quantum exhaustion, aging starvation prevention, step-by-step queue board playback & POSIX `PTHREAD_PRIO_INHERIT` priority inversion solver |
| **6. Thread Monitor** | `threads` | SQLite thread table (`RUNNING`, `TERMINATED`, `READY`), execution durations, live `thread:event` feed & 4-thread pool spawner |
| **7. Synchronization Lab** | `sync` | Race condition sandbox (`SharedArrayBuffer` unsynchronized vs Mutex/Atomics), Producer-Consumer bounded buffer, Readers-Writers & Dining Philosophers |
| **8. Deadlock Monitor** | `deadlocks` | Banker's Safety algorithm step-playback, dynamic resource-request check, Wait-For Graph cycle detection & SVG Resource Allocation Graph |
| **9. Memory Manager** | `memory` | First/Best/Worst Fit contiguous allocation & compaction, 2-level paging + TLB translation, FIFO/LRU/Optimal page replacement & Belady's Anomaly |
| **10. Disk Scheduler** | `disk` | FCFS, SSTF, SCAN, C-SCAN, LOOK, C-LOOK head seek polyline SVG visualizer & algorithm comparison |
| **11. File Manager** | `files` | Sandbox-jailed explorer (`realpath` traversal defense), inode metadata inspector, octal `chmod`, read/write/delete & SQLite audit log |
| **12. Performance Analytics** | `analytics` | Real 1/2/4/8 OS thread Prime & Matrix benchmarks, Empirical Speedup ($T_1/T_N$) vs Amdahl's Law curves, Scheduling Radar & CSV/JSON export |
| **13. Execution History** | `history` | Unified SQLite audit explorer across all workloads, filter/search, active cancellation & process/thread/log drill-down |
| **14. Settings** | `settings` | Synchronized dark theme manager (`dark-cyan`, `high-contrast`, `emerald-terminal`), telemetry/fallback interval tuning & notification diagnostics |

---

## Security & Robustness Controls (Phase 11 Hardened)
- **Zero Shell Execution:** Whitelisted commands only; no `/bin/sh -c` or arbitrary command strings accepted.
- **Sandbox Jail:** Canonicalized `realpathSync` validation blocks `../`, null bytes (`\0`), and out-of-sandbox paths with HTTP 400/403.
- **Strict Parameter & DoS Bounds:** Zod validation caps child processes (`<= 8`), thread pools (`<= 16`), benchmark matrix size (`<= 320`), scheduling dispatch wall time (`<= 15000ms`), and ProcFS strings (`<= 64KB`).
- **HTTP Hardening:** Security response headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`), disabled `x-powered-by`, `1MB` JSON body limit (`413 PAYLOAD_TOO_LARGE`), malformed JSON `400`, and compute endpoint rate limiting (`429`).

---

## Quickstart & Setup

### 1. Install Dependencies
```bash
npm --prefix backend install
npm --prefix frontend install
```

### 2. Initialize Database & Build
```bash
node database/migrate.js
npm run build
```

### 3. Build Native C++17 Engine (Linux / WSL2)
See [docs/WSL2_SETUP_MANUAL.md](docs/WSL2_SETUP_MANUAL.md) for WSL2 GCC 9+, AddressSanitizer, and Valgrind setup:
```bash
bash scripts/build_engine.sh
bash scripts/audit_engine.sh
```

### 4. Launch Development Servers
- **Windows (PowerShell):** `.\scripts\dev.ps1`
- **Linux / WSL2 (Bash):** `bash scripts/dev.sh`
- **Frontend Dashboard:** `http://localhost:5173`
- **Backend REST API:** `http://localhost:5000/api/health`

---

## Automated Verification
Run all automated test suites across **Phases 1–11**:
```bash
npm test
```
This runs `tests/phase1_health_test.mjs` through `tests/phase11_security_qa_test.mjs`, verifying SQLite migrations, process/scheduling/sync/deadlock/memory/disk engines, telemetry streaming, parallel benchmarks, unified 13-view integration, and security/DoS penetration boundaries.
