# NEXSYS — MASTER ACTION PLAN & SYSTEM ARCHITECTURE SPECIFICATION
**Next-Generation System Management: Operating System Workload, Process & Resource Management Platform**  
**Document Version:** 1.0.0  
**Status:** DRAFT FOR APPROVAL (Stage A - Planning & Architecture)  
**Author:** NexSys Engineering Team  
**Date:** November 2026  

---

## TABLE OF CONTENTS
1. [Section A — Project Overview](#section-a--project-overview)
2. [Section B — Complete System Architecture](#section-b--complete-system-architecture)
3. [Section C — Detailed Phase-wise Development Roadmap](#section-c--detailed-phase-wise-development-roadmap)
4. [Section D — Database Design](#section-d--database-design)
5. [Section E — API and Communication Design](#section-e--api-and-communication-design)
6. [Section F — OS Syllabus Mapping](#section-f--os-syllabus-mapping)
7. [Section G — UI/UX Design System & Layout Plan](#section-g--uiux-design-system--layout-plan)
8. [Section H — Testing and Quality Assurance Strategy](#section-h--testing-and-quality-assurance-strategy)
9. [Section I — Timeline, Milestones & Verification Workflow](#section-i--timeline-milestones--verification-workflow)
10. [Section J — Risk Analysis and Security Matrix](#section-j--risk-analysis-and-security-matrix)
11. [Section K — Repository Structure Proposal](#section-k--repository-structure-proposal)

---

## SECTION A — PROJECT OVERVIEW

### 1. Project Identification
- **Project Name:** NexSys
- **Full Identity:** Next-Generation System Management
- **Tagline:** *One Platform. Complete System Control.*
- **Classification:** Operating Systems / Systems Programming / Full-Stack Systems Engineering
- **Platform Base:** Linux (native POSIX / Ubuntu WSL2 on Windows) with high-performance C++17 execution engine, Node.js control plane, and React modern dashboard.

### 2. Problem Statement
Traditional operating systems education and systems tooling suffer from a sharp dichotomy:
1. **Academic simulators** (e.g., CPU scheduling calculators, Banker's algorithm toys) are purely algorithmic, decoupled from real OS kernels, and give students a false sense that OS algorithms directly manipulate hardware without OS kernel abstractions.
2. **Standard OS utilities** (e.g., `top`, `htop`, `strace`, `valgrind`, `gdb`) provide genuine kernel metrics but lack structured pedagogy, algorithmic simulation comparisons, synchronized visual feedback, and safe sandboxed workload experimentation.

There is no unified platform that **simultaneously executes actual Linux processes and POSIX threads** while offering side-by-side **algorithmic scheduling, synchronization labs, deadlock management, memory allocation modeling, and disk scheduling visualizations**.

### 3. Project Objectives
- Build an industrial-grade, full-stack platform that bridges OS theoretical principles with actual Linux kernel behavior.
- Execute real Linux processes (`fork`, `execve`, `waitpid`, `pipe`) and real POSIX threads (`pthread_create`, `pthread_mutex`, POSIX semaphores) within a controlled, safe sandbox.
- Provide interactive algorithmic models (FCFS, SJF, SRTF, Round Robin, Priority, Banker's Algorithm, Page Replacement, Disk Head Scheduling) and contrast theoretical metrics (turnaround, waiting time, hit ratios) with real runtime telemetry.
- Provide real-time event streaming over WebSockets for live visual tracing of process lifecycles, thread states, and synchronization lock acquisitions.
- Enforce strict security boundaries, preventing arbitrary shell command execution, path traversal, or resource starvation.

### 4. Target Users
- **Undergraduate & Graduate Computer Science Students:** For learning, verifying, and visualizing OS syllabus concepts.
- **Instructors & Lab Evaluators:** For conducting live demonstrations, reproducible experiments, and grading workloads.
- **Systems Software Developers:** For understanding thread contention, race conditions, synchronization overhead, and process lifecycles.
- **Technical Interview Candidates:** As a comprehensive, verifiable demonstration of full-stack systems engineering, Linux systems programming, and modern software design.

### 5. Technology Stack Summary
| Tier | Technology | Purpose |
|---|---|---|
| **Frontend** | React 18, Vite, TypeScript | Type-safe, component-driven reactive dashboard |
| **Styling & Animation** | Tailwind CSS, Lucide Icons, Framer Motion | High-contrast dark developer aesthetic, smooth transitions |
| **Visualizations** | Recharts, Custom SVG/Canvas Gantt & Disk visualizers | Dynamic Gantt charts, RAG graphs, Memory grids, Disk tracks |
| **Client Networking** | Axios, Socket.io-client | RESTful querying and resilient bi-directional event stream |
| **Backend Layer** | Node.js (v18+ LTS), Express.js | API routing, input validation, execution orchestration |
| **Real-Time Gateway** | Socket.io (WebSocket + fallback) | Broadcasts process, thread, and metrics events |
| **Database & ORM** | SQLite 3 via `better-sqlite3` | ACID-compliant synchronous persistence, WAL mode, migrations |
| **Execution Engine** | C++17 (GCC/Clang, POSIX) | Native Linux system calls, pthreads, IPC, resource instrumentation |
| **Dev Environment** | Windows 11 + WSL2 (Ubuntu 22.04/24.04 LTS) | Seamless Windows development with pure POSIX execution |

---

## SECTION B — COMPLETE SYSTEM ARCHITECTURE

```mermaid
flowchart TD
    subgraph Browser ["Frontend Client (React 18 + TypeScript + Vite)"]
        UI["NexSys Dashboard UI"]
        State["State Management & Socket Hooks"]
        Vis["Visualizers: Gantt, RAG Graph, Memory Grid, Disk Track"]
        UI --> State
        State --> Vis
    end

    subgraph Backend ["Backend Orchestrator (Node.js + Express + Socket.io)"]
        API["REST API Router (Input Validation / Zod)"]
        Orch["Workload Orchestrator & Process Supervisor"]
        DBMgr["Database Repository (better-sqlite3)"]
        SocketServer["Socket.io Real-Time Event Hub"]
        
        API --> Orch
        Orch --> DBMgr
        Orch --> SocketServer
    end

    subgraph Engine ["Linux Native Execution Engine (C++17)"]
        CLI["Engine Dispatcher (nexsys_engine)"]
        ProcMgr["Process Worker (fork, execve, waitpid, pipes)"]
        ThreadMgr["Thread Pool & Mutex/Sem Worker (pthread)"]
        SyncLab["Sync Demonstrator (Producer-Consumer, Dining Phil)"]
        MetricsProbe["ProcFS Telemetry Probe (/proc/stat, /proc/self)"]
        
        CLI --> ProcMgr
        CLI --> ThreadMgr
        CLI --> SyncLab
        CLI --> MetricsProbe
    end

    subgraph Storage ["Persistent Layer"]
        DB[("SQLite Database\n(nexsys.db)")]
        WorkDir["Sandboxed Workspace\n(/var/tmp/nexsys_sandbox)"]
    end

    UI <==> |REST HTTP Requests / JSON| API
    State <==> |WebSockets (Real-time events)| SocketServer
    Orch <==> |Structured IPC (JSON over stdio / domain pipes)| CLI
    DBMgr <==> |SQL Queries / WAL mode| DB
    ProcMgr <==> |Restricted File I/O| WorkDir
```

### 1. Layer Details & Responsibilities

#### A. Frontend Layer (Single Page Application)
- **Zero-fabrication rule:** Never synthesize or fake kernel state. When algorithmic simulations run, they are explicitly labeled as `SIMULATED ALGORITHM`. When live workloads run, metrics are labeled `REAL LINUX METRIC`.
- **Decoupled visualizers:** Gantt charts for CPU scheduling, interactive canvas/SVG for Resource Allocation Graphs (RAG), frame-by-frame visual tables for page replacement, and track-line animations for disk arm movement.
- **Connection resilience:** Handles reconnection and state resynchronization via REST polling if WebSockets disconnect.

#### B. Backend Control Plane (Node.js Orchestrator)
- **Input Validation:** Enforces strict parameter schemas using Zod before any job reaches the engine.
- **Process Supervisor:** Spawns `nexsys_engine` child processes under distinct process groups (`setpgid`). Tracks execution timeouts, memory ceilings, and active PIDs.
- **Clean Cancellation:** Uses `kill(-pgid, SIGTERM)` followed by `SIGKILL` on timeout to guarantee zero zombie or orphaned child processes.
- **Persistent Audit Log:** Logs every lifecycle state change (`SUBMITTED`, `RUNNING`, `COMPLETED`, `FAILED`, `CANCELLED`) to SQLite.

#### C. Linux Native Execution Engine (C++17)
- **Stateless/Dispatched Architecture:** Modular C++ binary executed either in one-shot batch mode or continuous IPC stream mode via JSON-delimited standard streams (`stdin`/`stdout`).
- **Standard Protocol:** Each workload receives a command JSON:
  ```json
  {"command": "EXEC_WORKLOAD", "workload_id": "w-1234", "type": "CPU_BOUND", "params": {"iterations": 50000000, "concurrency": 4}}
  ```
- **Real-Time Telemetry Emitted:**
  ```json
  {"event": "PROCESS_SPAWNED", "workload_id": "w-1234", "pid": 48211, "ppid": 48200, "timestamp": 1731283921000}
  ```
- **POSIX Safety Harness:** All dynamic memory allocations, file descriptors, and thread joins are wrapped in RAII guards.

---

## SECTION C — DETAILED PHASE-WISE DEVELOPMENT ROADMAP

```
Phase 0: Requirements Analysis & System Architecture (Current Phase)
Phase 1: Project Foundation & Development Environment Setup
Phase 2: Linux Process Management Engine (Real POSIX System Calls)
Phase 3: CPU Scheduling Algorithms & Workload Dispatcher
Phase 4: Multithreading & Process Synchronization Lab
Phase 5: Deadlock Management & Banker's Algorithm
Phase 6: Memory Management (Contiguous Allocation & Virtual Paging)
Phase 7: Disk Scheduling & Sandboxed File Management
Phase 8: System Monitoring & Telemetry (ProcFS Integration)
Phase 9: Performance Analytics & Benchmarking Engine
Phase 10: Complete Backend & Frontend Integration
Phase 11: Security Hardening, Automated QA & Release
```

---

### PHASE 0: Requirements Analysis & System Architecture
- **Objective:** Establish the master architectural blueprint, data contracts, and complete project roadmap before any application code is created.
- **Implementation Tasks:**
  - [x] Analyze master prompt requirements across all 10 OS syllabus modules.
  - [x] Define exact technology stack choices with clear justifications.
  - [x] Formulate SQLite database schema with indexes and relationships.
  - [x] Specify REST API contracts and WebSocket event formats.
  - [x] Map OS academic syllabus to concrete real vs. simulated implementations.
  - [x] Create comprehensive master `ACTION_PLAN.md`.
  - [x] Await user review and formal approval. (Approved)
- **Deliverables:** `ACTION_PLAN.md` (root).
- **Completion Criteria:** User explicitly approves `ACTION_PLAN.md`.

---

### PHASE 1: Project Foundation & Development Environment Setup
- **Objective:** Initialize monorepo directory layout, build pipelines, C++ toolchains, database migrations, and basic health-check connectivity.
- **Implementation Tasks:**
  - [x] Initialize monorepo root: `frontend/`, `backend/`, `execution-engine/`, `database/`, `scripts/`, `tests/`, `docs/`, `sandbox/`.
  - [x] Setup C++ CMake & Makefile build system supporting C++17 and `nlohmann/json`.
  - [x] Configure Node.js backend with Express, TypeScript/ESM, `better-sqlite3`, and `socket.io`.
  - [x] Configure Vite + React 18 + TypeScript frontend with Tailwind CSS, Lucide icons, and Recharts.
  - [x] Setup database migration runner and initialize `nexsys.db` with base tables.
  - [x] Create development scripts: `scripts/dev.sh`, `scripts/dev.ps1`, `scripts/build_engine.sh`.
  - [x] Build end-to-end ping-pong test: UI button -> Backend API -> Engine echo -> WebSocket response.
- **Deliverables:** Working dual-server dev setup (Vite on :5173, Express on :5000), native engine protocol header, initialized database.
- **Verification:** Automated tests in `tests/phase1_health_test.mjs` passing 100%. Backend `/api/health` returns `{ status: "ok", services: { database: "connected", engineBridge: "supervisor_mode" } }`.

---

### PHASE 2: Linux Process Management Engine
- **Objective:** Implement true POSIX process creation, lifecycle monitoring, state tracking, and controlled process hierarchy demonstrations.
- **Implementation Tasks:**
  - [x] **Engine C++:** Implement process launcher using `fork()`, `execve()`, `waitpid()`.
  - [x] **Engine C++:** Implement PID/PPID retrieval, execution duration measuring via `clock_gettime(CLOCK_MONOTONIC)`.
  - [x] **Engine C++:** Controlled IPC demonstration via POSIX `pipe()` (parent writes, child processes, returns computed result).
  - [x] **Engine C++:** Controlled Zombie and Orphan process creation with deterministic reaping and automatic cleanup guarantees.
  - [x] **Engine C++:** Process state extraction from `/proc/[pid]/stat` (R=Running, S=Sleeping, D=Disk sleep, Z=Zombie, T=Stopped).
  - [x] **Backend:** Workload execution routes (`POST /api/processes/launch`, `POST /api/processes/ipc-demo`, `POST /api/processes/zombie-demo` + Section E aliases).
  - [x] **Backend:** Graceful cancellation via `kill(-pgid, SIGTERM)` with fallback to `SIGKILL`.
  - [x] **Frontend:** Process Manager dashboard page with live process hierarchy table, PID tree visualizer, and live state badges.
- **Deliverables:** Process management engine, REST endpoints, Process Manager UI with real PID tracking.
- **Verification:** Automated integration tests (`tests/phase2_process_test.mjs`) and C++ POSIX source verification passing; Linux `/proc/[pid]` binary ready for WSL2/Linux compilation.

---

### PHASE 3: CPU Scheduling Algorithms & Workload Dispatcher
- **Objective:** Implement algorithmic scheduling engine for syllabus algorithms alongside a user-space workload dispatcher executing actual jobs.
- **Implementation Tasks:**
  - [x] **Scheduling Core (C++ & TS fallback):**
    - [x] First-Come, First-Served (FCFS).
    - [x] Shortest Job First (SJF Non-preemptive).
    - [x] Shortest Remaining Time First (SRTF Preemptive).
    - [x] Round Robin (RR with configurable time quantum $q$).
    - [x] Non-preemptive Priority Scheduling.
    - [x] Preemptive Priority Scheduling.
  - [x] **Metrics Calculator:** Compute Completion Time ($CT$), Turnaround Time ($TAT = CT - AT$), Waiting Time ($WT = TAT - BT$), and Response Time ($RT$). Compute population averages.
  - [x] **Workload Dispatcher:** User-space queue that dispatches real CPU-bound workloads in the computed algorithm order, measuring real wall-clock execution time vs. theoretical burst time.
  - [x] **Backend:** Routes for `/api/scheduling/simulate`, `/api/scheduling/compare`, `/api/scheduling/dispatch`, `/api/scheduling/history`.
  - [x] **Frontend:** Interactive CPU Scheduler view featuring SVG Gantt Chart, step-by-step Ready Queue timeline, and multi-algorithm performance comparison bar charts.
- **Deliverables:** Accurate scheduling math engine, SVG Gantt chart generator, and comparative dispatcher.
- **Verification:** Comprehensive unit & integration test suite (`tests/phase3_scheduling_test.mjs`) with textbook scheduling test cases validating $TAT$, $WT$, $RT$, and idle-time calculations.

---

### PHASE 4: Multithreading & Process Synchronization Lab
- **Objective:** Implement real POSIX multithreading, worker pools, and classical concurrency synchronization problems demonstrating race conditions and lock safety.
- **Implementation Tasks:**
  - [x] **Engine Multithreading:** Implement worker pool and parallel computation using `pthread_create`, `pthread_join`, and `pthread_mutex_t`.
  - [x] **Race Condition Sandbox:** Counter increment workload runnable in two modes:
    - *Unsynchronized:* Intentionally demonstrates missed updates without mutex.
    - *Synchronized:* Thread-safe execution using `pthread_mutex_lock` (and `Atomics` mutex in Node worker_threads) demonstrating correctness.
  - [x] **Classical Concurrency Problems:**
    - [x] *Producer-Consumer:* Bounded buffer implemented with POSIX counting semaphores (`sem_t`) and mutexes.
    - [x] *Readers-Writers:* Shared data access using read-write locks (`pthread_rwlock_t`) demonstrating concurrent readers and exclusive writers.
    - [x] *Dining Philosophers:* 5 philosophers with asymmetric fork pickup or resource ordering to demonstrate deadlock avoidance.
  - [x] **Event Streaming:** Emit granular thread events (`THREAD_STARTED`, `LOCK_ACQUIRED`, `WAITING_SEMAPHORE`, `LOCK_RELEASED`, `THREAD_JOINED`).
  - [x] **Frontend Synchronization Lab:** Visual buffer with dynamic slots for Producer-Consumer, table view for Philosophers, and live event log.
- **Deliverables:** C++ concurrency modules, real thread execution metrics, interactive Synchronization Lab UI.
- **Verification:** Unsynchronized counter fails target count on high thread count; synchronized counter passes 100% of runs (`tests/phase4_sync_test.mjs`).

---

### PHASE 5: Deadlock Management & Banker's Algorithm
- **Objective:** Provide a comprehensive deadlock laboratory featuring Banker's Algorithm (safety and resource request) and interactive Resource Allocation Graphs (RAG).
- **Implementation Tasks:**
  - [x] **Banker's Algorithm Core:**
    - [x] Compute Need Matrix: $\text{Need}[i][j] = \text{Max}[i][j] - \text{Allocation}[i][j]$.
    - [x] Safety Algorithm: Determine if system is in a Safe State and output valid Safe Sequences.
    - [x] Resource-Request Algorithm: Evaluate if a dynamic request by $P_i$ can be safely granted immediately.
  - [x] **Deadlock Detection:** Cycle detection algorithm for single-instance resource systems (Wait-For Graph) and matrix reduction algorithm for multi-instance systems.
  - [x] **Backend:** Endpoints for `/api/deadlocks/bankers/safety`, `/api/deadlocks/bankers/request`, `/api/deadlocks/detect`.
  - [x] **Frontend Deadlock Monitor:**
    - [x] Matrix input editor for Allocation, Max, and Available vectors.
    - [x] Interactive Resource Allocation Graph (RAG) visualizer showing processes (circles), resources (boxes with dots), allocation edges ($R \to P$), and request edges ($P \to R$).
    - [x] Step-by-step playback of Banker's safety check with clear explanations of why an unsafe state is not necessarily an immediate deadlock.
- **Deliverables:** Deadlock detection and avoidance engines, matrix calculation suite, dynamic RAG visualizer.
- **Verification:** Unit tests verifying known safe state cases, unsafe state rejection, and cyclic wait detection.

---

### PHASE 6: Memory Management (Contiguous Allocation & Virtual Paging)
- **Objective:** Model physical memory placement strategies and virtual memory paging with page replacement algorithms.
- **Implementation Tasks:**
  - [x] **Contiguous Memory Allocation Simulator:**
    - [x] First Fit, Best Fit, Worst Fit algorithms over dynamic memory partitions.
    - [x] Calculation of internal fragmentation and external fragmentation.
    - [x] Compaction visualization demonstration.
  - [x] **Paging & Address Translation:**
    - [x] Logical to Physical address translation: $\text{Physical} = (\text{Frame} \times \text{Page Size}) + \text{Offset}$.
    - [x] Two-level page table lookup simulation with TLB (Translation Lookaside Buffer) hit/miss calculation.
  - [x] **Page Replacement Simulator:**
    - [x] First-In, First-Out (FIFO) with Belady's Anomaly demonstration toggle.
    - [x] Least Recently Used (LRU) with stack/counter representation.
    - [x] Optimal (OPT / Belady's Min) with forward lookahead.
    - [x] Metrics: Page Faults, Page Hits, Hit Ratio, Fault Ratio.
  - [x] **Frontend Memory Manager:** Interactive memory strip visualizer for contiguous allocations and step-by-step frame matrix table for page replacements.
- **Deliverables:** Memory simulation suite, address translation calculator, visual frame table.
- **Verification:** Validated against textbook reference strings (e.g., `7, 0, 1, 2, 0, 3, 0, 4, 2, 3, 0, 3, 2, 1, 2, 0, 1, 7, 0, 1` with 3 frames).

---

### PHASE 7: Disk Scheduling & Sandboxed File Management
- **Objective:** Implement physical disk head scheduling algorithms and real controlled Linux file system operations in a sandboxed directory.
- **Implementation Tasks:**
  - [x] **Disk Scheduling Algorithms:**
    - [x] FCFS (First-Come, First-Served).
    - [x] SSTF (Shortest Seek Time First).
    - [x] SCAN (Elevator Algorithm).
    - [x] C-SCAN (Circular SCAN).
    - [x] LOOK and C-LOOK.
    - [x] Calculate total head movement (cylinders traversed) and seek sequence.
  - [x] **Sandboxed Linux File Operations:**
    - [x] Workspace jail: All file operations locked strictly to `sandbox/` directory.
    - [x] Path canonicalization with strict path-traversal prevention (`..` resolution checks).
    - [x] Controlled operations: create file, read file, write/append, delete, mkdir, list directory with POSIX metadata (`stat`: permissions, size, inode, modification time).
    - [x] Permission modification demonstration via `chmod` (read/write/execute bits).
  - [x] **Frontend:**
    - [x] Interactive disk cylinder slider and track visualization showing head movements.
    - [x] File Manager interface with file tree, preview pane, and inode metadata viewer.
- **Deliverables:** Disk scheduling visualizer, sandboxed file manager service, path security guard.
- **Verification:** Security unit tests confirm traversal attempts (`../../etc/passwd`) are blocked with HTTP 403.

---

### PHASE 8: System Monitoring & Telemetry (ProcFS Integration)
- **Objective:** Build real-time telemetry extraction from Linux `/proc` and `/sys` interfaces, exposing genuine host and workload metrics.
- **Implementation Tasks:**
  - [x] **Linux Telemetry Probe (C++ & Node.js):**
    - [x] CPU utilization parsing via `/proc/stat` ($user, nice, system, idle, iowait$).
    - [x] Memory metrics via `/proc/meminfo` ($MemTotal, MemFree, MemAvailable, Buffers, Cached$).
    - [x] Process counts and load averages via `/proc/loadavg`.
    - [x] Workload-specific resource usage via `getrusage(RUSAGE_CHILDREN)` (user CPU time, system CPU time, max RSS).
  - [x] **Telemetry Streamer:** Background polling loop (1-second frequency) broadcasting `metrics:updated` via WebSockets.
  - [x] **Frontend Overview Dashboard:** Real-time mini sparklines, CPU gauge, Memory allocation bar, active process/thread counters, and active workloads queue.
- **Deliverables:** Native ProcFS reader, WebSocket telemetry stream, Overview dashboard charts.
- **Verification:** CPU usage and memory metrics accurately mirror output of Linux `htop` / `free -m`.

---

### PHASE 9: Performance Analytics & Benchmarking Engine
- **Objective:** Provide deep empirical analysis comparing algorithms, sequential vs. parallel speedup, and historical execution trends.
- **Implementation Tasks:**
  - [x] **Benchmarking Harness:**
    - [x] Matrix multiplication / Prime generation workload run sequentially vs. multi-threaded (1, 2, 4, 8 threads).
    - [x] Amdahl's law curve calculation and speedup factor visualization ($S = T_1 / T_N$).
  - [x] **Historical Analytics:**
    - [x] Query SQLite for workload completion times, failure rates, and resource consumption over time.
    - [x] Aggregate metrics filtered by workload type, date range, and status.
  - [x] **Frontend Analytics Dashboard:**
    - [x] Speedup vs. Threads line charts.
    - [x] Algorithm efficiency radar chart (CPU scheduling TAT vs. WT tradeoffs).
    - [x] Historical execution table with CSV/JSON export capability.
- **Deliverables:** Benchmark execution suite, historical trend charts, export utilities.
- **Verification:** Multithreaded CPU workload demonstrates measurable parallel speedup on multi-core WSL2 host.

---

### PHASE 10: Complete Backend & Frontend Integration
- **Objective:** Connect all 13 dashboard pages to backend services, ensuring bidirectional WebSocket sync, unified navigation, and robust error recovery.
- **Implementation Tasks:**
  - [x] Complete all 13 UI views: Overview, Workload Submission, Process Manager, CPU Scheduler, Thread Monitor, Synchronization Lab, Deadlock Monitor, Memory Manager, Disk Scheduler, File Manager, Performance Analytics, Execution History, Settings.
  - [x] Unified global execution banner showing active background workloads.
  - [x] Global notification toast system for background events (`WORKLOAD_COMPLETED`, `LOCK_TIMEOUT`, etc.).
  - [x] Synchronized theme manager (Dark developer aesthetic, high-contrast accessible borders).
  - [x] Automatic fallback to REST polling if WebSocket connection drops.
- **Deliverables:** Fully unified, cohesive web platform with 13 functional pages.
- **Verification:** End-to-end user journey across all pages operates smoothly without console errors or UI dead ends.

---

### PHASE 11: Security Hardening, Automated QA & Release
- **Objective:** Perform penetration testing, memory leak checks with Valgrind, security hardening, full test suite automation, and documentation.
- **Implementation Tasks:**
  - [x] **Memory & Concurrency Audit:** Added C++17 `unit-tests`, AddressSanitizer (`asan`), and `valgrind --leak-check=full` targets in `execution-engine/Makefile` + `scripts/audit_engine.sh` + `execution-engine/tests/engine_unit_tests.cpp` (for WSL2/Linux GCC 9+ execution; documented Windows MinGW GCC 6.3.0 limitation honestly).
  - [x] **Security Hardening:** Enforced strict parameter bounds on array sizes, dispatch wall-time (`<= 15000ms`), loops, ProcFS string sizes (`<= 64KB`), thread counts, explicit `1MB` JSON ceiling, malformed JSON `400`, HTTP security headers, and compute rate limiting.
  - [x] **End-to-End Automated Tests:** Added `tests/phase11_security_qa_test.mjs` covering full submission-to-completion cycles, security headers, traversal/DoS rejection, and release artifacts.
  - [x] **Documentation:** Finalized `README.md`, `ARCHITECTURE.md`, `SYLLABUS_MAPPING.md`, `PROJECT_STATUS.md`, and `docs/WSL2_SETUP_MANUAL.md`.
- **Deliverables:** Production-ready codebase, automated test suite, complete documentation bundle.
- **Verification:** 0 memory leaks in Valgrind, all unit and integration tests passing green.

---

## SECTION D — DATABASE DESIGN

SQLite 3 configured with Write-Ahead Logging (`PRAGMA journal_mode=WAL;`), synchronous normal (`PRAGMA synchronous=NORMAL;`), and enforced foreign key constraints (`PRAGMA foreign_keys=ON;`).

```mermaid
erDiagram
    WORKLOADS ||--o{ EXECUTION_RUNS : "initiates"
    WORKLOADS ||--o{ PROCESSES : "spawns"
    WORKLOADS ||--o{ THREADS : "creates"
    WORKLOADS ||--o{ EXECUTION_LOGS : "generates"
    
    EXECUTION_RUNS ||--o{ SCHEDULING_RESULTS : "records"
    EXECUTION_RUNS ||--o{ SYNC_EVENTS : "emits"
    EXECUTION_RUNS ||--o{ MEMORY_EXPERIMENTS : "evaluates"
    EXECUTION_RUNS ||--o{ DISK_RUNS : "traces"

    WORKLOADS {
        string id PK
        string name
        string type
        string status
        string config_json
        datetime created_at
        datetime completed_at
    }

    EXECUTION_RUNS {
        string id PK
        string workload_id FK
        datetime started_at
        datetime ended_at
        integer duration_ms
        string outcome
        string exit_reason
    }

    PROCESSES {
        string id PK
        string workload_id FK
        integer pid
        integer ppid
        string state
        string command
        datetime started_at
        datetime terminated_at
        integer exit_code
    }

    THREADS {
        string id PK
        string workload_id FK
        string pthread_id
        integer task_index
        string state
        datetime started_at
        datetime completed_at
    }

    SCHEDULING_RESULTS {
        string id PK
        string run_id FK
        string algorithm
        string metrics_json
        string gantt_json
    }

    SYNC_EVENTS {
        string id PK
        string run_id FK
        string thread_id
        string event_type
        string resource_name
        datetime timestamp
    }

    FILE_OPERATIONS {
        string id PK
        string op_type
        string file_path
        integer file_size
        string status
        datetime executed_at
    }
```

### Table Definitions & Indexes
1. `workloads` (PK: `id` TEXT) — Tracks all high-level jobs submitted by users.
   - *Index:* `idx_workloads_status_created (status, created_at DESC)`
2. `execution_runs` (PK: `id` TEXT, FK: `workload_id`) — Captures execution instances.
   - *Index:* `idx_runs_workload (workload_id)`
3. `processes` (PK: `id` TEXT, FK: `workload_id`) — Genuine Linux processes spawned.
   - *Index:* `idx_processes_pid (pid)`, `idx_processes_workload (workload_id)`
4. `threads` (PK: `id` TEXT, FK: `workload_id`) — Real pthread instances.
5. `scheduling_results` (PK: `id` TEXT, FK: `run_id`) — Stores theoretical and simulated schedules.
6. `sync_events` (PK: `id` TEXT, FK: `run_id`) — Granular mutex and semaphore lock traces.
7. `file_operations` (PK: `id` TEXT) — Audit log for all sandboxed file system actions.
8. `system_metrics` (PK: `id` INTEGER AUTOINCREMENT) — Sampled CPU/memory telemetry buffer (rolled over, max 1000 records).

---

## SECTION E — API AND COMMUNICATION DESIGN

### 1. REST Endpoints

#### Workload Management
- `POST /api/workloads` — Submit a new workload (validates params via Zod, dispatches to engine).
- `GET /api/workloads` — List workloads with pagination and status filters.
- `GET /api/workloads/:id` — Get comprehensive workload detail with child processes, threads, and logs.
- `POST /api/workloads/:id/cancel` — Terminate running workload safely via process group signals.

#### Process Management
- `GET /api/processes` — List currently active monitored Linux processes.
- `POST /api/processes/fork-exec` — Launch controlled fork-exec demonstration.
- `POST /api/processes/ipc-pipe` — Launch POSIX pipe communication demonstration.
- `POST /api/processes/zombie-orphan` — Launch controlled zombie/orphan lifecycle demo.

#### CPU Scheduling
- `POST /api/scheduling/simulate` — Compute FCFS, SJF, SRTF, RR, or Priority Gantt charts.
- `POST /api/scheduling/compare` — Compare all algorithms for identical workload inputs.

#### Synchronization Lab
- `POST /api/sync/race-condition` — Run counter workload (synchronized vs. unsynchronized).
- `POST /api/sync/producer-consumer` — Launch bounded buffer demonstration.
- `POST /api/sync/dining-philosophers` — Launch dining philosophers demonstration.

#### Deadlocks
- `POST /api/deadlocks/bankers/safety` — Calculate safe state and safe sequence.
- `POST /api/deadlocks/bankers/request` — Evaluate dynamic resource request.
- `POST /api/deadlocks/detect` — Run cycle/reduction detection on resource matrices.

#### Memory Management
- `POST /api/memory/contiguous` — Simulate First/Best/Worst fit partition allocations.
- `POST /api/memory/page-replacement` — Simulate FIFO, LRU, Optimal algorithms.
- `POST /api/memory/translate` — Calculate logical to physical address translation.

#### Storage & Disk Scheduling
- `POST /api/disk/simulate` — Compute FCFS, SSTF, SCAN, C-SCAN, LOOK, C-LOOK.
- `GET /api/files/list` — List sandboxed directory contents with POSIX metadata.
- `POST /api/files/operation` — Perform create, read, write, append, delete, chmod in sandbox.

#### System Telemetry & History
- `GET /api/system/metrics` — Immediate snapshot of CPU, Memory, and Load from `/proc`.
- `GET /api/history` — Query historical runs with performance comparisons.

### 2. Real-Time WebSocket Events
| Event Name | Direction | Payload Structure |
|---|---|---|
| `workload:status` | Server -> Client | `{ workloadId, status, timestamp, details }` |
| `process:spawned` | Server -> Client | `{ workloadId, pid, ppid, command, timestamp }` |
| `process:terminated`| Server -> Client | `{ pid, exitCode, durationMs, timestamp }` |
| `thread:event` | Server -> Client | `{ workloadId, pthreadId, eventType, resource }` |
| `sync:state` | Server -> Client | `{ problem: "PROD_CONS", buffer: [1, 2], count: 2 }` |
| `metrics:telemetry`| Server -> Client | `{ cpuPercent, memUsedMb, memTotalMb, activePids }` |

### 3. Backend-to-Engine IPC Protocol
- **Transport:** Standard Streams (`stdin` / `stdout`) with newline-delimited JSON.
- **Heartbeat & Guard:** Node.js supervisor starts engine with a 30-second timeout ceiling.
- **Message Format:**
  - *Engine Inbound:* `{"msg_type": "CMD", "req_id": "r-1", "action": "RUN_THREADS", "params": {...}}\n`
  - *Engine Outbound Event:* `{"msg_type": "EVT", "req_id": "r-1", "event": "MUTEX_LOCKED", "thread": "0x7fff", "ts": 1731...}\n`
  - *Engine Outbound Final:* `{"msg_type": "RES", "req_id": "r-1", "status": "SUCCESS", "data": {...}}\n`

---

## SECTION F — OS SYLLABUS MAPPING

| # | OS Syllabus Topic | NexSys Implementation | Real vs. Simulation | Technologies Used | Demonstration / Verification |
|---|---|---|---|---|---|
| **1** | Linux Shell & System Calls | Command dispatcher, process launchers | **Real Linux** | `fork()`, `execve()`, `waitpid()`, `pipe()` | Launch workload, inspect real PID in `/proc/[pid]`, view exit code |
| **2** | Process Lifecycle & States | State machine tracker & process tree | **Real Linux** + App States | POSIX signals (`SIGTERM`, `SIGKILL`), `/proc/[pid]/stat` | Controlled Zombie creation and automatic parent reaping; orphan adoption by `init` |
| **3** | Multithreading & Concurrency | POSIX Threads worker pool | **Real Linux** | `pthread_create()`, `pthread_join()`, `pthread_self()` | Parallel matrix compute vs. single-threaded; real execution wall-clock timing |
| **4** | Mutual Exclusion & Mutexes | Critical section access guard | **Real Linux** | `pthread_mutex_t`, `pthread_mutex_lock/unlock` | Race condition demo: unsynchronized counter loses increments; mutex preserves exact count |
| **5** | Semaphores & IPC | Producer-Consumer & Bounded Buffer | **Real Linux** | POSIX semaphores (`sem_init`, `sem_wait`, `sem_post`), POSIX `pipe()` | Producer-Consumer interactive buffer filling/emptying without underflow/overflow |
| **6** | Classical Concurrency Problems | Readers-Writers & Dining Philosophers | **Real Linux** | `pthread_rwlock_t`, mutex hierarchy ordering | Interactive dining table visualization with deadlock-free resource ordering |
| **7** | CPU Scheduling | FCFS, SJF, SRTF, RR, Priority | **Algorithmic Sim** + Dispatcher | C++ / TypeScript scheduling engine | Interactive Gantt charts, computed $TAT, WT, RT$ vs. actual measured thread runtimes |
| **8** | Deadlock Avoidance & Detection | Banker's Algorithm & RAG Cycle Detection | **Algorithmic Simulation** | Matrix algorithms (Need, Available, Allocation) | Dynamic Banker's matrix solver, step-by-step safe sequence verification, RAG cycle graph |
| **9** | Contiguous Memory Allocation | First Fit, Best Fit, Worst Fit | **Algorithmic Simulation** | Dynamic interval tree partitioning | Memory strip visualizer showing allocated blocks, holes, internal/external fragmentation |
| **10**| Virtual Memory & Paging | Page address translation, FIFO, LRU, Optimal | **Algorithmic Simulation** | Frame matrix simulator, LRU stack, Optimal lookahead | Step-by-step page fault calculation with Belady's anomaly demonstration |
| **11**| Disk Head Scheduling | FCFS, SSTF, SCAN, C-SCAN, LOOK, C-LOOK | **Algorithmic Simulation** | Track seek distance calculation | Interactive track visualizer with animated disk head traversing cylinder tracks |
| **12**| File Systems & Inodes | Sandboxed file management & POSIX attributes | **Real Linux** | `open`, `read`, `write`, `unlink`, `stat`, `chmod` | Sandboxed file tree, metadata display (inode number, permissions, byte size) |

---

## SECTION G — UI/UX DESIGN SYSTEM & LAYOUT PLAN

### 1. Visual Identity & Design Tokens
- **Theme Aesthetic:** Industrial dark developer cockpit (JetBrains / Vercel style).
- **Color Palette:**
  - Background Base: `#0B0F17` (Deep Obsidian)
  - Surface Card: `#131B2A` (Slate Navy)
  - Card Border: `#1E293B` (Subtle Indigo Slate)
  - Primary Accent: `#38BDF8` (Cyan Blue - Execution/Action)
  - Success Indicator: `#10B981` (Emerald Green - Active/Safe/Completed)
  - Warning Indicator: `#F59E0B` (Amber - Blocked/Waiting/Unsafe State)
  - Danger Indicator: `#EF4444` (Rose Red - Terminated/Deadlock/Page Fault)
- **Typography:** Inter for headings and UI controls; JetBrains Mono for PIDs, addresses, code, and logs.

### 2. Application Layout Structure
- **Persistent Left Sidebar:** Collapsible navigation with categorized modules:
  - *Core:* Overview Dashboard, Workload Submission
  - *Processes & Threads:* Process Manager, CPU Scheduler, Thread Monitor
  - *Synchronization:* Synchronization Lab, Deadlock Monitor
  - *Storage & Memory:* Memory Manager, Disk Scheduler, File Manager
  - *System & Auditing:* Performance Analytics, Execution History, Settings
- **Top Header:** System Status Pill (WSL2 Host Connected), Live Host CPU % and Mem %, Global Active Workload Badge, Notification Tray.
- **Central Canvas:** Responsive grid cards with clear status borders and no empty placeholder components.

---

## SECTION H — TESTING AND QUALITY ASSURANCE STRATEGY

### 1. C++ Execution Engine Testing
- **Framework:** Google Test (`gtest`).
- **Unit Tests:**
  - Process creation and correct PID/PPID assertion.
  - Pipe IPC data integrity check (byte-for-byte transmission).
  - Mutex lock assertion verifying strict mutual exclusion.
  - Semaphore counting bounds verification ($0 \le \text{count} \le N$).
- **Memory & Race Audits:**
  - `valgrind --leak-check=full --error-exitcode=1 ./nexsys_engine_tests`
  - Compilation with `-fsanitize=thread` to prove data-race freedom in synchronization modules.

### 2. Backend Orchestrator Testing
- **Framework:** Jest / Vitest + Supertest.
- **API Tests:**
  - Zod validation rejects out-of-range quantum, negative burst times, malformed matrix rows.
  - Path traversal checks confirm `/api/files` rejects `../../../` with HTTP 403.
  - Mock engine tests verifying proper WebSocket event emission on engine crash/timeout.

### 3. Frontend & End-to-End Testing
- **Unit Tests:** Vitest + React Testing Library for Gantt chart rendering and matrix input recalculations.
- **End-to-End Journey:** Automated test launching CPU-bound workload, validating PID table appearance, live log arrival via WebSocket, and historical record in SQLite.

---

## SECTION I — TIMELINE, MILESTONES & VERIFICATION WORKFLOW

### Development Sequence
1. **Milestone 1 (Phases 0–1):** Foundation, Toolchain, SQLite DB, Ping-Pong Verified.
2. **Milestone 2 (Phases 2–4):** Real Linux Process, Thread, and Synchronization Engine.
3. **Milestone 3 (Phases 5–7):** Algorithmic Lab: CPU Scheduling, Banker's Deadlock, Memory Paging, Disk Head.
4. **Milestone 4 (Phases 8–10):** Telemetry, Analytics, and Full UI/UX Integration.
5. **Milestone 5 (Phase 11):** Hardening, Valgrind Audits, Documentation, Final Release.

### Strict Approval Gate Protocol
- As dictated by the project instructions, work proceeds **strictly one phase at a time**.
- Upon finishing any phase, a detailed Completion Report will be presented covering:
  1. Features implemented.
  2. Files created / modified.
  3. Tests executed and raw test results.
  4. Limitations or deferred items.
  5. Updated `ACTION_PLAN.md` and `PROJECT_STATUS.md`.
- **The agent must then STOP and await explicit user approval before beginning the next phase.**

---

## SECTION J — RISK ANALYSIS AND SECURITY MATRIX

| Risk Description | Severity | Impact | Mitigation Strategy |
|---|---|---|---|
| **Arbitrary Code / Shell Injection** | CRITICAL | Malicious host command execution | **Zero shell usage.** No `system()` or `sh -c`. Use strict enum-driven workloads with `execve()` only for predefined binaries. |
| **Path Traversal in File Manager** | CRITICAL | Unauthorized filesystem reading/writing | Canonicalize all paths via `realpath()`; strictly enforce path prefix matches `sandbox/`. Reject `..` components. |
| **Fork Bomb / Process Starvation** | HIGH | Host freezing or WSL2 crash | Hard limit on maximum child processes ($N \le 16$). Set `RLIMIT_NPROC` and apply execution timeouts ($30\text{s}$ ceiling). |
| **Zombie / Orphan Process Leaks** | MEDIUM | Resource leaks over time | All engine parent processes register `SIGCHLD` handlers with `waitpid(-1, &status, WNOHANG)`. Cleanup script cleans orphan process groups on shutdown. |
| **Windows / WSL2 Path Mismatches** | MEDIUM | Build errors or missing socket paths | Standardize on Linux native filesystem within WSL2 (`/home/...` or mounted drive with POSIX compatibility). |
| **WebSocket Connection Drops** | LOW | UI freeze or lost progress | Implement client-side exponential backoff reconnection and REST polling fallback for active workload status. |

---

## SECTION K — REPOSITORY STRUCTURE PROPOSAL

```
NexSys/
├── ACTION_PLAN.md                # Central Project Development Plan (Single Source of Truth)
├── PROJECT_STATUS.md             # Live phase tracker, completed tasks, known bugs
├── ARCHITECTURE.md               # Detailed architectural specification & design choices
├── SYLLABUS_MAPPING.md           # OS Syllabus to implementation mapping matrix
├── README.md                     # Setup, build instructions, and feature guide
├── package.json                  # Root monorepo workspace orchestration
│
├── execution-engine/             # Native Linux C++17 Engine
│   ├── CMakeLists.txt            # Build configuration (GCC/Clang, pthreads, gtest)
│   ├── include/                  # Header declarations
│   │   ├── engine_core.hpp       # IPC dispatcher & protocol parser
│   │   ├── process_manager.hpp   # fork, execve, waitpid, pipe wrappers
│   │   ├── thread_manager.hpp    # pthread pool & parallel tasks
│   │   ├── sync_primitives.hpp   # Mutex, semaphore, Producer-Consumer, Philosophers
│   │   └── telemetry_probe.hpp   # /proc parsing & metrics collection
│   ├── src/                      # Implementation sources
│   │   ├── main.cpp              # Engine CLI entrypoint
│   │   ├── process_manager.cpp
│   │   ├── thread_manager.cpp
│   │   ├── sync_primitives.cpp
│   │   └── telemetry_probe.cpp
│   └── tests/                    # C++ Google Tests
│       └── engine_tests.cpp
│
├── backend/                      # Node.js + Express + Socket.io Control Plane
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── server.ts             # Server entrypoint & Socket.io initialization
│   │   ├── config/               # App configuration & constants
│   │   ├── controllers/          # Route handlers (thin controllers)
│   │   ├── services/             # Orchestrator, engine supervisor, sandbox guards
│   │   ├── repositories/         # better-sqlite3 database access layer
│   │   ├── routes/               # Express REST route definitions
│   │   ├── validators/           # Zod schema validators
│   │   └── types/                # Shared TypeScript data contracts
│   └── tests/                    # Backend API and integration tests
│
├── frontend/                     # React 18 + Vite + TypeScript Dashboard
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts
│   ├── tailwind.config.js
│   ├── src/
│   │   ├── App.tsx               # Root component & router layout
│   │   ├── main.tsx              # React DOM bootstrap
│   │   ├── components/           # Reusable UI widgets (cards, badges, modals, charts)
│   │   │   ├── common/           # Navbar, Sidebar, StatusPill, MetricCard
│   │   │   ├── visualizers/      # GanttChart, RAGGraph, MemoryStrip, DiskHead
│   │   │   └── forms/            # WorkloadForm, MatrixEditor, AlgorithmSelector
│   │   ├── pages/                # 13 Dedicated Dashboard Views
│   │   ├── hooks/                # useSocket, useWorkloads, useTelemetry
│   │   ├── services/             # Axios API client
│   │   └── types/                # Frontend TypeScript models
│   └── tests/                    # Component tests
│
├── database/                     # SQLite Database & Migrations
│   ├── nexsys.db                 # Local development SQLite DB (gitignored)
│   ├── migrations/               # Ordered SQL migration files (001_init.sql, etc.)
│   └── migrate.js                # Migration runner script
│
├── sandbox/                      # Restricted workspace for controlled file operations
├── scripts/                      # Automation & developer scripts
│   ├── dev.sh                    # Start frontend, backend & engine watcher in parallel
│   ├── build_engine.sh           # Compile C++ execution engine via CMake
│   ├── test_all.sh               # Execute backend, engine & UI tests
│   └── cleanup_processes.sh      # Safety script to purge orphaned test processes
│
└── docs/                         # Additional documentation & screenshots
    ├── API_SPECIFICATION.md
    └── WSL2_SETUP_GUIDE.md
```

---
*End of ACTION_PLAN.md — Prepared for Formal Approval before Phase 1 Initialization.*

