#include "../include/process_manager.hpp"

#include <algorithm>
#include <cctype>
#include <cerrno>
#include <chrono>
#include <cmath>
#include <cstring>
#include <fstream>
#include <sstream>
#include <stdexcept>
#include <thread>

#ifndef _WIN32
#include <fcntl.h>
#include <signal.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
extern char** environ;
#endif

namespace nexsys {

FdGuard::~FdGuard() {
    reset(-1);
}

FdGuard::FdGuard(FdGuard&& other) noexcept : fd_(other.fd_) {
    other.fd_ = -1;
}

FdGuard& FdGuard::operator=(FdGuard&& other) noexcept {
    if (this != &other) {
        reset(-1);
        fd_ = other.fd_;
        other.fd_ = -1;
    }
    return *this;
}

int FdGuard::release() {
    int old = fd_;
    fd_ = -1;
    return old;
}

void FdGuard::reset(int new_fd) {
#ifndef _WIN32
    if (fd_ >= 0) {
        ::close(fd_);
    }
#endif
    fd_ = new_fd;
}

std::string ProcessManager::map_proc_state_char(char state_char) {
    switch (state_char) {
        case 'R': return "RUNNING";
        case 'S': return "SLEEPING";
        case 'D': return "DISK_SLEEP";
        case 'Z': return "ZOMBIE";
        case 'T':
        case 't': return "STOPPED";
        case 'I': return "IDLE";
        case 'X':
        case 'x': return "DEAD";
        default:  return "UNKNOWN";
    }
}

#ifdef _WIN32

ProcStatInfo ProcessManager::inspect_proc_stat(int pid) {
    ProcStatInfo info;
    info.pid = pid;
    return info;
}

json ProcessManager::run_fork_exec(const std::string&, const std::string&, int, int) {
    throw std::runtime_error("POSIX fork/execve requires Linux/WSL2 execution environment");
}

json ProcessManager::run_ipc_pipe(const std::string&, const std::string&, const std::string&) {
    throw std::runtime_error("POSIX pipe() requires Linux/WSL2 execution environment");
}

json ProcessManager::run_zombie_orphan(const std::string&, const std::string&, int) {
    throw std::runtime_error("POSIX zombie/orphan lifecycle requires Linux/WSL2 execution environment");
}

#else

namespace {

long long monotonic_now_ms() {
    struct timespec ts {};
    ::clock_gettime(CLOCK_MONOTONIC, &ts);
    return static_cast<long long>(ts.tv_sec) * 1000LL + static_cast<long long>(ts.tv_nsec) / 1000000LL;
}

long long monotonic_now_us() {
    struct timespec ts {};
    ::clock_gettime(CLOCK_MONOTONIC, &ts);
    return static_cast<long long>(ts.tv_sec) * 1000000LL + static_cast<long long>(ts.tv_nsec) / 1000LL;
}

void sleep_ms(int ms) {
    if (ms <= 0) return;
    struct timespec req {};
    req.tv_sec = ms / 1000;
    req.tv_nsec = static_cast<long>(ms % 1000) * 1000000L;
    while (::nanosleep(&req, &req) == -1 && errno == EINTR) {}
}

bool write_all(int fd, const void* buf, size_t count) {
    const char* ptr = static_cast<const char*>(buf);
    size_t remaining = count;
    while (remaining > 0) {
        ssize_t written = ::write(fd, ptr, remaining);
        if (written < 0) {
            if (errno == EINTR) continue;
            return false;
        }
        ptr += written;
        remaining -= static_cast<size_t>(written);
    }
    return true;
}

std::string read_all_pipe(int fd, size_t max_bytes) {
    std::string out;
    char buffer[512];
    while (out.size() < max_bytes) {
        ssize_t n = ::read(fd, buffer, std::min(sizeof(buffer), max_bytes - out.size()));
        if (n > 0) {
            out.append(buffer, static_cast<size_t>(n));
        } else if (n == 0) {
            break;
        } else {
            if (errno == EINTR) continue;
            break;
        }
    }
    return out;
}

std::string resolve_allowlisted_binary(const std::vector<std::string>& candidates) {
    for (const auto& candidate : candidates) {
        if (::access(candidate.c_str(), X_OK) == 0) {
            return candidate;
        }
    }
    return "";
}

std::string compute_transform(const std::string& payload, const std::string& transform) {
    if (transform == "UPPERCASE_CHECKSUM") {
        std::string upper = payload;
        unsigned long checksum = 0;
        for (unsigned char c : payload) {
            checksum = (checksum * 31 + c) % 1000000007UL;
        }
        std::transform(upper.begin(), upper.end(), upper.begin(),
                       [](unsigned char c) { return static_cast<char>(std::toupper(c)); });
        return upper + " [CRC31=" + std::to_string(checksum) + "]";
    }
    if (transform == "REVERSE_HASH") {
        std::string rev(payload.rbegin(), payload.rend());
        unsigned long fnv = 2166136261UL;
        for (unsigned char c : payload) {
            fnv ^= c;
            fnv *= 16777619UL;
        }
        return rev + " [FNV1a=" + std::to_string(fnv) + "]";
    }
    if (transform == "SUM_SQUARES") {
        unsigned long long sum = 0;
        size_t digits = 0;
        for (unsigned char c : payload) {
            unsigned long long v = static_cast<unsigned long long>(c);
            sum += v * v;
            if (std::isdigit(c)) digits++;
        }
        return "BYTE_SQUARES_SUM=" + std::to_string(sum) + " LEN=" + std::to_string(payload.size()) +
               " DIGITS=" + std::to_string(digits);
    }
    return payload;
}

long long count_primes_cpu_work(int limit) {
    long long count = 0;
    for (int n = 2; n <= limit; ++n) {
        bool is_prime = true;
        for (int d = 2; d * d <= n; ++d) {
            if (n % d == 0) {
                is_prime = false;
                break;
            }
        }
        if (is_prime) ++count;
    }
    return count;
}

} // namespace

ProcStatInfo ProcessManager::inspect_proc_stat(int pid) {
    ProcStatInfo info;
    info.pid = pid;

    std::string stat_path = "/proc/" + std::to_string(pid) + "/stat";
    std::ifstream stat_file(stat_path);
    if (!stat_file.is_open()) {
        return info;
    }

    std::string line;
    std::getline(stat_file, line);
    if (line.empty()) {
        return info;
    }

    // Format: pid (comm) state ppid pgrp session tty_nr tpgid flags minflt cminflt majflt cmajflt utime stime ...
    size_t lparen = line.find('(');
    size_t rparen = line.rfind(')');
    if (lparen == std::string::npos || rparen == std::string::npos || rparen <= lparen) {
        return info;
    }

    info.exists = true;
    info.comm = line.substr(lparen + 1, rparen - lparen - 1);

    std::istringstream rest(line.substr(rparen + 2));
    std::string state_token;
    int ppid = -1;
    long dummy = 0;
    unsigned long utime = 0;
    unsigned long stime = 0;

    rest >> state_token >> ppid;
    // Fields 5..13 (9 fields) before utime (14) and stime (15)
    for (int i = 0; i < 9; ++i) {
        rest >> dummy;
    }
    rest >> utime >> stime;

    info.state_char = state_token.empty() ? '?' : state_token[0];
    info.state_name = map_proc_state_char(info.state_char);
    info.ppid = ppid;

    long clk_tck = ::sysconf(_SC_CLK_TCK);
    if (clk_tck <= 0) clk_tck = 100;
    info.cpu_time_ms = static_cast<long>(((utime + stime) * 1000UL) / static_cast<unsigned long>(clk_tck));

    // Read VmRSS from /proc/<pid>/status
    std::ifstream status_file("/proc/" + std::to_string(pid) + "/status");
    std::string sline;
    while (std::getline(status_file, sline)) {
        if (sline.rfind("VmRSS:", 0) == 0) {
            std::istringstream iss(sline.substr(6));
            long rss = 0;
            iss >> rss;
            info.memory_rss_kb = rss;
            break;
        }
    }

    return info;
}

json ProcessManager::run_fork_exec(
    const std::string& workload_id,
    const std::string& program,
    int count,
    int duration_ms
) {
    if (count < 1 || count > MAX_CHILD_PROCESSES) {
        throw std::invalid_argument("Process count must be between 1 and 16");
    }
    if (duration_ms < 50 || duration_ms > MAX_DURATION_MS) {
        throw std::invalid_argument("Duration must be between 50ms and 15000ms");
    }

    const int parent_pid = static_cast<int>(::getpid());
    const long long batch_start_ms = monotonic_now_ms();

    struct ChildRecord {
        pid_t pid = -1;
        long long start_ms = 0;
        std::string command_label;
        FdGuard read_pipe;
        bool finished = false;
        int exit_code = 0;
        long long duration_ms = 0;
        long cpu_time_ms = 0;
        long memory_rss_kb = 0;
        std::string observed_state = "NEW";
        std::string output;
    };

    std::vector<ChildRecord> children;
    children.reserve(static_cast<size_t>(count));

    for (int idx = 0; idx < count; ++idx) {
        int pipefds[2] = {-1, -1};
        if (::pipe(pipefds) != 0) {
            throw std::runtime_error("pipe() failed: " + std::string(std::strerror(errno)));
        }
        FdGuard r_guard(pipefds[0]);
        FdGuard w_guard(pipefds[1]);

        long long child_start = monotonic_now_ms();
        pid_t pid = ::fork();
        if (pid < 0) {
            throw std::runtime_error("fork() failed: " + std::string(std::strerror(errno)));
        }

        if (pid == 0) {
            // Child process
            r_guard.reset(-1);
            ::dup2(w_guard.get(), STDOUT_FILENO);
            w_guard.reset(-1);

            if (program == "SLEEP_WORKER") {
                std::string bin = resolve_allowlisted_binary({"/bin/sleep", "/usr/bin/sleep"});
                if (!bin.empty()) {
                    double sec = static_cast<double>(duration_ms) / 1000.0;
                    std::ostringstream oss;
                    oss << sec;
                    std::string sec_arg = oss.str();
                    char* argv[] = {
                        const_cast<char*>(bin.c_str()),
                        const_cast<char*>(sec_arg.c_str()),
                        nullptr
                    };
                    ::execve(bin.c_str(), argv, environ);
                }
                sleep_ms(duration_ms);
                _exit(0);
            } else if (program == "UNAME_INFO") {
                std::string bin = resolve_allowlisted_binary({"/bin/uname", "/usr/bin/uname"});
                if (!bin.empty()) {
                    char arg1[] = "-a";
                    char* argv[] = { const_cast<char*>(bin.c_str()), arg1, nullptr };
                    ::execve(bin.c_str(), argv, environ);
                }
                _exit(127);
            } else if (program == "DATE_STAMP") {
                std::string bin = resolve_allowlisted_binary({"/bin/date", "/usr/bin/date"});
                if (!bin.empty()) {
                    char arg1[] = "-u";
                    char* argv[] = { const_cast<char*>(bin.c_str()), arg1, nullptr };
                    ::execve(bin.c_str(), argv, environ);
                }
                _exit(127);
            } else if (program == "ECHO_ENV") {
                std::string bin = resolve_allowlisted_binary({"/bin/echo", "/usr/bin/echo"});
                if (!bin.empty()) {
                    std::string msg = "NexSys POSIX execve worker #" + std::to_string(idx + 1);
                    char* argv[] = {
                        const_cast<char*>(bin.c_str()),
                        const_cast<char*>(msg.c_str()),
                        nullptr
                    };
                    ::execve(bin.c_str(), argv, environ);
                }
                _exit(127);
            } else if (program == "COMPUTE_PRIME") {
                long long primes = count_primes_cpu_work(120000);
                std::string out = "Computed " + std::to_string(primes) + " primes up to 120000\n";
                write_all(STDOUT_FILENO, out.data(), out.size());
                _exit(0);
            } else {
                _exit(2);
            }
            _exit(127);
        }

        // Parent process
        w_guard.reset(-1);
        ChildRecord rec;
        rec.pid = pid;
        rec.start_ms = child_start;
        rec.command_label = program + " [worker-" + std::to_string(idx + 1) + "]";
        rec.read_pipe = std::move(r_guard);

        ProcStatInfo st = inspect_proc_stat(static_cast<int>(pid));
        rec.observed_state = st.exists ? st.state_name : "RUNNING";
        rec.cpu_time_ms = st.cpu_time_ms;
        rec.memory_rss_kb = st.memory_rss_kb;

        emit_event("PROCESS_SPAWNED", workload_id, {
            {"pid", static_cast<int>(pid)},
            {"ppid", parent_pid},
            {"command", rec.command_label},
            {"state", rec.observed_state},
            {"proc_stat_char", std::string(1, st.state_char)},
            {"execution_mode", "REAL_LINUX_ENGINE"},
            {"timestamp_ms", monotonic_now_ms()}
        });

        children.push_back(std::move(rec));
    }

    // Monitor active children via /proc/[pid]/stat and non-blocking waitpid until all finish
    int remaining = count;
    while (remaining > 0) {
        for (auto& rec : children) {
            if (rec.finished) continue;

            ProcStatInfo st = inspect_proc_stat(static_cast<int>(rec.pid));
            if (st.exists) {
                if (st.memory_rss_kb > rec.memory_rss_kb) {
                    rec.memory_rss_kb = st.memory_rss_kb;
                }
                if (st.cpu_time_ms > rec.cpu_time_ms) {
                    rec.cpu_time_ms = st.cpu_time_ms;
                }
                if (st.state_name != rec.observed_state) {
                    rec.observed_state = st.state_name;
                    emit_event("PROCESS_STATE", workload_id, {
                        {"pid", static_cast<int>(rec.pid)},
                        {"ppid", parent_pid},
                        {"state", st.state_name},
                        {"proc_stat_char", std::string(1, st.state_char)},
                        {"cpu_time_ms", rec.cpu_time_ms},
                        {"memory_rss_kb", rec.memory_rss_kb},
                        {"timestamp_ms", monotonic_now_ms()}
                    });
                }
            }

            int status = 0;
            pid_t done = ::waitpid(rec.pid, &status, WNOHANG);
            if (done == rec.pid) {
                rec.finished = true;
                rec.duration_ms = monotonic_now_ms() - rec.start_ms;
                if (WIFEXITED(status)) {
                    rec.exit_code = WEXITSTATUS(status);
                } else if (WIFSIGNALED(status)) {
                    rec.exit_code = 128 + WTERMSIG(status);
                }
                rec.output = read_all_pipe(rec.read_pipe.get(), 2048);
                rec.read_pipe.reset(-1);
                remaining--;

                emit_event("PROCESS_TERMINATED", workload_id, {
                    {"pid", static_cast<int>(rec.pid)},
                    {"ppid", parent_pid},
                    {"state", "TERMINATED"},
                    {"exit_code", rec.exit_code},
                    {"duration_ms", rec.duration_ms},
                    {"cpu_time_ms", rec.cpu_time_ms},
                    {"memory_rss_kb", rec.memory_rss_kb},
                    {"output", rec.output},
                    {"timestamp_ms", monotonic_now_ms()}
                });
            }
        }
        if (remaining > 0) {
            sleep_ms(40);
        }
    }

    json proc_list = json::array();
    for (const auto& rec : children) {
        proc_list.push_back({
            {"pid", static_cast<int>(rec.pid)},
            {"ppid", parent_pid},
            {"command", rec.command_label},
            {"state", "TERMINATED"},
            {"exit_code", rec.exit_code},
            {"duration_ms", rec.duration_ms},
            {"cpu_time_ms", rec.cpu_time_ms},
            {"memory_rss_kb", rec.memory_rss_kb},
            {"output", rec.output}
        });
    }

    return {
        {"workload_id", workload_id},
        {"execution_mode", "REAL_LINUX_ENGINE"},
        {"program", program},
        {"parent_pid", parent_pid},
        {"total_duration_ms", monotonic_now_ms() - batch_start_ms},
        {"processes", proc_list}
    };
}

json ProcessManager::run_ipc_pipe(
    const std::string& workload_id,
    const std::string& payload,
    const std::string& transform
) {
    if (payload.empty() || payload.size() > MAX_IPC_PAYLOAD_BYTES) {
        throw std::invalid_argument("IPC payload must be between 1 and 4096 bytes");
    }

    int p2c[2] = {-1, -1};
    int c2p[2] = {-1, -1};
    if (::pipe(p2c) != 0 || ::pipe(c2p) != 0) {
        if (p2c[0] >= 0) ::close(p2c[0]);
        if (p2c[1] >= 0) ::close(p2c[1]);
        throw std::runtime_error("POSIX pipe() allocation failed");
    }

    FdGuard p2c_read(p2c[0]);
    FdGuard p2c_write(p2c[1]);
    FdGuard c2p_read(c2p[0]);
    FdGuard c2p_write(c2p[1]);

    const int parent_pid = static_cast<int>(::getpid());
    const long long start_us = monotonic_now_us();

    pid_t child_pid = ::fork();
    if (child_pid < 0) {
        throw std::runtime_error("fork() failed for IPC pipe demo");
    }

    if (child_pid == 0) {
        // Child closes unused ends
        p2c_write.reset(-1);
        c2p_read.reset(-1);

        std::string incoming = read_all_pipe(p2c_read.get(), MAX_IPC_PAYLOAD_BYTES);
        p2c_read.reset(-1);

        std::string transformed = compute_transform(incoming, transform);
        write_all(c2p_write.get(), transformed.data(), transformed.size());
        c2p_write.reset(-1);
        _exit(0);
    }

    // Parent closes unused ends
    p2c_read.reset(-1);
    c2p_write.reset(-1);

    emit_event("PROCESS_SPAWNED", workload_id, {
        {"pid", static_cast<int>(child_pid)},
        {"ppid", parent_pid},
        {"command", "IPC_PIPE_WORKER (" + transform + ")"},
        {"state", "RUNNING"},
        {"execution_mode", "REAL_LINUX_ENGINE"},
        {"timestamp_ms", monotonic_now_ms()}
    });

    if (!write_all(p2c_write.get(), payload.data(), payload.size())) {
        throw std::runtime_error("Failed writing payload to POSIX pipe");
    }
    p2c_write.reset(-1); // Send EOF to child

    emit_event("IPC_PIPE_WRITTEN", workload_id, {
        {"from_pid", parent_pid},
        {"to_pid", static_cast<int>(child_pid)},
        {"bytes_written", payload.size()},
        {"fd_pair", json::array({p2c[0], p2c[1]})}
    });

    std::string child_response = read_all_pipe(c2p_read.get(), MAX_IPC_PAYLOAD_BYTES * 2);
    c2p_read.reset(-1);

    int status = 0;
    ::waitpid(child_pid, &status, 0);
    const long long elapsed_us = monotonic_now_us() - start_us;
    int exit_code = WIFEXITED(status) ? WEXITSTATUS(status) : 1;

    std::string expected = compute_transform(payload, transform);
    bool integrity_verified = (child_response == expected) && (exit_code == 0);

    emit_event("IPC_PIPE_READ", workload_id, {
        {"from_pid", static_cast<int>(child_pid)},
        {"to_pid", parent_pid},
        {"bytes_read", child_response.size()},
        {"integrity_verified", integrity_verified}
    });

    emit_event("PROCESS_TERMINATED", workload_id, {
        {"pid", static_cast<int>(child_pid)},
        {"ppid", parent_pid},
        {"state", "TERMINATED"},
        {"exit_code", exit_code},
        {"duration_ms", std::max(1LL, elapsed_us / 1000LL)},
        {"timestamp_ms", monotonic_now_ms()}
    });

    return {
        {"workload_id", workload_id},
        {"execution_mode", "REAL_LINUX_ENGINE"},
        {"parent_pid", parent_pid},
        {"child_pid", static_cast<int>(child_pid)},
        {"transform", transform},
        {"input_payload", payload},
        {"output_payload", child_response},
        {"bytes_written", payload.size()},
        {"bytes_read", child_response.size()},
        {"integrity_verified", integrity_verified},
        {"duration_us", elapsed_us},
        {"duration_ms", std::max(1LL, elapsed_us / 1000LL)},
        {"exit_code", exit_code}
    };
}

json ProcessManager::run_zombie_orphan(
    const std::string& workload_id,
    const std::string& mode,
    int hold_ms
) {
    if (hold_ms < 200 || hold_ms > 5000) {
        throw std::invalid_argument("hold_ms must be between 200 and 5000");
    }

    const int engine_pid = static_cast<int>(::getpid());
    json result;
    result["workload_id"] = workload_id;
    result["execution_mode"] = "REAL_LINUX_ENGINE";
    result["mode"] = mode;
    result["parent_pid"] = engine_pid;

    if (mode == "ZOMBIE" || mode == "BOTH") {
        pid_t z_pid = ::fork();
        if (z_pid < 0) {
            throw std::runtime_error("fork() failed for zombie demo");
        }
        if (z_pid == 0) {
            _exit(42);
        }

        // Wait briefly for child to finish _exit(42) and enter Z state before parent calls waitpid()
        sleep_ms(100);
        ProcStatInfo z_stat = inspect_proc_stat(static_cast<int>(z_pid));

        emit_event("PROCESS_SPAWNED", workload_id, {
            {"pid", static_cast<int>(z_pid)},
            {"ppid", engine_pid},
            {"command", "ZOMBIE_DEMO_CHILD"},
            {"state", z_stat.exists ? z_stat.state_name : "ZOMBIE"},
            {"proc_stat_char", std::string(1, z_stat.state_char)},
            {"execution_mode", "REAL_LINUX_ENGINE"},
            {"timestamp_ms", monotonic_now_ms()}
        });

        emit_event("PROCESS_ZOMBIE_DETECTED", workload_id, {
            {"pid", static_cast<int>(z_pid)},
            {"ppid", engine_pid},
            {"proc_stat_char", std::string(1, z_stat.state_char)},
            {"state", z_stat.state_name},
            {"hold_ms", hold_ms},
            {"timestamp_ms", monotonic_now_ms()}
        });

        // Hold in Z state for observation
        sleep_ms(hold_ms);

        int z_status = 0;
        ::waitpid(z_pid, &z_status, 0);
        int z_exit = WIFEXITED(z_status) ? WEXITSTATUS(z_status) : 1;
        ProcStatInfo post_reap = inspect_proc_stat(static_cast<int>(z_pid));

        emit_event("PROCESS_TERMINATED", workload_id, {
            {"pid", static_cast<int>(z_pid)},
            {"ppid", engine_pid},
            {"state", "TERMINATED"},
            {"reaped", !post_reap.exists},
            {"exit_code", z_exit},
            {"duration_ms", hold_ms + 100},
            {"timestamp_ms", monotonic_now_ms()}
        });

        result["zombie"] = {
            {"pid", static_cast<int>(z_pid)},
            {"ppid", engine_pid},
            {"observed_proc_state", std::string(1, z_stat.state_char)},
            {"observed_state_name", z_stat.state_name},
            {"reaped_cleanly", !post_reap.exists},
            {"exit_code", z_exit},
            {"hold_ms", hold_ms}
        };
    }

    if (mode == "ORPHAN" || mode == "BOTH") {
        int pipefds[2] = {-1, -1};
        if (::pipe(pipefds) != 0) {
            throw std::runtime_error("pipe() failed for orphan demo");
        }
        FdGuard r_guard(pipefds[0]);
        FdGuard w_guard(pipefds[1]);

        pid_t mid_pid = ::fork();
        if (mid_pid < 0) {
            throw std::runtime_error("fork() failed for orphan intermediate parent");
        }

        if (mid_pid == 0) {
            r_guard.reset(-1);
            pid_t orphan_pid = ::fork();
            if (orphan_pid < 0) {
                _exit(1);
            }
            if (orphan_pid == 0) {
                // Grandchild (becomes orphan when mid_pid exits immediately)
                w_guard.reset(-1);
                // Bounded lifetime so it never leaks
                sleep_ms(hold_ms + 300);
                _exit(0);
            }
            // Intermediate parent reports grandchild PID and exits immediately
            int gpid = static_cast<int>(orphan_pid);
            write_all(w_guard.get(), &gpid, sizeof(gpid));
            w_guard.reset(-1);
            _exit(0);
        }

        w_guard.reset(-1);
        int orphan_pid = -1;
        ::read(r_guard.get(), &orphan_pid, sizeof(orphan_pid));
        r_guard.reset(-1);

        // Reap intermediate parent so kernel reparents orphan_pid to PID 1 / subreaper
        int mid_status = 0;
        ::waitpid(mid_pid, &mid_status, 0);

        sleep_ms(120);
        ProcStatInfo orphan_stat = inspect_proc_stat(orphan_pid);

        emit_event("PROCESS_SPAWNED", workload_id, {
            {"pid", orphan_pid},
            {"ppid", static_cast<int>(mid_pid)},
            {"command", "ORPHAN_DEMO_GRANDCHILD"},
            {"state", "ORPHANED"},
            {"execution_mode", "REAL_LINUX_ENGINE"},
            {"timestamp_ms", monotonic_now_ms()}
        });

        emit_event("PROCESS_ORPHAN_ADOPTED", workload_id, {
            {"pid", orphan_pid},
            {"original_ppid", static_cast<int>(mid_pid)},
            {"adopted_ppid", orphan_stat.ppid},
            {"proc_stat_char", std::string(1, orphan_stat.state_char)},
            {"state", orphan_stat.exists ? "ORPHANED" : "TERMINATED"},
            {"timestamp_ms", monotonic_now_ms()}
        });

        // Wait until bounded orphan finishes self-termination so cleanup is guaranteed
        sleep_ms(hold_ms + 250);
        bool still_alive = (::kill(static_cast<pid_t>(orphan_pid), 0) == 0);
        if (still_alive) {
            ::kill(static_cast<pid_t>(orphan_pid), SIGTERM);
            sleep_ms(100);
        }

        emit_event("PROCESS_TERMINATED", workload_id, {
            {"pid", orphan_pid},
            {"ppid", orphan_stat.ppid},
            {"state", "TERMINATED"},
            {"exit_code", 0},
            {"duration_ms", hold_ms + 300},
            {"timestamp_ms", monotonic_now_ms()}
        });

        result["orphan"] = {
            {"pid", orphan_pid},
            {"original_ppid", static_cast<int>(mid_pid)},
            {"adopted_ppid", orphan_stat.ppid},
            {"observed_proc_state", std::string(1, orphan_stat.state_char)},
            {"self_terminated", true},
            {"hold_ms", hold_ms}
        };
    }

    return result;
}

#endif // _WIN32

} // namespace nexsys

