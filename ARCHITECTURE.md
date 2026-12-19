# NEXSYS — SYSTEM ARCHITECTURE SPECIFICATION
**Product:** NexSys (Next-Generation System Management)  
**Classification:** Workload Execution & OS Resource Management Platform  
**Architecture Document Version:** 2.0.0  

---

## 1. HIGH-LEVEL ARCHITECTURE OVERVIEW

NexSys is built upon a 3-tier decoupled architecture:
1. **Presentation Layer (Frontend):** React 18, Vite, TypeScript, Tailwind CSS, Recharts, and Socket.io-client delivering 13 integrated views, synchronized dark theme presets, a global active-workload execution banner, toast notifications, and automatic REST fallback polling.
2. **Control & Orchestration Plane (Backend):** Node.js and Express API server with Zod parameter hardening, HTTP security headers, compute rate limiting, Socket.io real-time event streaming, and embedded SQLite (`better-sqlite3`, WAL mode).
3. **Execution Engine (Native POSIX C++17 / Host Supervisor):** Native Linux binary (`nexsys_engine`) executing real POSIX system calls when compiled under Linux/WSL2, paired with an automatic cross-platform `HOST_SUPERVISOR` fallback (`child_process` + `worker_threads` + `SharedArrayBuffer`) on Windows.

```mermaid
flowchart LR
    subgraph Client ["React 18 Dashboard (:5173) — 13 Views"]
        ReactApp["UI Views + Theme Manager + Toast/Banner"]
    end

    subgraph Server ["Control Plane (Node.js :5000)"]
        ExpressAPI["Express REST API + Zod + Security Middleware"]
        SocketGateway["Socket.io Gateway + Notification Buffer"]
        Supervisor["Workload Supervisor & Telemetry Polling"]
        DB[("SQLite WAL (9 Tables)\nnexsys.db")]
    end

    subgraph Execution ["Execution Tier"]
        EngineCLI["C++17 nexsys_engine (Linux/WSL2)"]
        WorkerPool["OS worker_threads & SharedArrayBuffer"]
        Sandbox["sandbox/ Jailed Directory"]
    end

    ReactApp <-->|"REST + Fallback Polling"| ExpressAPI
    ReactApp <-->|"Real-Time WebSocket Events"| SocketGateway
    ExpressAPI --> Supervisor
    Supervisor --> DB
    Supervisor <-->|"JSON stdio"| EngineCLI
    Supervisor --> WorkerPool
    ExpressAPI --> Sandbox
```

---

## 2. REST API SURFACES
- **Health & Handshake:** `GET /api/health`, `POST /api/ping-pong`
- **Unified Workloads & Threads:** `GET /api/workloads`, `GET /api/workloads/active`, `GET /api/workloads/threads`, `GET /api/workloads/:id`, `POST /api/workloads/:id/cancel`
- **System Settings & Notifications:** `GET/PATCH /api/system/settings`, `GET /api/system/notifications`, `POST /api/system/test-event`
- **Processes & IPC:** `GET /api/processes`, `POST /api/processes/launch`, `POST /api/processes/ipc-demo`, `POST /api/processes/zombie-demo`, `POST /api/processes/:id/cancel`
- **CPU Scheduling:** `POST /api/scheduling/simulate`, `POST /api/scheduling/compare`, `POST /api/scheduling/dispatch`, `GET /api/scheduling/history`
- **Synchronization Lab:** `POST /api/sync/thread-pool`, `POST /api/sync/race-condition`, `POST /api/sync/producer-consumer`, `POST /api/sync/readers-writers`, `POST /api/sync/dining-philosophers`, `GET /api/sync/history`
- **Deadlocks:** `POST /api/deadlocks/bankers-safety`, `POST /api/deadlocks/bankers-request`, `POST /api/deadlocks/detect`, `GET /api/deadlocks/presets`
- **Memory Management:** `POST /api/memory/contiguous/allocate`, `POST /api/memory/contiguous/compare`, `POST /api/memory/contiguous/compact`, `POST /api/memory/paging/translate`, `POST /api/memory/replacement/simulate`, `POST /api/memory/replacement/compare`
- **Disk & Sandboxed Files:** `POST /api/disk/simulate`, `POST /api/disk/compare`, `GET /api/files/tree`, `GET /api/files/read`, `POST /api/files/create`, `POST /api/files/write`, `POST /api/files/mkdir`, `POST /api/files/chmod`, `DELETE /api/files/delete`, `GET /api/files/audit`
- **Telemetry & Analytics:** `GET /api/telemetry/current`, `GET /api/telemetry/history`, `POST /api/telemetry/probe`, `POST /api/telemetry/parse-procfs`, `POST /api/analytics/benchmark`, `GET /api/analytics/history`, `GET /api/analytics/export`

---

## 3. SECURITY BOUNDARIES & PROCESS ISOLATION
1. **Zero Shell Execution:** Neither `system()` nor `/bin/sh -c` are permitted. Programs are strictly enum-whitelisted.
2. **Sandbox Jail:** Filesystem calls canonicalize targets with `realpathSync` and reject `..`, null bytes, and external paths with HTTP `400`/`403`.
3. **DoS & Bounds Hardening:** Every mutation/simulation endpoint validates strict bounds via Zod (`threads <= 16`, `matrix <= 320`, `dispatchWall <= 15000ms`), `1MB` JSON body limit, compute rate limiting, and explicit HTTP security headers (`nosniff`, `DENY`, `no-referrer`).
4. **Resilient Sync:** When WebSocket connectivity drops, UI modules seamlessly switch to configurable REST polling fallback (`/api/workloads/active`, `/api/system/notifications`, `/api/telemetry/current`) until Socket.io reconnects.
