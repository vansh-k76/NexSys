#pragma once

#include <string>
#include <vector>
#include "engine_protocol.hpp"

namespace nexsys {

/**
 * Snapshot of Linux process kernel state extracted from /proc/[pid]/stat and /proc/[pid]/status.
 */
struct ProcStatInfo {
    bool exists = false;
    int pid = -1;
    int ppid = -1;
    char state_char = '?';         // R, S, D, Z, T, I, X
    std::string state_name = "UNKNOWN";
    std::string comm;
    long cpu_time_ms = 0;
    long memory_rss_kb = 0;
};

/**
 * RAII guard for POSIX file descriptors to prevent descriptor leaks.
 */
class FdGuard {
public:
    explicit FdGuard(int fd = -1) : fd_(fd) {}
    ~FdGuard();

    FdGuard(const FdGuard&) = delete;
    FdGuard& operator=(const FdGuard&) = delete;

    FdGuard(FdGuard&& other) noexcept;
    FdGuard& operator=(FdGuard&& other) noexcept;

    int get() const { return fd_; }
    bool valid() const { return fd_ >= 0; }
    int release();
    void reset(int new_fd = -1);

private:
    int fd_;
};

/**
 * ProcessManager implements real POSIX process management demonstrations:
 *  - Controlled fork() + execve() + waitpid() with strict command allowlist (zero shell)
 *  - Monotonic timing via clock_gettime(CLOCK_MONOTONIC)
 *  - Bidirectional POSIX pipe() IPC with byte integrity verification
 *  - Controlled Zombie (Z state in /proc/[pid]/stat) & Orphan (init adoption) demos with cleanup
 *  - Direct /proc/[pid]/stat & /proc/[pid]/status telemetry parsing
 */
class ProcessManager {
public:
    static constexpr int MAX_CHILD_PROCESSES = 16;
    static constexpr int MAX_DURATION_MS = 15000;
    static constexpr size_t MAX_IPC_PAYLOAD_BYTES = 4096;

    /**
     * Reads /proc/<pid>/stat and /proc/<pid>/status on Linux.
     */
    static ProcStatInfo inspect_proc_stat(int pid);

    /**
     * Maps single-character /proc/[pid]/stat state to NexSys canonical state.
     */
    static std::string map_proc_state_char(char state_char);

    /**
     * Executes controlled fork/execve/waitpid demo.
     * Allowed program tokens: SLEEP_WORKER, COMPUTE_PRIME, ECHO_ENV, UNAME_INFO, DATE_STAMP
     */
    static json run_fork_exec(
        const std::string& workload_id,
        const std::string& program,
        int count,
        int duration_ms
    );

    /**
     * Executes POSIX pipe() IPC demo: parent writes payload -> child transforms -> writes back -> parent verifies.
     * Allowed transforms: UPPERCASE_CHECKSUM, REVERSE_HASH, SUM_SQUARES
     */
    static json run_ipc_pipe(
        const std::string& workload_id,
        const std::string& payload,
        const std::string& transform
    );

    /**
     * Executes controlled Zombie and/or Orphan process lifecycle demonstration with guaranteed cleanup.
     * Mode: ZOMBIE, ORPHAN, BOTH
     */
    static json run_zombie_orphan(
        const std::string& workload_id,
        const std::string& mode,
        int hold_ms
    );
};

} // namespace nexsys

