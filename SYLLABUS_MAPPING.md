# NEXSYS — OPERATING SYSTEMS SYLLABUS MAPPING MATRIX
**Document Version:** 2.0.0  
**Status:** Complete & Verified Academic Coverage Specification  

This document maps standard University Operating Systems curriculum topics to implemented modules and automated test verification in NexSys.

---

## SYLLABUS COVERAGE MATRIX

| # | Syllabus Curriculum Topic | NexSys Module | Implementation Style | Technologies & APIs Used | Verification Suite |
|---|---|---|---|---|---|
| **1** | **Process Creation & Management** | Process Manager (`P2`) | **Real Child Processes + C++ POSIX Sources** | `fork()`, `execve()`, `waitpid()`, Node `spawn`, SQLite PID/PPID tracking | `tests/phase2_process_test.mjs` |
| **2** | **Inter-Process Communication (IPC)** | Process Manager (`P2`) | **Anonymous Pipe IPC** | POSIX `pipe()`, `read()`, `write()`, stdio byte integrity verification | `tests/phase2_process_test.mjs` |
| **3** | **Zombie & Orphan Process Handling** | Process Manager (`P2`) | **Lifecycle State Engine** | Controlled delayed reaping & parent termination cleanup | `tests/phase2_process_test.mjs` |
| **4** | **CPU Scheduling Algorithms** | CPU Scheduler (`P3`) | **Exact Engine + Real Dispatch** | FCFS, SJF, SRTF, RR, Priority (NP/P), SVG Gantt + `$CT, TAT, WT, RT$` | `tests/phase3_scheduling_test.mjs` |
| **5** | **Multithreading & Thread Pools** | Thread Monitor & Sync Lab (`P4`, `P10`) | **Real OS `worker_threads` / `pthreads`** | Range-partitioned parallel computation, `/api/workloads/threads` | `tests/phase4_sync_test.mjs`, `tests/phase10_integration_test.mjs` |
| **6** | **Race Conditions & Mutual Exclusion** | Synchronization Lab (`P4`) | **Real Concurrent Shared Memory** | `SharedArrayBuffer`, `Atomics`, `pthread_mutex_t` | `tests/phase4_sync_test.mjs` |
| **7** | **Semaphores & Bounded Buffer** | Synchronization Lab (`P4`) | **Synchronization Primitive Runner** | POSIX semaphores (`sem_wait`/`sem_post`), Producer-Consumer integrity | `tests/phase4_sync_test.mjs` |
| **8** | **Classical Concurrency Problems** | Synchronization Lab (`P4`) | **Concurrent Runners** | Readers-Writers lock, Dining Philosophers (hierarchy & asymmetric deadlock avoidance) | `tests/phase4_sync_test.mjs` |
| **9** | **Deadlock Avoidance (Banker's Alg)** | Deadlock Monitor (`P5`) | **Exact Matrix Solver** | Allocation, Max, Available, Need matrices & resource-request safety | `tests/phase5_deadlock_test.mjs` |
| **10**| **Deadlock Detection & RAG** | Deadlock Monitor (`P5`) | **Graph Cycle & Matrix Reduction** | Wait-For Graph DFS cycle detection + SVG Resource Allocation Graph | `tests/phase5_deadlock_test.mjs` |
| **11**| **Contiguous Memory Allocation** | Memory Manager (`P6`) | **Partition Allocator** | First Fit, Best Fit, Worst Fit, fragmentation metrics & compaction | `tests/phase6_memory_test.mjs` |
| **12**| **Virtual Memory & Page Replacement**| Memory Manager (`P6`) | **Paging & Replacement Simulator** | 2-level Page Table + TLB EAT math; FIFO (Belady's Anomaly), LRU, Optimal | `tests/phase6_memory_test.mjs` |
| **13**| **Disk Head Scheduling** | Disk Scheduler (`P7`) | **Seek Sequence Simulator** | FCFS, SSTF, SCAN, C-SCAN, LOOK, C-LOOK head movement & SVG track | `tests/phase7_storage_test.mjs` |
| **14**| **File Systems, Inodes & Security** | File Manager (`P7`, `P11`) | **Sandboxed OS File Ops** | `stat` inode metadata, `chmod`, jailed `realpathSync` traversal guard | `tests/phase7_storage_test.mjs`, `tests/phase11_security_qa_test.mjs` |
| **15**| **System Telemetry & `/proc` Parsing** | Overview (`P8`) | **Live Telemetry + ProcFS Parsers** | `/proc/{stat,meminfo,loadavg}`, `getrusage`, Socket.io 1s streaming + REST fallback | `tests/phase8_telemetry_test.mjs` |
| **16**| **Parallel Speedup & Amdahl's Law** | Performance Analytics (`P9`) | **Multi-Core Benchmarking** | 1/2/4/8-thread Prime & Matrix scaling, $S = T_1 / T_N$, CSV/JSON export | `tests/phase9_analytics_test.mjs` |
