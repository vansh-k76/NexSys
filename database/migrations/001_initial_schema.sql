-- NexSys SQLite Initial Schema (Migration 001)

PRAGMA foreign_keys = ON;

-- 1. Workloads
CREATE TABLE IF NOT EXISTS workloads (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING', -- PENDING, RUNNING, COMPLETED, FAILED, CANCELLED
    config_json TEXT NOT NULL DEFAULT '{}',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    started_at DATETIME,
    completed_at DATETIME,
    error_message TEXT
);

CREATE INDEX IF NOT EXISTS idx_workloads_status_created ON workloads (status, created_at DESC);

-- 2. Execution Runs
CREATE TABLE IF NOT EXISTS execution_runs (
    id TEXT PRIMARY KEY,
    workload_id TEXT NOT NULL,
    started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    ended_at DATETIME,
    duration_ms INTEGER,
    outcome TEXT NOT NULL DEFAULT 'RUNNING',
    exit_reason TEXT,
    FOREIGN KEY (workload_id) REFERENCES workloads(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_runs_workload ON execution_runs (workload_id);

-- 3. Processes (Actual Linux processes or supervisor processes)
CREATE TABLE IF NOT EXISTS processes (
    id TEXT PRIMARY KEY,
    workload_id TEXT NOT NULL,
    pid INTEGER NOT NULL,
    ppid INTEGER NOT NULL,
    state TEXT NOT NULL DEFAULT 'NEW', -- NEW, READY, RUNNING, WAITING, TERMINATED, ZOMBIE
    command TEXT NOT NULL,
    started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    terminated_at DATETIME,
    exit_code INTEGER,
    cpu_time_ms INTEGER DEFAULT 0,
    memory_rss_kb INTEGER DEFAULT 0,
    FOREIGN KEY (workload_id) REFERENCES workloads(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_processes_workload ON processes (workload_id);
CREATE INDEX IF NOT EXISTS idx_processes_pid ON processes (pid);

-- 4. Threads (POSIX Threads)
CREATE TABLE IF NOT EXISTS threads (
    id TEXT PRIMARY KEY,
    workload_id TEXT NOT NULL,
    pthread_id TEXT NOT NULL,
    task_index INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL DEFAULT 'READY',
    started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    completed_at DATETIME,
    execution_duration_ms INTEGER DEFAULT 0,
    FOREIGN KEY (workload_id) REFERENCES workloads(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_threads_workload ON threads (workload_id);

-- 5. Scheduling Results (Calculated CPU Scheduling metrics & Gantt data)
CREATE TABLE IF NOT EXISTS scheduling_results (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    algorithm TEXT NOT NULL,
    time_quantum INTEGER DEFAULT NULL,
    metrics_json TEXT NOT NULL, -- avg_tat, avg_wt, avg_rt
    gantt_json TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (run_id) REFERENCES execution_runs(id) ON DELETE CASCADE
);

-- 6. Synchronization Events (Lock acquisition, semaphore counters, condition wait)
CREATE TABLE IF NOT EXISTS sync_events (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    thread_id TEXT,
    event_type TEXT NOT NULL, -- MUTEX_LOCK_REQ, MUTEX_LOCKED, MUTEX_UNLOCKED, SEM_WAIT, SEM_POST
    resource_name TEXT NOT NULL,
    details_json TEXT,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (run_id) REFERENCES execution_runs(id) ON DELETE CASCADE
);

-- 7. File Operations (Controlled sandboxed file audit trail)
CREATE TABLE IF NOT EXISTS file_operations (
    id TEXT PRIMARY KEY,
    op_type TEXT NOT NULL, -- CREATE, READ, WRITE, APPEND, DELETE, MKDIR, CHMOD
    file_path TEXT NOT NULL,
    file_size INTEGER DEFAULT 0,
    permissions TEXT,
    status TEXT NOT NULL,
    error_message TEXT,
    executed_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 8. Execution Logs (General stdout/stderr execution log buffer)
CREATE TABLE IF NOT EXISTS execution_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workload_id TEXT NOT NULL,
    log_level TEXT NOT NULL DEFAULT 'INFO', -- INFO, WARN, ERROR, DEBUG
    source TEXT NOT NULL DEFAULT 'ENGINE',  -- ENGINE, BACKEND, SUPERVISOR
    message TEXT NOT NULL,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (workload_id) REFERENCES workloads(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_logs_workload ON execution_logs (workload_id, timestamp);

-- 9. System Metrics History (Rolling buffer)
CREATE TABLE IF NOT EXISTS system_metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cpu_percent REAL NOT NULL,
    memory_used_mb REAL NOT NULL,
    memory_total_mb REAL NOT NULL,
    active_processes INTEGER NOT NULL,
    active_threads INTEGER NOT NULL,
    recorded_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

